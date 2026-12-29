import type { EncodedPacket, InputAudioTrack } from 'mediabunny';

/**
 * Plays a film file the television's own `<video>` does not take, MKV above
 * all, by handing it over in another wrapping.
 *
 * The picture and the sound are the file's own, not converted: a VIDAA set
 * decodes H.264, HEVC and the usual sound in hardware, and only the container
 * is foreign to it. So the packets are read out of the file with ranged
 * requests, written into fragmented MP4 as they come, and fed to the
 * television through MediaSource. Reading needs the provider to allow the page
 * (CORS), which everything else here needs already.
 */

/** How far ahead of the picture is read, and how much behind it is kept. */
const AHEAD_SECONDS = 40;
const BEHIND_SECONDS = 15;
/** Per piece handed over: small enough to start soon, large enough not to be hundreds. */
const FRAGMENT_SECONDS = 1;

export interface RemuxedSound {
  language: string;
  label: string;
}

const typeOf = (container: 'video' | 'audio', codec: string): string => `${container}/mp4; codecs="${codec}"`;

const once = (target: EventTarget, name: string): Promise<void> => new Promise(resolve => target.addEventListener(name, () => resolve(), { once: true }));

/** One run of packets from a place in the film, dropped at the next seek. */
interface Run {
  over: boolean;
}

export class RemuxedFilm {
  /** The sound tracks the television can decode. */
  sounds: RemuxedSound[] = [];
  sound = 0;

  private readonly source = new MediaSource();
  private address = '';
  private buffer: SourceBuffer | null = null;
  private run: Run = { over: true };
  private closed = false;
  private restarting: Promise<void> = Promise.resolve();
  private feed: ((from: number, run: Run) => Promise<void>) | null = null;
  private dispose: () => void = () => undefined;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly failed: (code: string) => void
  ) {}

  async open(url: string, startAt: number, wantedLanguage = ''): Promise<void> {
    const { ALL_FORMATS, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, NullTarget, Output, UrlSource } = await import('mediabunny');
    const input = new Input({
      formats: ALL_FORMATS,
      source: new UrlSource(url, {
        // One connection is all a provider allows.
        parallelism: 1,
        maxCacheSize: 24 * 1024 * 1024,
        getRetryDelay: attempts => (attempts < 4 && !this.closed ? 1 + attempts : null),
        handleUnhandledError: () => undefined
      })
    });
    this.dispose = () => input.dispose();
    if (this.closed) {
      this.dispose();
      return;
    }

    const picture = await input.getPrimaryVideoTrack();
    const codec = picture ? await picture.getCodec() : null;
    const pictureCodec = picture ? await picture.getCodecParameterString() : null;
    if (!picture || !codec || !pictureCodec || !MediaSource.isTypeSupported(typeOf('video', pictureCodec))) {
      throw new Error(`PICTURE_${pictureCodec ?? codec ?? 'UNKNOWN'}`);
    }
    const heard: { track: InputAudioTrack; codec: string }[] = [];
    for (const track of await input.getAudioTracks()) {
      const name = await track.getCodecParameterString();
      if (name && MediaSource.isTypeSupported(typeOf('audio', name))) {
        heard.push({ track, codec: name });
        this.sounds.push({ language: (await track.getLanguageCode()) ?? '', label: (await track.getName()) ?? '' });
      }
    }
    this.sound = Math.max(0, wantedLanguage ? this.sounds.findIndex(one => one.language === wantedLanguage) : 0);
    const duration = await input.computeDuration();

    this.address = URL.createObjectURL(this.source);
    const ready = once(this.source, 'sourceopen');
    this.video.src = this.address;
    await ready;
    if (this.closed) {
      return;
    }
    this.source.duration = duration;
    const soundCodec = () => (heard.length ? `, ${heard[this.sound].codec}` : '');
    this.buffer = this.source.addSourceBuffer(typeOf('video', pictureCodec + soundCodec()));

    const pictures = new EncodedPacketSink(picture);
    this.feed = async (from, run) => {
      const first = (await pictures.getKeyPacket(from)) ?? (await pictures.getFirstPacket());
      if (!first || run.over) {
        return;
      }
      const sound = heard[this.sound];
      const sounds = sound ? new EncodedPacketSink(sound.track) : null;
      const firstSound = sounds ? ((await sounds.getPacket(Math.max(0, first.timestamp))) ?? (await sounds.getFirstPacket())) : null;

      const parts: Uint8Array[] = [];
      const output = new Output({
        format: new Mp4OutputFormat({
          fastStart: 'fragmented',
          minimumFragmentDuration: FRAGMENT_SECONDS,
          onFtyp: data => void parts.push(data.slice()),
          onMoov: data => void parts.push(data.slice()),
          onMoof: data => void parts.push(data.slice()),
          onMdat: data => void parts.push(data.slice())
        }),
        target: new NullTarget()
      });
      const pictureOut = new EncodedVideoPacketSource(codec);
      output.addVideoTrack(pictureOut);
      const soundCodecName = sound ? await sound.track.getCodec() : null;
      const soundOut = soundCodecName ? new EncodedAudioPacketSource(soundCodecName) : null;
      if (soundOut) {
        output.addAudioTrack(soundOut);
      }
      await output.start();

      const pictureMeta = { decoderConfig: (await picture.getDecoderConfig()) ?? undefined };
      const soundMeta = sound ? { decoderConfig: (await sound.track.getDecoderConfig()) ?? undefined } : undefined;
      const nextPicture = pictures.packets(first);
      const nextSound = sounds && firstSound ? sounds.packets(firstSound) : null;
      let one: EncodedPacket | null = (await nextPicture.next()).value ?? null;
      let two: EncodedPacket | null = nextSound ? ((await nextSound.next()).value ?? null) : null;
      let metaOne: typeof pictureMeta | undefined = pictureMeta;
      let metaTwo = soundMeta;
      try {
        while ((one || two) && !run.over) {
          // In the order they are seen and heard, so that the file is read once through.
          if (one && (!two || one.timestamp <= two.timestamp)) {
            await pictureOut.add(one, metaOne);
            metaOne = undefined;
            one = (await nextPicture.next()).value ?? null;
          } else if (two && soundOut && nextSound) {
            await soundOut.add(two, metaTwo);
            metaTwo = undefined;
            two = (await nextSound.next()).value ?? null;
          }
          if (parts.length) {
            await this.append(parts, run);
          }
        }
        if (!run.over) {
          await output.finalize();
          await this.append(parts, run);
          if (!run.over && this.source.readyState === 'open') {
            this.source.endOfStream();
          }
        }
      } finally {
        void nextPicture.return(undefined);
        void nextSound?.return(undefined);
        if (run.over) {
          void output.cancel().catch(() => undefined);
        }
      }
    };

    this.video.addEventListener('seeking', this.onSeeking);
    this.start(startAt);
    if (startAt > 0) {
      this.video.currentTime = startAt;
    }
  }

  /** Another sound track, from where the film is. */
  hear(index: number): void {
    if (index !== this.sound && this.sounds[index]) {
      this.sound = index;
      this.start(this.video.currentTime, true);
    }
  }

  close(): void {
    this.closed = true;
    this.run.over = true;
    this.video.removeEventListener('seeking', this.onSeeking);
    this.dispose();
    if (this.address) {
      URL.revokeObjectURL(this.address);
    }
  }

  private readonly onSeeking = (): void => {
    const at = this.video.currentTime;
    if (!this.buffered(at)) {
      this.start(at);
    }
  };

  /** Whether a place is in what the television holds. */
  private buffered(at: number): boolean {
    const held = this.buffer?.buffered;
    for (let index = 0; held && index < held.length; index++) {
      if (held.start(index) <= at + 0.1 && at < held.end(index) - 0.1) {
        return true;
      }
    }
    return false;
  }

  /** Starts feeding from a place, once what was feeding before has stopped. */
  private start(from: number, anew = false): void {
    this.run.over = true;
    const run: Run = { over: false };
    this.run = run;
    this.restarting = this.restarting
      .then(async () => {
        if (run.over || this.closed || !this.buffer || !this.feed) {
          return;
        }
        await this.settled();
        if (this.source.readyState === 'open') {
          this.buffer.abort();
        }
        if (anew || this.buffer.buffered.length) {
          this.buffer.remove(0, Infinity);
          await this.settled();
        }
        await this.feed(from, run);
      })
      .catch(error => {
        if (!run.over && !this.closed) {
          this.failed(`REMUX_${error instanceof Error ? error.name : 'FAILED'}`);
        }
      });
  }

  private async settled(): Promise<void> {
    while (this.buffer?.updating) {
      await once(this.buffer, 'updateend');
    }
  }

  private async append(parts: Uint8Array[], run: Run): Promise<void> {
    while (parts.length && !run.over && this.buffer) {
      await this.settled();
      const at = this.video.currentTime;
      const part = parts[0];
      try {
        this.buffer.appendBuffer(part as Uint8Array<ArrayBuffer>);
        parts.shift();
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') {
          throw error;
        }
        // Full: what has been seen is let go, and what is ahead waits.
        if (at > BEHIND_SECONDS / 3) {
          this.buffer.remove(0, at - BEHIND_SECONDS / 3);
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
        continue;
      }
      await this.settled();
      const start = this.buffer.buffered.length ? this.buffer.buffered.start(0) : 0;
      if (at - start > BEHIND_SECONDS * 2) {
        this.buffer.remove(0, at - BEHIND_SECONDS);
        await this.settled();
      }
    }
    while (!run.over && this.ahead() > AHEAD_SECONDS) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  private ahead(): number {
    const held = this.buffer?.buffered;
    return held?.length ? held.end(held.length - 1) - this.video.currentTime : 0;
  }
}
