import { copyLanguage } from './copies';

/**
 * "Only Croatian and ex-YU" (SETTING_KEYS.croatianOnly), a profile's own
 * setting: TMDB's rows offer only what someone who reads only Croatian can
 * follow without subtitles (owner, 6 December, for their father's profile).
 */

/** TMDB's codes for the languages made in the former Yugoslavia. */
export const EX_YU_LANGUAGES: readonly string[] = ['hr', 'sr', 'bs', 'sh', 'sl', 'mk', 'cnr'];

export const croatianOnly = (value: string | null | undefined): boolean => value === 'on';
export const croatianOnlyValue = (on: boolean): string => (on ? 'on' : 'off');

/**
 * Whether a title is kept: made in an ex-YU language, or with a copy that
 * "Choose a copy" labels Hrvatski -- the same test, by its name's tag or its
 * category's. Never by opening a stream: the provider allows one connection.
 */
export function followsInCroatian(originalLanguage: string | undefined, copies: readonly { name: string; category?: string }[]): boolean {
  return EX_YU_LANGUAGES.includes(originalLanguage ?? '') || copies.some(copy => copyLanguage(copy.name, copy.category) === 'hr');
}

/** The person's languages with Croatian first, so Play and the copy list start with the Hrvatski copy. */
export const croatianFirst = (languages: readonly string[]): string[] => ['hr', ...languages.filter(language => language !== 'hr')];
