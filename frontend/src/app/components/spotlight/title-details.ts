import { Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { DescriptionsService } from '../../services/descriptions.service';
import { FilmService } from '../../services/film.service';
import { ShowService } from '../../services/show.service';
import { t } from '../../utils/i18n';
import { runtimeLabel } from '../film/film.component';

/**
 * What a card says about itself for the spotlight, read from its attributes:
 * `data-spot-kind` ("vod", "series", or anything else for a card TMDB knows
 * by another name), `data-spot-id`, `data-spot-name`, `data-spot-poster`, an
 * optional `data-spot-line` -- the words to show before any are found -- and
 * an optional `data-spot-tmdb`, the TMDB id a card from a TMDB list knows, so
 * its details are not looked for by a name namesakes share (card 44).
 */
export interface SpotTarget {
  kind: string;
  id: string;
  name: string;
  poster: string;
  line: string;
  tmdb?: number | null;
}

/** What TMDB knows of a title, as the top of a page says it. */
export interface TitleDetails {
  backdrop: string;
  overview: string;
  /** "2024 · 1 h 52 min · Drama". */
  meta: string;
  rating: string;
  vote: number | null;
}

/**
 * A title's picture and words, TMDB's, found by name -- the provider is asked
 * nothing. Null until they come, and without a TMDB key; always the title's
 * own, never the one before it. Asked again when the Descriptions language
 * changes, the old words staying on screen until the new ones come.
 *
 * In an injection context, like `computed`.
 */
export function titleDetails(title: Signal<SpotTarget | null>): Signal<TitleDetails | null> {
  const films = inject(FilmService);
  const shows = inject(ShowService);
  const descriptions = inject(DescriptionsService);
  const held = signal<{ key: string; details: TitleDetails } | null>(null);
  const keyOf = (spot: SpotTarget | null) => (spot ? `${spot.kind}${spot.id}` : '');
  /** As text, so a target worked out afresh with the same title in it asks nothing. */
  const asked = computed(() => keyOf(title()));

  effect(() => {
    const key = asked();
    const language = descriptions.language();
    const spot = untracked(title);
    if (!spot) {
      return;
    }
    const keep = (details: TitleDetails) => {
      if (asked() === key && descriptions.language() === language) {
        held.set({ key, details });
      }
    };
    untracked(() => {
      if (spot.kind === 'vod') {
        films
          .feature(spot.id, spot.name, spot.tmdb ?? null)
          .then(film => {
            if (film) {
              keep({
                backdrop: film.backdrop,
                overview: film.overview,
                meta: [film.year, runtimeLabel(film.runtime), film.genres.slice(0, 2).join(', ')].filter(Boolean).join(' · '),
                rating: film.rating,
                vote: film.vote
              });
            }
          })
          .catch(() => undefined);
      } else if (spot.kind === 'series') {
        shows
          .feature(spot.id, spot.name, spot.tmdb ?? null)
          .then(show => {
            if (show) {
              keep({
                backdrop: show.backdrop,
                overview: show.overview,
                meta: [show.year, show.genres.slice(0, 2).join(', '), show.seasons ? t('show.seasons', { count: show.seasons }) : ''].filter(Boolean).join(' · '),
                rating: show.rating,
                vote: show.vote
              });
            }
          })
          .catch(() => undefined);
      }
    });
  });

  return computed(() => {
    const found = held();
    return found && found.key === asked() ? found.details : null;
  });
}
