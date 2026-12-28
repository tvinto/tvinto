// The build for VIDAA televisions (Hisense, Toshiba): node scripts/build-vidaa.mjs
//
// The same web app, in dist/vidaa, with three differences: config.js says what
// it runs on (services/native/vidaa.ts), scripts and styles are written for
// the older Chromium in these sets, and two pages come with it -- test.html,
// which says what a set can do, and tile.html, which makes a tile's address.
//
// It has to be served over plain http: a page from https may not load from an
// http provider. A tile keeps its address for good, so that must not change.
import { execFileSync } from 'child_process';
import { copyFileSync, cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'vidaa');
const require = createRequire(import.meta.url);
const { transform } = require('lightningcss');
const postcss = require('postcss');

/** VIDAA 5 and 6 run Chromium 88, 7 to 9 run 100 to 111. */
const OLDEST = 88;

execFileSync(process.execPath, [join(root, 'scripts', 'write-config.mjs')], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, [join(root, 'scripts', 'build-phone-page.mjs')], { cwd: root, stdio: 'inherit' });
execFileSync(process.execPath, [join(root, 'node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'build', '--output-path', 'dist/vidaa-build'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, BROWSERSLIST: `chrome ${OLDEST}`, NG_CLI_ANALYTICS: 'false' }
});
rmSync(out, { recursive: true, force: true });
cpSync(join(root, 'dist', 'vidaa-build', 'browser'), out, { recursive: true });
rmSync(join(root, 'dist', 'vidaa-build'), { recursive: true, force: true });

/**
 * Layers opened out, for Chromium before 99, which skips everything inside
 * one: their rules first in the file, a layer at a time, so that everything
 * outside a layer still wins. A polyfill that raises the rest above them does
 * not do: the components' styles are not in this file, and lost to the reset.
 */
const LAYERS = ['properties', 'theme', 'base', 'components', 'utilities'];
const withoutLayers = {
  postcssPlugin: 'without-layers',
  Once: root => {
    const rules = new Map(LAYERS.map(name => [name, []]));
    root.walkAtRules('layer', rule => {
      if (rule.nodes) {
        const held = rules.get(rule.params);
        if (!held) {
          throw new Error(`An unknown layer in the stylesheet: ${rule.params}`);
        }
        held.push(...rule.nodes);
      }
      rule.remove();
    });
    root.prepend(...LAYERS.flatMap(name => rules.get(name)));
  }
};

for (const name of readdirSync(out).filter(file => file.endsWith('.css'))) {
  // A television has no address bar that comes and goes, so dvh is vh.
  const css = readFileSync(join(out, name), 'utf8').replace(/(\d)(?:dvh|svh|lvh)\b/g, '$1vh');
  const flat = await postcss([withoutLayers]).process(css, { from: undefined });
  const { code } = transform({ filename: name, code: Buffer.from(flat.css), minify: true, targets: { chrome: OLDEST << 16 } });
  writeFileSync(join(out, name), code);
}

writeFileSync(
  join(out, 'config.js'),
  `${readFileSync(join(out, 'config.js'), 'utf8')}// Which television this copy is for (services/native/vidaa.ts).
window.__TVINTO_PLATFORM__ = 'vidaa';
// Missing from Chromium before 98.
window.structuredClone = window.structuredClone || function (value) { return value === undefined ? value : JSON.parse(JSON.stringify(value)); };
`
);

for (const page of ['test.html', 'tile.html']) {
  copyFileSync(join(root, 'vidaa', page), join(out, page));
}
// The page a static host answers an address of the app's own with (surge.sh's name for it).
copyFileSync(join(out, 'index.html'), join(out, '200.html'));
copyFileSync(join(root, 'node_modules', 'hls.js', 'dist', 'hls.min.js'), join(out, 'hls.min.js'));
copyFileSync(join(root, 'node_modules', 'mpegts.js', 'dist', 'mpegts.js'), join(out, 'mpegts.js'));
console.info('dist/vidaa: ready to serve over http');
