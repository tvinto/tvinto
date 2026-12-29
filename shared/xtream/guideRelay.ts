import { EPG_SHARE_BASE } from './epgShare';

/** What `worker/guide-relay` is deployed as. */
const RELAY = 'tvinto-guide';

/**
 * Where a web page asks for a guide: EPG Share lets no page read its files, so
 * they are asked of the relay beside the account's sync service, when that
 * runs on workers.dev. Any other guide, and any other service, is asked
 * directly.
 */
export function guideAddressForPage(url: string, syncService: string | null): string {
  if (!url.startsWith(EPG_SHARE_BASE) || !syncService) {
    return url;
  }
  try {
    const account = /^[^.]+\.([^.]+\.workers\.dev)$/.exec(new URL(syncService).hostname)?.[1];
    return account ? `https://${RELAY}.${account}/${url.slice(EPG_SHARE_BASE.length)}` : url;
  } catch {
    return url;
  }
}
