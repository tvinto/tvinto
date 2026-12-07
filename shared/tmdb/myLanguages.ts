import { copyLanguage } from './copies';

/**
 * "Only titles in my languages" (SETTING_KEYS.myLanguagesOnly), a profile's
 * own setting: TMDB's rows offer only what the profile's Your languages can
 * follow without subtitles (owner, 6 and 7 December).
 */

/** What Croatian, Serbian, Bosnian and Montenegrin readers follow; Slovenian and Macedonian as card 52 kept them. */
const EX_YU = ['hr', 'sr', 'bs', 'sh', 'cnr', 'sl', 'mk'];

/**
 * Languages a reader of one follows as well, by TMDB's codes. Only the
 * clear cases; any language not here is followed alone.
 */
const ALSO_FOLLOWS: Record<string, readonly string[]> = {
  hr: EX_YU, sr: EX_YU, bs: EX_YU, sh: EX_YU, cnr: EX_YU,
  cs: ['cs', 'sk'], sk: ['cs', 'sk'],
  // One language: TMDB writes Norwegian 'no', the copy tags and Your languages 'nb'.
  nb: ['nb', 'no', 'nn'], no: ['nb', 'no', 'nn']
};

/** The chosen languages with every language their readers follow too. */
export const followedLanguages = (chosen: readonly string[]): Set<string> => new Set(chosen.flatMap(language => ALSO_FOLLOWS[language] ?? [language]));

export const myLanguagesOnly = (value: string | null | undefined): boolean => value === 'on';
export const myLanguagesOnlyValue = (on: boolean): string => (on ? 'on' : 'off');

/**
 * Whether a title is kept: made in a followed language, or with a copy that
 * "Choose a copy" labels with one -- by its name's tag or its category's.
 * Never by opening a stream: the provider allows one connection.
 */
export function inMyLanguages(chosen: readonly string[], originalLanguage: string | undefined, copies: readonly { name: string; category?: string }[]): boolean {
  const followed = followedLanguages(chosen);
  return followed.has(originalLanguage ?? '') || copies.some(copy => followed.has(copyLanguage(copy.name, copy.category)));
}
