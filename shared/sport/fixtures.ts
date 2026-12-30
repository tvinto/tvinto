import { SportId } from './sports';
import { Teams, isTeam } from './teams';

/**
 * What is really being played, from ESPN's public scoreboard: when it starts
 * and the score. The guide says which channel, and cannot tell a match from
 * its repeat; this can. No key, and nobody's promise either -- it is what
 * ESPN's own pages read -- so everything here is optional: with no answer the
 * page shows the guide alone.
 *
 * Only a sport and a day are ever asked for: nothing about the person.
 */

export type FixtureState = 'before' | 'playing' | 'over';

export interface Fixture {
  id: string;
  sport: SportId;
  /** Epoch milliseconds. */
  start: number;
  state: FixtureState;
  /** Two sides, each by every name it goes by; null for a race or a fight night. */
  home: string[] | null;
  away: string[] | null;
  /** For what has no sides: words the title has to hold. */
  words: RegExp | null;
  /** "2–1", home first; '' before it starts. */
  score: string;
  /** "63'", "Q3 4:12", as they write it; '' unless playing. */
  clock: string;
}

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/';

/** Where each sport's scoreboard is. One missing here has the guide alone: no HNL, EuroLeague, handball, darts or snooker (30 December). */
const BOARDS: Partial<Record<SportId, readonly string[]>> = {
  football: ['soccer/all'],
  basketball: ['basketball/nba'],
  tennis: ['tennis/atp', 'tennis/wta'],
  hockey: ['hockey/nhl'],
  americanFootball: ['football/nfl', 'football/college-football'],
  baseball: ['baseball/mlb'],
  motorsport: ['racing/f1'],
  combat: ['mma/ufc'],
  rugby: ['rugby/270557', 'rugby/267979', 'rugby/271937', 'rugby/180659']
};

const HOUR = 3_600_000;

/** Days as the scoreboard files them, by the date in New York, covering the time between. */
export function boardDays(from: number, to: number): string[] {
  const inNewYork = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
  // By its parts: how a locale writes a date differs between Chromes ('en-CA' is 12/30/2026 in 111, a Hisense's).
  const dayOf = (at: number): string => {
    const parts = inNewYork.formatToParts(at);
    return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value ?? '').join('');
  };
  const days = new Set<string>();
  for (let at = from; at < to; at += 12 * HOUR) {
    days.add(dayOf(at));
  }
  days.add(dayOf(to));
  return [...days];
}

/** The addresses to read for a sport over a time; none where there is no scoreboard. */
export const boardAddresses = (sport: SportId, from: number, to: number): string[] =>
  (BOARDS[sport] ?? []).flatMap(board => boardDays(from, to).map(day => `${BASE}${board}/scoreboard?dates=${day}&limit=900`));

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value.filter(one => one && typeof one === 'object') as Json[]) : []);
const object = (value: unknown): Json => (value && typeof value === 'object' ? (value as Json) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');

const STATES: Record<string, FixtureState> = { pre: 'before', in: 'playing', post: 'over' };

/** A scoreboard's answer as fixtures, leniently: what cannot be read is left out. */
export function readBoard(sport: SportId, body: unknown): Fixture[] {
  return list(object(body)['events']).flatMap(event => {
    const matches = [...list(event['competitions']), ...list(event['groupings']).flatMap(group => list(group['competitions']))];
    if (sport === 'motorsport' || sport === 'combat') {
      return withoutSides(sport, event, matches);
    }
    return matches.flatMap(match => readMatch(sport, match, event));
  });
}

function readMatch(sport: SportId, match: Json, event: Json): Fixture[] {
  const start = Date.parse(text(match['date']) || text(event['date']));
  const sides = list(match['competitors']);
  const home = sides.find(side => side['homeAway'] === 'home') ?? sides[0];
  const away = sides.find(side => side !== home);
  if (!Number.isFinite(start) || !home || !away) {
    return [];
  }
  const names = (side: Json): string[] => {
    const who = { ...object(side['athlete']), ...object(side['team']) };
    return [...new Set(['displayName', 'shortDisplayName', 'name', 'location', 'fullName'].map(key => text(who[key])).filter(name => name && name !== 'TBD'))];
  };
  const homeNames = names(home);
  const awayNames = names(away);
  if (!homeNames.length || !awayNames.length) {
    return [];
  }
  const status = object(match['status'] ?? event['status']);
  const state = STATES[text(object(status['type'])['state'])] ?? 'before';
  const points = [text(home['score']), text(away['score'])];
  return [
    {
      id: text(match['id']) || text(event['id']),
      sport,
      start,
      state,
      home: homeNames,
      away: awayNames,
      words: null,
      score: state !== 'before' && points.every(Boolean) ? points.join('–') : '',
      clock: state === 'playing' ? text(object(status['type'])['shortDetail']) || text(status['displayClock']) : ''
    }
  ];
}

/** A race weekend's sessions one by one, and a fight night as one evening from its first bout to its last. */
function withoutSides(sport: SportId, event: Json, parts: Json[]): Fixture[] {
  const words = sport === 'motorsport' ? /formul[ae] ?(?:1|one|jedan)|(?<![a-z0-9])f1(?![a-z0-9])|grand prix/ : /(?<![a-z0-9])ufc(?![a-z0-9])/;
  const read = parts.flatMap(part => {
    const start = Date.parse(text(part['date']));
    const state = STATES[text(object(object(part['status'])['type'])['state'])] ?? 'before';
    return Number.isFinite(start) ? [{ id: text(part['id']) || text(event['id']), start, state }] : [];
  });
  if (!read.length) {
    return [];
  }
  const rest = { sport, home: null, away: null, words, score: '', clock: '' };
  if (sport === 'motorsport') {
    return read.map(part => ({ ...part, ...rest }));
  }
  const states = read.map(part => part.state);
  const state: FixtureState = states.every(one => one === 'over') ? 'over' : states.every(one => one === 'before') ? 'before' : 'playing';
  return [{ id: text(event['id']), start: Math.min(...read.map(part => part.start)), state, ...rest }];
}

/** The fixture two teams are playing nearest a time, whichever side the guide puts first. */
export function fixtureOf(fixtures: readonly Fixture[], teams: Teams | null, foldedTitle: string, at: number): Fixture | null {
  const found = fixtures.filter(({ home, away, words }) =>
    words
      ? words.test(foldedTitle)
      : !!teams && !!home && !!away && ((isTeam(teams.home, home) && isTeam(teams.away, away)) || (isTeam(teams.home, away) && isTeam(teams.away, home)))
  );
  return found.sort((a, b) => Math.abs(a.start - at) - Math.abs(b.start - at))[0] ?? null;
}
