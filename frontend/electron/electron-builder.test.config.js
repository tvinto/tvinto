/**
 * The test app for Windows: "Tvinto Test", to try a branch on a PC beside the
 * installed Tvinto. A zip to unpack and run, with nothing installed, no
 * updates and data of its own (src/testApp.ts). Never published.
 *
 *   npm run electron:test      (needs resources/mpv filled: fetch:mpv, build:player)
 */
const real = require('./electron-builder.config.js');

module.exports = {
  ...real,
  appId: 'app.tvinto.test',
  productName: 'Tvinto Test',
  extraMetadata: { name: 'tvinto-test', productName: 'Tvinto Test' },
  publish: null,
  artifactName: 'Tvinto-Test-${version}.${ext}',
  win: { ...real.win, target: 'zip' },
  nsis: undefined
};
