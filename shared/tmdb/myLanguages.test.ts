import { followedLanguages, inMyLanguages, myLanguagesOnly, myLanguagesOnlyValue } from './myLanguages';

describe('inMyLanguages', () => {
  const english = [{ name: '|EN| Dune Part Two (2024)', category: 'MOVIES 4K' }];

  it('keeps a Bulgarian original and a title with a BG copy, and drops an English one, for Bulgarian', () => {
    expect(inMyLanguages(['bg'], 'bg', english)).toBe(true);
    expect(inMyLanguages(['bg'], 'en', [...english, { name: 'BG: Dune Part Two' }])).toBe(true);
    expect(inMyLanguages(['bg'], 'en', english)).toBe(false);
  });

  it.each(['hr', 'sr', 'bs', 'sh', 'cnr', 'sl', 'mk'])('keeps a title made in %s for Hrvatski', language => {
    expect(inMyLanguages(['hr'], language, english)).toBe(true);
  });

  it('keeps a title with a Hrvatski copy by its name tag or its category tag', () => {
    expect(inMyLanguages(['hr'], 'en', [...english, { name: 'HR - Dune Part Two', category: 'MOVIES' }])).toBe(true);
    expect(inMyLanguages(['hr'], 'en', [{ name: 'Dune Part Two (2024)', category: '|EX-YU| STRANI FILMOVI' }])).toBe(true);
  });

  it('keeps a Serbian original for Serbian, and an EX-YU copy too', () => {
    expect(inMyLanguages(['sr'], 'sr', english)).toBe(true);
    expect(inMyLanguages(['sr'], 'en', [{ name: 'EX-YU: Dune' }])).toBe(true);
  });

  it('keeps either of two chosen languages', () => {
    expect(inMyLanguages(['de', 'bg'], 'de', english)).toBe(true);
    expect(inMyLanguages(['de', 'bg'], 'en', [{ name: 'BG - Dune' }])).toBe(true);
    expect(inMyLanguages(['de', 'bg'], 'fr', english)).toBe(false);
  });

  it('keeps nothing with no language chosen', () => {
    expect(inMyLanguages([], 'hr', [{ name: 'HR - Dune' }])).toBe(false);
  });

  it('does not count a Slovenian copy for Bulgarian, nor a Hrvatski one for Slovenian', () => {
    expect(inMyLanguages(['bg'], 'en', [{ name: 'SI - Dune' }])).toBe(false);
    expect(inMyLanguages(['sl'], 'en', [{ name: 'HR - Dune' }])).toBe(false);
  });

  it('counts Czech and Slovak together, and Norwegian by either code', () => {
    expect(inMyLanguages(['cs'], 'sk', english)).toBe(true);
    expect(inMyLanguages(['nb'], 'no', english)).toBe(true);
  });

  it('drops a title with no language', () => {
    expect(inMyLanguages(['hr'], undefined, [{ name: 'Dune' }])).toBe(false);
  });
});

describe('the setting', () => {
  it('is off unless on', () => {
    expect(myLanguagesOnly(myLanguagesOnlyValue(true))).toBe(true);
    expect(myLanguagesOnly(myLanguagesOnlyValue(false))).toBe(false);
    expect(myLanguagesOnly(null)).toBe(false);
  });

  it('follows each language once', () => {
    expect([...followedLanguages(['hr', 'sr'])].sort()).toEqual(['bs', 'cnr', 'hr', 'mk', 'sh', 'sl', 'sr']);
    expect([...followedLanguages(['fr'])]).toEqual(['fr']);
  });
});
