/**
 * VIDAA, the system on most Hisense and Toshiba televisions sold in Europe.
 *
 * Its apps are web pages in the television's own Chromium, opened from a tile
 * that holds nothing but an address. So this is the web build, served over
 * plain http (an https page may not load from an http provider), driven by a
 * remote and keeping everything on the television as the Android app does.
 */

interface VidaaWindow {
  /** Written into config.js by scripts/build-vidaa.mjs: the copy made for these televisions. */
  __TVINTO_PLATFORM__?: string;
  Hisense_Exit?: () => void;
  Hisense_CloseApp?: () => void;
}

const vidaaWindow = (): VidaaWindow => window as unknown as VidaaWindow;

export const runsOnVidaa = (): boolean =>
  typeof window !== 'undefined' && (vidaaWindow().__TVINTO_PLATFORM__ === 'vidaa' || /\bVIDAA\b/i.test(navigator.userAgent));

/** Leaves the app for the television's own screen. `window.close()` does nothing on a tile. */
export const leaveVidaa = (): void => {
  const tv = vidaaWindow();
  if (tv.Hisense_Exit) {
    tv.Hisense_Exit();
  } else if (tv.Hisense_CloseApp) {
    tv.Hisense_CloseApp();
  } else {
    window.close();
  }
};

let closedAt = -Infinity;

/** The player over the page has just closed (vidaaPlayer.ts). */
export const playerClosed = (): void => {
  closedAt = performance.now();
};

/**
 * Whether this Back was meant for the player that has just closed: pressed
 * while it was closing and the television stood still, or the same press sent
 * a second time under its other number. The page must not act on it too, or
 * one Back closes the player and the next page with it.
 */
export const meantForPlayer = (event: KeyboardEvent): boolean => event.repeat || Math.min(event.timeStamp, performance.now()) < closedAt + 700;

export type RemoteKey =
  | 'up' | 'down' | 'left' | 'right' | 'ok' | 'back'
  | 'channelUp' | 'channelDown'
  | 'playPause' | 'play' | 'pause' | 'stop' | 'forward' | 'rewind'
  | 'info' | 'subtitles';

/**
 * By number, because a key's name is missing or differs between sets. Back is
 * 8 on some and 461 or 10009 on others; the media and channel keys are from
 * VIDAA's own guide for web apps.
 */
const BY_CODE: Record<number, RemoteKey> = {
  38: 'up', 40: 'down', 37: 'left', 39: 'right', 13: 'ok',
  8: 'back', 27: 'back', 461: 'back', 10009: 'back',
  427: 'channelUp', 428: 'channelDown', 33: 'channelUp', 34: 'channelDown',
  179: 'playPause', 415: 'play', 19: 'pause', 413: 'stop', 417: 'forward', 412: 'rewind',
  457: 'info', 460: 'subtitles'
};

const BY_NAME: Record<string, RemoteKey> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok',
  Backspace: 'back', Escape: 'back', GoBack: 'back', BrowserBack: 'back',
  ChannelUp: 'channelUp', ChannelDown: 'channelDown', PageUp: 'channelUp', PageDown: 'channelDown',
  MediaPlayPause: 'playPause', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
  MediaFastForward: 'forward', MediaRewind: 'rewind', Info: 'info'
};

export const remoteKey = (event: Pick<KeyboardEvent, 'key' | 'keyCode'>): RemoteKey | null =>
  BY_NAME[event.key] ?? BY_CODE[event.keyCode] ?? null;

/** The digit pressed, or null. */
export const remoteDigit = (event: Pick<KeyboardEvent, 'key'>): string | null => (/^\d$/.test(event.key) ? event.key : null);

const RECORDS_KEY = 'xtream_provider_records';
const APPLIED_KEY = 'tvinto_vidaa_setup';
/** Where account.service.ts and api-url.ts keep the session and the chosen sync service. */
const SESSION_KEY = 'xtream_session_token';
const SYNC_KEY = 'xtream_server_url';

interface VidaaSetup {
  serverUrl: string;
  username: string;
  password: string;
  /** The sync service to sign in to, so its address is not typed with a remote either. */
  sync?: string;
}

/** The provider a tile's address may carry, or null for anything else. */
export const setupFromHash = (hash: string): VidaaSetup | null => {
  const packed = /^#setup=([A-Za-z0-9_-]+)$/.exec(hash)?.[1];
  if (!packed) {
    return null;
  }
  try {
    const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
    const [serverUrl, username, password, sync] = JSON.parse(new TextDecoder().decode(bytes)) as unknown[];
    if (typeof serverUrl !== 'string' || !/^https?:\/\/\S+$/.test(serverUrl) || typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
      return null;
    }
    return { serverUrl, username, password, ...(typeof sync === 'string' && /^https:\/\/\S+$/.test(sync) ? { sync } : {}) };
  } catch {
    return null;
  }
};

/**
 * Takes the provider out of the address the tile was made with, before the app
 * starts, so nobody types a password with a remote.
 *
 * After the `#`, which a browser never sends to the server the page comes
 * from. The tile opens with it every time, so it is used once: a provider
 * changed or removed on the television since is not put back. Signed in, the
 * account's own provider is the one that counts, and the address is left out.
 */
export const takeVidaaSetup = (): void => {
  const { hash, pathname, search } = window.location;
  if (!hash.startsWith('#setup=')) {
    return;
  }
  const setup = setupFromHash(hash);
  // Out of the address at once: the router and error reports read it.
  window.history.replaceState(null, '', pathname + search);
  try {
    if (!setup || localStorage.getItem(APPLIED_KEY) === hash || localStorage.getItem(SESSION_KEY)) {
      return;
    }
    const { sync, ...provider } = setup;
    if (sync && !localStorage.getItem(SYNC_KEY)) {
      localStorage.setItem(SYNC_KEY, sync);
    }
    const kept = JSON.parse(localStorage.getItem(RECORDS_KEY) ?? '[]') as { tag?: string }[];
    const label = new URL(provider.serverUrl).hostname;
    const record = { kind: 'xtream', tag: '', enabled: true, label, ...provider };
    localStorage.setItem(RECORDS_KEY, JSON.stringify([record, ...kept.filter(one => one.tag !== '')]));
    localStorage.setItem(APPLIED_KEY, hash);
  } catch {
    // Storage unavailable: the app asks for a provider as it always does.
  }
};
