import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { ChoicePanelService, PanelChoice } from './choice-panel.service';
import { SettingRowComponent } from './setting-row.component';

/**
 * A setting that is one of a few, as one row: its name, what it is set to,
 * and the panel with the choices behind it. Settings drew every choice as a
 * chip, and a page of them hid what any one was set to (1 January).
 */
@Component({
  selector: 'app-choice-setting-row',
  standalone: true,
  imports: [SettingRowComponent],
  host: { class: 'contents' },
  template: `<app-setting-row [label]="label()" [sub]="sub()" [value]="shown()" [focusKey]="focusKey()" (activate)="open()" />`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChoiceSettingRowComponent<T> {
  readonly label = input.required<string>();
  readonly sub = input('');
  readonly choices = input.required<readonly PanelChoice<T>[]>();
  readonly value = input.required<T>();
  readonly focusKey = input<string | null>(null);

  /** Another choice than the one in force. */
  readonly chosen = output<T>();

  private readonly panels = inject(ChoicePanelService);
  readonly shown = computed(() => this.choices().find(choice => choice.value === this.value())?.label ?? '');

  async open(): Promise<void> {
    const answer = await this.panels.choose(this.label(), this.choices(), this.value());
    if (answer && answer.value !== this.value()) {
      this.chosen.emit(answer.value);
    }
  }
}
