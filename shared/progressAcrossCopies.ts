import { TmdbTitle } from './tmdb/client';
import { versionsOf } from './tmdb/popular';
import { WatchProgress } from './types';

/**
 * Watch progress across providers and copies (card 63). A position is stored
 * under the provider's own ids, and another provider's copy of the same show
 * or film has other ids: so a title is matched by what the copies are matched
 * by -- its name and year -- and an episode by its season and number.
 */

/** A library name as a title and a year: `posterTitle`, on the platform's side. */
export type ReadName = (name: string) => { title: string; year: number | null };

/** The entries of a history that are this film or show, on whichever provider or copy they were watched. */
export function historyOf(
  title: Pick<TmdbTitle, 'title' | 'originalTitle' | 'year'>,
  history: readonly WatchProgress[],
  read: ReadName
): WatchProgress[] {
  return versionsOf(title, history, entry => read(entry.name));
}

const newer = (a: WatchProgress, b: WatchProgress): WatchProgress => (Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a);

type NumberedEpisode = { id: string | number; season?: number | string | null; episode_num?: number | string | null };

const numbered = (season: unknown, episode: unknown): string | null =>
  season === null || season === undefined || episode === null || episode === undefined || season === '' || episode === ''
    ? null
    : `${Number(season)}:${Number(episode)}`;

/**
 * A show's positions from every copy, keyed by these episodes' ids: each
 * episode takes the newest position recorded for its season and number, or
 * for its own id where a position has no numbers.
 */
export function positionsByEpisode(episodes: readonly NumberedEpisode[], positions: readonly WatchProgress[]): Record<string, WatchProgress> {
  const byKey = new Map<string, WatchProgress>();
  const keep = (key: string, entry: WatchProgress) => {
    const known = byKey.get(key);
    byKey.set(key, known ? newer(known, entry) : entry);
  };
  for (const entry of positions) {
    keep(numbered(entry.season, entry.episodeNum) ?? `id:${entry.itemId}`, entry);
  }
  const found: Record<string, WatchProgress> = {};
  for (const episode of episodes) {
    const key = numbered(episode.season, episode.episode_num);
    const entry = (key && byKey.get(key)) || byKey.get(`id:${episode.id}`);
    if (entry) {
      found[String(episode.id)] = entry;
    }
  }
  return found;
}
