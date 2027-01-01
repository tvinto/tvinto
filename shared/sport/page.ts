import { foldText } from '../xtream/guideSearch';
import { Fixture, fixtureOf } from './fixtures';
import { SPORT_IDS, SportId, isAboutSport, saysLive, sportOf } from './sports';
import { Teams, competitionOf, matchKey, teamsOf } from './teams';

/**
 * The Sport page: programmes from the guide as matches and races, each once
 * with every channel here that shows it, and what is known about whether it
 * is live. Plain functions, so the rules can be tested without a guide, a
 * scoreboard or a page.
 */

/** A programme on a channel that can be watched here. `C` is whatever the page plays. */
export interface Airing<C> {
  title: string;
  description: string;
  category: string;
  start: number;
  stop: number;
  channel: C;
  /** What tells one channel from another. */
  channelKey: string;
  /** The guide's programme this was made of: its words are read once, whatever channel it is then put on. */
  programme?: object;
}

/**
 * - `live`: being played now, by the scoreboard or the guide's own words
 * - `soon`: later, and the scoreboard agrees that is when it is played
 * - `repeat`: played already
 * - `listed`: the guide says it is on, and nothing says whether it is live
 */
export type SportStatus = 'live' | 'soon' | 'repeat' | 'listed';

export interface SportItem<C> {
  key: string;
  sport: SportId;
  /** "Fulham – Arsenal", or the title without its sport. */
  title: string;
  competition: string;
  start: number;
  stop: number;
  onNow: boolean;
  status: SportStatus;
  score: string;
  clock: string;
  airings: Airing<C>[];
}

const MINUTE = 60_000;
/** A broadcast opens up to an hour before kick-off, for the studio; longer only where the guide says it is live. */
const STUDIO = 60 * MINUTE;
/** How far into a match a channel may join it before it must be a repeat. */
const LONGEST = 150 * MINUTE;

/** Whether a programme is the match as it is played: on from before it starts until well into it. */
export const showsFixture = (airing: { title: string; start: number; stop: number }, fixture: Fixture): boolean =>
  airing.start - 5 * MINUTE <= fixture.start &&
  (saysLive(airing.title) || fixture.start - airing.start <= STUDIO) &&
  airing.stop > fixture.start + 45 * MINUTE;

interface Read<C> {
  airing: Airing<C>;
  sport: SportId;
  teams: Teams | null;
  fixture: Fixture | null;
  status: SportStatus;
}

type Words = { sport: SportId; teams: Teams | null; folded: string } | null;
/** What a programme's own words say, read once: the page is worked out again every minute and with every score. */
const words = new WeakMap<object, Words>();

function wordsOf(airing: Airing<unknown>): Words {
  const source = airing.programme ?? airing;
  let read = words.get(source);
  if (read === undefined) {
    const sport = sportOf(airing);
    read = sport && !isAboutSport(airing.title) ? { sport, teams: teamsOf(sport, airing.title, airing.description), folded: foldText(airing.title) } : null;
    words.set(source, read);
  }
  return read;
}

/** The sport an airing is of, or null for none and for programmes about one. */
export const sportShown = (airing: Airing<unknown>): SportId | null => wordsOf(airing)?.sport ?? null;

function statusOf(airing: Airing<unknown>, fixture: Fixture | null, now: number): SportStatus {
  const onNow = airing.start <= now && airing.stop > now;
  if (fixture && showsFixture(airing, fixture)) {
    // A small cup's scoreboard can stay at "scheduled" while it is played, so
    // the kick-off having passed counts as well as its word.
    if (fixture.state === 'before' && now < fixture.start) {
      return 'soon';
    }
    return !onNow ? 'soon' : fixture.state === 'over' ? 'listed' : 'live';
  }
  if (saysLive(airing.title)) {
    return onNow ? 'live' : 'soon';
  }
  // Up to LONGEST after kick-off it may be the match on a guide that runs
  // late (a Serbian one is an hour out), so only past that is it a repeat.
  return fixture && airing.start > fixture.start + LONGEST ? 'repeat' : 'listed';
}

/** What a list of programmes holds of sport, grouped: on now first, then soonest. */
export function sportItems<C>(airings: readonly Airing<C>[], fixtures: ReadonlyMap<SportId, readonly Fixture[]>, now: number): SportItem<C>[] {
  const groups = new Map<string, Read<C>[]>();
  for (const airing of [...airings].sort((a, b) => a.start - b.start)) {
    const said = airing.stop > now ? wordsOf(airing) : null;
    if (!said) {
      continue;
    }
    const { sport, teams, folded } = said;
    const fixture = fixtureOf(fixtures.get(sport) ?? [], teams, folded, airing.start);
    const read: Read<C> = { airing, sport, teams, fixture, status: statusOf(airing, fixture, now) };
    const key = groupKey(read, groups);
    groups.set(key, [...(groups.get(key) ?? []), read]);
  }
  const items = [...groups].map(([key, reads]) => itemOf(key, reads, now));
  // A repeat is worth offering while it is on, not worth announcing.
  return withRepeats(items)
    .filter(item => item.onNow || item.status !== 'repeat')
    .sort((a, b) => place(a) - place(b) || a.start - b.start || a.title.localeCompare(b.title));
}

/** Live, then what else is on, then matches known to be live later, then what the guide lists, last a repeat. */
const place = (item: SportItem<unknown>): number =>
  item.status === 'live' ? 0 : item.status === 'repeat' ? 4 : item.status === 'soon' ? 2 : item.onNow ? 1 : 3;

/** The match itself whatever each guide calls it; a repeat, or what no scoreboard knows, by its names and its time. */
function groupKey<C>(read: Read<C>, groups: ReadonlyMap<string, unknown>): string {
  if (read.fixture && read.fixture.home && showsFixture(read.airing, read.fixture)) {
    return `${read.sport} ${read.fixture.id}`;
  }
  const name = read.teams ? matchKey(read.teams) : foldText(competitionOf(read.airing.title, null) || read.airing.title);
  // Channels rarely agree on the minute: within half an hour is one showing.
  const slot = Math.floor(read.airing.start / (30 * MINUTE));
  const keyAt = (at: number) => `${read.sport} ${name} @${at}`;
  return groups.has(keyAt(slot - 1)) ? keyAt(slot - 1) : keyAt(slot);
}

const RANK: Record<SportStatus, number> = { live: 0, soon: 1, listed: 2, repeat: 3 };

function itemOf<C>(key: string, reads: readonly Read<C>[], now: number): SportItem<C> {
  const best = [...reads].sort((a, b) => RANK[a.status] - RANK[b.status])[0];
  const { fixture, teams, airing, sport } = best;
  const status = best.status;
  // Never on a repeat: whoever watches one may not want to know how it ended.
  const scored = !!fixture && showsFixture(airing, fixture) && airing.start <= now;
  const competition = competitionOf(airing.title, teams);
  const seen = new Set<string>();
  return {
    key,
    sport,
    title: teams ? `${teams.home} – ${teams.away}` : competition || airing.title,
    competition: teams ? competition : '',
    // The match's own start where it is known, not the studio's before it.
    start: status === 'soon' && fixture && showsFixture(airing, fixture) ? fixture.start : Math.min(...reads.map(read => read.airing.start)),
    stop: Math.max(...reads.map(read => read.airing.stop)),
    onNow: reads.some(read => read.airing.start <= now),
    status,
    score: scored ? fixture.score : '',
    clock: scored ? fixture.clock : '',
    airings: reads.map(read => read.airing).filter(one => !seen.has(one.channelKey) && !!seen.add(one.channelKey))
  };
}

/** A match no scoreboard knows, listed twice: the later one is a repeat, unless it is one guide an hour out. */
function withRepeats<C>(items: SportItem<C>[]): SportItem<C>[] {
  const first = new Map<string, number>();
  const nameOf = (item: SportItem<C>) => `${item.sport} ${foldText(item.title)} ${foldText(item.competition)}`;
  for (const item of items) {
    first.set(nameOf(item), Math.min(first.get(nameOf(item)) ?? Infinity, item.start));
  }
  return items.map(item => (item.status === 'listed' && item.start > first.get(nameOf(item))! + 75 * MINUTE ? { ...item, status: 'repeat' as const } : item));
}

export interface SportSection<C> {
  sport: SportId;
  followed: boolean;
  items: SportItem<C>[];
}

/** One section per sport with something in it: the followed ones first, in the order chosen, then the rest. */
export function sportSections<C>(items: readonly SportItem<C>[], followed: readonly SportId[]): SportSection<C>[] {
  const order = [...followed, ...SPORT_IDS.filter(sport => !followed.includes(sport))];
  return order.flatMap(sport => {
    const mine = items.filter(item => item.sport === sport);
    return mine.length ? [{ sport, followed: followed.includes(sport), items: mine }] : [];
  });
}
