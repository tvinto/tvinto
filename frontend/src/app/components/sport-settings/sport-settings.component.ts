import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HlmButton } from '@spartan-ng/helm/button';
import { LANGUAGE_CHOICES } from '@shared/languages';
import { isEverySport, writeSportSettings } from '@shared/sport/settings';
import { SPORT_IDS, SportId } from '@shared/sport/sports';
import { ChoiceChipsComponent, OrderChipsComponent } from '../../ui/choice-chips.component';
import { DialogShellComponent } from '../../ui/dialog-shell.component';
import { SettingGroupComponent } from '../../ui/setting-row.component';
import { SportService } from '../../services/sport.service';
import { LanguagesService } from '../../services/languages.service';
import { TPipe } from '../../pipes/t.pipe';
import { languageNames } from '../../utils/languages';
import { t } from '../../utils/i18n';

type Whose = 'yours' | 'all' | 'chosen';

/**
 * The Sport page's settings, on the page itself and under Account: which
 * sports are followed, and the languages of the channels it offers. Nothing
 * applies until Save, as for Your languages. The first time the page is opened
 * it is a dialog that asks (`first`); skipping it is an answer too.
 */
@Component({
  selector: 'app-sport-settings',
  standalone: true,
  imports: [TPipe, HlmButton, ChoiceChipsComponent, OrderChipsComponent, SettingGroupComponent, DialogShellComponent, NgTemplateOutlet],
  host: { class: 'contents' },
  template: `
    @if (first()) {
      <app-dialog-shell [heading]="'sport.pick' | t" [message]="'sport.pickBody' | t" [wide]="true" (dismissed)="skip()" data-sport-first>
        <div class="flex w-full flex-col gap-5 text-left">
          <ng-container *ngTemplateOutlet="sportChips" />
          <ng-container *ngTemplateOutlet="languageChips" />
        </div>
        <button dialogActions hlmBtn variant="primary" type="button" [disabled]="incomplete()" (click)="save()" data-sport-save>{{ 'cat.save' | t }}</button>
        <button dialogActions hlmBtn type="button" (click)="skip()" data-sport-skip>{{ 'onboarding.skip' | t }}</button>
      </app-dialog-shell>
    } @else {
      <app-setting-group [heading]="'sport.settings' | t" data-sport-settings>
        <div class="setting-block flex flex-col gap-3">
          <p class="font-semibold">{{ 'sport.first' | t }}</p>
          <ng-container *ngTemplateOutlet="sportChips" />
        </div>
        <div class="setting-block">
          <ng-container *ngTemplateOutlet="languageChips" />
        </div>
        @if (changed()) {
          <div class="setting-block flex flex-wrap items-center gap-3">
            <button hlmBtn variant="primary" size="sm" type="button" [disabled]="incomplete()" (click)="save()" data-sport-save>{{ 'cat.save' | t }}</button>
            <button hlmBtn variant="quiet" size="sm" type="button" (click)="cancel()">{{ 'cat.cancel' | t }}</button>
            <span class="text-sm text-muted-foreground">{{ 'lock.age.unsaved' | t }}</span>
          </div>
        }
      </app-setting-group>
    }

    <ng-template #sportChips>
      <app-order-chips [label]="'sport.first' | t" [choices]="sports()" [values]="follow()" (valuesChange)="follow.set([...$event])" focusKey="sport" />
      <div>
        <button hlmBtn size="sm" type="button" (click)="follow.set(follow().length ? [] : every())" data-sport-every data-focus-key="sport-every">{{ (follow().length ? 'sport.chooseNone' : 'sport.chooseAll') | t }}</button>
      </div>
    </ng-template>
    <ng-template #languageChips>
      <div class="flex flex-col gap-3">
        <p class="font-semibold">{{ 'sport.channelLanguages' | t }}</p>
        <app-choice-chips [label]="'sport.channelLanguages' | t" [choices]="whoseChoices()" [value]="whose()" (valueChange)="whose.set($event ?? 'yours')" focusKey="sport-languages" />
        @if (whose() === 'chosen') {
          <app-order-chips [label]="'sport.channelLanguages' | t" [choices]="languages()" [values]="codes()" (valuesChange)="codes.set([...$event])" focusKey="sport-language" />
        }
        <p class="text-sm text-muted-foreground">{{ 'sport.untagged' | t }}</p>
      </div>
    </ng-template>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SportSettingsComponent {
  private readonly sport = inject(SportService);
  private readonly yours = inject(LanguagesService);

  /** Asked in a dialog, the first time. */
  readonly first = input(false);

  /** Saved or cancelled, for the page that opened it. */
  readonly closed = output<void>();

  /** Following none is stored for following every one, so all of them are shown chosen then. */
  readonly follow = linkedSignal<SportId[]>(() => this.followed());
  readonly whose = linkedSignal<Whose>(() => {
    const languages = this.sport.settings().languages;
    return languages === null ? 'yours' : languages.length ? 'chosen' : 'all';
  });
  readonly codes = linkedSignal<string[]>(() => this.sport.settings().languages ?? []);

  private readonly draft = computed(() => ({
    follow: isEverySport(this.follow()) ? [] : this.follow(),
    languages: this.whose() === 'yours' ? null : this.whose() === 'all' ? [] : this.codes()
  }));
  readonly changed = computed(() => writeSportSettings(this.draft()) !== writeSportSettings(this.sport.settings()));

  readonly incomplete = computed(() => !this.follow().length || (this.whose() === 'chosen' && !this.codes().length));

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

  every(): SportId[] {
    return [...SPORT_IDS];
  }

  private followed(): SportId[] {
    const { follow } = this.sport.settings();
    return follow.length ? follow : this.every();
  }

  save(): void {
    this.sport.save(this.draft());
    this.closed.emit();
  }

  /** Asked and not answered: what was in force stays, and it is not asked again. */
  skip(): void {
    this.sport.save(this.sport.settings());
    this.closed.emit();
  }

  cancel(): void {
    const { languages } = this.sport.settings();
    this.follow.set(this.followed());
    this.whose.set(languages === null ? 'yours' : languages.length ? 'chosen' : 'all');
    this.codes.set(languages ?? []);
    this.closed.emit();
  }
}
