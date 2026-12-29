import { SUBTITLE_SCALES, SubtitleBackground, SubtitleEdge, matchTrack } from '@shared/player';
import { t } from '../../utils/i18n';
import { AddedSubtitle } from './nativePlayer';
import { linesAt } from './vidaaCues';

/**
 * The menu over a film or a channel on a VIDAA television: subtitles, sound,
 * picture and a film's speed, changed while it plays.
 *
 * Subtitles added to the account are drawn here: that way its size, colour and
 * background apply, and they can be moved in time. Those inside the file the
 * page can only switch on: the television names them, without a kind and often
 * without a language, keeps their text to itself and draws them its own way.
 */

export interface FilmTracksWanted {
  subtitlesEnabled: boolean;
  subtitleLanguage: string;
  subtitleTitle: string;
  audioLanguage: string;
  audioTitle: string;
}

export interface SubtitleLook {
  subtitleScale: number;
  subtitleColour: string;
  subtitleBackground: SubtitleBackground;
  subtitleEdge: SubtitleEdge;
  /** A language code in the app's words. */
  languageName: (code: string) => string;
}

/** What the viewer chose, for next time; null when nothing was changed. */
export type FilmTracksChosen = FilmTracksWanted | null;

/** Which of the tracks was on, for the next episode of the show: the television leaves most of them without a name. */
export interface TrackPlace {
  /** The languages of all of them, to know the same set of tracks by. */
  among: string;
  at: number;
}

interface AudioTrackLike {
  enabled: boolean;
  language: string;
  label: string;
}

interface Row {
  label: string;
  value: () => string;
  change: (step: 1 | -1) => void;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const PICTURES = [
  { fit: 'contain', word: 'original' },
  { fit: 'cover', word: 'fill' },
  { fit: 'fill', word: 'stretch' }
] as const;
const TIMING_STEP = 0.5;

const STYLE = `
.vidaa-subtitle{position:absolute;left:8vw;right:8vw;bottom:5vw;text-align:center;line-height:1.3;white-space:pre-line;pointer-events:none}
.vidaa-subtitle span{padding:.1em .4em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.vidaa-menu{position:absolute;top:4vw;right:4vw;width:42vw;padding:1.4vw;border-radius:1vw;background:rgba(8,20,37,.94);font-size:1.9vw}
.vidaa-menu div{display:flex;justify-content:space-between;gap:2vw;padding:.9vw 1.2vw;border-radius:.6vw}
.vidaa-menu div.on{background:#e6eefc;color:#081425}
.vidaa-menu span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vidaa-menu p{margin:.6vw 1.2vw 0;font-size:1.6vw;color:#ffd479}
.vidaa-menu div.on span:last-child::before{content:'\\2039\\00a0\\00a0'}
.vidaa-menu div.on span:last-child::after{content:'\\00a0\\00a0\\203a'}
`;

const EDGES: Record<SubtitleEdge, string> = {
  none: 'none',
  outline: '0 0 .12em #000, .05em .05em 0 #000, -.05em -.05em 0 #000, .05em -.05em 0 #000, -.05em .05em 0 #000',
  shadow: '.08em .08em .12em #000'
};
const GROUNDS: Record<SubtitleBackground, string> = { none: 'transparent', translucent: 'rgba(0,0,0,.55)', solid: '#000' };

/** The next of a list, round the end. */
const stepped = (length: number, at: number, step: 1 | -1): number => (at + step + length) % length;

export class VidaaFilmMenu {
  private readonly box = document.createElement('div');
  private readonly subtitle = document.createElement('div');
  private readonly drawing: ReturnType<typeof setInterval>;
  private video: HTMLVideoElement | null = null;
  private row = 0;

  private chosenSubtitle: TextTrack | null = null;
  private offset = 0;
  private scale: number;
  private speed = 1;
  private picture = 0;
  private changed = false;

  constructor(
    root: HTMLElement,
    private readonly added: AddedSubtitle[],
    private readonly wanted: FilmTracksWanted,
    private readonly look: SubtitleLook,
    private readonly more: { before?: TrackPlace | null; live?: boolean } = {}
  ) {
    this.scale = look.subtitleScale;
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.subtitle.className = 'vidaa-subtitle';
    this.box.className = 'vidaa-menu';
    this.box.hidden = true;
    root.append(style, this.subtitle, this.box);
    this.drawing = setInterval(() => this.drawSubtitle(), 150);
  }

  /** The film has a picture: its tracks are known, and what was wanted is chosen. */
  started(video: HTMLVideoElement): void {
    this.video = video;
    this.changed = false;
    const subtitles = this.subtitles();
    const named = (track: { language: string; label: string }) => ({ language: track.language, title: track.label, track });
    this.chosenSubtitle = this.wanted.subtitlesEnabled
      ? ((this.more.before?.among === this.amongFile() ? this.fileTracks()[this.more.before.at] : undefined) ??
        (matchTrack(subtitles.map(named), { language: this.wanted.subtitleLanguage, title: this.wanted.subtitleTitle })?.track as TextTrack | undefined) ??
        // Added by hand for this very film: wanted, whatever language it says.
        subtitles.find(track => !this.inFile(track)) ??
        // The set says "und" for languages it has no name for, Croatian among them.
        // Not on a channel, where they are as likely for the hard of hearing.
        (this.more.live ? undefined : subtitles.find(track => !track.language || track.language === 'und')) ??
        null)
      : null;
    this.showChosen();
    video.style.objectFit = PICTURES[this.picture].fit;
    const audio = matchTrack(this.audio().map(named), { language: this.wanted.audioLanguage, title: this.wanted.audioTitle });
    if (audio) {
      this.hear(audio.track as AudioTrackLike);
    }
  }

  get open(): boolean {
    return !this.box.hidden;
  }

  show(): void {
    this.row = 0;
    this.box.hidden = false;
    this.draw();
  }

  hide(): void {
    this.box.hidden = true;
  }

  press(key: 'up' | 'down' | 'left' | 'right' | 'ok'): void {
    const rows = this.rows();
    if (key === 'up' || key === 'down') {
      this.row = stepped(rows.length, this.row, key === 'down' ? 1 : -1);
    } else {
      rows[this.row]?.change(key === 'left' ? -1 : 1);
    }
    this.draw();
  }

  /** The tracks in use, once the viewer has changed one of them. */
  get chosen(): FilmTracksChosen {
    if (!this.changed) {
      return null;
    }
    const heard = this.audio().find(track => track.enabled);
    return {
      subtitlesEnabled: this.chosenSubtitle !== null,
      subtitleLanguage: this.chosenSubtitle?.language.replace(/^und$/, '') || this.wanted.subtitleLanguage,
      subtitleTitle: this.chosenSubtitle?.label ?? '',
      audioLanguage: heard?.language || this.wanted.audioLanguage,
      audioTitle: heard?.label ?? this.wanted.audioTitle
    };
  }

  /** Where the subtitles in use stand among those of the file, or null when they are not from it. */
  get place(): TrackPlace | null {
    const at = this.chosenSubtitle ? this.fileTracks().indexOf(this.chosenSubtitle) : -1;
    return at < 0 ? null : { among: this.amongFile(), at };
  }

  /** Ends it, and takes it off the screen: the next episode has one of its own. */
  close(): void {
    clearInterval(this.drawing);
    this.subtitle.remove();
    this.box.remove();
  }

  private fileTracks(): TextTrack[] {
    return this.subtitles().filter(track => this.inFile(track));
  }

  private amongFile(): string {
    return this.fileTracks()
      .map(track => track.language)
      .join(',');
  }

  private subtitles(): TextTrack[] {
    // The television leaves the kind of a track inside the file empty.
    return Array.from(this.video?.textTracks ?? []).filter(track => !['metadata', 'chapters', 'descriptions'].includes(track.kind));
  }

  /** Inside the film's file, not one the player put beside it. */
  private inFile(track: TextTrack): boolean {
    return !Array.from(this.video?.querySelectorAll('track') ?? []).some(one => one.track === track);
  }

  private showChosen(): void {
    for (const track of this.subtitles()) {
      const wanted = track === this.chosenSubtitle;
      track.mode = !this.inFile(track) ? 'hidden' : wanted ? 'showing' : 'disabled';
    }
  }

  private audio(): AudioTrackLike[] {
    const tracks = (this.video as unknown as { audioTracks?: ArrayLike<AudioTrackLike> } | null)?.audioTracks;
    return tracks ? Array.from(tracks) : [];
  }

  private hear(wanted: AudioTrackLike): void {
    for (const track of this.audio()) {
      track.enabled = track === wanted;
    }
  }

  private nameOf(track: { language: string; label: string }, fallback: string): string {
    return track.label || (track.language && track.language !== 'und' ? this.look.languageName(track.language) : '') || fallback;
  }

  private rows(): Row[] {
    const rows: Row[] = [];
    const subtitles = this.subtitles();
    const at = this.chosenSubtitle ? subtitles.indexOf(this.chosenSubtitle) : -1;
    rows.push({
      label: t('nativePlayer.film.subtitlesTitle'),
      value: () =>
        !subtitles.length
          ? t(this.more.live ? 'nativePlayer.live.noSubtitles' : 'nativePlayer.film.noSubtitlesFilm')
          : at < 0
            ? t('nativePlayer.track.off')
            : this.nameOf(subtitles[at], t('nativePlayer.track.subtitlesNumber').replace('{0}', String(at + 1))),
      change: step => {
        if (subtitles.length) {
          const next = stepped(subtitles.length + 1, at + 1, step) - 1;
          this.chosenSubtitle = next < 0 ? null : subtitles[next];
          this.showChosen();
          this.changed = true;
        }
      }
    });
    if (this.chosenSubtitle && !this.inFile(this.chosenSubtitle)) {
      rows.push(
        {
          label: t('nativePlayer.film.timingLine'),
          value: () => `${this.offset > 0 ? '+' : ''}${this.offset.toFixed(1)} s`,
          change: step => (this.offset += step * TIMING_STEP)
        },
        {
          label: t('subs.sizeGroup'),
          value: () => `${this.scale}%`,
          change: step => (this.scale = SUBTITLE_SCALES[Math.min(SUBTITLE_SCALES.length - 1, Math.max(0, SUBTITLE_SCALES.indexOf(this.scale) + step))])
        }
      );
    }
    // Always there, with how many the set knows of: it names none inside an
    // MKV, and a missing row would not say whether it is the film or the set.
    const audio = this.audio();
    const heard = Math.max(0, audio.findIndex(track => track.enabled));
    rows.push({
      label: t('nativePlayer.film.audioTitle'),
      value: () =>
        audio.length
          ? `${this.nameOf(audio[heard], t('nativePlayer.track.audioNumber').replace('{0}', String(heard + 1)))} (${heard + 1}/${audio.length})`
          : t('nativePlayer.film.audioNoChoice'),
      change: step => {
        if (audio.length > 1) {
          this.hear(audio[stepped(audio.length, heard, step)]);
          this.changed = true;
        }
      }
    });
    if (!this.more.live) {
      rows.push({
        label: t('nativePlayer.film.speed'),
        value: () => `${this.speed}x`,
        change: step => {
          this.speed = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, SPEEDS.indexOf(this.speed) + step))];
          if (this.video) {
            this.video.playbackRate = this.speed;
          }
        }
      });
    }
    rows.push({
      label: t('nativePlayer.film.pictureLine'),
      value: () => t(`nativePlayer.picture.${PICTURES[this.picture].word}`),
      change: step => {
        this.picture = stepped(PICTURES.length, this.picture, step);
        if (this.video) {
          this.video.style.objectFit = PICTURES[this.picture].fit;
        }
      }
    });
    return rows;
  }

  /** The set draws a film's own subtitles only where its own setting, usually "when muted", is on. */
  private setHidesSubtitles(): boolean {
    try {
      return /mute|off/i.test(String((window as unknown as { Hisense_GetSubtitleStatus?: () => unknown }).Hisense_GetSubtitleStatus?.() ?? ''));
    } catch {
      return false;
    }
  }

  private draw(): void {
    this.box.textContent = '';
    this.rows().forEach((row, index) => {
      const line = document.createElement('div');
      line.classList.toggle('on', index === this.row);
      for (const text of [row.label, row.value()]) {
        line.appendChild(document.createElement('span')).textContent = text;
      }
      this.box.appendChild(line);
    });
    if (this.chosenSubtitle && this.inFile(this.chosenSubtitle) && this.setHidesSubtitles()) {
      this.box.appendChild(document.createElement('p')).textContent = t('nativePlayer.film.subtitlesTvSetting');
    }
  }

  private drawSubtitle(): void {
    const text = this.video && this.chosenSubtitle && !this.inFile(this.chosenSubtitle) ? linesAt(this.chosenSubtitle.cues as unknown as ArrayLike<VTTCue> | null, this.video.currentTime - this.offset) : '';
    const size = `${(2.6 * this.scale) / 100}vw`;
    if (this.subtitle.textContent === text && this.subtitle.style.fontSize === size) {
      return;
    }
    this.subtitle.textContent = '';
    this.subtitle.style.fontSize = size;
    if (text) {
      const line = this.subtitle.appendChild(document.createElement('span'));
      line.textContent = text;
      line.style.color = this.look.subtitleColour;
      line.style.background = GROUNDS[this.look.subtitleBackground];
      line.style.textShadow = EDGES[this.look.subtitleEdge];
    }
  }
}
