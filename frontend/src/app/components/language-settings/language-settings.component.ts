import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LANGUAGES_MAX, LANGUAGE_CHOICES } from '@shared/languages';
import { DESCRIPTION_LANGUAGES, DescriptionLanguage } from '@shared/tmdb/describe';
import { myLanguagesOnlyValue } from '@shared/tmdb/myLanguages';
import { SETTING_KEYS } from '@shared/types';
import { ChoicePanelService } from '../../ui/choice-panel.service';
import { ChoiceSettingRowComponent } from '../../ui/choice-setting-row.component';
import { SettingGroupComponent, SettingRowComponent } from '../../ui/setting-row.component';
import { LanguagePickerComponent } from '../language-picker/language-picker.component';
import { AccountService } from '../../services/account.service';
import { DescriptionsService } from '../../services/descriptions.service';
import { LanguageService } from '../../services/language.service';
import { LanguagesService } from '../../services/languages.service';
import { PlayerPreferencesService } from '../../services/player-preferences.service';
import { PopularService } from '../../services/popular.service';
import { SettingsService } from '../../services/settings.service';
import { TPipe } from '../../pipes/t.pipe';
import { LANGUAGES, t } from '../../utils/i18n';
import { languageNames } from '../../utils/languages';

/**
 * The languages offered for subtitles and audio, as the players are asked for
 * them: an ISO 639 code, or empty for none in particular. The ones this
 * provider's line-up carries, and the few a viewer here is likely to want
 * next; a free text field would take codes nobody remembers.
 */
const TRACK_LANGUAGES = ['', 'hr', 'en', 'sr', 'bs', 'sl', 'de', 'it', 'fr', 'es'] as const;

/**
 * Every language there is to set, in one place: the app's, the person's own
 * (which copy of a film or show comes first, up to three in order), and those
 * of the sound, the subtitles and the descriptions. They were in five groups
 * on two pages (1 January).
 */
@Component({
  selector: 'app-language-settings',
  standalone: true,
  imports: [TPipe, ChoiceSettingRowComponent, SettingGroupComponent, SettingRowComponent, LanguagePickerComponent],
  host: { class: 'contents' },
  template: `
    <app-setting-group data-language-settings>
      <!-- This device's own, so not while setting a member up. -->
      @if (accounts.profileScope() !== 'setup') {
        <app-language-picker [label]="'language.app' | t" />
      }
      <app-setting-row
        [label]="'yourLanguages.title' | t"
        [sub]="'yourLanguages.sub' | t"
        [value]="yours.names()"
        focusKey="your-languages"
        (activate)="chooseYours()"
        data-your-languages
      />
      <app-setting-row
        [label]="'myLanguages.title' | t"
        [sub]="'myLanguages.body' | t: { count: yours.languages().length, languages: yours.names() }"
        kind="switch"
        [checked]="popular.myLanguagesOnly()"
        focusKey="my-languages-only"
        (activate)="toggleMyLanguages()"
        data-my-languages-only
      />
    </app-setting-group>

    <app-setting-group [heading]="'language.watching' | t" data-watching-languages>
      <app-choice-setting-row
        [label]="'subs.audioLanguage' | t"
        [choices]="trackChoices()"
        [value]="player().audioLanguage"
        (chosen)="preferences.update({ audioLanguage: $event })"
        focusKey="subs-audio"
      />
      <app-choice-setting-row
        [label]="'subs.subtitleLanguage' | t"
        [choices]="trackChoices()"
        [value]="player().subtitleLanguage"
        (chosen)="preferences.update({ subtitleLanguage: $event })"
        focusKey="subs-language"
      />
      <app-choice-setting-row
        [label]="'describe.title' | t"
        [choices]="descriptionChoices()"
        [value]="descriptions.language()"
        (chosen)="descriptions.setLanguage($event)"
        focusKey="describe-language"
      />
    </app-setting-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LanguageSettingsComponent {
  readonly accounts = inject(AccountService);
  readonly yours = inject(LanguagesService);
  readonly popular = inject(PopularService);
  readonly descriptions = inject(DescriptionsService);
  readonly preferences = inject(PlayerPreferencesService);
  private readonly settings = inject(SettingsService);
  private readonly appLanguage = inject(LanguageService);
  private readonly panels = inject(ChoicePanelService);

  readonly player = this.preferences.preferences;
  readonly trackChoices = computed(() => TRACK_LANGUAGES.map(code => ({ value: code as string, label: t(`languages.${code || 'any'}`) })));

  /**
   * The provider's, English, the app's own language and the person's own --
   * and whatever is chosen now, if it is another.
   */
  readonly descriptionChoices = computed(() => {
    const shown = new Set<string>(['provider', 'en', this.appLanguage.current(), this.descriptions.language(), ...this.yours.languages()]);
    return (DESCRIPTION_LANGUAGES as readonly DescriptionLanguage[])
      .filter(choice => shown.has(choice))
      .map(choice => ({
        value: choice,
        label: choice === 'provider' || choice === 'en' ? t('describe.choice.' + choice) : LANGUAGES.find(language => language.id === choice)?.label ?? choice
      }));
  });

  /** The chosen first, so what is set now is on screen when the panel opens. */
  async chooseYours(): Promise<void> {
    const name = languageNames();
    const now = this.yours.languages();
    const codes: string[] = [...now, ...LANGUAGE_CHOICES.filter(code => !now.includes(code))];
    const chosen = await this.panels.chooseMany(
      t('yourLanguages.title'),
      codes.map(code => ({ value: code, label: name(code) })),
      now,
      { note: t('yourLanguages.pick'), max: LANGUAGES_MAX }
    );
    if (chosen && chosen.join() !== now.join()) {
      this.yours.save(chosen);
    }
  }

  /** "Only titles in my languages": this profile's own (SETTING_KEYS.myLanguagesOnly). */
  toggleMyLanguages(): void {
    this.settings.set(SETTING_KEYS.myLanguagesOnly, myLanguagesOnlyValue(!this.popular.myLanguagesOnly()));
  }
}
