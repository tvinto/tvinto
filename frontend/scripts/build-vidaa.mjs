// The build for VIDAA televisions (Hisense, Toshiba): node scripts/build-vidaa.mjs
//
// The same web app, in dist/vidaa, with three differences: config.js says what
// it runs on (services/native/vidaa.ts), scripts and styles are written for
// the older Chromium in these sets, and pages come with it -- test.html,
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
const { build } = require('esbuild');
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

/** One colour as the oldest set can read it. */
function plainColour(value) {
  const { code } = transform({ filename: 'colour.css', code: Buffer.from(`a{color:${value}}`), minify: true, targets: { chrome: OLDEST << 16 } });
  const colour = /color:([^;}]+)/.exec(code.toString())[1];
  if (/color-mix|var\(/.test(colour)) {
    throw new Error(`Not a colour that can be worked out here: ${value}`);
  }
  return colour;
}

/**
 * Colours mixed here, for Chromium before 111, which has no color-mix() and
 * falls back to the colour unmixed: a quiet button came out as solid as its
 * own label. Each mix of theme colours becomes a property of its own, worked
 * out once for the light theme and once for the dark.
 */
const withoutMixes = {
  postcssPlugin: 'without-mixes',
  Once: root => {
    const light = new Map();
    const dark = new Map();
    root.walkDecls(/^--/, decl => {
      const { selector, parent } = decl.parent;
      if (parent !== root) {
        return;
      }
      if (/^:root(,\s*:host)?$/.test(selector)) {
        light.set(decl.prop, decl.value);
      } else if (selector === ':root.dark') {
        dark.set(decl.prop, decl.value);
      }
    });
    const filledIn = (mix, themes) => {
      let value = mix;
      for (let depth = 0; depth < 5 && value.includes('var('); depth++) {
        value = value.replace(/var\((--[\w-]+)\)/g, (_, name) => {
          const found = themes.map(theme => theme.get(name)).find(Boolean);
          if (!found) {
            throw new Error(`No theme colour called ${name}`);
          }
          return found;
        });
      }
      return plainColour(value);
    };
    // Tailwind's own guard, around the mixed colour that follows its plain fallback.
    root.walkAtRules('supports', rule => {
      if (/^\(color:\s*color-mix\(/.test(rule.params) && !/currentcolor/i.test(rule.toString())) {
        rule.replaceWith(rule.nodes);
      }
    });
    const mixes = new Map();
    root.walkDecls(decl => {
      if (!/color-mix\(/.test(decl.value) || /currentcolor/i.test(decl.value)) {
        return;
      }
      decl.value = decl.value.replace(/color-mix\((?:[^()]|\([^()]*\))*\)/g, mix => {
        const key = mix.replace(/\s*,\s*/g, ',');
        if (!mixes.has(key)) {
          mixes.set(key, `--mix-${mixes.size}`);
        }
        return `var(${mixes.get(key)})`;
      });
    });
    for (const [selector, themes] of [[':root', [light]], [':root.dark', [dark, light]]]) {
      const rule = postcss.rule({ selector });
      for (const [mix, prop] of mixes) {
        rule.append({ prop, value: filledIn(mix, themes) });
      }
      root.append(rule);
    }
  }
};

/** The translate property as a transform, for Chromium before 104. */
const withoutTranslate = {
  postcssPlugin: 'without-translate',
  Once: root => {
    root.walkDecls('translate', decl => {
      if (decl.parent.parent.name !== 'keyframes' && !decl.parent.some(other => other.prop === 'transform')) {
        decl.replaceWith({ prop: 'transform', value: `translate(${postcss.list.space(decl.value).join(', ')})` });
      }
    });
  }
};

for (const name of readdirSync(out).filter(file => file.endsWith('.css'))) {
  // A television has no address bar that comes and goes, so dvh is vh.
  const css = readFileSync(join(out, name), 'utf8').replace(/(\d)(?:dvh|svh|lvh)\b/g, '$1vh');
  const flat = await postcss([withoutLayers, withoutMixes, withoutTranslate]).process(css, { from: undefined });
  const { code } = transform({ filename: name, code: Buffer.from(flat.css), minify: true, targets: { chrome: OLDEST << 16 } });
  writeFileSync(join(out, name), code);
}

writeFileSync(
  join(out, 'config.js'),
  `${readFileSync(join(out, 'config.js'), 'utf8')}// Which television this copy is for (services/native/vidaa.ts).
window.__TVINTO_PLATFORM__ = 'vidaa';
// Missing from the older Chromium in these sets: before 98, 93, 92 and 103.
window.structuredClone = window.structuredClone || function (value) { return value === undefined ? value : JSON.parse(JSON.stringify(value)); };
Object.hasOwn = Object.hasOwn || function (object, key) { return Object.prototype.hasOwnProperty.call(object, key); };
[Array, String].forEach(function (type) {
  if (!type.prototype.at) {
    Object.defineProperty(type.prototype, 'at', {
      configurable: true,
      writable: true,
      value: function (index) { var at = Math.trunc(index) || 0; return this[at < 0 ? this.length + at : at]; }
    });
  }
});
AbortSignal.timeout = AbortSignal.timeout || function (ms) {
  var controller = new AbortController();
  setTimeout(function () { controller.abort(); }, ms);
  return controller.signal;
};
`
);

for (const page of ['test.html', 'tile.html', 'film.html']) {
  copyFileSync(join(root, 'vidaa', page), join(out, page));
}
// The page a static host answers an address of the app's own with (surge.sh's name for it).
copyFileSync(join(out, 'index.html'), join(out, '200.html'));
// film.html tries the app's own way of playing a file the television does not take.
await build({
  stdin: { contents: "export { RemuxedFilm } from './vidaaRemux';", resolveDir: join(root, 'src', 'app', 'services', 'native') },
  bundle: true,
  format: 'iife',
  globalName: 'Remux',
  target: `chrome${OLDEST}`,
  minify: true,
  outfile: join(out, 'remux.js')
});
copyFileSync(join(root, 'node_modules', 'hls.js', 'dist', 'hls.min.js'), join(out, 'hls.min.js'));
copyFileSync(join(root, 'node_modules', 'mpegts.js', 'dist', 'mpegts.js'), join(out, 'mpegts.js'));
console.info('dist/vidaa: ready to serve over http');
