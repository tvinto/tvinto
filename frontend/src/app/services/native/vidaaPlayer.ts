import type Hls from 'hls.js';
import type Mpegts from 'mpegts.js';
import { ChannelBanner } from '../../utils/player-banner.utils';
import { clockTime, minutesLeft, percentThrough } from '../../utils/channel-display.utils';
import { formatTimecode } from '../../utils/progress.utils';
import { osdGaveUp, osdSwitching } from '../../utils/mpv-osd.utils';
import { AheadEpisode, EpisodesAhead } from '../../utils/film-presentation.utils';
import { t } from '../../utils/i18n';
import { VidaaMiniGuide } from './vidaaMiniGuide';
import { NextCard } from './vidaaNextCard';
import { AddedSubtitle, ChannelDirectory, NativePlayResult, SwitchStreamRequest } from './nativePlayer';
import { SwitchBridge, SwitchHandlers } from './switch-bridge';
import { FilmTracksChosen, FilmTracksWanted, SubtitleLook, VidaaFilmMenu } from './vidaaMenu';
import { RemoteKey, playerClosed, remoteDigit, remoteKey } from './vidaa';

/**
 * The full-screen player on a VIDAA television: a `<video>` over the page,
 * driven by the remote, answering the same calls as the players on Android
 * and the desktop.
 *
 * There is no player to hand a stream to, and what the television's own
 * `<video>` takes differs by set and is not documented. So a stream has
 * several ways to be opened (`waysToPlay`), tried in turn; the one that worked
 * for a kind of stream is tried first the next time. The television's own
 * player comes first: on a Hisense 55A6K (VIDAA U9, Chrome 111) it had a
 * picture in two to three seconds, where hls.js had none and mpegts.js threw.
 */

/** hls.js and mpegts.js read the stream themselves, which the provider has to allow (CORS); `native` does not. */
export type Way = 'hls' | 'mpegts' | 'native-hls' | 'native';

export interface VidaaPlayRequest {
  url: string;
  title: string;
  startAtSeconds: number;
  live: boolean;
  itemId?: string;
  number?: string;
  banner?: ChannelBanner;
  /** Whether Up, Down and the channel keys change channel. */
  switching: boolean;
  /** Still on their way from the sync service, perhaps: the player is there, and Back closes it, meanwhile. */
  subtitles?: AddedSubtitle[] | Promise<AddedSubtitle[]>;
  /** What to open a film with, and how its subtitles look. Absent for a channel. */
  tracks?: FilmTracksWanted;
  look?: SubtitleLook;
  onProgress?: (itemId: string | null, positionSeconds: number, durationSeconds: number) => void;
  /** Where the credits start, when it is known. */
  creditsStartMs?: number;
  /** For an episode: what follows it. */
  episodes?: VidaaEpisodes;
}

/** What going on to the next episode needs from the page. */
export interface VidaaEpisodes {
  ahead(itemId: string): Promise<EpisodesAhead>;
  /** An episode was left for a later one, having got this far. */
  left(itemId: string, positionSeconds: number, durationSeconds: number, to: AheadEpisode): void;
  subtitles(itemId: string): Promise<AddedSubtitle[]>;
}

/** How long a way of opening a stream has to show a picture. */
const START_LIMIT_MS = 15_000;
/** The same for a film, which may be large, and may open somewhere in its middle. */
const FILM_START_LIMIT_MS = 20_000;
/** How long a film may run without having reached the place asked for: this set, or this file, cannot jump. */
const JUMP_LIMIT_MS = 6000;
/** How long a playlist has to arrive: a provider without HLS may answer with the channel itself, which never ends. */
const PLAYLIST_LIMIT_MS = 6000;
/** Between closing one connection to the provider and opening the next: it allows one. */
const REOPEN_PAUSE_MS = 1500;
/** The same before a film's file is asked for again. */
const FILM_REOPEN_PAUSE_MS = 4000;
/** Between closing one stream and opening the next, whatever they are: the provider counts the first a little longer. */
const LET_GO_MS = 2000;
/** A live channel standing still this long is opened again. */
const STALL_MS = 15_000;
/** How often a live channel that played is opened again, in RECONNECT_WINDOW_MS, before giving up. */
const MOST_RECONNECTS = 3;
const RECONNECT_WINDOW_MS = 10 * 60_000;
const PANEL_MS = 4000;
const DIGITS_MS = 1500;
/** After the last press of skipping: presses made one by one belong together. */
const SEEK_AFTER_MS = 900;
/** How long the place skipped to is shown without the picture getting there. */
const ARRIVAL_LIMIT_MS = 20_000;
const PROGRESS_MS = 60_000;
/** The next episode is offered in the last of this one, or from its credits on. */
const CARD_BEFORE_END_SECONDS = 30;
const WAY_KEY = 'tvinto_vidaa_way';

/** The address of a live channel with the other ending, for a provider that serves both. */
const withEnding = (url: string, ending: 'ts' | 'm3u8'): string => url.replace(/\.(ts|m3u8)(?=$|[?#])/i, `.${ending}`);

export const waysToPlay = (url: string, live: boolean, worked: string | null = null): { way: Way; url: string }[] => {
  const xtreamLive = live && /\/live\/[^/]+\/[^/]+\/[^/]+\.(ts|m3u8)$/i.test(url);
  const isHls = /\.m3u8(?=$|[?#])/i.test(url);
  const isTs = /\.ts(?=$|[?#])/i.test(url);
  const ways: { way: Way; url: string }[] = xtreamLive
    ? [
        { way: 'native', url: withEnding(url, 'ts') },
        { way: 'native-hls', url: withEnding(url, 'm3u8') },
        { way: 'hls', url: withEnding(url, 'm3u8') },
        { way: 'mpegts', url: withEnding(url, 'ts') }
      ]
    : isHls
      ? [{ way: 'native-hls', url }, { way: 'hls', url }]
      : isTs || live
        ? [{ way: 'native', url }, { way: 'mpegts', url }]
        : // Twice: a provider still counting the last connection refuses the first,
          // and the set reports that as a file it does not support.
          [{ way: 'native', url }, { way: 'native', url }];
  return [...ways.filter(one => one.way === worked), ...ways.filter(one => one.way !== worked)];
};

const MEDIA_ERRORS: Record<number, string> = {
  1: 'MEDIA_ERR_ABORTED',
  2: 'MEDIA_ERR_NETWORK',
  3: 'MEDIA_ERR_DECODE',
  4: 'MEDIA_ERR_SRC_NOT_SUPPORTED'
};

const STYLE = `
.vidaa-player{position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;font-size:2.2vw;line-height:1.35}
.vidaa-player video{position:absolute;top:0;left:0;width:100%;height:100%;background:#000}
.vidaa-player [hidden]{display:none!important}
.vidaa-panel{position:absolute;left:0;right:0;bottom:0;padding:5vw 5vw 3vw;background:linear-gradient(transparent,rgba(0,0,0,.88) 45%)}
.vidaa-panel h2{margin:0;font-size:2.8vw;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vidaa-panel p{margin:.4vw 0 0;opacity:.85;white-space:pre-line;overflow:hidden;text-overflow:ellipsis}
.vidaa-meter{height:.5vw;margin-top:1vw;border-radius:1vw;background:rgba(255,255,255,.25);overflow:hidden}
.vidaa-meter i{display:block;height:100%;background:#fff}
.vidaa-note{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);max-width:70vw;padding:1.6vw 2.6vw;border-radius:.8vw;background:rgba(0,0,0,.75);text-align:center;white-space:pre-line}
.vidaa-digits{position:absolute;top:3vw;right:4vw;padding:.6vw 1.6vw;border-radius:.6vw;background:rgba(0,0,0,.75);font-size:4vw}
`;

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  made.className = className;
  parent.appendChild(made);
  return made;
};

interface Current {
  itemId: string | null;
  number: string;
  name: string;
  banner: ChannelBanner | null;
}

/** When this television last let go of a stream that had played. */
let letGoAt = -LET_GO_MS;

/** One opening of the player, from Play to the viewer coming back. */
class Session {
  readonly result: Promise<NativePlayResult>;
  private finish!: (result: NativePlayResult) => void;

  private readonly root = document.createElement('div');
  private video!: HTMLVideoElement;
  private readonly panel: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly line: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly note: HTMLElement;
  private readonly digits: HTMLElement;
  /** Subtitles, sound and picture, and a film's speed. */
  private menu: VidaaFilmMenu | null = null;
  /** Chosen in an episode before this one. */
  private chosenBefore: FilmTracksChosen = null;

  private readonly guide: VidaaMiniGuide;
  private readonly card: NextCard;
  private ahead: EpisodesAhead | null = null;
  /** Offered for this episode already, and answered. */
  private cardDone = false;
  private creditsStartMs: number;

  private hls: Hls | null = null;
  private mpegts: Mpegts.Player | null = null;

  private closed = false;
  /** Counts openings, so that a late answer from one left behind is ignored. */
  private opening = 0;
  private started = false;
  /** Whether anything showed a picture since the player opened. */
  private played = false;
  private startAt: number;
  private url: string;
  private current: Current;
  private switched = false;
  private gaveUp = false;
  private lastFailure: string | null = null;
  private added: AddedSubtitle[] = [];
  private reconnects: number[] = [];
  private lastTime = 0;
  private lastMovedAt = 0;
  private lastProgressAt = Date.now();
  private directory: ChannelDirectory | null = null;
  private typed = '';
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly ticking: ReturnType<typeof setInterval>;

  constructor(
    private readonly request: VidaaPlayRequest,
    private readonly handlers: () => SwitchHandlers | null
  ) {
    this.result = new Promise(resolve => (this.finish = resolve));
    this.url = request.url;
    this.startAt = Math.max(0, request.startAtSeconds);
    this.current = { itemId: request.itemId ?? null, number: request.number ?? '', name: request.title, banner: request.banner ?? null };

    this.root.className = 'vidaa-player';
    element('style', '', this.root).textContent = STYLE;
    this.newVideo();
    this.panel = element('div', 'vidaa-panel', this.root);
    this.heading = element('h2', '', this.panel);
    this.line = element('p', '', this.panel);
    this.meter = element('i', '', element('div', 'vidaa-meter', this.panel));
    this.note = element('div', 'vidaa-note', this.root);
    this.digits = element('div', 'vidaa-digits', this.root);
    this.digits.hidden = true;
    this.creditsStartMs = request.creditsStartMs ?? 0;
    this.card = new NextCard(this.root);
    this.guide = new VidaaMiniGuide(this.root);
    document.body.appendChild(this.root);

    // On the window and captured: ahead of the page's own arrow keys and Back.
    window.addEventListener('keydown', this.onKey, true);
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('pagehide', this.onHidden);
    this.ticking = setInterval(() => this.tick(), 1000);
    this.showPanel(true);
    void this.begin();
  }

  private async begin(): Promise<void> {
    const { live, tracks, look } = this.request;
    this.lookAhead();
    this.added = (await this.request.subtitles) ?? [];
    if (this.closed) {
      return;
    }
    this.menu = tracks && look ? new VidaaFilmMenu(this.root, this.added, tracks, look, { live }) : null;
    void this.open(Math.max(0, letGoAt + LET_GO_MS - performance.now()));
  }

  // --- The next episode --------------------------------------------------

  /** What follows the episode on screen, for the end of it: nothing waits for the answer. */
  private lookAhead(): void {
    const { itemId } = this.current;
    this.ahead = null;
    if (!this.request.episodes || !itemId) {
      return;
    }
    this.request.episodes.ahead(itemId).then(
      ahead => {
        if (this.current.itemId === itemId) {
          this.ahead = ahead;
        }
      },
      () => undefined
    );
  }

  private offerNext(): void {
    const duration = this.duration();
    const at = this.video.currentTime;
    const inCredits = this.creditsStartMs > 0 && at * 1000 >= this.creditsStartMs && this.creditsStartMs < duration * 1000;
    if (!this.ahead || this.cardDone || this.card.open || this.seekTo !== null || !duration || !(inCredits || duration - at <= CARD_BEFORE_END_SECONDS)) {
      return;
    }
    if (this.card.offer(this.ahead)) {
      this.menu?.hide();
      this.panel.hidden = true;
    }
  }

  /** The card's first button, or its second. */
  private answerCard(yes: boolean): void {
    const coming = this.ahead?.ahead[0] ?? this.ahead?.nextSeason;
    this.card.close();
    this.cardDone = true;
    if (yes) {
      if (coming) {
        void this.goOn(coming);
      } else {
        this.close(null);
      }
    }
  }

  /** Goes on to a later episode in the open player, with the sound and subtitles as they were. */
  private async goOn(coming: AheadEpisode): Promise<void> {
    const { episodes, look, tracks } = this.request;
    if (!episodes || !this.current.itemId) {
      return;
    }
    episodes.left(this.current.itemId, this.video.currentTime, this.duration(), coming);
    const before = this.menu;
    this.chosenBefore = before?.chosen ?? this.chosenBefore;
    before?.close();
    this.menu = null;
    this.release();
    const opening = this.opening;
    this.started = false;
    this.played = false;
    this.cardDone = false;
    this.seekTo = null;
    this.arriving = null;
    clearTimeout(this.timers.get('seek'));
    this.startAt = 0;
    this.url = coming.url;
    this.creditsStartMs = coming.skips?.find(one => one.kind === 'credits')?.startMs ?? 0;
    this.current = { itemId: coming.itemId, number: '', name: [coming.showName, coming.title].filter(Boolean).join(' · '), banner: null };
    this.lastProgressAt = Date.now();
    this.say(t('player.loading'));
    this.showPanel(true);
    this.lookAhead();
    const letGo = this.pause(LET_GO_MS);
    this.added = await episodes.subtitles(coming.itemId).catch(() => []);
    await letGo;
    if (this.closed || opening !== this.opening) {
      return;
    }
    if (tracks && look) {
      this.menu = new VidaaFilmMenu(this.root, this.added, { ...tracks, ...this.chosenBefore }, look, { before: before?.place });
    }
    void this.open(0);
  }

  // --- Opening a stream --------------------------------------------------

  /** A fresh element each time: one that failed or was fed by MSE does not always take another source. */
  private newVideo(): void {
    this.video?.remove();
    const video = document.createElement('video');
    video.autoplay = true;
    this.root.insertBefore(video, this.root.firstChild);
    this.video = video;
    for (const one of this.added) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.srclang = one.language;
      track.label = one.label;
      track.src = URL.createObjectURL(new Blob([one.text], { type: 'text/vtt' }));
      video.appendChild(track);
      // Read, and drawn by the menu.
      track.track.mode = 'hidden';
    }
  }

  /** Lets go of the provider's connection. */
  private release(): void {
    this.opening++;
    if (this.started) {
      letGoAt = performance.now();
    }
    this.hls?.destroy();
    this.hls = null;
    this.mpegts?.destroy();
    this.mpegts = null;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  private wayKept(): string {
    return `${WAY_KEY}:${this.request.live ? 'live' : 'film'}`;
  }

  private async open(waitMs: number): Promise<void> {
    this.release();
    const opening = this.opening;
    const gone = () => this.closed || opening !== this.opening;
    this.started = false;
    this.gaveUp = false;
    await this.pause(waitMs);

    let worked: string | null = null;
    try {
      worked = localStorage.getItem(this.wayKept());
    } catch {
      // Tried in the usual order.
    }

    let failure = 'NO_WAY_TO_PLAY';
    const ways = waysToPlay(this.url, this.request.live, worked);
    for (const [at, one] of ways.entries()) {
      if (gone()) {
        return;
      }
      if (at > 0) {
        if (!this.request.live) {
          this.say(t('nativePlayer.film.reconnecting'));
        }
        await this.pause(this.request.live ? REOPEN_PAUSE_MS : FILM_REOPEN_PAUSE_MS);
        if (gone()) {
          return;
        }
      }
      this.newVideo();
      const failed = await this.tryWay(one.way, one.url, gone);
      if (gone()) {
        return;
      }
      if (failed === null) {
        try {
          localStorage.setItem(this.wayKept(), one.way);
        } catch {
          // Found again next time.
        }
        console.info(`[vidaa] playing through ${one.way}`);
        this.onStarted();
        return;
      }
      console.info(`[vidaa] ${one.way} did not play: ${failed}`);
      failure = failed;
      this.letGo();
      // The provider's own no: asking again gets the same answer, or an address blocked.
      // Not 403 or 404, which a provider without HLS says to the .m3u8 alone.
      if (/HTTP (401|429|458|509)\b/.test(failed)) {
        break;
      }
    }
    if (!gone()) {
      this.failed(failure);
    }
  }

  /** Closes what the last way opened, without ending the run of ways. */
  private letGo(): void {
    this.hls?.destroy();
    this.hls = null;
    this.mpegts?.destroy();
    this.mpegts = null;
    this.video.removeAttribute('src');
    this.video.load();
  }

  /** Null once there is a picture, or why there is none. */
  private async tryWay(way: Way, url: string, gone: () => boolean): Promise<string | null> {
    const video = this.video;
    const HlsPlayer = way === 'hls' ? (await import('hls.js')).default : null;
    const MpegtsPlayer = way === 'mpegts' ? (await import('mpegts.js')).default : null;
    if (gone()) {
      return 'left';
    }
    if ((HlsPlayer && !HlsPlayer.isSupported()) || (MpegtsPlayer && !MpegtsPlayer.isSupported())) {
      return 'MSE_NOT_SUPPORTED';
    }

    return new Promise<string | null>(resolve => {
      let settled = false;
      const settle = (answer: string | null) => {
        if (!settled) {
          settled = true;
          clearTimeout(limit);
          clearInterval(watch);
          resolve(answer);
        }
      };
      const limit = setTimeout(() => settle('START_TIMEOUT'), this.request.live ? START_LIMIT_MS : FILM_START_LIMIT_MS);
      let seekWanted = this.startAt > 0;
      let runningSince = 0;
      const watch = setInterval(() => {
        if (gone()) {
          settle('left');
        } else if (video.readyState >= 2 && !video.paused && video.currentTime > (seekWanted ? this.startAt : 0)) {
          settle(null);
        } else if (seekWanted && video.readyState >= 2 && !video.paused && !video.seeking && video.currentTime > 0) {
          runningSince ||= Date.now();
          if (Date.now() - runningSince > JUMP_LIMIT_MS) {
            // From the beginning rather than not at all.
            seekWanted = false;
          }
        }
      }, 200);

      video.addEventListener('loadedmetadata', () => {
        const longEnough = !Number.isFinite(video.duration) || this.startAt < video.duration - 5;
        if (seekWanted && longEnough) {
          video.currentTime = this.startAt;
        } else {
          seekWanted = false;
        }
        video.play().catch(() => undefined);
      });
      video.addEventListener('error', () => {
        const code = video.error?.code ?? 0;
        settle(MEDIA_ERRORS[code] ?? 'MEDIA_ERR_UNKNOWN');
        // Also after it had started: a stream that dies mid-way.
        this.brokeOff(video, MEDIA_ERRORS[code] ?? 'MEDIA_ERR_UNKNOWN');
      });
      video.addEventListener('ended', () => this.onEnded(video));

      if (HlsPlayer) {
        const hls = new HlsPlayer({ backBufferLength: 30, maxBufferLength: 30, maxBufferSize: 40_000_000 });
        this.hls = hls;
        let mediaErrors = 0;
        const playlistLimit = setTimeout(() => settle('PLAYLIST_TIMEOUT'), PLAYLIST_LIMIT_MS);
        hls.on(HlsPlayer.Events.MANIFEST_PARSED, () => clearTimeout(playlistLimit));
        hls.on(HlsPlayer.Events.DESTROYING, () => clearTimeout(playlistLimit));
        hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
          if (!data.fatal) {
            return;
          }
          if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR && settled && mediaErrors++ < 2) {
            hls.recoverMediaError();
            return;
          }
          const http = data.response?.code ? ` (HTTP ${data.response.code})` : '';
          const code = `${data.type === HlsPlayer.ErrorTypes.NETWORK_ERROR ? 'NETWORK' : 'MEDIA'}_${data.details}${http}`;
          settle(code);
          this.brokeOff(video, code);
        });
        hls.loadSource(url);
        hls.attachMedia(video);
      } else if (MpegtsPlayer) {
        const player = MpegtsPlayer.createPlayer(
          { type: 'mpegts', isLive: this.request.live, url },
          { enableStashBuffer: true, autoCleanupSourceBuffer: true, lazyLoad: false }
        );
        this.mpegts = player;
        player.on(MpegtsPlayer.Events.ERROR, (type: string, detail: string, info?: { code?: number }) => {
          const http = info?.code && info.code >= 400 ? ` (HTTP ${info.code})` : '';
          const code = `${/network/i.test(type) ? 'NETWORK' : 'MEDIA'}_${detail}${http}`;
          settle(code);
          this.brokeOff(video, code);
        });
        // A live stream the provider closed.
        player.on(MpegtsPlayer.Events.LOADING_COMPLETE, () => this.request.live && this.brokeOff(video, 'NETWORK_ENDED'));
        player.attachMediaElement(video);
        player.load();
      } else {
        video.src = url;
        video.load();
      }
      video.play().catch(() => undefined);
    });
  }

  private onStarted(): void {
    this.started = true;
    this.played = true;
    this.note.hidden = true;
    this.lastTime = this.video.currentTime;
    this.lastMovedAt = Date.now();
    this.menu?.started(this.video);
    this.showPanel();
    if (this.request.switching) {
      this.handlers()?.started();
    }
  }

  private failed(code: string): void {
    this.lastFailure = code;
    // After a switch the page decides: once more, or say so and wait for Back.
    if (this.request.switching && this.switched) {
      this.handlers()?.failed({ errorCode: code });
      return;
    }
    this.close(code);
  }

  /** A stream that had been playing stopped by itself. */
  private brokeOff(video: HTMLVideoElement, code: string): void {
    if (video !== this.video || !this.started || this.closed) {
      return;
    }
    if (!this.request.live) {
      this.close(code);
      return;
    }
    const now = Date.now();
    this.reconnects = this.reconnects.filter(at => now - at < RECONNECT_WINDOW_MS);
    if (this.reconnects.length >= MOST_RECONNECTS) {
      this.close(code);
      return;
    }
    this.reconnects.push(now);
    this.say(t('nativePlayer.live.reconnecting'));
    void this.open(REOPEN_PAUSE_MS * (this.reconnects.length + 1));
  }

  private onEnded(video: HTMLVideoElement): void {
    if (this.request.live) {
      this.brokeOff(video, 'NETWORK_ENDED');
    } else if (video === this.video && this.started) {
      const coming = this.ahead?.ahead[0];
      if (coming && !this.cardDone) {
        this.answerCard(true);
      } else {
        this.close(null);
      }
    }
  }

  // --- Once a second -----------------------------------------------------

  private tick(): void {
    if (this.closed || !this.started) {
      return;
    }
    const now = Date.now();
    const at = this.video.currentTime;
    if (at !== this.lastTime || this.video.paused) {
      this.lastTime = at;
      this.lastMovedAt = now;
    } else if (this.request.live && now - this.lastMovedAt > STALL_MS) {
      this.brokeOff(this.video, 'NETWORK_STALLED');
      return;
    }
    if (!this.panel.hidden) {
      this.drawPanel();
    }
    if (!this.request.live && now - this.lastProgressAt >= PROGRESS_MS) {
      this.lastProgressAt = now;
      this.request.onProgress?.(this.current.itemId, at, this.duration());
    }
    this.offerNext();
    if (this.card.open && !this.video.paused && this.card.count()) {
      this.answerCard(true);
    }
  }

  private duration(): number {
    return Number.isFinite(this.video.duration) && this.video.duration > 0 ? this.video.duration : 0;
  }

  // --- What is drawn -----------------------------------------------------

  private say(text: string): void {
    this.note.textContent = text;
    this.note.hidden = false;
  }

  private showPanel(stay = false): void {
    this.panel.hidden = false;
    this.drawPanel();
    if (!stay) {
      this.later('panel', PANEL_MS, () => (this.panel.hidden = this.started && !this.video.paused));
    }
    if (!this.started && this.note.textContent === '') {
      this.say(t('player.loading'));
    }
  }

  private drawPanel(): void {
    const bar = this.meter.parentElement as HTMLElement;
    this.heading.textContent = [this.current.number, this.current.name].filter(Boolean).join('  ');
    if (!this.request.live) {
      const duration = this.duration();
      const at = this.shownAt();
      this.line.textContent = [formatTimecode(at || this.startAt), duration ? formatTimecode(duration) : ''].filter(Boolean).join(' / ') + (this.started && this.video.paused ? `   ${t('nativePlayer.film.paused')}` : '');
      this.meter.style.width = `${duration ? (100 * at) / duration : 0}%`;
      bar.hidden = !duration;
      return;
    }
    const now = Date.now();
    const banner = this.current.banner;
    const on = banner?.now && banner.now.stopMs > now ? banner.now : null;
    this.line.textContent = [
      on ? [on.title, `${clockTime(on.startMs)}-${clockTime(on.stopMs)}`, minutesLeft(on.stopMs, now)].filter(Boolean).join('   ') : '',
      banner?.next ? t('osd.next', { time: clockTime(banner.next.startMs), title: banner.next.title }) : '',
      banner && !banner.hasGuide ? t('osd.noGuide') : '',
      this.started
        ? [this.directory?.channels.length ? `\u25b6 ${t('nativePlayer.banner.guide')}` : '', this.menu ? `OK ${t('nativePlayer.film.audioSubtitles')}` : ''].filter(Boolean).join('      ')
        : ''
    ]
      .filter(Boolean)
      .join('\n');
    bar.hidden = !on;
    this.meter.style.width = on ? `${percentThrough(on.startMs, on.stopMs, now)}%` : '0';
  }

  // --- The remote --------------------------------------------------------

  private readonly onKey = (event: KeyboardEvent): void => {
    const digit = remoteDigit(event);
    const key = remoteKey(event);
    if (!key && !digit) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (digit) {
      this.typeDigit(digit);
    } else if (key) {
      this.press(key, event.repeat);
    }
  };

  private press(key: RemoteKey, repeat: boolean): void {
    if (key === 'back' || key === 'stop') {
      if (repeat) {
        return;
      }
      if (this.typed) {
        this.clearDigits();
      } else if (key === 'back' && this.guide.open) {
        this.guide.close();
      } else if (key === 'back' && this.card.open) {
        this.answerCard(false);
      } else if (key === 'back' && this.menu?.open) {
        this.menu.hide();
      } else if (key === 'back' && this.request.switching && this.switched && !this.started) {
        this.ask('cancel');
      } else {
        this.close(null);
      }
      return;
    }
    if (this.request.live) {
      if (this.guide.open && (key === 'up' || key === 'down' || key === 'ok' || key === 'left' || key === 'right')) {
        if (key === 'up' || key === 'down') {
          this.guide.move(key === 'up' ? -1 : 1);
        } else if (key === 'ok' && !repeat) {
          this.jumpTo(this.guide.choose());
        } else if (key === 'left') {
          this.guide.close();
        }
        return;
      }
      if (this.menu?.open && (key === 'up' || key === 'down' || key === 'left' || key === 'right' || key === 'ok')) {
        this.menu.press(key);
        return;
      }
      this.guide.close();
      this.menu?.hide();
      switch (key) {
        case 'channelUp':
        case 'up':
          return this.ask('next');
        case 'channelDown':
        case 'down':
          return this.ask('previous');
        case 'left':
          return repeat ? undefined : this.ask('last');
        case 'right':
          if (this.request.switching && this.guide.show(this.current.itemId)) {
            this.panel.hidden = this.started;
          }
          return;
        case 'subtitles':
          return this.showMenu();
        default:
          if (this.typed) {
            this.jump();
          } else if (key === 'ok' && !repeat && !this.panel.hidden && this.started && this.menu) {
            // A second OK, as on Android, where it brings the banner's actions.
            this.showMenu();
          } else if (this.panel.hidden) {
            this.showPanel();
          } else if (this.started) {
            this.panel.hidden = true;
          }
      }
      return;
    }
    if (!this.started) {
      return;
    }
    if (this.card.open && (key === 'up' || key === 'down' || key === 'left' || key === 'right' || key === 'ok')) {
      if (key === 'left' || key === 'right') {
        this.card.focus(key === 'left');
      } else if (key === 'ok' && !repeat) {
        this.answerCard(this.card.onFirst);
      }
      return;
    }
    if (this.menu?.open && (key === 'up' || key === 'down' || key === 'left' || key === 'right' || key === 'ok')) {
      this.menu.press(key);
      return;
    }
    switch (key) {
      case 'up':
      case 'down':
      case 'info':
      case 'subtitles':
        return this.showMenu();
      case 'ok':
      case 'playPause':
        if (!repeat) {
          this.setPaused(!this.video.paused);
        }
        return;
      case 'play':
        return this.setPaused(false);
      case 'pause':
        return this.setPaused(true);
      case 'left':
      case 'rewind':
        return this.seekBy(-this.skipStep(repeat));
      case 'right':
      case 'forward':
        return this.seekBy(this.skipStep(repeat));
      default:
        this.showPanel();
    }
  }

  private showMenu(): void {
    if (this.started && this.menu) {
      this.menu.show();
      if (this.request.live) {
        this.panel.hidden = true;
      }
    }
  }

  private setPaused(paused: boolean): void {
    if (paused) {
      this.video.pause();
    } else {
      this.video.play().catch(() => undefined);
    }
    this.showPanel();
  }

  /** A key held down goes further the longer it is held. */
  private skipStep(held: boolean): number {
    this.heldFor = held ? this.heldFor + 1 : 0;
    return !held ? 10 : this.heldFor < 15 ? 30 : 60;
  }
  private heldFor = 0;

  /** Presses gathered into one seek: each is a new request to the provider. */
  private seekBy(seconds: number): void {
    const duration = this.duration();
    const from = this.shownAt();
    this.seekTo = Math.max(0, duration ? Math.min(duration - 5, from + seconds) : from + seconds);
    this.showPanel();
    this.later('seek', SEEK_AFTER_MS, () => {
      if (this.seekTo !== null) {
        this.video.currentTime = this.seekTo;
        this.arriving = { at: this.seekTo, since: Date.now() };
        this.seekTo = null;
      }
    });
  }

  /**
   * Where the film is, for the viewer: the place being skipped to, until the
   * picture is there. The set goes on saying the old one for some seconds.
   */
  private shownAt(): number {
    const now = this.video.currentTime;
    if (this.seekTo !== null) {
      return this.seekTo;
    }
    if (this.arriving) {
      const { at, since } = this.arriving;
      const waited = Date.now() - since;
      if (waited < ARRIVAL_LIMIT_MS && (this.video.seeking || now < at - 5 || now > at + waited / 1000 + 5)) {
        return at;
      }
      this.arriving = null;
    }
    return now;
  }
  private arriving: { at: number; since: number } | null = null;
  private seekTo: number | null = null;

  private ask(step: 'next' | 'previous' | 'last' | 'cancel'): void {
    const { itemId } = this.current;
    if (this.request.switching && itemId) {
      this.handlers()?.requested({ step, itemId, started: this.started });
    }
  }

  private typeDigit(digit: string): void {
    if (!this.request.switching || !this.directory) {
      return;
    }
    this.typed = (this.typed + digit).slice(-5);
    this.digits.textContent = this.typed;
    this.digits.hidden = false;
    this.later('digits', DIGITS_MS, () => this.jump());
  }

  private clearDigits(): void {
    this.typed = '';
    this.digits.hidden = true;
  }

  private jump(): void {
    const wanted = Number(this.typed);
    this.clearDigits();
    const to = this.directory?.channels.find(channel => channel.number !== '' && Number(channel.number) === wanted);
    this.jumpTo(to?.itemId ?? null);
  }

  private jumpTo(to: string | null): void {
    if (to && this.current.itemId) {
      this.handlers()?.requested({ step: 'jump', to, itemId: this.current.itemId, started: this.started });
    }
  }

  // --- What the page asks of an open player ------------------------------

  switchTo(request: SwitchStreamRequest): void {
    this.switched = true;
    this.menu?.hide();
    this.reconnects = [];
    this.url = request.url;
    this.startAt = 0;
    this.current = { itemId: request.itemId, number: request.channelNumber, name: request.channelName, banner: request.banner };
    this.showPanel(true);
    this.say(osdSwitching({ number: request.channelNumber, name: request.channelName }, request.attempt === 1 ? '' : request.back, request.attempt));
    void this.open(request.waitMs);
  }

  setBanner(itemId: string, banner: ChannelBanner): void {
    if (this.current.itemId === itemId) {
      this.current.banner = banner;
      this.drawPanel();
    }
  }

  setChannels(directory: ChannelDirectory): void {
    this.directory = directory;
    this.guide.setDirectory(directory);
  }

  giveUp(backTo: string): void {
    this.gaveUp = true;
    this.say(osdGaveUp({ number: this.current.number, name: this.current.name }, backTo));
  }

  /** Home pressed, or the television switched off: the connection is let go. */
  private readonly onHidden = (event: Event): void => {
    if (event.type === 'pagehide' || document.hidden) {
      this.close(null, Date.now());
    }
  };

  /** Closed by the page: what failed, unless the viewer has been told already. */
  closeAfterFailure(): void {
    this.close(this.gaveUp ? null : this.lastFailure);
  }

  close(errorCode: string | null, closedOutOfSightAt: number | null = null): void {
    if (this.closed) {
      return;
    }
    const positionSeconds = this.request.live ? 0 : this.started ? this.shownAt() : this.startAt;
    const durationSeconds = this.request.live ? 0 : this.duration();
    this.closed = true;
    const chosen = this.menu?.chosen ?? this.chosenBefore;
    this.menu?.close();
    this.guide.close();
    this.release();
    clearInterval(this.ticking);
    this.timers.forEach(timer => clearTimeout(timer));
    window.removeEventListener('keydown', this.onKey, true);
    playerClosed();
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('pagehide', this.onHidden);
    this.root.querySelectorAll('track').forEach(track => URL.revokeObjectURL(track.src));
    this.root.remove();
    this.finish({
      positionSeconds,
      durationSeconds,
      played: this.played && !this.gaveUp,
      errorCode,
      itemId: this.current.itemId,
      closedOutOfSightAt,
      ...chosen
    });
  }

  private later(name: string, ms: number, work: () => void): void {
    clearTimeout(this.timers.get(name));
    this.timers.set(name, setTimeout(work, ms));
  }

  private pause(ms: number): Promise<void> {
    return ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
  }
}

let open: Session | null = null;
let handlers: SwitchHandlers | null = null;

export const playOnVidaa = async (request: VidaaPlayRequest): Promise<NativePlayResult> => {
  open?.close(null);
  const session = new Session(request, () => handlers);
  open = session;
  try {
    return await session.result;
  } finally {
    if (open === session) {
      open = null;
    }
  }
};

export const vidaaBridge: SwitchBridge = {
  async listen(listeners) {
    handlers = listeners;
    return () => {
      handlers = null;
    };
  },
  switchStream: async request => open?.switchTo(request),
  updateBanner: async ({ itemId, banner }) => open?.setBanner(itemId, banner),
  giveUp: async ({ backTo }) => open?.giveUp(backTo),
  closePlayer: async () => open?.closeAfterFailure(),
  setChannels: async directory => open?.setChannels(directory)
};
