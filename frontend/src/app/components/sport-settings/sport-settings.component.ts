import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, output } from '@angular/core';
import { HlmButton } from '@spartan-ng/helm/button';
import { LANGUAGE_CHOICES } from '@shared/languages';
import { writeSportSettings } from '@shared/sport/settings';
import { SPORT_IDS, SportId } from '@shared/sport/sports';
import { ChoiceChipsComponent, OrderChipsComponent } from '../../ui/choice-chips.component';
import { SettingGroupComponent } from '../../ui/setting-row.component';
import { SportService } from '../../services/sport.service';
import { LanguagesService } from '../../services/languages.service';
import { TPipe } from '../../pipes/t.pipe';
import { languageNames } from '../../utils/languages';
import { t } from '../../utils/i18n';

type Whose = 'yours' | 'all' | 'chosen';

/**
 * The Sport page's settings, on the page itself and under Account: which
 * sports come first, and the languages of the channels it offers. Nothing
 * applies until Save, as for Your languages.
 */
@Component({
  selector: 'app-sport-settings',
  standalone: true,
  imports: [TPipe, HlmButton, ChoiceChipsComponent, OrderChipsComponent, SettingGroupComponent],
  host: { class: 'contents' },
  template: `
    <app-setting-group [heading]="'sport.settings' | t" data-sport-settings>
      <div class="setting-block flex flex-col gap-3">
        <p class="font-semibold">{{ 'sport.first' | t }}</p>
        <app-order-chips [label]="'sport.first' | t" [choices]="sports()" [values]="follow()" (valuesChange)="follow.set([...$event])" focusKey="sport" />
      </div>
      <div class="setting-block flex flex-col gap-3">
        <p class="font-semibold">{{ 'sport.channelLanguages' | t }}</p>
        <app-choice-chips [label]="'sport.channelLanguages' | t" [choices]="whoseChoices()" [value]="whose()" (valueChange)="whose.set($event ?? 'yours')" focusKey="sport-languages" />
        @if (whose() === 'chosen') {
          <app-order-chips [label]="'sport.channelLanguages' | t" [choices]="languages()" [values]="codes()" (valuesChange)="codes.set([...$event])" focusKey="sport-language" />
        }
        <p class="text-sm text-muted-foreground">{{ 'sport.untagged' | t }}</p>
      </div>
      @if (changed()) {
        <div class="setting-block flex flex-wrap items-center gap-3">
          <button hlmBtn variant="primary" size="sm" type="button" [disabled]="whose() === 'chosen' && !codes().length" (click)="save()" data-sport-save>{{ 'cat.save' | t }}</button>
          <button hlmBtn variant="quiet" size="sm" type="button" (click)="cancel()">{{ 'cat.cancel' | t }}</button>
          <span class="text-sm text-muted-foreground">{{ 'lock.age.unsaved' | t }}</span>
        </div>
      }
    </app-setting-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SportSettingsComponent {
  private readonly sport = inject(SportService);
  private readonly yours = inject(LanguagesService);

  /** Saved or cancelled, for the page that opened it. */
  readonly closed = output<void>();

  readonly follow = linkedSignal<SportId[]>(() => this.sport.settings().follow);
  readonly whose = linkedSignal<Whose>(() => {
    const languages = this.sport.settings().languages;
    return languages === null ? 'yours' : languages.length ? 'chosen' : 'all';
  });
  readonly codes = linkedSignal<string[]>(() => this.sport.settings().languages ?? []);

  private readonly draft = computed(() => ({
    follow: this.follow(),
    languages: this.whose() === 'yours' ? null : this.whose() === 'all' ? [] : this.codes()
  }));
  readonly changed = computed(() => writeSportSettings(this.draft()) !== writeSportSettings(this.sport.settings()));

  readonly sports = computed(() => SPORT_IDS.map(id => ({ value: id, label: t(`sport.names.${id}`) })));
  readonly languages = computed(() => {
    const name = languageNames();
    return LANGUAGE_CHOICES.map(code => ({ value: code as string, label: name(code) }));
  });
  readonly whoseChoices = computed<{ value: Whose; label: string }[]>(() => [
    { value: 'yours', label: t('sport.yourLanguages', { languages: this.yours.names() }) },
    { value: 'all', label: t('sport.allLanguages') },
    { value: 'chosen', label: t('sport.chosenLanguages') }
  ]);

  save(): void {
    this.sport.save(this.draft());
    this.closed.emit();
  }

  cancel(): void {
    const { follow, languages } = this.sport.settings();
    this.follow.set(follow);
    this.whose.set(languages === null ? 'yours' : languages.length ? 'chosen' : 'all');
    this.codes.set(languages ?? []);
    this.closed.emit();
  }
}
