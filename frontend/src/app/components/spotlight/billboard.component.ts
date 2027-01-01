import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideInfo, lucidePlay } from '@ng-icons/lucide';
import { TPipe } from '../../pipes/t.pipe';
import { SpotTarget, titleDetails } from './title-details';

/** What a page opens on: a title, how far it got, and what its main button does. */
export interface Billboard {
  spot: SpotTarget;
  /** Part-watched, 0 to 100; 0 draws no meter. */
  percent: number;
  /** "1 h 35 min left, last night"; nothing for one not started. */
  progress: string;
  /** The main button: Resume, Play. Null for a show with nothing to resume, whose page is where an episode is chosen. */
  play: string | null;
}

/**
 * The top of For You, Movies and TV Shows (NX-TV-1, NX-P-1): one title, its
 * picture to the edges behind the top of the page, what it is about, and the
 * way to carry on with it. The same on every device. Nothing plays by itself.
 *
 * On a television focus starts on its button, so opening the app and pressing
 * OK carries on watching; down in the rows the spotlight takes its place.
 */
@Component({
  selector: 'app-billboard',
  standalone: true,
  imports: [NgIcon, TPipe],
  providers: [provideIcons({ lucideInfo, lucidePlay })],
  template: `
    @let what = about();
    <div class="nx-hero" data-fy-hero aria-hidden="true">
      @if (details()?.backdrop; as backdrop) {
        <img [src]="backdrop" alt="" />
      } @else if (what.spot.poster && !posterFailed()) {
        <img [src]="what.spot.poster" alt="" data-nx-hero-poster (error)="failedPoster.set(what.spot.poster)" />
      }
    </div>
    <section class="page-width relative flex min-w-0 flex-col gap-4 pt-6" data-fy-billboard>
      <h2 class="nx-title max-w-[60rem]" data-fy-billboard-title>{{ what.spot.name }}</h2>
      @if (details(); as shown) {
        @if (shown.meta || shown.rating || shown.vote !== null) {
          <div class="nx-meta text-base">
            @if (shown.meta) {
              <span>{{ shown.meta }}</span>
            }
            @if (shown.rating) {
              <span class="nx-age">{{ shown.rating }}+</span>
            }
            @if (shown.vote !== null) {
              <span class="nx-score">{{ 'film.tmdbScore' | t: { score: shown.vote } }}</span>
            }
          </div>
        }
      }
      @if (what.progress) {
        <div class="flex max-w-full min-w-0 items-center gap-4" data-fy-billboard-progress>
          @if (what.percent > 0) {
            <span class="block h-1.5 w-32 shrink-0 overflow-hidden rounded-full bg-foreground/25 sm:w-48">
              <span class="block h-full bg-primary-bright" [style.width.%]="what.percent"></span>
            </span>
          }
          <span class="min-w-0 truncate text-sm text-muted-foreground">{{ what.progress }}</span>
        </div>
      }
      @if (details()?.overview; as overview) {
        <p class="nx-plot line-clamp-3" data-fy-billboard-overview>{{ overview }}</p>
      }
      <div class="flex flex-wrap items-center gap-3 pt-2">
        @if (what.play) {
          <button type="button" class="pill pill-primary" data-focus-key="fy-billboard-resume" (click)="play.emit()">
            <ng-icon name="lucidePlay" />{{ what.play }}
          </button>
        }
        <button type="button" class="pill" data-focus-key="fy-billboard-info" (click)="info.emit()">
          <ng-icon name="lucideInfo" />{{ 'fy.moreInfo' | t }}
        </button>
      </div>
    </section>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class BillboardComponent {
  readonly about = input.required<Billboard>();
  readonly play = output<void>();
  readonly info = output<void>();

  readonly details = titleDetails(computed(() => this.about().spot));

  readonly failedPoster = signal('');
  readonly posterFailed = computed(() => this.failedPoster() === this.about().spot.poster);
}
