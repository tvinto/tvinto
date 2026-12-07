#!/usr/bin/env node
/**
 * A stand-in for TMDB's API on this machine, for seeing the TMDB parts of the
 * app (Movies' and TV Shows' rows, For You's Popular, the full lists) without
 * a real key and without asking TMDB anything.
 *
 *   node tools/qa/fake-tmdb.js --port <port>        (a server)
 *   require('./fake-tmdb').answer(url)             (no server at all)
 *
 * It answers TMDB's https://api.themoviedb.org/3/... with titles that
 * fake-xtream.js holds -- the films added in several copies among them --
 * and a few it does not, which must never show. Any key is taken. The app
 * asks TMDB's own address, so a test answers those requests itself through
 * DevTools' Fetch domain, with `answer`, which needs no port.
 */

const http = require('http');


// Pictures at TMDB's image address, which a test answers itself like the API (`/fake-backdrop.jpg`, `/fake-poster.jpg`).
const LONG = ' It runs on, as TMDB descriptions often do, for several sentences: who they are, what they lost, where it takes them, and the one thing that stands in the way, so a billboard has a whole paragraph to show rather than two lines.';
const film = (id, title, year, genres, language = 'en') => ({ id, title, original_title: title, original_language: language, release_date: `${year}-06-01`, genre_ids: genres, poster_path: '/fake-poster.jpg', backdrop_path: '/fake-backdrop.jpg', overview: `${title}, as the stand-in tells it.${LONG}`, vote_average: 7.4, vote_count: 3000 });
const show = (id, name, year, genres) => ({ id, name, original_name: name, original_language: 'en', first_air_date: `${year}-02-18`, genre_ids: genres, poster_path: '/fake-poster.jpg', backdrop_path: '/fake-backdrop.jpg', overview: `${name}, as the stand-in tells it.${LONG}`, vote_average: 8.1, vote_count: 900 });

// In the fake library: the films added in copies, and the older ones.
const odyssey = film(9001, 'The Odyssey', 2026, [12, 28]);
const fall = film(9002, 'Fall 2', 2026, [53]);
const mommy = film(9003, 'Other Mommy', 2026, [27]);
const surrender = film(9004, 'Never Surrender', 2026, [28]);
const harbour = film(9005, 'Quiet Harbour', 2025, [18]);
const matrix = film(603, 'The Matrix', 1999, [28, 878]);
const dune = film(438631, 'Dune', 2021, [878, 12]);
const spare = film(9006, 'Spare Copy', 2020, [18]);
// Made in Croatian, in an English-named category: "Only titles in my languages" with Hrvatski keeps it by TMDB's language alone.
const zagora = film(9007, 'Ljeto u Zagori', 2025, [18], 'hr');
// Made in Bulgarian: kept for a profile that chose Bulgarian, as Fall 2 is by its BG copy (card 56).
const sofia = film(9008, 'Sofia Nights', 2025, [18], 'bg');
// Namesakes, as TMDB has for most short titles: another The Odyssey, and a
// Quiet Harbour of the same year, so a match by name alone is not unique
// (For You's spotlight with no words, a film page with no backdrop; card 44).
const namesakes = [film(9010, 'The Odyssey', 1954, [12]), { ...film(9011, 'Quiet Harbour', 2025, [99]), vote_count: 3, backdrop_path: '' }];
// Not in the library: a row must leave these out.
const missing = [film(9100, 'Nowhere To Be Found', 2026, [28]), film(9101, 'Absent Friends', 2025, [18])];

const severance = show(95396, 'Severance', 2022, [18, 9648]);
const spareShow = show(9201, 'Spare Show', 2021, [18]);
const twelve = show(9202, 'Twelve Seasons', 2015, [35]);
// In three copies with different seasons; TMDB's says season 3, whose sixth episode aired two days ago.
const ringSaga = show(9203, 'Ring Saga', 2022, [18]);
const daysAgo = days => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
/** What a show's own page adds, where it differs from two seasons and nothing announced. */
const showDetails = {
  9203: () => ({
    number_of_seasons: 3,
    status: 'Returning Series',
    last_episode_to_air: { season_number: 3, episode_number: 6, name: 'The Sixth', air_date: daysAgo(2) },
    next_episode_to_air: null
  })
};
const missingShow = show(9300, 'Never Made', 2024, [18]);

const lists = {
  movie: {
    trending: [odyssey, missing[0], fall, matrix, mommy, dune, zagora, sofia],
    popular: [dune, odyssey, surrender, missing[1], matrix, fall, mommy, zagora, sofia],
    top: [matrix, dune, harbour, spare, missing[0]],
    new: [odyssey, fall, mommy, surrender, harbour, missing[1], zagora, sofia],
    genre: [matrix, dune, odyssey, surrender, fall, spare, zagora, sofia]
  },
  tv: {
    trending: [severance, missingShow, spareShow],
    popular: [spareShow, severance, twelve],
    top: [severance, twelve, missingShow],
    new: [severance, spareShow],
    genre: [severance, spareShow, twelve, ringSaga]
  }
};

const genres = {
  movie: [[28, 'Action'], [12, 'Adventure'], [18, 'Drama'], [27, 'Horror'], [878, 'Science Fiction'], [53, 'Thriller']],
  tv: [[18, 'Drama'], [35, 'Comedy'], [9648, 'Mystery']]
};

const page = results => ({ page: 1, results, total_pages: 1, total_results: results.length });
const all = [...Object.values(lists.movie).flat(), ...namesakes, ...Object.values(lists.tv).flat()];
/** "More like this": what TMDB recommends, most of it in the library (FilmService.moreLikeThis wants three). */
const recommended = { movie: [matrix, dune, fall, mommy, surrender, harbour, missing[0]], tv: [spareShow, twelve, ringSaga, severance] };

/** Which list a request is, by TMDB's own addresses (shared/tmdb/client.ts, listRequest). */
function listOf(kind, path, q) {
  if (path === `/trending/${kind}/week`) return 'trending';
  if (path === `/${kind}/popular`) return 'popular';
  if (path === `/discover/${kind}`) {
    if (q.get('with_genres')) return 'genre';
    if (q.get('release_date.gte') || q.get('first_air_date.gte')) return 'new';
    return 'top';
  }
  return null;
}

/** TMDB's answer to one address: { status, body }. */
function answer(address) {
  const url = new URL(address, 'http://x');
  const path = url.pathname.replace(/^\/3/, '');
  const send = (status, body) => ({ status, body });
  if (path === '/configuration') return send(200, { images: {} });
  for (const kind of ['movie', 'tv']) {
    const list = listOf(kind, path, url.searchParams);
    if (list) return send(200, page(url.searchParams.get('page') > 1 ? [] : lists[kind][list]));
    if (path === `/genre/${kind}/list`) return send(200, { genres: genres[kind].map(([id, name]) => ({ id, name })) });
    if (path === `/search/${kind}`) {
      const query = (url.searchParams.get('query') ?? '').toLowerCase();
      const key = kind === 'movie' ? 'title' : 'name';
      return send(200, page([...new Map(all.filter(one => one[key]?.toLowerCase() === query).map(one => [one.id, one])).values()]));
    }
    const detail = new RegExp(`^/${kind}/([0-9]+)(/.*)?$`).exec(path);
    if (detail) {
      const one = all.find(entry => entry.id === Number(detail[1]) && (kind === 'movie' ? entry.title : entry.name));
      if (!one) return send(404, { status_message: 'not found' });
      const names = genres[kind];
      return send(200, {
        ...one, runtime: 120, number_of_seasons: 2, genres: one.genre_ids.map(id => ({ id, name: names.find(([g]) => g === id)?.[1] ?? '' })),
        release_dates: { results: [] }, content_ratings: { results: [] }, recommendations: { results: recommended[kind].filter(other => other.id !== one.id) }, videos: { results: [] }, episodes: [],
        ...(kind === 'tv' ? showDetails[one.id]?.() : {})
      });
    }
  }
  return send(404, { status_message: 'not in the stand-in' });
}

module.exports = { answer };

if (require.main === module) {
  const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
  if (!port) throw new Error('--port <port>');
  http
    .createServer((req, res) => {
      const { status, body } = answer(req.url);
      console.info(`${req.method} ${req.url.split('?')[0]} ${status}`);
      res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' });
      res.end(req.method === 'OPTIONS' ? '' : JSON.stringify(body));
    })
    .listen(port, '127.0.0.1', () => console.info(`fake TMDB on http://127.0.0.1:${port}/3`));
}
