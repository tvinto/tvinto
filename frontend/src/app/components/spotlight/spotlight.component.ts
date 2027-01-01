import { ChangeDetectionStrategy, Component, DestroyRef, Directive, ElementRef, computed, inject, input, signal } from '@angular/core';
import { TvNavigationService } from '../../services/tv-navigation.service';
import { TPipe } from '../../pipes/t.pipe';
import { SpotTarget, titleDetails } from './title-details';

/** How long focus rests on a card before the top follows it: holding Right loads no backdrop per poster. */
const SPOT_SETTLE_MS = 350;

/**
 * Put on a page that scrolls (For You, a library's front page): on a
 * television, the card focus rests on -- one carrying `data-spot-name` -- is
 * the spotlight's target (NX-TV-2, NX-TV-7). Focus anywhere else clears it,
 * so the billboard and the page's own top come back.
 */
@Directive({
  selector: '[appSpotlightHost]',
  standalone: true,
  exportAs: 'spotlightHost',
  host: { '[attr.data-spot-on]': 'target() ? "" : null' }
})
export class SpotlightHostDirective {
  readonly target = signal<SpotTarget | null>(null);
  /**
   * Keep the last card's title when focus moves to something that is not a
   * card -- for a page whose top is always the spotlight (a library's front
   * page), where clearing it would leave the band empty.
   */
  readonly spotlightKeep = input(false);

  constructor() {
    const host: HTMLElement = inject(ElementRef).nativeElement;
    const tv = inject(TvNavigationService);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onFocus = (event: FocusEvent) => {
      if (!tv.isTelevision()) {
        return;
      }
      const card = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-spot-name]');
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!card) {
        if (!this.spotlightKeep()) {
          this.target.set(null);
        }
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        const read = (name: string) => card.getAttribute(`data-spot-${name}`) ?? '';
        const first = !this.target();
        this.target.set({ kind: read('kind'), id: read('id'), name: read('name'), poster: read('poster'), line: read('line'), tmdb: Number(read('tmdb')) || null });
        // The page scrolled to the card before the spotlight came, so the card
        // can be under it now; once the spotlight's room is kept, again.
        if (first) {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (card.contains(document.activeElement)) {
                card.scrollIntoView({ block: 'nearest' });
              }
            })
          );
        }
      }, SPOT_SETTLE_MS);
    };
    host.addEventListener('focusin', onFocus);
    inject(DestroyRef).onDestroy(() => {
      host.removeEventListener('focusin', onFocus);
      if (timer) {
        clearTimeout(timer);
      }
    });
  }
}

/**
 * The top of the screen while focus is in the rows (NX-TV-2, NX-TV-7): the
 * focused title's backdrop, its name, one line of details and as much about
 * it as the band has room for (card 44). Held at the top of the page while the rows scroll under it; the page
 * keeps the focused row clear of it with `scroll-padding-top` (styles.css,
 * `[data-spot-on]`). Its details are TMDB's, found by name -- the provider
 * is asked nothing.
 */
@Component({
  selector: 'app-spotlight',
  standalone: true,
  imports: [TPipe],
  template: `
    @if (target(); as spot) {
      <div class="nx-spotlight" data-spotlight aria-hidden="true">
        <div class="nx-hero">
          @if (shown()?.backdrop; as backdrop) {
            <img [src]="backdrop" alt="" />
          } @else if (spot.poster) {
            <img [src]="spot.poster" alt="" data-nx-hero-poster />
          }
        </div>
        <div class="relative flex max-w-[60rem] flex-col gap-3" data-spotlight-words>
          <span class="nx-title" data-spotlight-title>{{ spot.name }}</span>
          @if (shown(); as details) {
            @if (details.meta || details.rating || details.vote !== null) {
              <div class="nx-meta text-base">
                @if (details.meta) {
                  <span>{{ details.meta }}</span>
                }
                @if (details.rating) {
                  <span class="nx-age">{{ details.rating }}+</span>
                }
                @if (details.vote !== null) {
                  <span class="nx-score">{{ 'film.tmdbScore' | t: { score: details.vote } }}</span>
                }
              </div>
            }
            @if (details.overview) {
              <p class="nx-plot" data-spotlight-overview>{{ details.overview }}</p>
            }
          } @else if (spot.line) {
            <span class="nx-meta text-base">{{ spot.line }}</span>
          }
        </div>
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SpotlightComponent {
  readonly focused = input<SpotTarget | null>(null, { alias: 'target' });
  private readonly tv = inject(TvNavigationService);
  /** A television's only: elsewhere there is no focus for it to follow. */
  readonly target = computed(() => (this.tv.isTelevision() ? this.focused() : null));
  readonly shown = titleDetails(this.target);
}
