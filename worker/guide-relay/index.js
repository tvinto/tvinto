/**
 * Lets a web page read EPG Share's guides.
 *
 * On a VIDAA television Tvinto is a web page, and EPG Share does not say that
 * pages may read its files (no Access-Control-Allow-Origin). This passes one
 * file on and says so. Nothing else goes through it: no account, no
 * provider's address, no password, and no other site.
 *
 * A Worker of its own, beside the sync service on the same account, so that
 * putting it there or taking it away never touches the sync service:
 *
 *   npx wrangler deploy --config worker/guide-relay/wrangler.toml
 *
 * The app finds it by its name (shared/xtream/guideRelay.ts).
 */

const FROM = 'https://epgshare01.online/epgshare01/';
/** They publish once a day or so, and say four hours themselves. */
const KEPT_SECONDS = 4 * 60 * 60;

export default {
  async fetch(request) {
    const file = /^\/(epg_ripper_[A-Z0-9_]{2,30}\.xml\.gz)$/.exec(new URL(request.url).pathname)?.[1];
    if (request.method !== 'GET' || !file) {
      return new Response('Not found', { status: 404 });
    }
    const answer = await fetch(FROM + file, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': KEPT_SECONDS, '300-599': 0 } } });
    return new Response(answer.ok ? answer.body : null, {
      status: answer.status,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/octet-stream',
        'Cache-Control': answer.ok ? `public, max-age=${KEPT_SECONDS}` : 'no-store'
      }
    });
  }
};
