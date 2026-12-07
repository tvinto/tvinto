/**
 * "Not now" on Guides' download offer, one guide at a time (card 59).
 *
 * Kept on this device, as the offer is about this device's copy: another
 * device that has the guide, or wants it, is not asked.
 */
export const NOT_NOW_KEY = 'tvinto_guides_not_now';

/** The guides declined here, by source id. */
export function readNotNow(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    const held = JSON.parse(storage.getItem(NOT_NOW_KEY) ?? '[]') as unknown;
    return Array.isArray(held) ? held.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * The declined ids still worth remembering: those of guides the account still
 * has. One removed and added again later is offered again.
 */
export function keepNotNow(declined: readonly string[], sourceIds: readonly string[]): string[] {
  const present = new Set(sourceIds);
  return declined.filter(id => present.has(id));
}

export function writeNotNow(storage: Pick<Storage, 'setItem'>, declined: readonly string[]): void {
  try {
    storage.setItem(NOT_NOW_KEY, JSON.stringify([...new Set(declined)]));
  } catch {
    // Storage unavailable: the offer comes back next visit, as it used to.
  }
}

/**
 * Where focus goes once the offer at `index` is gone: the row now in its
 * place, the one before if it was the last, or null when none is left.
 */
export function focusAfterNotNow(index: number, remaining: number): number | null {
  return remaining === 0 ? null : Math.min(index, remaining - 1);
}
