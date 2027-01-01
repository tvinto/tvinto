import { LANGUAGE_CHOICES } from '../languages';
import { copyLanguage } from '../tmdb/copies';
import { followedLanguages } from '../tmdb/myLanguages';
import { SPORT_IDS, SportId, isSportId } from './sports';

/**
 * What a person chose for the Sport page (SETTING_KEYS.sport), an account
 * setting: the sports they follow, which the page keeps to, in this order (none for every one), and the
 * languages of the channels it offers.
 */
export interface SportSettings {
  follow: SportId[];
  /** null: the person's own languages (shared/languages.ts). Empty: every language. */
  languages: string[] | null;
}

export function readSportSettings(raw: string | null | undefined): SportSettings {
  const { follow, languages } = parsedObject(raw);
  const codes = Array.isArray(languages)
    ? [...new Set(languages.filter((code): code is string => (LANGUAGE_CHOICES as readonly unknown[]).includes(code)))]
    : null;
  return {
    follow: Array.isArray(follow) ? [...new Set(follow.filter(isSportId))] : [],
    // A list of nothing but codes unknown here is no choice; an empty one is every language.
    languages: codes && (codes.length || !(languages as unknown[]).length) ? codes : null
  };
}

function parsedObject(raw: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || 'null') as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Every sport, in the order they come in: the same as following none in particular, and stored as that. */
export const isEverySport = (follow: readonly SportId[]): boolean => SPORT_IDS.length === follow.length && SPORT_IDS.every((sport, at) => follow[at] === sport);

/** The value to store, which also says the person has been asked, even when they chose nothing. */
export const writeSportSettings = ({ follow, languages }: SportSettings): string =>
  JSON.stringify({ follow, ...(languages ? { languages } : {}), asked: true });

/** Whether the sports followed have been asked about, as the Sport page does the first time it is opened. */
export const sportAsked = (raw: string | null | undefined): boolean => parsedObject(raw)['asked'] === true;

/**
 * Whether a channel is in one of these languages, by the tag in front of its
 * name or its category's. One that says nothing is kept: hiding it would hide
 * a channel nobody can find out about. Croatian keeps Serbian and Bosnian, as
 * everywhere (followedLanguages).
 */
export function channelInLanguages(name: string, category: string, languages: readonly string[]): boolean {
  const language = copyLanguage(name, category);
  return !languages.length || !language || followedLanguages(languages).has(language);
}
