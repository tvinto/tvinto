import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/** "1.0.150", or "1.0.150 (APK 1.0.140)" where the web app has updated past the APK it came in. */
export const versionLabel = (running: string, apk: string | null): string => (apk && apk !== running ? `${running} (APK ${apk})` : running);

/** The version in use here: the desktop app's own, or the web app's and its APK's. */
export async function appVersion(): Promise<string> {
  const page = window as { __TVINTO_VERSION__?: string; xtreamDesktop?: { errorReports?: { release?: string } } };
  const desktop = page.xtreamDesktop?.errorReports?.release?.split('@')[1];
  const apk = Capacitor.getPlatform() === 'android' ? await App.getInfo().then(info => info.version, () => null) : null;
  return versionLabel(desktop ?? page.__TVINTO_VERSION__ ?? '', apk);
}
