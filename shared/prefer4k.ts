/**
 * "Prefer 4K" (Account, Playback; SETTING_KEYS.prefer4k): whether Play and
 * Choose a copy start with a 4K copy. A profile's own account setting since
 * card 61, so setting up a family member sets theirs. On unless 'off'.
 */
export const prefers4kSetting = (value: string | null | undefined): boolean => value !== 'off';
export const prefer4kValue = (on: boolean): string => (on ? 'on' : 'off');

/** Where card 56 kept it on each device; read once, to move it to the account. */
export const PREFER_4K_DEVICE_KEY = 'xtream.prefer4k';

/**
 * What a device's old Prefer 4K writes to its account: 'off' when the device
 * had it off and the account holds nothing yet, otherwise nothing -- never
 * over a value the account already has.
 */
export const migratedPrefer4k = (device: string | null, account: string | null): string | null =>
  device === 'off' && account === null ? 'off' : null;
