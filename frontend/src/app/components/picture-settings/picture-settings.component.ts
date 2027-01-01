import { ChangeDetectionStrategy, Component, inject, computed } from '@angular/core';
import { SKIP_INTROS } from '@shared/player';
import { SETTING_KEYS } from '@shared/types';
import { t } from '../../utils/i18n';
import { ChoiceSettingRowComponent } from '../../ui/choice-setting-row.component';
import { SettingGroupComponent, SettingRowComponent } from '../../ui/setting-row.component';
import { ChannelPreviewService } from '../../services/channel-preview.service';
import { LanguagesService } from '../../services/languages.service';
import { PlayerPreferencesService } from '../../services/player-preferences.service';
import { SettingsService } from '../../services/settings.service';
import { TPipe } from '../../pipes/t.pipe';

/**
 * How things play: 4K or Full HD first, and skipping intros; on a television
 * also whether it switches its refresh rate to the video's, and whether the
 * channel in focus plays above the guide (ChannelPreviewService, where the
 * APK has the preview window). Account settings all.
 */
@Component({
  selector: 'app-picture-settings',
  standalone: true,
  imports: [TPipe, SettingGroupComponent, SettingRowComponent, ChoiceSettingRowComponent],
  host: { class: 'contents' },
  template: `
    <app-setting-group data-picture-settings>
      <app-setting-row
        [label]="'prefer4k.title' | t"
        [sub]="'prefer4k.body' | t"
        kind="switch"
        [checked]="languages.prefer4k()"
        focusKey="prefer-4k"
        (activate)="languages.setPrefer4k(!languages.prefer4k())"
        data-prefer-4k
      />
      <app-choice-setting-row
        [label]="'player.skipIntros' | t"
        [sub]="'player.skipIntrosSub' | t"
        [choices]="skipChoices()"
        [value]="skipping()"
        (chosen)="preferences.update({ skipIntros: $event })"
        focusKey="player-skip-intros"
      />
      <app-setting-row
        [label]="'picture.matchRate' | t"
        [sub]="'picture.matchRateHelp' | t"
        kind="switch"
        [checked]="matching()"
        focusKey="picture-match"
        (activate)="preferences.update({ matchFrameRate: !matching() })"
        data-tv-only-block
      />
      @if (preview.supported) {
        <app-setting-row
          [label]="'preview.title' | t"
          [sub]="'preview.body' | t"
          kind="switch"
          [checked]="preview.enabled()"
          focusKey="preview-on"
          (activate)="togglePreview()"
          data-tv-only-block
          data-preview-settings
        />
      }
    </app-setting-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PictureSettingsComponent {
  readonly preferences = inject(PlayerPreferencesService);
  readonly languages = inject(LanguagesService);
  readonly preview = inject(ChannelPreviewService);
  private readonly settings = inject(SettingsService);

  readonly matching = computed(() => this.preferences.preferences().matchFrameRate);
  readonly skipping = computed(() => this.preferences.preferences().skipIntros);
  readonly skipChoices = computed(() =>
    SKIP_INTROS.map(value => ({ value, label: t(value === 'button' ? 'player.skipButton' : value === 'auto' ? 'player.skipAuto' : 'player.skipOff') }))
  );

  togglePreview(): void {
    this.settings.set(SETTING_KEYS.channelPreview, this.preview.enabled() ? 'off' : 'on');
  }
}
