import { EX_YU_LANGUAGES, croatianFirst, croatianOnly, croatianOnlyValue, followsInCroatian } from './exYu';

describe('followsInCroatian', () => {
  const english = [{ name: '|EN| Dune Part Two (2024)', category: 'MOVIES 4K' }];

  it.each(['hr', 'sr', 'bs', 'sh', 'sl', 'mk', 'cnr'])('keeps a title made in %s', language => {
    expect(followsInCroatian(language, english)).toBe(true);
  });

  it('knows every ex-YU language the rule names', () => {
    expect([...EX_YU_LANGUAGES].sort()).toEqual(['bs', 'cnr', 'hr', 'mk', 'sh', 'sl', 'sr']);
  });

  it('keeps a title with a Hrvatski copy by its name tag', () => {
    expect(followsInCroatian('en', [...english, { name: 'HR - Dune Part Two', category: 'MOVIES' }])).toBe(true);
  });

  it('keeps a title with a Hrvatski copy by its category tag', () => {
    expect(followsInCroatian('en', [{ name: 'Dune Part Two (2024)', category: '|EX-YU| STRANI FILMOVI' }])).toBe(true);
  });

  it('drops an English-only title', () => {
    expect(followsInCroatian('en', english)).toBe(false);
    expect(followsInCroatian(undefined, [{ name: 'Dune' }])).toBe(false);
  });

  it('does not count a Slovenian copy as Croatian', () => {
    expect(followsInCroatian('en', [{ name: 'SI - Dune' }])).toBe(false);
  });
});

describe('the setting', () => {
  it('is off unless on', () => {
    expect(croatianOnly(croatianOnlyValue(true))).toBe(true);
    expect(croatianOnly(croatianOnlyValue(false))).toBe(false);
    expect(croatianOnly(null)).toBe(false);
  });

  it('puts Croatian first among the languages', () => {
    expect(croatianFirst(['en', 'hr', 'de'])).toEqual(['hr', 'en', 'de']);
    expect(croatianFirst(['en'])).toEqual(['hr', 'en']);
  });
});
