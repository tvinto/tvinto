import { DownloadedFile, GuideDownloadPlugin } from './guideDownload';
import { PlaybackWatch, downloadGivingWay, keepRunning } from './libraryLoad';

/** Playback switched on and off by the test, telling watchers as it changes. */
function fakePlayback() {
  let playing = false;
  const watchers = new Set<() => void>();
  const stopped: Array<() => void> = [];
  const watch: PlaybackWatch = {
    onPlaying: stop => {
      if (playing) {
        stop();
      }
      watchers.add(stop);
      return () => watchers.delete(stop);
    },
    untilStopped: () => (playing ? new Promise<void>(resolve => stopped.push(resolve)) : Promise.resolve())
  };
  return {
    watch,
    watchers,
    play: () => {
      playing = true;
      watchers.forEach(stop => stop());
    },
    stop: () => {
      playing = false;
      stopped.splice(0).forEach(resolve => resolve());
    }
  };
}

const file: DownloadedFile = { id: 'f', bytes: 10 };
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('downloadGivingWay', () => {
  it('downloads once when nothing plays', async () => {
    const playback = fakePlayback();
    const start = jest.fn(async () => file);
    await expect(downloadGivingWay(start, jest.fn(), playback.watch)).resolves.toBe(file);
    expect(start).toHaveBeenCalledTimes(1);
    expect(playback.watchers.size).toBe(0);
  });

  it('waits for playback to end before starting', async () => {
    const playback = fakePlayback();
    playback.play();
    const start = jest.fn(async () => file);
    const done = downloadGivingWay(start, jest.fn(), playback.watch);
    await flush();
    expect(start).not.toHaveBeenCalled();
    playback.stop();
    await expect(done).resolves.toBe(file);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('cancels its own download when playback starts, and starts again from the beginning after', async () => {
    const playback = fakePlayback();
    const rejects = new Map<string, (error: Error) => void>();
    const tags: string[] = [];
    const start = jest.fn((tag: string) => {
      tags.push(tag);
      return tags.length === 1 ? new Promise<DownloadedFile>((_, reject) => rejects.set(tag, reject)) : Promise.resolve(file);
    });
    const cancel = jest.fn(async (tag: string) => rejects.get(tag)?.(new Error('cancelled')));
    const gaveWay = jest.fn();
    const done = downloadGivingWay(start, cancel, playback.watch, gaveWay);
    await flush();

    playback.play();
    await flush();
    expect(cancel).toHaveBeenCalledWith(tags[0]);
    expect(gaveWay).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);

    playback.stop();
    await expect(done).resolves.toBe(file);
    expect(start).toHaveBeenCalledTimes(2);
    expect(tags[1]).not.toBe(tags[0]);
  });

  it('passes on a failure that was not giving way', async () => {
    const playback = fakePlayback();
    const start = jest.fn(async () => {
      throw new Error('Guide server answered 500');
    });
    await expect(downloadGivingWay(start, jest.fn(), playback.watch)).rejects.toThrow('500');
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe('keepRunning', () => {
  const plugin = (held: boolean) =>
    ({ keepRunning: jest.fn(async () => ({ held })), letGo: jest.fn(async () => undefined) }) as unknown as GuideDownloadPlugin &
      Required<Pick<GuideDownloadPlugin, 'keepRunning' | 'letGo'>>;

  it('is null without the plugin or an APK that has it', async () => {
    expect(await keepRunning(null, 'Films')).toBeNull();
    expect(await keepRunning({} as GuideDownloadPlugin, 'Films')).toBeNull();
  });

  it('is null where Android refuses, and lets go nothing', async () => {
    const refusing = plugin(false);
    expect(await keepRunning(refusing, 'Films')).toBeNull();
    expect(refusing.letGo).not.toHaveBeenCalled();
  });

  it('lets go once, however often the release is called', async () => {
    const holding = plugin(true);
    const release = await keepRunning(holding, 'Films');
    expect(holding.keepRunning).toHaveBeenCalledWith({ text: 'Films' });
    await release?.();
    await release?.();
    expect(holding.letGo).toHaveBeenCalledTimes(1);
  });
});
