import { EpisodesAhead } from '../../utils/film-presentation.utils';
import { t } from '../../utils/i18n';

/**
 * The next episode, offered at the end of one on a VIDAA television, as the
 * Android player does (FilmControls.java, PL-TV-6b): within a season it plays
 * by itself after ten seconds, a new season waits for a press, and after the
 * last episode the way on is the show's page.
 */

const COUNTDOWN_SECONDS = 10;

const STYLE = `
.vidaa-next{position:absolute;right:4vw;bottom:9vw;width:38vw;padding:1.6vw;border-radius:1vw;background:rgba(8,20,37,.95);font-size:1.8vw}
.vidaa-next small{display:block;font-size:1.4vw;letter-spacing:.06em;opacity:.75}
.vidaa-next b{display:block;margin:.4vw 0 1.4vw;font-size:2.2vw;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vidaa-next div{display:flex}
.vidaa-next span{position:relative;overflow:hidden;margin-right:1vw;padding:.8vw 1.4vw;border:.25vw solid transparent;border-radius:.7vw;background:#1e304f;white-space:nowrap}
.vidaa-next span.on{border-color:#f0f5ff}
.vidaa-next i{position:absolute;top:0;left:0;bottom:0;background:#4c60dd;transition:width 1s linear}
.vidaa-next em{position:relative;font-style:normal}
`;

export class NextCard {
  /** Whether the first button has the focus. */
  onFirst = true;

  private readonly box = document.createElement('div');
  private left = 0;
  private byItself = false;

  constructor(root: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.box.className = 'vidaa-next';
    this.box.hidden = true;
    root.append(style, this.box);
  }

  get open(): boolean {
    return !this.box.hidden;
  }

  /** Says what follows; false where nothing is known to. */
  offer(ahead: EpisodesAhead): boolean {
    const coming = ahead.ahead[0] ?? ahead.nextSeason;
    if (!coming && !ahead.end) {
      return false;
    }
    this.byItself = !!ahead.ahead[0];
    this.left = COUNTDOWN_SECONDS;
    this.box.textContent = '';
    this.add('small', coming ? [t('nativePlayer.film.nextShort'), coming.cardHeading].filter(Boolean).join(' · ') : (ahead.end ?? ''));
    this.add('b', coming ? coming.cardTitle : t('nativePlayer.film.lastEpisode'));
    const buttons = this.box.appendChild(document.createElement('div'));
    for (const text of [
      t(`nativePlayer.film.${this.byItself ? 'nextEpisode' : coming ? 'nextSeason' : 'backToShow'}`),
      t(`nativePlayer.film.${this.byItself ? 'cancel' : 'watchCredits'}`)
    ]) {
      const button = buttons.appendChild(document.createElement('span'));
      button.appendChild(document.createElement('i')).style.width = '0';
      button.appendChild(document.createElement('em')).textContent = text;
    }
    this.box.hidden = false;
    this.focus(true);
    return true;
  }

  /** A second has gone by; true once the next episode is to start by itself. */
  count(): boolean {
    if (!this.byItself) {
      return false;
    }
    this.left--;
    const fill = this.box.querySelector('i');
    if (fill) {
      fill.style.width = `${100 * (1 - Math.max(0, this.left) / COUNTDOWN_SECONDS)}%`;
    }
    return this.left <= 0;
  }

  focus(first: boolean): void {
    this.onFirst = first;
    this.box.querySelectorAll('span').forEach((button, index) => button.classList.toggle('on', (index === 0) === first));
  }

  close(): void {
    this.box.hidden = true;
  }

  private add(tag: 'small' | 'b', text: string): void {
    this.box.appendChild(document.createElement(tag)).textContent = text;
  }
}
