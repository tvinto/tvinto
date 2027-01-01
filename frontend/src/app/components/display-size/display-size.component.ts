import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DisplaySizeService } from '../../services/display-size.service';
import { t } from '../../utils/i18n';
import { ChoiceSettingRowComponent } from '../../ui/choice-setting-row.component';

/**
 * Display size, on Account: a row that opens its steps, applied the moment one
 * is chosen so it is judged on the real screen rather than on a preview.
 */
@Component({
  selector: 'app-display-size',
  standalone: true,
  imports: [ChoiceSettingRowComponent],
  host: { class: 'contents' },
  template: `
    @if (size.offered()) {
      <app-choice-setting-row
        [label]="title()"
        [choices]="choices()"
        [value]="size.current().id"
        (chosen)="size.choose($event)"
        focusKey="display-size"
        data-display-size
      />
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DisplaySizeComponent {
  readonly size = inject(DisplaySizeService);

  readonly title = computed(() => t('display.title'));
  readonly choices = computed(() => this.size.options().map(option => ({ value: option.id, label: t('display.' + option.id) })));
}
