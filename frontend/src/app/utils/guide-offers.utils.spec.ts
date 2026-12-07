import { NOT_NOW_KEY, focusAfterNotNow, keepNotNow, readNotNow, writeNotNow } from './guide-offers.utils';

function memory(): Storage {
  const held = new Map<string, string>();
  return {
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value)
  } as Storage;
}

describe('guide offers: Not now per guide', () => {
  it('remembers each declined guide on its own', () => {
    const storage = memory();
    writeNotNow(storage, ['b']);
    writeNotNow(storage, [...readNotNow(storage), 'c', 'c']);
    expect(readNotNow(storage)).toEqual(['b', 'c']);
  });

  it('reads nothing from a missing or broken value', () => {
    const storage = memory();
    expect(readNotNow(storage)).toEqual([]);
    storage.setItem(NOT_NOW_KEY, '{oops');
    expect(readNotNow(storage)).toEqual([]);
    storage.setItem(NOT_NOW_KEY, '[1,"a"]');
    expect(readNotNow(storage)).toEqual(['a']);
  });

  it('forgets a guide the account no longer has, so adding it again offers it again', () => {
    expect(keepNotNow(['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual(['a', 'c']);
  });

  it('moves focus to the next row, the previous for the last, none when the group is gone', () => {
    expect(focusAfterNotNow(1, 2)).toBe(1);
    expect(focusAfterNotNow(2, 2)).toBe(1);
    expect(focusAfterNotNow(0, 0)).toBeNull();
  });
});
