/**
 * Long work on the page's own thread, a piece at a time.
 *
 * A television's processor takes ten times as long as a computer's over the
 * same loop, and nothing answers the remote until it is done. The function
 * returned here is awaited between pieces: it lets the page through once the
 * work has gone on for as long as nobody notices, and otherwise costs nothing.
 */
const LONGEST_MS = 10;

export const breather = (): (() => Promise<void>) => {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < LONGEST_MS) {
      return;
    }
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    since = performance.now();
  };
};
