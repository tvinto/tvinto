import { DownloadedFile, GuideDownloadPlugin } from './guideDownload';

/** Playback on this device, as a library download needs to know it (card 58). */
export interface PlaybackWatch {
  /** Calls `stop` as soon as something plays here, at once if it already does; returns the unwatch. */
  onPlaying(stop: () => void): () => void;
  /** Resolves once nothing plays here. */
  untilStopped(): Promise<void>;
}

/**
 * A library's listing downloaded while nothing plays on this device.
 *
 * The provider allows one connection. The download waits for playback to end
 * before it starts; and when playback starts while it runs, it is cancelled at
 * once (GuideDownloadPlugin.cancel closes the connection) and started again
 * from the beginning when playback ends -- a listing cannot be picked up part
 * way. Only the download gives way: filing what has arrived needs no
 * connection. Any other failure is the caller's, as before.
 */
export async function downloadGivingWay(
  start: (tag: string) => Promise<DownloadedFile>,
  cancel: (tag: string) => Promise<void>,
  playback: PlaybackWatch,
  onGaveWay?: () => void
): Promise<DownloadedFile> {
  for (let attempt = 1; ; attempt++) {
    await playback.untilStopped();
    const tag = `library-${Date.now().toString(36)}-${attempt}`;
    let gaveWay = false;
    const unwatch = playback.onPlaying(() => {
      gaveWay = true;
      void cancel(tag).catch(() => undefined);
    });
    try {
      return await start(tag);
    } catch (error) {
      if (!gaveWay) {
        throw error;
      }
      onGaveWay?.();
    } finally {
      unwatch();
    }
  }
}

/**
 * Keeps the app running out of sight while a library loads (LibraryLoadService).
 * Resolves with the release, or null where it is not held: no such APK, not
 * Android, or Android refused because the app is in the background already.
 */
export async function keepRunning(plugin: GuideDownloadPlugin | null, text: string): Promise<(() => Promise<void>) | null> {
  if (!plugin?.keepRunning) {
    return null;
  }
  const { held } = await plugin.keepRunning({ text }).catch(() => ({ held: false }));
  if (!held) {
    return null;
  }
  let released = false;
  return async () => {
    if (!released) {
      released = true;
      await plugin.letGo?.().catch(() => undefined);
    }
  };
}
