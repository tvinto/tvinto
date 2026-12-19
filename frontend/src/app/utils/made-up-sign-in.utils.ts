import { toBase64 } from '@shared/auth/accountKeys';

/**
 * The username and password of somebody in the household, who is picked by
 * name and never types either. Nobody is shown them, and the password is
 * dropped as soon as the account's keys are derived from it.
 */

/** 256 bits: nothing anybody could guess. */
export const madeUpPassword = (): string => toBase64(crypto.getRandomValues(new Uint8Array(32)));

/** Fits the username rule (worker/src/accounts.ts), and is nobody else's: 104 bits. */
export const madeUpUsername = (): string =>
  `home-${[...crypto.getRandomValues(new Uint8Array(13))].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
