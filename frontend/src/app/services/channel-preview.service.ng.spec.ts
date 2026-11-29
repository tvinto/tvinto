import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { Stream } from '@shared/types';

/**
 * The channel preview, TiviMate's way: OK plays a channel in it, and it goes
 * on playing; another channel lets the last one go first -- the provider
 * allows one connection.
 */
const mockNative = { show: jest.fn(async (_options: unknown) => undefined), hide: jest.fn(async () => undefined), move: jest.fn(async (_options: unknown) => undefined), addListener: jest.fn(async (_heard: (event: { state: string; detail: string }) => void) => ({ remove: async () => undefined })) };

jest.mock('@capacitor/core', () => {
  const actual = jest.requireActual('@capacitor/core');
  return {
    ...actual,
    Capacitor: { ...actual.Capacitor, isNativePlatform: () => true, isPluginAvailable: (name: string) => name === 'ChannelPreview' },
    registerPlugin: (name: string, ...rest: unknown[]) =>
      name === 'ChannelPreview'
        ? { show: (o: unknown) => mockNative.show(o), hide: () => mockNative.hide(), move: (o: unknown) => mockNative.move(o), addListener: (_event: string, heard: (event: { state: string; detail: string }) => void) => mockNative.addListener(heard) }
        : actual.registerPlugin(name, ...rest)
  };
});

import { ChannelPreviewService } from './channel-preview.service';
import { SettingsService } from './settings.service';
import { XtreamService } from './xtream.service';

describe('ChannelPreviewService', () => {
  const stream = (id: number) => ({ stream_id: String(id), name: `Channel ${id}` }) as unknown as Stream;
  /** The guide's box, at `rect` -- which a test may change -- or gone when that is null. */
  const boxAt = (rect: () => Partial<DOMRect> | null) => {
    const element = document.createElement('div');
    element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, ...rect() }) as DOMRect;
    document.body.appendChild(element);
    return () => (rect() ? element : null);
  };
  const box = boxAt(() => ({ left: 10, top: 20, width: 320, height: 180 }));
  /** What the page has on top at each point: the box, unless a test covers it. */
  let covering: HTMLElement | null = null;
  document.elementFromPoint = () => covering;
  let asked: string[];

  const setup = (preview = 'on') => {
    asked = [];
    mockNative.show.mockClear();
    mockNative.hide.mockClear();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SettingsService, useValue: { get: () => preview, all: () => ({}), loaded: () => false } },
        {
          provide: XtreamService,
          useValue: {
            getPlaybackUrl: (_type: string, id: string) => {
              asked.push(id);
              return of(`http://provider/live/${id}.ts`);
            }
          }
        }
      ]
    });
    const made = TestBed.inject(ChannelPreviewService);
    // Made, it closes any preview a page before it left behind; not counted below.
    mockNative.hide.mockClear();
    return made;
  };

  it('plays the channel OK was pressed on, at once, in the box given', async () => {
    const preview = setup();
    await preview.start(stream(3), box);
    expect(asked).toEqual(['3']);
    expect(mockNative.show).toHaveBeenCalledTimes(1);
    expect(mockNative.show.mock.calls[0][0]).toEqual(expect.objectContaining({ url: 'http://provider/live/3.ts', width: 320, height: 180 }));
    expect(preview.showing(3)).toBe(true);
  });

  it('lets one channel go before the next plays, and opens the same one only once', async () => {
    const preview = setup();
    await preview.start(stream(1), box);
    await preview.start(stream(1), box);
    expect(mockNative.show).toHaveBeenCalledTimes(1);
    await preview.start(stream(2), box);
    expect(mockNative.hide).toHaveBeenCalledTimes(1);
    expect(mockNative.hide.mock.invocationCallOrder[0]).toBeLessThan(mockNative.show.mock.invocationCallOrder[1]);
    await preview.stop();
    expect(mockNative.hide).toHaveBeenCalledTimes(2);
    expect(preview.state()).toBe('idle');
  });

  it('plays on, on the channel it ended on, when the full player hands the stream back', async () => {
    mockNative.addListener.mockClear();
    const preview = setup();
    const heard = mockNative.addListener.mock.calls[0][0];
    preview.host();
    await preview.start(stream(1), box);
    heard({ state: 'taken', detail: '' });
    expect(preview.state()).toBe('idle');
    heard({ state: 'returned', detail: '4' });
    expect(preview.state()).toBe('playing');
    expect(preview.showing(4)).toBe(true);
    await preview.stop();
    expect(mockNative.hide).toHaveBeenCalledTimes(1);
  });

  // A user's TV, 22 October: the stream came back over For You and played on.
  it('lets a stream handed back go when no guide is showing the preview', async () => {
    mockNative.addListener.mockClear();
    const preview = setup();
    const heard = mockNative.addListener.mock.calls[0][0];
    const leave = preview.host();
    await preview.start(stream(1), box);
    heard({ state: 'taken', detail: '' });
    leave();
    heard({ state: 'returned', detail: '1' });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(preview.state()).toBe('idle');
    expect(mockNative.hide).toHaveBeenCalled();
  });

  // A user's TV, 24 October: OK twice quickly opened the channel full
  // screen and the preview's copy behind it, which paused the full player.
  it('says a channel is only asked for until its stream reaches the window', async () => {
    const preview = setup();
    let answer!: (url: string) => void;
    TestBed.inject(XtreamService).getPlaybackUrl = () => new Observable<string>(seen => { answer = url => { seen.next(url); seen.complete(); }; });

    const started = preview.start(stream(5), box);
    await Promise.resolve();
    expect(preview.pending(5)).toBe(true);

    answer('http://provider/live/5.ts');
    await started;
    expect(preview.pending(5)).toBe(false);
    expect(preview.showing(5)).toBe(true);
  });

  // 23 November: a dead channel kept the preview black for ever, and OK only restarted it.
  it('says a channel that gave up has failed, and does not open it again here', async () => {
    mockNative.addListener.mockClear();
    const preview = setup();
    const heard = mockNative.addListener.mock.calls[0][0];
    await preview.start(stream(6), box);
    heard({ state: 'failed', detail: 'no picture in 20 s' });
    expect(preview.failed(6)).toBe(true);
    expect(preview.failed(7)).toBe(false);
    expect(preview.showing(6)).toBe(false);
    // The window has already let go; stopping asks nothing more of it.
    await preview.stop();
    expect(mockNative.hide).not.toHaveBeenCalled();
  });

  describe('when the box moves', () => {
    let placed: unknown[][];
    beforeEach(() => {
      jest.useFakeTimers();
      placed = [];
      (window as unknown as { TvintoPreview: unknown }).TvintoPreview = { place: (...at: unknown[]) => placed.push(at) };
    });
    afterEach(() => {
      jest.useRealTimers();
      delete (window as unknown as { TvintoPreview?: unknown }).TvintoPreview;
      covering = null;
    });
    /** The page with the box on top everywhere the box is. */
    const onTop = (area: () => HTMLElement | null) => {
      document.elementFromPoint = () => covering ?? area();
      return area;
    };

    // A user's TV, 24 October: the category list opened, the box moved
    // right, and the picture stayed where it had been, over the menu.
    it('moves the window with it on the next frame, and plays on', async () => {
      const preview = setup();
      let where = { left: 10, top: 20, width: 320, height: 180 };
      await preview.start(stream(1), onTop(boxAt(() => where)));

      where = { left: 500, top: 20, width: 320, height: 180 };
      await jest.advanceTimersByTimeAsync(20);

      expect(placed.at(-1)).toEqual([500, 20, 320, 180, true, 1]);
      expect(mockNative.hide).not.toHaveBeenCalled();
      await preview.stop();
    });

    it('tells the window only when something changed', async () => {
      const preview = setup();
      await preview.start(stream(1), onTop(boxAt(() => ({ left: 10, top: 20, width: 320, height: 180 }))));
      await jest.advanceTimersByTimeAsync(500);
      expect(placed).toEqual([]);
      await preview.stop();
    });

    // The owner's TV, 29 November: Poredaj's panel opened under the picture.
    it('hides the window while anything in the page covers the box, and plays on', async () => {
      const preview = setup();
      await preview.start(stream(1), onTop(boxAt(() => ({ left: 10, top: 20, width: 320, height: 180 }))));
      covering = document.createElement('aside');
      await jest.advanceTimersByTimeAsync(20);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, false, 1]);

      covering = null;
      await jest.advanceTimersByTimeAsync(20);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, true, 1]);
      expect(preview.state()).toBe('opening');
      expect(mockNative.hide).not.toHaveBeenCalled();
      await preview.stop();
    });

    it('sees a cover that comes long after the box settled: at once when the page changes, within 8 frames when it does not', async () => {
      const preview = setup();
      await preview.start(stream(1), onTop(boxAt(() => ({ left: 10, top: 20, width: 320, height: 180 }))));
      await jest.advanceTimersByTimeAsync(1000);

      covering = document.createElement('aside');
      document.body.appendChild(covering);
      await jest.advanceTimersByTimeAsync(20);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, false, 1]);
      covering.remove();
      covering = null;
      await jest.advanceTimersByTimeAsync(1000);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, true, 1]);

      // Nothing in the page changed that it could hear: a native-looking cover, say.
      covering = document.createElement('aside');
      await jest.advanceTimersByTimeAsync(8 * 17);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, false, 1]);
      await preview.stop();
    });

    it('stops watching the page once nothing plays, however the preview ended', async () => {
      const observing = jest.spyOn(MutationObserver.prototype, 'observe');
      const letGo = jest.spyOn(MutationObserver.prototype, 'disconnect');
      const preview = setup();
      const area = onTop(boxAt(() => ({ left: 10, top: 20, width: 320, height: 180 })));
      await preview.start(stream(1), area);
      await jest.advanceTimersByTimeAsync(50);
      await preview.stop();
      await jest.advanceTimersByTimeAsync(50);

      await preview.start(stream(2), area);
      await jest.advanceTimersByTimeAsync(50);
      // The window gave up by itself, between two frames.
      mockNative.addListener.mock.calls.at(-1)![0]({ state: 'failed', detail: '' });
      await jest.advanceTimersByTimeAsync(50);
      expect(observing).toHaveBeenCalledTimes(2);
      expect(letGo).toHaveBeenCalledTimes(2);
      observing.mockRestore();
      letGo.mockRestore();
    });

    // A sort or a refresh draws the list, box and all, again.
    it('hides the window while the box is drawn again, and lets the preview go if it does not come back', async () => {
      const preview = setup();
      let where: { left: number; top: number; width: number; height: number } | null = { left: 10, top: 20, width: 320, height: 180 };
      await preview.start(stream(1), onTop(boxAt(() => where)));
      where = null;
      await jest.advanceTimersByTimeAsync(20);
      expect(placed.at(-1)).toEqual([10, 20, 320, 180, false, 1]);
      where = { left: 10, top: 60, width: 320, height: 180 };
      await jest.advanceTimersByTimeAsync(20);
      expect(placed.at(-1)).toEqual([10, 60, 320, 180, true, 1]);

      where = null;
      await jest.advanceTimersByTimeAsync(2500);
      expect(preview.state()).toBe('idle');
      expect(mockNative.hide).toHaveBeenCalled();
    });

    it('on an APK without the direct path, moves through the plugin, and lets go of a covered box', async () => {
      delete (window as unknown as { TvintoPreview?: unknown }).TvintoPreview;
      const preview = setup();
      mockNative.move.mockClear();
      let where = { left: 10, top: 20, width: 320, height: 180 };
      await preview.start(stream(1), onTop(boxAt(() => where)));
      where = { left: 500, top: 20, width: 320, height: 180 };
      await jest.advanceTimersByTimeAsync(20);
      expect(mockNative.move).toHaveBeenCalledWith(expect.objectContaining({ x: 500, y: 20, width: 320, height: 180 }));

      covering = document.createElement('aside');
      await jest.advanceTimersByTimeAsync(20);
      expect(preview.state()).toBe('idle');
      expect(mockNative.hide).toHaveBeenCalled();
    });
  });

  it('does nothing when switched off on Account', async () => {
    const preview = setup('off');
    await preview.start(stream(1), box);
    expect(mockNative.show).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });
});
