import { numberedSteps, stepBeside } from './onboarding-steps';

describe('numberedSteps', () => {
  it('has no TMDB step when a key is to be had', () => {
    expect(numberedSteps({ television: false, asksForTmdbKey: false })).toEqual(['provider', 'guide', 'done']);
    expect(numberedSteps({ television: true, asksForTmdbKey: false })).toEqual(['provider', 'guide', 'startup', 'done']);
  });

  it('asks for a key in a build with none, before Starting up', () => {
    expect(numberedSteps({ television: false, asksForTmdbKey: true })).toEqual(['provider', 'guide', 'tmdb', 'done']);
    expect(numberedSteps({ television: true, asksForTmdbKey: true })).toEqual(['provider', 'guide', 'tmdb', 'startup', 'done']);
  });
});

describe('stepBeside', () => {
  const withKey = numberedSteps({ television: true, asksForTmdbKey: false });
  const withoutKey = numberedSteps({ television: true, asksForTmdbKey: true });

  it('goes from the guide past where TMDB would be when a key is to be had', () => {
    expect(stepBeside(withKey, 'guide', 1, true)).toBe('startup');
    expect(stepBeside(withKey, 'startup', -1, true)).toBe('guide');
  });

  it('goes through TMDB, both ways, in a build with no key', () => {
    expect(stepBeside(withoutKey, 'guide', 1, true)).toBe('tmdb');
    expect(stepBeside(withoutKey, 'tmdb', 1, true)).toBe('startup');
    expect(stepBeside(withoutKey, 'startup', -1, true)).toBe('tmdb');
    expect(stepBeside(withoutKey, 'tmdb', -1, true)).toBe('guide');
  });

  it('passes the guide by without a provider', () => {
    expect(stepBeside(withKey, 'provider', 1, false)).toBe('startup');
    expect(stepBeside(withKey, 'startup', -1, false)).toBe('provider');
  });

  it('stops at Welcome and at the last step', () => {
    expect(stepBeside(withKey, 'welcome', -1, true)).toBe('welcome');
    expect(stepBeside(withKey, 'done', 1, true)).toBe('done');
  });
});
