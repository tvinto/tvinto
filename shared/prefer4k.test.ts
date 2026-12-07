import { migratedPrefer4k, prefer4kValue, prefers4kSetting } from './prefer4k';

describe('Prefer 4K', () => {
  it('is on unless the account says off', () => {
    expect(prefers4kSetting(null)).toBe(true);
    expect(prefers4kSetting(prefer4kValue(true))).toBe(true);
    expect(prefers4kSetting(prefer4kValue(false))).toBe(false);
  });

  it("moves a device's off to an account that has no value", () => {
    expect(migratedPrefer4k('off', null)).toBe('off');
  });

  it('never overwrites what the account has', () => {
    expect(migratedPrefer4k('off', 'on')).toBeNull();
    expect(migratedPrefer4k('off', 'off')).toBeNull();
  });

  it('writes nothing for a device that had it on or never set it', () => {
    expect(migratedPrefer4k('on', null)).toBeNull();
    expect(migratedPrefer4k(null, null)).toBeNull();
  });
});
