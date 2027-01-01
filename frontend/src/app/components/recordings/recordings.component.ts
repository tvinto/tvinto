import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowLeft, lucideCheck, lucideCircleStop, lucidePlay, lucideSlidersHorizontal, lucideTrash2, lucideX } from '@ng-icons/lucide';
import { HlmButton } from '@spartan-ng/helm/button';
import { Recording, RecordingVolume } from '@shared/recording/recording';
import { BackButtonService } from '../../services/back-button.service';
import { RecordingsService } from '../../services/recordings.service';
import { NativePlayerService } from '../../services/native-player.service';
import { ConfirmService } from '../../services/confirm.service';
import { ToastService } from '../../services/toast.service';
import { TPipe } from '../../pipes/t.pipe';
import { t } from '../../utils/i18n';
import { describePlaybackFailure } from '../../utils/failure-messages.utils';

/** How long recordings may be kept, in days; beyond the last is "until deleted". */
const KEEP_STEPS = [3, 7, 14, 30, 60, 90];

/**
 * What this device recorded (private plan: recording), newest first: play,
 * stop one still recording, delete. Recordings stay on the device that made
 * them.
 */
@Component({
  selector: 'app-recordings',
  standalone: true,
  imports: [TPipe, NgIcon, HlmButton],
  providers: [provideIcons({ lucideArrowLeft, lucideCheck, lucideCircleStop, lucidePlay, lucideSlidersHorizontal, lucideTrash2, lucideX })],
  template: `
    <section class="page-width flex flex-col gap-6 pt-6 pb-8" data-recordings>
      <header class="flex flex-wrap items-center gap-3" data-tv-controls>
        <!-- Not on a television, where Back does this from anywhere. -->
        <button hlmBtn variant="quiet" size="sm" type="button" (click)="back()" data-screen-back>
          <ng-icon name="lucideArrowLeft" aria-hidden="true" />
          {{ 'common.back' | t }}
        </button>
        <div class="mr-auto flex flex-wrap items-baseline gap-x-3">
          <h1 class="page-title">{{ 'recordings.title' | t }}</h1>
          @if (free(); as free) {
            <span class="text-sm text-muted-foreground" data-recordings-free>{{ 'recordings.free' | t: { size: free } }}</span>
          }
        </div>
        @if (recordings.available() || recordings.planned().length) {
          <button #optionsButton hlmBtn size="sm" type="button" [attr.aria-expanded]="optionsOpen()" data-recording-options-button data-focus-key="recording-options" (click)="optionsOpen.set(!optionsOpen())">
            <ng-icon name="lucideSlidersHorizontal" aria-hidden="true" />
            {{ 'recordings.optionsTitle' | t }}
          </button>
        }
      </header>

      @if (optionsOpen()) {
        <div class="flex flex-col gap-5" data-recording-settings>
          <!-- For the account: every device records with these. -->
          <ul class="list-group" data-recording-options>
            @for (row of optionRows(); track row.key) {
              <li class="list-row">
                <p class="min-w-0 flex-1 font-semibold">{{ row.label | t }}</p>
                <button hlmBtn size="sm" type="button" [attr.aria-label]="'recordings.less' | t" [disabled]="!row.canLess" (click)="step(row.key, -1)">−</button>
                <span class="min-w-[6em] text-center tabular-nums" [attr.data-option]="row.key">{{ row.shown }}</span>
                <button hlmBtn size="sm" type="button" [attr.aria-label]="'recordings.more' | t" [disabled]="!row.canMore" (click)="step(row.key, 1)">+</button>
              </li>
            }
          </ul>
          @if (recordings.volumes().length > 1) {
            <!-- This device's own: a USB drive or memory card, when one is in. -->
            <section class="flex flex-col gap-2">
              <h2 class="nx-row-title">{{ 'recordings.where' | t }}</h2>
              <ul class="list-group" data-recording-volumes>
                @for (volume of recordings.volumes(); track volume.id) {
                  <li>
                    <button type="button" class="list-row list-press" [attr.aria-pressed]="volume.chosen" (click)="recordings.chooseVolume(volume.id)">
                      <span class="min-w-0 flex-1 font-semibold">{{ volumeName(volume) }}</span>
                      <span class="text-sm text-muted-foreground tabular-nums">{{ 'recordings.free' | t: { size: size(volume.freeBytes) } }}</span>
                      <ng-icon name="lucideCheck" aria-hidden="true" [class.invisible]="!volume.chosen" />
                    </button>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      }

      @if (!recordings.available() && !recordings.planned().length) {
        <p class="text-muted-foreground">{{ 'recordings.notHere' | t }}</p>
      } @else if (!recordings.recordings().length && !recordings.planned().length) {
        <p class="text-muted-foreground">{{ 'recordings.none' | t }}</p>
      }

      @if (running().length) {
        <section class="flex flex-col gap-2">
          <h2 class="nx-row-title">{{ 'recordings.now' | t }}</h2>
          <ul class="list-group">
            @for (one of running(); track one.id) {
              <li class="list-row" data-recording>
                <span class="size-2.5 shrink-0 rounded-full bg-on-air" aria-hidden="true"></span>
                <div class="min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ one.title }}</p>
                  <p class="truncate text-sm text-muted-foreground">{{ lineFor(one) }}</p>
                </div>
                <button hlmBtn size="sm" type="button" [attr.data-focus-key]="'recording-stop-' + one.id" (click)="stop(one)">
                  <ng-icon name="lucideCircleStop" aria-hidden="true" />{{ 'recordings.stop' | t }}
                </button>
              </li>
            }
          </ul>
        </section>
      }

      @if (recordings.planned().length) {
        <section class="flex flex-col gap-2">
          <h2 class="nx-row-title">{{ 'recordings.upcoming' | t }}</h2>
          <ul class="list-group" data-bookings>
            @for (one of recordings.planned(); track one.id) {
              <li class="list-row">
                <div class="min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ one.title }}</p>
                  <p class="truncate text-sm text-muted-foreground">
                    {{ one.channel }} · {{ when(one.startMs) }}@if (one.device !== recordings.deviceKey) { · {{ 'recordings.on' | t: { device: recordings.deviceName(one.device) } }}}
                  </p>
                </div>
                <button hlmBtn size="sm" type="button" [attr.data-focus-key]="'booking-' + one.id" (click)="cancel(one.id)">
                  <ng-icon name="lucideX" aria-hidden="true" />{{ 'recordings.cancelBooking' | t }}
                </button>
              </li>
            }
          </ul>
        </section>
      }

      @if (finished().length) {
        <section class="flex flex-col gap-2">
          <h2 class="nx-row-title">{{ 'recordings.done' | t }} <span class="font-normal text-muted-foreground">{{ finished().length }}</span></h2>
          <ul class="list-group">
            @for (one of finished(); track one.id) {
              <!-- The row plays it; only what cannot be undone is a button of its own. -->
              <li class="flex items-center gap-1" data-recording>
                <button
                  type="button"
                  class="list-row list-press"
                  [disabled]="one.state === 'failed'"
                  [attr.aria-label]="('recordings.play' | t) + ' ' + one.title"
                  [attr.data-focus-key]="'recording-' + one.id"
                  data-recording-play
                  (click)="play(one)"
                >
                  <ng-icon name="lucidePlay" class="shrink-0" aria-hidden="true" [class.invisible]="one.state === 'failed'" />
                  <span class="min-w-0 flex-1">
                    <span class="block truncate font-semibold">{{ one.title }}</span>
                    <span class="block truncate text-sm text-muted-foreground">{{ lineFor(one) }}</span>
                  </span>
                </button>
                <button hlmBtn variant="quiet" size="icon-sm" type="button" class="mr-2 shrink-0" [attr.aria-label]="('recordings.delete' | t) + ' ' + one.title" data-recording-delete (click)="remove(one)">
                  <ng-icon name="lucideTrash2" aria-hidden="true" />
                </button>
              </li>
            }
          </ul>
        </section>
      }

      @if (recordings.rules().length) {
        <section class="flex flex-col gap-2">
          <h2 class="nx-row-title">{{ 'recordings.rules' | t }}</h2>
          <ul class="list-group" data-recording-rules>
            @for (rule of recordings.rules(); track rule.id) {
              <li class="list-row">
                <div class="min-w-0 flex-1">
                  <p class="truncate font-semibold">{{ rule.title }}</p>
                  <p class="truncate text-sm text-muted-foreground">{{ 'recordings.ruleLine' | t: { channel: rule.channel, device: recordings.deviceName(rule.device) } }}</p>
                </div>
                <button hlmBtn size="sm" type="button" (click)="stopEvery(rule.id)">{{ 'recordings.stopEvery' | t }}</button>
              </li>
            }
          </ul>
        </section>
      }

      @if (recordings.available()) {
        <p class="text-sm text-muted-foreground">{{ 'recordings.lead' | t }}</p>
      }
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class RecordingsComponent {
  readonly recordings = inject(RecordingsService);
  private readonly player = inject(NativePlayerService);
  private readonly confirm = inject(ConfirmService);
  private readonly toasts = inject(ToastService);

  private readonly router = inject(Router);

  /** How it records, and where: behind a button, since it is set once and the recordings are what one comes for. */
  readonly optionsOpen = signal(false);
  private readonly optionsButton = viewChild<ElementRef<HTMLElement>>('optionsButton');

  readonly running = computed(() => this.recordings.recordings().filter(one => one.state === 'recording'));
  readonly finished = computed(() => this.recordings.recordings().filter(one => one.state !== 'recording'));

  /** The room left where recordings go now. */
  readonly free = computed(() => {
    const volumes = this.recordings.volumes();
    const chosen = volumes.find(volume => volume.chosen) ?? volumes[0];
    return chosen ? this.size(chosen.freeBytes) : null;
  });

  constructor() {
    void this.recordings.refresh();
    inject(BackButtonService).bindTo(this.optionsOpen, () => {
      this.optionsOpen.set(false);
      // What had focus is gone with the panel.
      this.optionsButton()?.nativeElement.focus();
    });
  }

  back(): void {
    if (history.length > 1) {
      history.back();
    } else {
      void this.router.navigate(['/tv']);
    }
  }

  when(ms: number): string {
    return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /** The three settings as rows: minutes before, minutes after, days kept. */
  readonly optionRows = computed(() => {
    const now = this.recordings.options();
    const minutes = (count: number) => t('recordings.minutes', { count });
    const keep = now.keepDays === null ? t('recordings.keepAlways') : t('recordings.keepDays', { count: now.keepDays });
    return [
      { key: 'beforeMin' as const, label: 'recordings.before', shown: minutes(now.beforeMin), canLess: now.beforeMin > 0, canMore: now.beforeMin < 30 },
      { key: 'afterMin' as const, label: 'recordings.after', shown: minutes(now.afterMin), canLess: now.afterMin > 0, canMore: now.afterMin < 60 },
      { key: 'keepDays' as const, label: 'recordings.keep', shown: keep, canLess: now.keepDays !== KEEP_STEPS[0], canMore: now.keepDays !== null }
    ];
  });

  /** One step up or down: minutes by one, then five; days through KEEP_STEPS, after which is "until deleted". */
  step(key: 'beforeMin' | 'afterMin' | 'keepDays', by: 1 | -1): void {
    const now = this.recordings.options();
    if (key === 'keepDays') {
      const steps: Array<number | null> = [...KEEP_STEPS, null];
      const at = Math.max(0, steps.indexOf(now.keepDays));
      this.recordings.setOptions({ ...now, keepDays: steps[Math.min(steps.length - 1, Math.max(0, at + by))] });
      return;
    }
    const value = now[key];
    const size = value + by > 5 || (by < 0 && value > 5) ? 5 : 1;
    this.recordings.setOptions({ ...now, [key]: Math.max(0, value + by * size) });
  }

  volumeName(volume: RecordingVolume): string {
    return volume.label || t(volume.removable ? 'recordings.removable' : 'recordings.builtIn');
  }

  size(bytes: number): string {
    return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.round(bytes / 1e6))} MB`;
  }

  stopEvery(id: string): void {
    void this.recordings.stopEvery(id);
  }

  cancel(id: string): void {
    void this.recordings.cancelBooking(id);
  }

  /** "HRT 1 · Tue 10 Nov 20:15 · 1.2 GB", or why it failed. */
  lineFor(one: Recording): string {
    const when = new Date(one.startedAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const size = one.bytes >= 1e9 ? `${(one.bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(one.bytes / 1e6))} MB`;
    const tail = one.state === 'failed' ? t('recordings.failed', { why: one.failure ?? '' }) : size;
    return [one.channel, when, tail].filter(Boolean).join(' · ');
  }

  async play(one: Recording): Promise<void> {
    const result = await this.player.play({
      url: one.path,
      title: one.title,
      startAtSeconds: 0,
      presentation: { kind: 'film', heading: one.channel, title: one.title, poster: null }
    });
    if (result?.errorCode) {
      const said = describePlaybackFailure(result.errorCode, t('recordings.thisOne'));
      this.toasts.error(said.title, said.message, { detail: said.detail });
    }
  }

  stop(one: Recording): void {
    void this.recordings.stop(one.id);
  }

  async remove(one: Recording): Promise<void> {
    if (await this.confirm.ask({ title: t('recordings.deleteTitle', { title: one.title }), confirmLabel: t('recordings.delete'), destructive: true })) {
      await this.recordings.remove(one.id);
    }
  }
}
