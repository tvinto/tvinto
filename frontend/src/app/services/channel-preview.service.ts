import { RecordingsService } from './recordings.service';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { firstValueFrom } from 'rxjs';
import { SETTING_KEYS, Stream } from '@shared/types';
import { SettingsService } from './settings.service';
import { XtreamService } from './xtream.service';
import { Placement, placementFor, samePlacement } from '../utils/preview-placement';

interface ChannelPreviewPlugin {
  show(options: { url: string; x: number; y: number; width: number; height: number; scale: number }): Promise<void>;
  hide(): Promise<void>;
  /** APK 1.0.120 and later. */
  move(options: { x: number; y: number; width: number; height: number; scale: number }): Promise<void>;
  addListener(event: 'previewState', listener: (state: { state: 'playing' | 'failed' | 'stopped' | 'taken' | 'returned'; detail: string }) => void): Promise<PluginListenerHandle>;
}

const ChannelPreview = registerPlugin<ChannelPreviewPlugin>('ChannelPreview');

export type PreviewState = 'idle' | 'waiting' | 'opening' | 'playing' | 'failed';

/** How long the box may be gone -- the list drawing it again -- before the preview lets go: no sound without a picture. */
const BOX_GONE_MS = 2000;

/** How many frames to keep looking for anything over the box after the page changes, and while something slides. */
const SETTLE_FRAMES = 6;
const MOVING_FRAMES = 40;
/** And every so many frames whatever happens: something that covers the box without a change the page can hear of. */
const LOOK_EVERY = 8;

/**
 * A channel playing in a small window over the guide while it is browsed, as
 * TiviMate does.
 *
 * As TiviMate does it (19 October): OK on a channel plays it
 * here, and it goes on playing while the remote moves about the guide; OK
 * on it again takes the same stream full screen -- the full player takes
 * the preview's player over (`ChannelPreviewPlugin.takeOver`) rather than
 * opening the channel a second time. The provider allows one connection, so
 * a different channel, here or full screen, waits for this one to be let go
 * (`stop`). On a television with an APK that has the native window (1.0.109
 * and later); absent elsewhere, and when switched off on Account.
 */
@Injectable({ providedIn: 'root' })
export class ChannelPreviewService {
  private readonly xtream = inject(XtreamService);
  private readonly recordings = inject(RecordingsService);
  private readonly settings = inject(SettingsService);

  /** Whether this device can show one at all. */
  readonly supported = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ChannelPreview');

  /** On unless switched off on Account (SETTING_KEYS.channelPreview). */
  readonly enabled = computed(() => this.supported && this.settings.get(SETTING_KEYS.channelPreview) !== 'off');

  readonly state = signal<PreviewState>('idle');
  /** The channel being shown or waited for. */
  readonly streamId = signal<string | null>(null);

  /** Each request's number, so one overtaken by the next does nothing. */
  private turn = 0;
  private active = false;
  private stopping: Promise<void> = Promise.resolve();

  /** Counts each stream handed back by the full player, with the channel it ended on. */
  readonly returned = signal<{ streamId: string; count: number } | null>(null);

  /** How many screens are showing the preview's box now (`host`): only the guide, in practice. */
  private hosts = 0;

  constructor() {
    if (this.supported) {
      void ChannelPreview.addListener('previewState', ({ state, detail }) => {
        if (state === 'returned') {
          // Back from full screen: the stream carries on here, on the channel it ended on.
          this.active = true;
          this.streamId.set(detail || this.streamId());
          this.state.set('playing');
          // Unless the guide is no longer what is on screen -- the app
          // restarted behind the player for an update, say. The picture came
          // back over For You, playing, with nothing there to close it (the
          // owner's TV, 22 October). Let it go instead.
          if (this.hosts === 0) {
            void this.stop();
          } else {
            // Kept on the box, which may have moved while full screen was up.
            this.placed = null;
            this.following();
            if (detail) {
              this.returned.set({ streamId: detail, count: (this.returned()?.count ?? 0) + 1 });
            }
          }
        } else if (state === 'playing') {
          this.state.set('playing');
        } else if (state === 'failed') {
          // The window has let the stream go itself, so the box's own text shows.
          this.active = false;
          this.following();
          this.state.set('failed');
        } else {
          // Stopped, or taken over by the full player: nothing of this one is left to let go.
          this.active = false;
          this.state.set('idle');
        }
      });
    }
    inject(DestroyRef).onDestroy(() => void this.stop());
    // A page that has just loaded shows no preview, so one still on the
    // screen was left by the page before it: a reload while the full player
    // was in front, which then handed its stream back to nobody.
    if (this.supported) {
      void ChannelPreview.hide().catch(() => undefined);
    }
  }

  /**
   * A screen showing the preview's box, for as long as it does: the guide.
   * The stream the full player hands back is kept only while one is.
   */
  host(): () => void {
    this.hosts++;
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.hosts--;
      }
    };
  }

  /** Whether this channel is the one in the preview, playing or on its way. */
  showing(streamId: string | number): boolean {
    return this.streamId() === String(streamId) && (this.state() === 'opening' || this.state() === 'playing');
  }

  /** Whether this channel's preview gave up: OK on it then goes full screen, which tries again and reports. */
  failed(streamId: string | number): boolean {
    return this.streamId() === String(streamId) && this.state() === 'failed';
  }

  /**
   * Whether this channel was asked for and not yet handed to the window --
   * its address still being looked up. Full screen cannot take that stream
   * over, because there is none yet: OK twice in quick succession opened the
   * channel full screen and then the preview's own copy behind it, which
   * took the sound and paused the full player (a user's TV, 24 October).
   * The guide lets this one go and plays full screen from scratch instead.
   */
  pending(streamId: string | number): boolean {
    return this.streamId() === String(streamId) && this.state() === 'opening' && !this.handed;
  }

  /**
   * Plays this channel in the box `area` gives -- the first OK on it. What
   * was playing before is let go first.
   */
  async start(stream: Stream, area: () => HTMLElement | null): Promise<void> {
    if (!this.enabled() || this.showing(stream.stream_id)) {
      return;
    }
    // A preview is a stream like any other: not while a recording holds the connection.
    if (!this.recordings.mayOpen(String(stream.stream_id))) {
      return;
    }
    const turn = ++this.turn;
    this.streamId.set(String(stream.stream_id));
    this.state.set('opening');
    this.handed = false;
    this.area = area;
    await this.release();
    await this.open(turn, stream, area);
  }

  /** Nothing previewing, and the connection let go: before anything else plays. */
  async stop(): Promise<void> {
    ++this.turn;
    this.streamId.set(null);
    this.state.set('idle');
    this.handed = false;
    this.following();
    await this.release();
  }

  /** Whether the current request has reached the window (`pending`). */
  private handed = false;

  /** The box the window goes over, as the screen showing it gives it. */
  private area: (() => HTMLElement | null) | null = null;
  /** Where the window was last put, and whether it shows. */
  private placed: Placement | null = null;
  private frame: number | null = null;
  /** Since when the box has been gone: the list re-renders it on a sort or a refresh. */
  private goneSince: number | null = null;
  /** Frames still to look for anything covering the box: the page changed, or is moving something. */
  private unsettled = 0;
  private frames = 0;
  private changes: MutationObserver | null = null;

  /**
   * Keeps the window on its box, every frame, while it plays. It was looked
   * at on a quarter-second interval and after each key, and anything else
   * that moved the box -- the sort panel, the list re-rendering, a scroll --
   * left the picture where the box had been, over whatever came there (the
   * owner's TV, 29 November). Reading the box's place costs little and is
   * done every frame; looking for anything over it costs a hit test per
   * point (0.14 ms each on the TV emulator), so it is done when the page has
   * changed or is moving something, when the box moved, and every
   * LOOK_EVERY frames whatever happens.
   */
  private following(): void {
    const wanted = this.active && this.area !== null;
    if (!wanted) {
      // Whether or not a frame is waiting: the loop may have ended by itself.
      if (this.frame !== null) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
      }
      this.changes?.disconnect();
      this.changes = null;
      document.removeEventListener('transitionrun', this.moving, true);
      document.removeEventListener('animationstart', this.moving, true);
    } else if (this.frame === null) {
      this.frame = requestAnimationFrame(this.tick);
      this.unsettled = SETTLE_FRAMES;
      if (typeof MutationObserver !== 'undefined' && this.changes === null) {
        this.changes = new MutationObserver(() => (this.unsettled = Math.max(this.unsettled, SETTLE_FRAMES)));
        this.changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
      }
      document.addEventListener('transitionrun', this.moving, true);
      document.addEventListener('animationstart', this.moving, true);
    }
  }

  /** A transition or an animation: something may slide over the box over the next frames. */
  private readonly moving = (): void => {
    this.unsettled = Math.max(this.unsettled, MOVING_FRAMES);
  };

  private readonly tick = (): void => {
    this.frame = null;
    if (!this.active || this.area === null) {
      this.following();
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
    this.keepOnBox();
  };

  private keepOnBox(): void {
    const box = this.area?.() ?? null;
    const rect = box?.isConnected ? box.getBoundingClientRect() : null;
    const was = this.placed;
    const moved = !was || !rect || !samePlacement(was, { x: rect.left, y: rect.top, width: rect.width, height: rect.height, visible: was.visible });
    const look = moved || this.unsettled > 0 || ++this.frames % LOOK_EVERY === 0;
    this.unsettled = Math.max(0, this.unsettled - 1);
    let wanted = placementFor(
      rect,
      look
        ? (x, y) => {
            const top = document.elementFromPoint?.(x, y);
            return !!top && !!box?.contains(top);
          }
        : () => was?.visible ?? true
    );
    if (wanted) {
      this.goneSince = null;
    } else {
      // Hidden while the list draws the box again; let go if it does not come back.
      const now = performance.now();
      this.goneSince ??= now;
      if (now - this.goneSince > BOX_GONE_MS) {
        void this.stop();
        return;
      }
      wanted = { ...(was ?? { x: 0, y: 0, width: 1, height: 1 }), visible: false };
    }
    if (samePlacement(was, wanted)) {
      return;
    }
    this.placed = wanted;
    this.place(wanted);
  }

  /**
   * Straight to the window, past the plugin queue every other plugin call
   * waits in (APK 1.0.147 and later). An older APK's `move` cannot hide the
   * window, so there a covered or missing box lets the preview go.
   */
  private place(at: Placement): void {
    const scale = window.devicePixelRatio || 1;
    const direct = (window as { TvintoPreview?: { place(x: number, y: number, width: number, height: number, visible: boolean, scale: number): void } }).TvintoPreview;
    if (direct) {
      direct.place(at.x, at.y, at.width, at.height, at.visible, scale);
    } else if (!at.visible) {
      void this.stop();
    } else {
      ChannelPreview.move({ x: at.x, y: at.y, width: at.width, height: at.height, scale }).catch(() => void this.stop());
    }
  }

  private async open(turn: number, stream: Stream, area: () => HTMLElement | null): Promise<void> {
    const box = area()?.getBoundingClientRect();
    if (turn !== this.turn || !box || box.width < 40) {
      return;
    }
    let url: string;
    try {
      url = await firstValueFrom(this.xtream.getPlaybackUrl('live', String(stream.stream_id)));
    } catch {
      if (turn === this.turn) {
        this.state.set('failed');
      }
      return;
    }
    if (turn !== this.turn) {
      return;
    }
    this.active = true;
    this.handed = true;
    this.placed = { x: box.left, y: box.top, width: box.width, height: box.height, visible: true };
    this.goneSince = null;
    this.following();
    try {
      await ChannelPreview.show({ url, x: box.left, y: box.top, width: box.width, height: box.height, scale: window.devicePixelRatio || 1 });
    } catch {
      this.active = false;
      if (turn === this.turn) {
        this.state.set('failed');
      }
    }
  }

  private release(): Promise<void> {
    if (!this.active) {
      return this.stopping;
    }
    this.active = false;
    this.stopping = ChannelPreview.hide().catch(() => undefined);
    return this.stopping;
  }

}
