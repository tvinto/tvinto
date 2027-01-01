import { ChangeDetectionStrategy, Component, effect, inject, signal, untracked } from '@angular/core';
import { SettingGroupComponent } from '../../ui/setting-row.component';
import { TmdbService } from '../../services/tmdb.service';
import { DescriptionsService } from '../../services/descriptions.service';
import { LocalProfileService } from '../../services/local-profile.service';
import { TmdbKeyComponent } from '../tmdb-key/tmdb-key.component';
import { TPipe } from '../../pipes/t.pipe';

export { TMDB_LOGO } from '../tmdb-key/tmdb-key.component';

/**
 * TMDB, where descriptions in a chosen language come from: whether this
 * device can ask it, and a key of one's own. With TMDB's notice and logo,
 * which its terms ask for wherever its data is used. Which language is
 * chosen with the others (LanguageSettingsComponent).
 */
@Component({
  selector: 'app-description-settings',
  standalone: true,
  imports: [TPipe, SettingGroupComponent, TmdbKeyComponent],
  host: { class: 'contents' },
  template: `
    <app-setting-group heading="TMDB" data-description-settings>
      @if (available() === false) {
        <p class="setting-block text-sm text-muted-foreground" role="status">
          {{ (localProfile.active() ? 'describe.needsKey' : 'describe.notSetUp') | t }}
        </p>
      }

      <!-- A key of this device's own: for one without an account, or a sync
           service without a key (TmdbService). With TMDB's notice. -->
      <app-tmdb-key />
    </app-setting-group>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DescriptionSettingsComponent {
  private readonly descriptions = inject(DescriptionsService);
  readonly localProfile = inject(LocalProfileService);
  private readonly keys = inject(TmdbService);

  /** Null until known; false when this device has no TMDB key from anywhere. */
  readonly available = signal<boolean | null>(null);

  constructor() {
    // Asked again whenever a key is saved or removed here.
    effect(() => {
      this.keys.ownKey();
      untracked(() => void this.descriptions.available().then(available => this.available.set(available)));
    });
  }
}
