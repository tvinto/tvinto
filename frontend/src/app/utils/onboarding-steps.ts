/**
 * The first launch's steps (OnboardingComponent), apart from the component so
 * they can be checked without one.
 */
export type OnboardingStep = 'welcome' | 'provider' | 'guide' | 'tmdb' | 'startup' | 'done';

export interface OnboardingDevice {
  /** A television gets Starting up; the others do not. */
  television: boolean;
  /**
   * Whether the TMDB step is there: only with no key from anywhere (the
   * person's, the sync service's, the one an official build carries), or
   * once it has been reached, so the count does not move under the person.
   */
  asksForTmdbKey: boolean;
}

/** The numbered steps after Welcome. */
export function numberedSteps(device: OnboardingDevice): OnboardingStep[] {
  return ['provider', 'guide', ...(device.asksForTmdbKey ? (['tmdb'] as const) : []), ...(device.television ? (['startup'] as const) : []), 'done'];
}

/** The step after `from` (Continue and Skip alike), or before it (Back); the guide is passed by without a provider. */
export function stepBeside(numbered: OnboardingStep[], from: OnboardingStep, direction: 1 | -1, hasProvider: boolean): OnboardingStep {
  const order: OnboardingStep[] = ['welcome', ...numbered];
  let at = order.indexOf(from) + direction;
  // Nothing to read a guide for without a provider.
  if (order[at] === 'guide' && !hasProvider) {
    at += direction;
  }
  return order[Math.min(Math.max(at, 0), order.length - 1)];
}
