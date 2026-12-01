// node tools/qa/preview-follow.js [--port 9333] [--provider http://127.0.0.1:8767] [--category 4] [--only start,sort,...] [--shots <folder>]
//
// Walks the channel preview through everything that moves or covers its box
// on the TV emulator, and checks after every frame that the native window
// is either hidden or exactly on the box (within 1 px) with nothing in the
// page over it. Needs:
//   - an APK with `TvintoPreview.where()` (1.0.147 and later),
//   - the app signed in to tools/qa/fake-xtream.js started with --live <clip.ts>,
//     so a channel really plays and the one connection is counted
//     (--provider is that fake's address as this PC sees it),
//   - the WebView forwarded to --port (tools/emulator/tvbuild.sh does it, on 9333),
//   - ANDROID_SERIAL set when more than one device is attached.
//
// OK is pressed only after checking where focus is (CLAUDE.md), and never on
// a real provider: this script refuses to run unless --provider answers as the fake.
//
// Prints one line per scenario: frames watched, frames wrong (window shown
// off its box or over something), the longest run of wrong frames, and the
// timings the scenario measures; exits 1 if any frame was wrong.
const http = require('http');
const path = require('path');
const { execFileSync } = require('child_process');
const WebSocket = require(path.join(__dirname, '../../frontend/node_modules/ws'));

const arg = (name, fallback) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback);
// The test app (app.tvinto.test) unless told otherwise: the real one is the owner's.
const APP = process.env.TVINTO_APP || 'app.tvinto.test';
const PORT = Number(arg('--port', 9333));
const PROVIDER = arg('--provider', 'http://127.0.0.1:8767');
const CATEGORY = arg('--category', '4');
const ONLY = arg('--only', '') ? arg('--only', '').split(',') : null;
const SHOTS = arg('--shots', '');

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } });
const sleep = ms => new Promise(done => setTimeout(done, ms));
const get = url => new Promise((done, fail) => http.get(url, res => { let body = ''; res.on('data', c => (body += c)); res.on('end', () => done(body)); }).on('error', fail));

let ws;
let id = 0;
const waiting = new Map();
function send(method, params = {}) {
  return new Promise(done => {
    const at = ++id;
    waiting.set(at, done);
    ws.send(JSON.stringify({ id: at, method, params }));
  });
}
async function page(expression) {
  const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (reply.result?.exceptionDetails) {
    throw new Error(`page: ${reply.result.exceptionDetails.exception?.description ?? reply.result.exceptionDetails.text}`);
  }
  return reply.result?.result?.value;
}
async function until(expression, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await page(expression)) {
      return true;
    }
    await sleep(50);
  }
  return false;
}

const KEYS = { up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39], ok: ['Enter', 13] };
async function key(name, type = 'both', autoRepeat = false) {
  const [k, code] = KEYS[name];
  const base = { key: k, code: k === 'Enter' ? 'Enter' : k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, autoRepeat };
  if (type !== 'up') await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  // Enter also needs its character, or a button never sees the press.
  if (type !== 'up' && k === 'Enter') await send('Input.dispatchKeyEvent', { type: 'char', text: String.fromCharCode(13), ...base });
  if (type !== 'down') await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
/** OK, only where `expected` (an expression) says focus is. */
async function ok(expected, what) {
  if (!(await page(expected))) {
    throw new Error(`refusing OK: focus is not on ${what} (${await page('document.activeElement?.outerHTML.slice(0, 120)')})`);
  }
  await key('ok');
}
const focusIs = selector => `!!document.activeElement?.closest(${JSON.stringify(selector)})`;
const ON_CHANNEL = `/^guide-/.test(document.activeElement?.getAttribute('data-focus-key') ?? '')`;

/**
 * The watcher: every frame, the native window (`TvintoPreview.where()`)
 * against the box. Wrong is a window that shows while the box is gone,
 * covered or off the screen, or shows more than 1 px off it.
 */
const WATCHER = `(() => {
  if (window.__follow) return;
  const w = window.__follow = { frames: 0, wrong: 0, late: 0, run: 0, longest: 0, reasons: {}, hiddenRun: 0, longestHidden: 0, pictureAt: 0 };
  const owns = (box, x, y) => { const top = document.elementFromPoint(x, y); return !!top && box.contains(top); };
  const tick = () => {
    requestAnimationFrame(tick);
    if (w.off) return;
    const raw = window.TvintoPreview?.where();
    const at = raw ? JSON.parse(raw) : null;
    if (!at) { w.run = 0; w.hiddenRun = 0; return; }
    if (at.pictured && !w.pictureAt) w.pictureAt = performance.now();
    w.frames++;
    const box = document.querySelector('[data-preview-box]');
    const r = box?.isConnected ? box.getBoundingClientRect() : null;
    const dpr = devicePixelRatio;
    let reason = null;
    // A 7 x 7 grid, 1 px inside the edges: finer than the app's own look, to catch what it misses.
    const steps = [0, 1, 2, 3, 4, 5, 6].map(i => i / 6);
    const uncovered = r && r.width > 0 && steps.every(fy => steps.every(fx => owns(box, r.left + 1 + (r.width - 2) * fx, r.top + 1 + (r.height - 2) * fy)));
    if (at.shown) {
      if (!r || r.width === 0) reason = 'shown without a box';
      else if (!uncovered) reason = 'shown over something';
      else if (Math.abs(at.x - r.left * dpr) > 1 || Math.abs(at.y - r.top * dpr) > 1 || Math.abs(at.width - r.width * dpr) > 1 || Math.abs(at.height - r.height * dpr) > 1) reason = 'shown off the box';
      w.hiddenRun = 0;
    } else if (uncovered) {
      w.hiddenRun++;
      w.longestHidden = Math.max(w.longestHidden, w.hiddenRun);
    }
    // The window is told during this frame and moves on Android's UI thread
    // just after, so a change shows here one frame late: one frame is allowed
    // (counted in lateFrames), a second is wrong.
    if (reason) {
      w.run++;
      w.longest = Math.max(w.longest, w.run);
      if (w.run === 1) { w.late++; }
      else { w.wrong++; w.reasons[reason] = (w.reasons[reason] || 0) + 1; }
    } else w.run = 0;
  };
  requestAnimationFrame(tick);
})()`;
const resetWatch = () => page(`Object.assign(window.__follow, { frames: 0, wrong: 0, late: 0, run: 0, longest: 0, reasons: {}, hiddenRun: 0, longestHidden: 0 }), 1`);
const readWatch = () => page('JSON.parse(JSON.stringify(window.__follow))');
const native = async () => JSON.parse((await page('window.TvintoPreview?.where() ?? "null"')) || 'null');
const streams = async () => JSON.parse(await get(`${PROVIDER}/qa/count`));
/**
 * The channels whose stream, or HLS pieces, were asked for in the next `ms`:
 * one at most, as the provider allows one connection. (HLS pieces are separate
 * requests, so the fake's own open count does not see two players.)
 */
async function channelsFetchedOver(ms) {
  await get(`${PROVIDER}/qa/count?reset=1`);
  await sleep(ms);
  const asked = JSON.parse(await get(`${PROVIDER}/qa/requests`));
  return [...new Set(asked.map(r => /\/live\/[^/]+\/[^/]+\/(\d+)/.exec(r.path)?.[1]).filter(Boolean))];
}
const front = () => adb('shell', 'dumpsys', 'window').split('\n').find(line => line.includes('mCurrentFocus')) ?? '';

async function shot(name) {
  if (!SHOTS) return;
  adb('shell', 'screencap', '-p', '/sdcard/preview-follow.png');
  adb('pull', '/sdcard/preview-follow.png', path.join(SHOTS, `${name}.png`));
}

const results = [];
async function scenario(name, run) {
  if (ONLY && !ONLY.includes(name)) return;
  await resetWatch();
  const measured = (await run()) || {};
  await sleep(400);
  const watch = await readWatch();
  const open = await streams().catch(() => ({}));
  results.push({ name, frames: watch.frames, wrong: watch.wrong, lateFrames: watch.late, longestWrong: watch.longest, longestHiddenOnOpenBox: watch.longestHidden, reasons: watch.reasons, mostStreamsOpen: open.mostOpen, ...measured });
  console.log(JSON.stringify(results.at(-1)));
}

async function guide() {
  await page(`history.pushState({}, '', '/tv?category=${CATEGORY}'); dispatchEvent(new PopStateEvent('popstate')); 1`);
  if (!(await until(`!!document.querySelector('[data-preview-box]') && !!document.querySelector('[data-focus-key^="guide-"]')`, 15000))) {
    throw new Error('the guide with its preview box did not open');
  }
}

async function holdDown() {
  // As a remote holds a direction: a press, then repeats every 50 ms from 400 ms.
  const before = await page(`document.activeElement?.getAttribute('data-focus-key')`);
  await page(`window.__keys = 0; window.__keyLag = []; window.__keyWatch || (window.__keyWatch = 1, addEventListener('keydown', e => { window.__keys++; const t = performance.now(); requestAnimationFrame(() => window.__keyLag.push(performance.now() - t)); }, true)); 1`);
  await key('down', 'down');
  await sleep(400);
  let sent = 1;
  for (let at = 400; at < 2000; at += 50, sent++) {
    await key('down', 'down', true);
    await sleep(50);
  }
  await key('down', 'up');
  await sleep(300);
  const seen = await page('window.__keys');
  const lag = await page('window.__keyLag.sort((a, b) => a - b)');
  const after = await page(`document.activeElement?.getAttribute('data-focus-key')`);
  return { keysSent: sent, keysSeen: seen, keyToFrameMedianMs: Math.round(lag[lag.length >> 1]), keyToFrameWorstMs: Math.round(lag.at(-1)), moved: before !== after };
}

async function main() {
  const fake = await get(`${PROVIDER}/qa/count?reset=1`).catch(() => null);
  if (fake === null) {
    throw new Error(`no fake provider at ${PROVIDER}: this script runs only against tools/qa/fake-xtream.js`);
  }
  const targets = JSON.parse(await get(`http://127.0.0.1:${PORT}/json`));
  ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  await new Promise(open => ws.once('open', open));
  ws.on('message', message => {
    const reply = JSON.parse(message);
    waiting.get(reply.id)?.(reply);
    waiting.delete(reply.id);
  });
  if (!(await page('typeof window.TvintoPreview?.where === "function"'))) {
    throw new Error('this APK has no TvintoPreview.where(): build 1.0.147 or later');
  }
  await guide();
  await page(WATCHER);

  // The same hold with nothing playing, to set against the one while the preview plays.
  await scenario('hold-down-idle', async () => {
    await page(`document.querySelector('[data-focus-key^="guide-"]').focus(), 1`);
    const held = await holdDown();
    await page(`document.querySelector('[data-focus-key^="guide-"]').focus(), 1`);
    await sleep(500);
    return held;
  });

  await scenario('start', async () => {
    await page(`document.querySelector('[data-focus-key^="guide-"]').focus(), 1`);
    const pressed = await page('performance.now()');
    await ok(ON_CHANNEL, 'a channel');
    const pictured = await until('!!window.__follow.pictureAt', 20000);
    const firstPicture = pictured ? Math.round((await page('window.__follow.pictureAt')) - pressed) : null;
    await shot('1-playing');
    return { firstPictureMs: firstPicture };
  });

  await scenario('hold-down', holdDown);

  await scenario('categories', async () => {
    for (let i = 0; i < 3 && (await page(ON_CHANNEL)); i++) {
      await key('left');
      await sleep(250);
    }
    await sleep(600);
    await shot('2-categories');
    for (let i = 0; i < 4 && !(await page(ON_CHANNEL)); i++) {
      await key('right');
      await sleep(250);
    }
    await sleep(600);
    return { backOnChannels: await page(ON_CHANNEL) };
  });

  await scenario('sort-panel', async () => {
    await page(`document.getElementById('streamSort').focus(), 1`);
    await sleep(200);
    await ok(focusIs('#streamSort'), 'the sort pill');
    await sleep(700);
    const hiddenUnderPanel = (await native())?.shown === false;
    await shot('3-poredaj-open');
    // Down to another sort in the panel, and OK on it: the list sorts again.
    await key('down');
    await sleep(250);
    await ok(`!${focusIs('[data-focus-key^="guide-"]')} && !!document.activeElement?.closest('[data-choice-panel]')`, 'a choice in the sort panel');
    await sleep(2000);
    await shot('4-sorted');
    const back = await native();
    return { hiddenUnderPanel, shownAfterSort: back?.shown === true, stillPlaying: back?.pictured === true };
  });

  await scenario('arrange-dialog', async () => {
    // Arrange opens its dialog over the guide, the preview playing on behind it.
    await page(`document.querySelector('[data-arrange-streams]').focus(), 1`);
    await sleep(200);
    await ok(focusIs('[data-arrange-streams]'), 'Arrange');
    await sleep(1000);
    const hiddenUnderDialog = (await native())?.shown === false;
    await shot('3b-arrange-open');
    adb('shell', 'input', 'keyevent', '4');
    await sleep(1200);
    return { hiddenUnderDialog, shownAfterClose: (await native())?.shown === true };
  });

  await scenario('overlay', async () => {
    // Anything the page draws over the box, across its edge: a toast, a dialog.
    await page(`(() => { const r = document.querySelector('[data-preview-box]').getBoundingClientRect(); const d = document.createElement('div'); d.id = 'pf-overlay'; Object.assign(d.style, { position: 'fixed', left: r.left + r.width - 30 + 'px', top: r.top - 10 + 'px', width: '120px', height: '40px', background: 'red', zIndex: 9999 }); document.body.appendChild(d); })(), 1`);
    await sleep(300);
    const hidden = (await native())?.shown === false;
    await page(`document.getElementById('pf-overlay').remove(), 1`);
    await sleep(300);
    return { hiddenUnderOverlay: hidden, shownAfter: (await native())?.shown === true };
  });

  await scenario('scroll', async () => {
    const r = await page(`(() => { const e = document.querySelector('cdk-virtual-scroll-viewport, [data-tv-guide-rows]') ?? document.querySelector('[data-focus-key^="guide-"]'); const b = e.getBoundingClientRect(); return { x: b.left + 100, y: b.top + 100 }; })()`);
    for (let i = 0; i < 6; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x, y: r.y, deltaX: 0, deltaY: 240 });
      await sleep(60);
    }
    await send('Input.synthesizeScrollGesture', { x: Math.round(r.x), y: Math.round(r.y), yDistance: 600, gestureSourceType: 'touch' });
    await sleep(500);
  });

  await scenario('refresh', async () => {
    await page(`document.querySelector('[data-focus-key^="guide-"]').focus(), 1`);
    const button = 'button:has(ng-icon[name="lucideRefreshCw"])';
    const there = await page(`!!document.querySelector(${JSON.stringify(button)})`);
    if (there) {
      await page(`document.querySelector(${JSON.stringify(button)}).focus(), 1`);
      await ok(focusIs(button), 'the refresh button');
      await sleep(2500);
    }
    return { refreshed: there, shownAfter: (await native())?.shown === true };
  });

  await scenario('resize', async () => {
    adb('shell', 'wm', 'size', '1280x720');
    await sleep(2500);
    const small = await native();
    adb('shell', 'wm', 'size', 'reset');
    await sleep(2500);
    return { shownAtSmallSize: small?.shown === true, shownAfter: (await native())?.shown === true };
  });

  await scenario('switch-channel', async () => {
    for (let i = 0; i < 3; i++) {
      await page(`document.querySelectorAll('[data-focus-key^="guide-"]')[${i + 1}].focus(), 1`);
      await sleep(150);
      await ok(ON_CHANNEL, 'a channel');
      await sleep(2500);
    }
    return { pictured: (await native())?.pictured === true, channelsStreaming: await channelsFetchedOver(4000) };
  });

  await scenario('full-player', async () => {
    // OK on the channel that plays takes it full screen; Back hands it back.
    const playing = await page(`document.activeElement?.getAttribute('data-focus-key')`);
    await ok(`document.activeElement?.getAttribute('data-focus-key') === ${JSON.stringify(playing)}`, 'the channel playing');
    await sleep(4000);
    const fullScreen = /PlayerActivity/.test(front());
    // Back until the full player has closed: its first Back may only show its controls.
    for (let i = 0; i < 3 && /PlayerActivity/.test(front()); i++) {
      adb('shell', 'input', 'keyevent', '4');
      await sleep(1500);
    }
    await sleep(1500);
    await shot('5-back-from-full-screen');
    const back = await native();
    return { fullScreen, backInGuide: !/PlayerActivity/.test(front()), backShown: back?.shown === true, backPictured: back?.pictured === true };
  });

  await scenario('home', async () => {
    adb('shell', 'input', 'keyevent', '3');
    await sleep(1500);
    const left = !front().includes(APP);
    const streamingWhileAway = await channelsFetchedOver(3000);
    adb('shell', 'am', 'start', '-n', `${APP}/app.tvinto.MainActivity`);
    await sleep(3000);
    return { leftTheApp: left, channelsStreamingWhileAway: streamingWhileAway, windowAfterReturn: await native() };
  });

  await scenario('standby', async () => {
    // The television sent to standby while the preview plays. (Its screen
    // saver never comes over a playing preview: the video keeps the screen on.)
    await guide();
    if (!(await native())) {
      await page(`document.querySelector('[data-focus-key^="guide-"]').focus(), 1`);
      await sleep(200);
      await ok(ON_CHANNEL, 'a channel');
      await until('!!JSON.parse(window.TvintoPreview.where() ?? "null")?.pictured', 20000);
    }
    const playing = (await native())?.pictured === true;
    adb('shell', 'input', 'keyevent', '223');
    await sleep(2000);
    const streamingInStandby = await channelsFetchedOver(3000);
    adb('shell', 'input', 'keyevent', '224');
    await sleep(3000);
    return { playingBefore: playing, channelsStreamingInStandby: streamingInStandby, windowAfterWaking: await native() };
  });

  ws.close();
  const failed = results.filter(r => r.wrong > 0);
  console.log(failed.length ? `WRONG FRAMES in: ${failed.map(r => r.name).join(', ')}` : 'every frame right');
  process.exit(failed.length ? 1 : 0);
}

main().catch(error => {
  console.error(error.message);
  process.exit(2);
});
