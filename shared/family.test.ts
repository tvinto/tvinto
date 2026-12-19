import { FamilyMember, memberCalled, nameOf, readPersonName } from './family';

describe('a name somebody is shown by', () => {
  it('takes spaces and any language, tidied', () => {
    expect(readPersonName('  Tata   Željko ')).toBe('Tata Željko');
    expect(readPersonName('Z\u030celjko')).toBe('Željko');
    expect(readPersonName('Бака')).toBe('Бака');
  });

  it('counts letters, not bytes, up to 32', () => {
    expect(readPersonName('ž'.repeat(32))).not.toBeNull();
    expect(readPersonName('ž'.repeat(33))).toBeNull();
  });

  it('refuses one with nothing to read in it, or that would turn text around', () => {
    for (const bad of ['', ' ', '...', 'a\nb', 'a\u202eb', undefined, 5]) {
      expect(readPersonName(bad)).toBeNull();
    }
  });

  it('is the username without one', () => {
    expect(nameOf({ username: 'ana' })).toBe('ana');
    expect(nameOf({ username: 'ana', displayName: 'Teta Ana' })).toBe('Teta Ana');
  });
});

describe('the member a typed name means', () => {
  const members = [
    { username: 'ana', displayName: null },
    { username: 'home-1', displayName: 'Mama' },
    { username: 'mama2', displayName: 'Mama' },
    { username: 'home-3', displayName: 'Tata Željko' }
  ] as FamilyMember[];

  it('is found by either name, whatever its case', () => {
    expect(memberCalled(members, 'ANA').username).toBe('ana');
    expect(memberCalled(members, ' tata željko ').username).toBe('home-3');
  });

  it('is asked for by username when two share a name', () => {
    expect(() => memberCalled(members, 'mama')).toThrow('home-1, mama2');
    expect(memberCalled(members, 'mama2').username).toBe('mama2');
    expect(() => memberCalled(members, 'eve')).toThrow('Nobody called "eve"');
  });
});
