import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TmdbGenre, TmdbKind, listGenre } from '@shared/tmdb/client';
import { HlmButton } from '@spartan-ng/helm/button';
import { DiscoverService } from '../../services/discover.service';
import { TPipe } from '../../pipes/t.pipe';
import { lastInput, whenQuiet } from '../../utils/quiet.utils';

/**
 * The TMDB half of the pills at the head of Movies and TV Shows (14
 * November): Top rated, then the genres the library has enough of, each
 * showing that list in place of the page's rows; pressed again, the rows come
 * back. The address says which, so Back from a film returns to it. Drawn into the page's own row of pills, after
 * "All categories"; nothing without a TMDB key.
 */
@Component({
  selector: 'app-discover-pills',
  standalone: true,
  imports: [HlmButton, TPipe],
  host: { class: 'contents' },
  template: `
    @if (genres().length) {
      <button hlmBtn size="sm" type="button" class="shrink-0" [attr.aria-pressed]="chosen() === 'top'" (click)="toggle('top')" data-focus-key="discover-chip-top" data-discover-chip data-front-pill>
        {{ 'discover.topRated' | t }}
      </button>
      @for (genre of genres(); track genre.id) {
        <button hlmBtn size="sm" type="button" class="shrink-0" [attr.aria-pressed]="chosen() === 'genre-' + genre.id" (click)="toggle('genre-' + genre.id)" [attr.data-focus-key]="'discover-chip-' + genre.id" data-discover-chip data-front-pill>
          {{ genre.name }}
        </button>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DiscoverPillsComponent {
  readonly kind = input.required<TmdbKind>();
  /** The list the page shows, if any: "top", "genre-28" or "genre-28-top". */
  readonly list = input<string | null>(null);
  /** The pill it came from; a genre's best rated is still that genre's. */
  readonly chosen = computed(() => {
    const list = this.list();
    const genre = list ? listGenre(list) : null;
    return genre ? `genre-${genre.genre}` : list;
  });

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly discover = inject(DiscoverService);
  readonly genres = signal<TmdbGenre[]>([]);
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    effect(() => {
      const kind = this.kind();
      untracked(() => void this.load(kind));
    });
  }

  private async load(kind: TmdbKind): Promise<void> {
    this.genres.set([]);
    if (!(await this.discover.genres(kind)).length || this.gone) {
      return;
    }
    this.genres.set(await this.discover.offered(kind));

    // Which genres the library has enough of: counted in a quiet moment, once a week.
    if (await whenQuiet({ afterStartMs: 30_000, idleMs: 10_000, checkEveryMs: 5_000, now: () => performance.now(), lastInput, stopped: () => this.gone, wait: ms => new Promise(resolve => setTimeout(resolve, ms)) })) {
      const stop = () => this.gone || performance.now() - lastInput() < 5_000;
      if ((await this.discover.countGenres(kind, stop)) && !this.gone && this.kind() === kind) {
        this.genres.set(await this.discover.offered(kind));
      }
    }
  }

  toggle(pill: string): void {
    const queryParams = this.chosen() === pill ? {} : { list: pill };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
