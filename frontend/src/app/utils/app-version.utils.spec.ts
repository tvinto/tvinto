import { versionLabel } from './app-version.utils';

describe('versionLabel', () => {
  it.each([
    ['1.0.150', '1.0.150', '1.0.150'],
    ['1.0.150', '1.0.140', '1.0.150 (APK 1.0.140)'],
    ['1.0.139', null, '1.0.139']
  ])('%s in APK %s reads %s', (running, apk, expected) => {
    expect(versionLabel(running, apk)).toBe(expected);
  });
});
