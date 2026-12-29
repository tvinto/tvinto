import { minutesLeft, percentThrough } from '../../utils/channel-display.utils';
import { t } from '../../utils/i18n';
import { ChannelDirectory, DirectoryChannel } from './nativePlayer';

/**
 * The channels beside the picture of a VIDAA television, with what is on each,
 * as the Android player has them (MiniGuide.java, PL-TV-4): Up and Down move
 * the highlight only, and nothing opens until OK, which matters where the
 * provider allows one connection. Goes by itself after a while untouched.
 */

const UNTOUCHED_MS = 8000;
const ROWS = 7;

const STYLE = `
.vidaa-guide{position:absolute;top:0;left:0;bottom:0;width:44vw;box-sizing:border-box;padding:3vw 6vw 2vw 4vw;background:linear-gradient(90deg,rgba(3,8,15,.97) 70%,transparent);font-size:1.7vw;line-height:1.3}
.vidaa-guide small{font-size:1.35vw;letter-spacing:.06em;opacity:.7}
.vidaa-guide div{display:flex;box-sizing:border-box;height:6vw;margin-top:.7vw;padding:0 1.2vw;align-items:center;border:.25vw solid transparent;border-radius:.7vw;background:rgba(15,29,54,.92)}
.vidaa-guide div.on{border-color:#f0f5ff;background:#1e304f}
.vidaa-guide div.now{border-left-color:#3ddc84}
.vidaa-guide b{flex:0 0 5vw;font-weight:400;opacity:.75}
.vidaa-guide section{flex:1;min-width:0}
.vidaa-guide p{margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vidaa-guide p+p{font-size:1.4vw;opacity:.8}
.vidaa-guide i{display:block;height:.25vw;margin-top:.3vw;background:#7f94ff}
`;

export class VidaaMiniGuide {
  private readonly box = document.createElement('div');
  private directory: ChannelDirectory | null = null;
  private playing = '';
  private at = 0;
  private closing: ReturnType<typeof setTimeout> | undefined;

  constructor(root: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = STYLE;
    this.box.className = 'vidaa-guide';
    this.box.hidden = true;
    root.append(style, this.box);
  }

  get open(): boolean {
    return !this.box.hidden;
  }

  setDirectory(directory: ChannelDirectory): void {
    this.directory = directory;
    if (this.open) {
      this.draw();
    }
  }

  /** Opens on the channel playing; false where there is no list to show. */
  show(playing: string | null): boolean {
    if (!this.directory?.channels.length) {
      return false;
    }
    this.playing = playing ?? '';
    this.at = Math.max(0, this.directory.channels.findIndex(channel => channel.itemId === playing));
    this.box.hidden = false;
    this.draw();
    return true;
  }

  move(by: 1 | -1): void {
    const size = this.directory?.channels.length ?? 0;
    if (size) {
      this.at = (this.at + by + size) % size;
      this.draw();
    }
  }

  /** The highlighted channel, or null when it is the one playing. */
  choose(): string | null {
    const channel = this.directory?.channels[this.at];
    this.close();
    return channel && channel.itemId !== this.playing ? channel.itemId : null;
  }

  close(): void {
    clearTimeout(this.closing);
    this.box.hidden = true;
  }

  private draw(): void {
    clearTimeout(this.closing);
    this.closing = setTimeout(() => this.close(), UNTOUCHED_MS);
    const { title, channels } = this.directory as ChannelDirectory;
    this.box.textContent = '';
    this.box.appendChild(document.createElement('small')).textContent = title;
    const first = Math.max(0, Math.min(this.at - Math.floor(ROWS / 2), channels.length - ROWS));
    channels.slice(first, first + ROWS).forEach((channel, index) => this.box.appendChild(this.row(channel, first + index === this.at)));
  }

  private row(channel: DirectoryChannel, on: boolean): HTMLElement {
    const row = document.createElement('div');
    row.classList.toggle('on', on);
    row.classList.toggle('now', channel.itemId === this.playing);
    row.appendChild(document.createElement('b')).textContent = channel.number;
    const text = row.appendChild(document.createElement('section'));
    text.appendChild(document.createElement('p')).textContent = channel.name;
    const now = Date.now();
    const showing = channel.now && channel.now.stopMs > now ? channel.now : null;
    text.appendChild(document.createElement('p')).textContent = [
      channel.itemId === this.playing ? t('nativePlayer.mini.playingNow') : '',
      showing
        ? `${showing.title} · ${minutesLeft(showing.stopMs, now)}`
        : channel.next
          ? t('nativePlayer.directory.next').replace('{0}', channel.next.title)
          : t('nativePlayer.directory.noGuide')
    ]
      .filter(Boolean)
      .join(' · ');
    if (showing) {
      text.appendChild(document.createElement('i')).style.width = `${percentThrough(showing.startMs, showing.stopMs, now)}%`;
    }
    return row;
  }
}
