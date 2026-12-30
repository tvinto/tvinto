import { app } from 'electron';

/**
 * Whether this is the test app (electron-builder.test.config.js): "Tvinto
 * Test", run beside the installed app and never touching it. Its data is its
 * own by its name (%APPDATA%\\Tvinto Test); besides that it takes no update,
 * no tvinto:// links, not the local API's port, and records into a folder of
 * its own.
 */
export const isTestApp = (): boolean => app.isPackaged && app.getName() === 'Tvinto Test';
