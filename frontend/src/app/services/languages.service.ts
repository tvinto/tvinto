import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { SETTING_KEYS } from '@shared/types';
import { readLanguages, writeLanguages } from '@shared/languages';
import { PREFER_4K_DEVICE_KEY, migratedPrefer4k, prefer4kValue, prefers4kSetting } from '@shared/prefer4k';
import { SettingsService } from './settings.service';
import { AccountService } from './account.service';
import { currentLanguage } from '../utils/i18n';
import { languageNames, preferredLanguages, setPreferredLanguages, setPrefers4k } from '../utils/languages';

/**
 * Your languages and Prefer 4K (Account, Playback): which copy is offered
 * first, account settings both. Keeps `preferredLanguages()` and
 * `prefers4k()` in step with them, for the code that orders copies without
 * injecting anything.
 */
@Injectable({ providedIn: 'root' })
export class LanguagesService {
  private readonly settings = inject(SettingsService);
  private readonly accounts = inject(AccountService);

  /** Whether the person has chosen, rather than taking the default. */
  readonly chosen = computed(() => !!this.settings.get(SETTING_KEYS.languages));

  readonly languages = computed(() => {
    const raw = this.settings.get(SETTING_KEYS.languages);
    return raw ? readLanguages(raw, currentLanguage()) : preferredLanguages();
  });

  /** The languages as words, "Hrvatski, English", in the app's language. */
  readonly names = computed(() => {
    const name = languageNames();
    return this.languages().map(name).join(', ');
  });

  /** Prefer 4K: this profile's, or the member's being set up. */
  readonly prefer4k = computed(() => prefers4kSetting(this.settings.get(SETTING_KEYS.prefer4k)));

  constructor() {
    effect(() => {
      const raw = this.settings.get(SETTING_KEYS.languages);
      setPreferredLanguages(raw ? readLanguages(raw, currentLanguage()) : null);
    });
    effect(() => setPrefers4k(this.prefer4k()));
    effect(() => {
      // Once the account's own values are here, and never into a member being set up.
      if ((this.settings.loaded() || !this.accounts.getToken()) && this.accounts.profileScope() !== 'setup') {
        untracked(() => this.moveDevicePrefer4k());
      }
    });
  }

  save(list: string[]): void {
    this.settings.set(SETTING_KEYS.languages, writeLanguages(list));
  }

  setPrefer4k(on: boolean): void {
    this.settings.set(SETTING_KEYS.prefer4k, prefer4kValue(on));
  }

  /** Card 56 kept Prefer 4K per device: an 'off' there goes to the account once, then is forgotten. */
  private moveDevicePrefer4k(): void {
    try {
      const value = migratedPrefer4k(localStorage.getItem(PREFER_4K_DEVICE_KEY), this.settings.get(SETTING_KEYS.prefer4k));
      if (value) {
        this.settings.set(SETTING_KEYS.prefer4k, value);
      }
      localStorage.removeItem(PREFER_4K_DEVICE_KEY);
    } catch {
      // Storage unavailable: nothing was kept on this device.
    }
  }
}
