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

const PREFER_4K_KEY = 'xtream.prefer4k';

/**
 * "Prefer 4K" (Account, This device): whether Play and Choose a copy start
 * with a 4K copy. Per device, as Display size is: it depends on the screen
 * and the connection, not on the person. On unless switched off here.
 */
const fourK = signal(readPrefer4k());

function readPrefer4k(): boolean {
  try {
    return localStorage.getItem(PREFER_4K_KEY) !== 'off';
  } catch {
    return true;
  }
}

export const prefers4k = (): boolean => fourK();

export function setPrefers4k(on: boolean): void {
  fourK.set(on);
  try {
    localStorage.setItem(PREFER_4K_KEY, on ? 'on' : 'off');
  } catch {
    // Storage unavailable: holds for this launch.
  }
}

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
