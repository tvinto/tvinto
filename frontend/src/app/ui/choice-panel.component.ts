import { ChangeDetectionStrategy, Component, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowUpDown, lucideCalendarDays, lucideCheck, lucideChevronRight, lucideEyeOff, lucideMoon, lucideSearch, lucideSettings, lucideSun } from '@ng-icons/lucide';
import { HlmButton } from '@spartan-ng/helm/button';
import { TPipe } from '../pipes/t.pipe';
import { BackButtonService } from '../services/back-button.service';
import { FocusScopeDirective } from '../directives/focus-scope.directive';
import { ChoicePanelService, PanelChoice, PanelIcon, PanelRequest } from './choice-panel.service';

const ICONS: Record<PanelIcon, string> = {
  settings: 'lucideSettings',
  guides: 'lucideCalendarDays',
  light: 'lucideSun',
  dark: 'lucideMoon',
  filter: 'lucideSearch',
  arrange: 'lucideArrowUpDown',
  hide: 'lucideEyeOff',
  open: 'lucideChevronRight'
};

/**
 * The panel itself (ChoicePanelService), mounted once beside the other
 * dialogs. Focus starts on the row that is on, so OK straight away changes
 * nothing; Back and the backdrop close it without changing anything, and
 * focus goes back to what opened it. Where several may be chosen each shows
 * its place in the order, and nothing applies until Done.
 */
@Component({
  selector: 'app-choice-panel',
  standalone: true,
  imports: [NgIcon, FocusScopeDirective, HlmButton, TPipe],
  providers: [provideIcons({ lucideArrowUpDown, lucideCalendarDays, lucideCheck, lucideChevronRight, lucideEyeOff, lucideMoon, lucideSearch, lucideSettings, lucideSun })],
  template: `
    @if (shown(); as request) {
      <div
        class="panel-screen"
        data-focus-scope
        data-choice-panel
        data-enter="sheet"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="'panel-title-' + request.id"
        (click)="dismiss(request)"
        (keydown.escape)="$event.stopPropagation(); dismiss(request)"
      >
        <div class="panel" (click)="$event.stopPropagation()">
          <h2 class="panel-title" [id]="'panel-title-' + request.id">{{ request.title }}</h2>
          @if (request.many; as many) {
            <p class="panel-note">{{ many.note }}</p>
            <div class="panel-rows" role="group" [attr.aria-labelledby]="'panel-title-' + request.id">
              @for (choice of request.choices; track $index) {
                <button
                  type="button"
                  class="choice-row"
                  role="checkbox"
                  [attr.aria-checked]="place(choice.value) > 0"
                  [attr.aria-disabled]="(!place(choice.value) && full()) || null"
                  [attr.data-focus-first]="$first ? '' : null"
                  data-tv-right="[data-panel-done]"
                  (click)="toggle(choice.value)"
                >
                  <span class="choice-row-mark">
                    @if (place(choice.value); as n) {
                      <span class="choice-row-place">{{ n }}</span>
                    }
                  </span>
                  <span class="choice-row-label">{{ choice.label }}</span>
                </button>
              }
            </div>
            <!-- On a television beside the list, a press of Right from any row:
                 under it, it was thirty presses away. -->
            <div class="panel-actions">
              <button hlmBtn variant="primary" type="button" [disabled]="picked().length < (many.min ?? 0)" (click)="choose(request, picked())" data-panel-done>
                {{ 'lock.done' | t }}
              </button>
              @if (many.all) {
                <button hlmBtn variant="quiet" type="button" (click)="all(request)" data-panel-all>
                  {{ (picked().length ? 'sport.chooseNone' : 'sport.chooseAll') | t }}
                </button>
              }
            </div>
          } @else {
          <div class="panel-rows" role="radiogroup" [attr.aria-labelledby]="'panel-title-' + request.id">
            @for (choice of request.choices; track $index) {
              <button
                type="button"
                class="choice-row"
                role="radio"
                [attr.aria-checked]="choice.value === request.value"
                [attr.data-focus-first]="choice.value === request.value ? '' : null"
                (click)="choose(request, choice.value)"
              >
                <!-- With pictures the one chosen is ringed, not checked. -->
                @if (!hasFaces(request)) {
                  <span class="choice-row-mark">
                    @if (choice.value === request.value) {
                      <ng-icon name="lucideCheck" aria-hidden="true" />
                    }
                  </span>
                }
                @if (choice.face; as face) {
                  @if (iconOf(face); as icon) {
                    <span class="choice-row-face choice-row-face-icon" aria-hidden="true"><ng-icon [name]="icon" /></span>
                  } @else if (pictureOf(face); as face) {
                    <span class="choice-row-face" [style.background]="face.background" aria-hidden="true">
                      <img [src]="face.picture" alt="" [class.choice-row-face-own]="face.own" draggable="false" />
                    </span>
                  }
                }
                <span class="choice-row-label">{{ choice.label }}</span>
                @if (choice.detail) {
                  <span class="choice-row-detail">{{ choice.detail }}</span>
                }
              </button>
            }
          </div>
          }
        </div>
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ChoicePanelComponent {
  private readonly panels = inject(ChoicePanelService);

  readonly shown = computed(() => this.panels.open());

  /** Where several may be chosen: those chosen so far, in order. */
  readonly picked = linkedSignal<readonly unknown[]>(() => {
    const request = this.shown();
    return request?.many ? (request.value as readonly unknown[]) : [];
  });
  readonly full = computed(() => this.picked().length >= (this.shown()?.many?.max ?? Infinity));

  iconOf(face: NonNullable<PanelChoice<unknown>['face']>): string | null {
    return typeof face === 'string' ? ICONS[face] : null;
  }

  pictureOf(face: NonNullable<PanelChoice<unknown>['face']>) {
    return typeof face === 'string' ? null : face;
  }

  /** 1 for the first chosen, 0 for one not chosen. */
  place(value: unknown): number {
    return this.picked().indexOf(value) + 1;
  }

  toggle(value: unknown): void {
    if (this.place(value)) {
      this.picked.update(now => now.filter(one => one !== value));
    } else if (!this.full()) {
      this.picked.update(now => [...now, value]);
    }
  }

  all(request: PanelRequest): void {
    this.picked.set(this.picked().length ? [] : request.choices.map(choice => choice.value));
  }

  /** What had focus when the panel opened -- the row that opened it. */
  private returnTo: HTMLElement | null = null;

  constructor() {
    effect(() => {
      const request = this.shown();
      untracked(() => {
        if (request && !this.returnTo) {
          const active = document.activeElement;
          this.returnTo = active instanceof HTMLElement && !active.closest('[data-choice-panel]') ? active : null;
        } else if (!request && this.returnTo) {
          const back = this.returnTo;
          this.returnTo = null;
          requestAnimationFrame(() => back.isConnected && back.focus({ preventScroll: true }));
        }
      });
    });

    inject(BackButtonService).bindTo(
      computed(() => this.shown() !== null),
      () => {
        const request = this.shown();
        if (request) {
          this.dismiss(request);
        }
      }
    );
  }

  hasFaces(request: PanelRequest): boolean {
    return request.choices.some(choice => choice.face);
  }

  choose(request: PanelRequest, value: unknown): void {
    this.panels.answer(request.id, { value });
  }

  dismiss(request: PanelRequest): void {
    this.panels.answer(request.id, null);
  }
}
