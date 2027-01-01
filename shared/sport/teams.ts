import { foldText } from '../xtream/guideSearch';
import { SportId, sportNamed } from './sports';

/**
 * Who plays, from a programme's title, and whether two spellings are one
 * team. A guide writes "Wolves", "Ny Giants" and now and then "Liverpoool"
 * where the fixtures say "Wolverhampton Wanderers", "New York Giants" and
 * "Liverpool" (tried on three countries' guides, 30 December).
 */

export interface Teams {
  home: string;
  away: string;
}

/** Sports played by two sides; elsewhere "A – B" is a race and its stage. */
const TWO_SIDED: ReadonlySet<SportId> = new Set<SportId>([
  'football', 'basketball', 'tennis', 'handball', 'hockey', 'volleyball', 'combat', 'waterpolo', 'americanFootball', 'baseball', 'rugby', 'cricket', 'darts', 'snooker'
]);

const VERSUS = /^(.+?)\s+(?:v|vs|vs\.|–|—|-)\s+(.+)$/i;
/** "Burnley play host to Sheffield United at Turf Moor", as a British description says it. */
const DESCRIBED = /^(.{3,40}?)\s+(?:v|vs\.?|play host to|take on|entertain|face|host|welcome)\s+(.{3,40}?)(?=\s+(?:at|in|on|for|to|from|as|with)\s|[.,;(]|$)/;

const ROUND = /^(?:(?:polu|cetvrt|četvrt|osmina )?fina\S*|(?:semi|quarter)-?finals?|runda|kolo|round|day|dan)(?![\p{L}])/iu;

const cleaned = (name: string): string =>
  name
    .replace(/\s*\((?:[žmzw]|ž|m|w)\)\s*$/i, '')
    .replace(/,.*$/, '')
    .replace(/\s+(?:finale|final|uživo|live)$/i, '')
    .trim();

function pairIn(text: string): Teams | null {
  const match = VERSUS.exec(text);
  if (!match) {
    return null;
  }
  // "Finale, Judd Trump – Wu Yize": the round comes before the names.
  const home = cleaned(match[1].replace(/^.*,\s*/, ''));
  const away = cleaned(match[2]);
  if (ROUND.test(home) || ROUND.test(away)) {
    return null;
  }
  // "Nogomet – Europa Liga" is a sport and its competition, not two teams.
  return home && away && !sportNamed(home) && !sportNamed(away) ? { home, away } : null;
}

/** The two sides of a match, or null when the programme names none. */
export function teamsOf(sport: SportId, title: string, description = ''): Teams | null {
  if (!TWO_SIDED.has(sport)) {
    return null;
  }
  const parts = title.split(/:\s+/);
  return pairIn(parts[parts.length - 1]) ?? pairIn(parts[parts.length - 1].replace(/^[^–-]+\s[–-]\s/, '')) ?? describedTeams(description);
}

function describedTeams(description: string): Teams | null {
  const match = DESCRIBED.exec(description.trim());
  // Only names: a sentence about a match starts in lower case somewhere, a team does not.
  const named = (name: string) => name.split(/\s+/).every(word => /^[\p{Lu}\d&]/u.test(word) || /^(?:and|of|de|the)$/.test(word));
  const [home, away] = [match?.[1].trim() ?? '', match?.[2].trim() ?? ''];
  return home && away && named(home) && named(away) ? { home: cleaned(home), away: cleaned(away) } : null;
}

/** What is left of a title without the sport, "Live" and the teams: "Premier League". */
export function competitionOf(title: string, teams: Teams | null): string {
  const parts = title.replace(/^live\b:?\s*/i, '').split(/:\s+/);
  const kept = teams && parts.length > 1 ? parts.slice(0, -1) : teams ? [] : parts;
  return kept
    .join(': ')
    .split(/\s+[–-]\s+/)
    .filter((part, index) => index > 0 || !isOnlySport(part))
    .join(' – ');
}

const ONLY_SPORT = /^(?:nogomet|fudbal|football|kosarka|basketball|rukomet|handball|odbojka|volleyball|tenis|tennis|hokej(?: na ledu)?|ice hockey|vaterpolo|boks|boxing|pikado|darts|snooker|snuker|atletika|biciklizam|ameri[ck]ki (?:nogomet|fudbal)|baseball|ragbi|rugby|golf|alpsko skijanje|moto ?sport)$/;
const isOnlySport = (text: string): boolean => ONLY_SPORT.test(foldText(text));

/** Words that name a club's kind rather than the club, and are left out by one side or the other. */
const FILLER = new Set(['fc', 'afc', 'cf', 'ac', 'as', 'sc', 'ssc', 'fk', 'nk', 'sk', 'kk', 'rk', 'hnk', 'sv', 'if', 'bk', 'cd', 'ud', 'rc', 'ogc', 'rcd', 'club', 'de', 'the', 'sl', 'ca']);

const wordsOf = (name: string): string[] => {
  const words = foldText(name.replace(/['’.]/g, '').replace(/[øØ]/g, 'o').replace(/[łŁ]/g, 'l').replace(/ß/g, 'ss'))
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const kept = words.filter(word => !FILLER.has(word) && !/^\d{1,4}$/.test(word));
  return kept.length ? kept : words;
};

/** Names no shortening rule reaches, both sides as words. Short on purpose: a wrong pair puts a wrong score on a match. */
const ALSO_CALLED: Record<string, string> = {
  wolves: 'wolverhampton wanderers', spurs: 'tottenham hotspur', psg: 'paris saint germain', 'paris sg': 'paris saint germain',
  'man city': 'manchester city', 'man utd': 'manchester united', 'man united': 'manchester united', 'c palace': 'crystal palace', bmouth: 'bournemouth',
  'nottm forest': 'nottingham forest', 'sheff utd': 'sheffield united', 'sheffield utd': 'sheffield united', 'sheff wed': 'sheffield wednesday',
  qpr: 'queens park rangers', 'west brom': 'west bromwich albion', 'ny giants': 'new york giants', 'ny jets': 'new york jets', 'ny knicks': 'new york knicks',
  'ny islanders': 'new york islanders', 'ny rangers': 'new york rangers', 'la lakers': 'los angeles lakers', 'la rams': 'los angeles rams', 'la kings': 'los angeles kings',
  'crvena zvezda': 'red star belgrade', bec: 'vienna', minhen: 'munich', 'bajern minhen': 'bayern munich', juventus: 'juventus', oklahoma: 'oklahoma city thunder',
  sporting: 'sporting cp', kopenhagen: 'copenhagen', 'atletico madrid': 'atletico madrid', 'inter milan': 'internazionale', inter: 'internazionale', dinamo: 'dinamo zagreb'
};

/**
 * Names already spelt: every programme is held against every match of its
 * sport, and working each name out anew stood an older television's browser
 * still for seconds. Emptied when full, so a device left on does not hoard.
 */
const SPELT = new Map<string, readonly string[]>();
const SPELT_KEPT = 5000;

const spelt = (name: string): readonly string[] => {
  let words = SPELT.get(name);
  if (!words) {
    const own = wordsOf(name);
    words = ALSO_CALLED[own.join(' ')]?.split(' ') ?? own;
    if (SPELT.size >= SPELT_KEPT) {
      SPELT.clear();
    }
    SPELT.set(name, words);
  }
  return words;
};

/** At most one letter added, left out or changed, for the words long enough that it cannot be another club. */
function nearly(a: string, b: string): boolean {
  if (a.length < 7 || Math.abs(a.length - b.length) > 1) {
    return false;
  }
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) {
    at += 1;
  }
  return a.slice(at + 1) === b.slice(at + 1) || a.slice(at) === b.slice(at + 1) || a.slice(at + 1) === b.slice(at);
}

/**
 * Whether what a guide wrote names a team: each of its words is one of the
 * team's, or starts one ("Nottingham", "Wolverhampton"). Never the other way
 * round, so "Manchester City" is not "Manchester".
 */
export function isTeam(written: string, names: readonly string[]): boolean {
  const words = spelt(written);
  return names.some(name => {
    const full = spelt(name);
    return words.every(word => full.some(one => one === word || (word.length >= 4 && one.startsWith(word)) || nearly(word, one)));
  });
}

/** A match as one string whichever side is first, for telling two airings of it are one. */
export const matchKey = (teams: Teams): string => [teams.home, teams.away].map(name => [...spelt(name)].sort().join(' ')).sort().join(' / ');
