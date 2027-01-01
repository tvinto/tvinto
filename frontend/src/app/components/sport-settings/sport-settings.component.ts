import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { HlmButton } from '@spartan-ng/helm/button';
import { LANGUAGE_CHOICES } from '@shared/languages';
import { isEverySport } from '@shared/sport/settings';
import { SPORT_IDS, SportId } from '@shared/sport/sports';
import { ChoiceChipsComponent, OrderChipsComponent } from '../../ui/choice-chips.component';
import { ChoicePanelService, PanelChoice } from '../../ui/choice-panel.service';
import { DialogShellComponent } from '../../ui/dialog-shell.component';
import { SettingGroupComponent, SettingRowComponent } from '../../ui/setting-row.component';
import { SportService } from '../../services/sport.service';
import { LanguagesService } from '../../services/languages.service';
import { TPipe } from '../../pipes/t.pipe';
import { languageNames } from '../../utils/languages';
import { t } from '../../utils/i18n';

type Whose = 'yours' | 'all' | 'chosen';

/** How many sports are named on the row before it only counts them. */
const NAMED = 3;

const chosenFirst = <T>(choices: readonly PanelChoice<T>[], chosen: readonly T[]): PanelChoice<T>[] => [
  ...chosen.flatMap(value => choices.filter(choice => choice.value === value)),
  ...choices.filter(choice => !chosen.includes(choice.value))
];

/**
 * The Sport page's settings, on the page itself and in Settings: which
 * sports are followed, and the languages of the channels it offers, a row
 * each. The first time the page is opened it is a dialog that asks, with
 * everything on it at once (`first`); skipping it is an answer too.
 */
@Component({
  selector: 'app-sport-settings',
  standalone: true,
  imports: [TPipe, HlmButton, ChoiceChipsComponent, OrderChipsComponent, SettingGroupComponent, SettingRowComponent, DialogShellComponent, NgTemplateOutlet],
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
      <app-setting-group data-sport-settings>
        <app-setting-row [label]="'sport.followed' | t" [value]="followedLine()" focusKey="sport-follow" (activate)="chooseSports()" data-sport-follow />
        <app-setting-row
          [label]="'sport.channelLanguages' | t"
          [sub]="'sport.untagged' | t"
          [value]="languagesLine()"
          focusKey="sport-languages"
          (activate)="chooseLanguages()"
          data-sport-languages
        />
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
  private readonly panels = inject(ChoicePanelService);

  /** Asked in a dialog, the first time. */
  readonly first = input(false);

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
  }

  /** Asked and not answered: what was in force stays, and it is not asked again. */
  skip(): void {
    this.sport.save(this.sport.settings());
  }

  /** "All", up to three by name, or how many. */
  readonly followedLine = computed(() => {
    const { follow } = this.sport.settings();
    if (!follow.length || isEverySport(follow)) {
      return t('sport.all');
    }
    return follow.length > NAMED ? t('sport.chosenCount', { count: follow.length }) : follow.map(id => t(`sport.names.${id}`)).join(', ');
  });

  readonly languagesLine = computed(() => {
    const { languages } = this.sport.settings();
    if (!languages) {
      return t('sport.yourLanguages', { languages: this.yours.names() });
    }
    const name = languageNames();
    return languages.length ? languages.map(name).join(', ') : t('sport.allLanguages');
  });

  /** The ones followed first, in their order, so they are on screen when the panel opens. */
  async chooseSports(): Promise<void> {
    const now = this.followed();
    const chosen = await this.panels.chooseMany(t('sport.followed'), chosenFirst(this.sports(), now), now, {
      note: t('sport.followOrder'),
      min: 1,
      all: true
    });
    if (chosen) {
      this.sport.save({ ...this.sport.settings(), follow: isEverySport(chosen) ? [] : chosen });
    }
  }

  async chooseLanguages(): Promise<void> {
    const settings = this.sport.settings();
    const title = t('sport.channelLanguages');
    const answer = await this.panels.choose(title, this.whoseChoices(), this.whose());
    if (!answer) {
      return;
    }
    if (answer.value !== 'chosen') {
      this.sport.save({ ...settings, languages: answer.value === 'yours' ? null : [] });
      return;
    }
    const now = settings.languages ?? [];
    const languages = await this.panels.chooseMany(title, chosenFirst(this.languages(), now), now, { note: t('sport.untagged'), min: 1 });
    if (languages) {
      this.sport.save({ ...settings, languages });
    }
  }
}
