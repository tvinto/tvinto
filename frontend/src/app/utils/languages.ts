import { signal } from '@angular/core';
import { defaultLanguages } from '@shared/languages';
import { currentLanguage, locale } from './i18n';

/** The account's chosen order, or null for the default; kept in step by LanguagesService. */
const chosen = signal<string[] | null>(null);

/**
 * The languages a person watches in, first first: which copy comes first
 * and which trailer opens (SETTING_KEYS.languages). Unchosen, the app's
 * language, then English.
 */
export const preferredLanguages = (): string[] => chosen() ?? defaultLanguages(currentLanguage());

export const setPreferredLanguages = (list: string[] | null): void => chosen.set(list);

/**
 * "Prefer 4K" (Account, Playback; SETTING_KEYS.prefer4k): whether Play and
 * Choose a copy start with a 4K copy. The account's, kept in step by
 * LanguagesService.
 */
const fourK = signal(true);

export const prefers4k = (): boolean => fourK();

export const setPrefers4k = (on: boolean): void => fourK.set(on);

/** Language codes as words, in the app's language, first letter up: "Hrvatski", "Arabic". */
export function languageNames(): (code: string) => string {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([locale()], { type: 'language' });
  } catch {
    names = null;
  }
  return code => {
    const name = names?.of(code) ?? code.toUpperCase();
    return name.charAt(0).toLocaleUpperCase(locale()) + name.slice(1);
  };
}
