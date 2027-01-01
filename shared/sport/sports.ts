import { foldText } from '../xtream/guideSearch';

/**
 * Which sport a programme is, from what its guide says. A Croatian guide has
 * no categories at all and starts a title with the sport ("Nogomet – Premier
 * League: Fulham – Arsenal"); a Serbian one has a category per sport; a
 * British one says only "Sports", and the competition is in the title.
 */

/** The sports the page knows, in the order they are listed when none is followed. */
export const SPORT_IDS = [
  'football', 'basketball', 'tennis', 'handball', 'hockey', 'volleyball', 'motorsport', 'combat', 'winter', 'cycling',
  'athletics', 'waterpolo', 'americanFootball', 'baseball', 'rugby', 'cricket', 'golf', 'darts', 'snooker', 'horses'
] as const;
export type SportId = (typeof SPORT_IDS)[number];

export const isSportId = (id: unknown): id is SportId => (SPORT_IDS as readonly unknown[]).includes(id);

/**
 * Words, folded, that name each sport at the start of a word. In the order
 * they are tried: "americki fudbal" before "fudbal", "stolni tenis" nowhere.
 */
const WORDS: ReadonlyArray<[SportId, string]> = [
  ['americanFootball', 'nfl|ncaa football|college football|american football|ameri[ck]\\w* (?:nogomet|fudbal|football)|football americano|super bowl'],
  ['rugby', 'rugby|ragbi|six nations|gallagher prem'],
  ['handball', 'гандбол|ракомет|handball|rukomet|handbal|balonmano|ehf'],
  ['volleyball', 'волеибол|одбојка|volleyball|odbojka|voleibol|volley|pallavolo|siatkowka'],
  ['waterpolo', 'waterpolo|water polo|vaterpolo|wasserball'],
  ['basketball', 'баскетбол|кошарка|basketball|basket|kosarka|koszykowka|baloncesto|nba|wnba|euroleague|evroliga|euroliga|eurocup|aba liga|acb'],
  ['hockey', 'хоккеи|хокеј|hokej|ice hockey|eishockey|hockey|nhl|khl|spengler'],
  ['baseball', 'baseball|bejzbol|bejzbal|mlb|world series'],
  ['cricket', 'cricket|kriket|the hundred|big bash|ipl|test match'],
  ['motorsport', 'formula|formel|f1|f2|f3|moto ?gp|moto ?[23]|moto ?sport|motorsport|motocross|motorne utrke|auto trke|wrc|nascar|indycar|superbike|superbikes|enduro|dtm|le mans|reli|rally'],
  ['combat', 'boks|boxing|boxen|boxeo|boxe|mma|ufc|kickbox|kik ?boks|wrestling|wwe|aew|judo|dzudo|karate|taekwondo|efc|ksw|fnc|pfl|bellator|borilack|rvanje|hrvanje'],
  ['winter', 'alpsko|alpine ski|ski|skijask|skijanje|skijanju|biatlon|biathlon|snowboard|nordijsk|bobsleigh|bobsled|skeleton|bob(?=\\s*[:–(])|luge|sankanje|curling|klizanje|umetnicko klizanje|figure skating|speed skating|wintersport'],
  ['cycling', 'biciklizam|biciklistick|cycling|ciclismo|radsport|uci|cyclocross|ciklokros|tour de|giro d|vuelta|velo'],
  ['athletics', 'atletika|athletics|leichtathletik|lakoatletika|dijamantna|diamond league|marathon|maraton'],
  ['darts', 'darts|pikado'],
  ['snooker', 'snooker|snuker|bilijar|biljar|pool billiard'],
  ['golf', 'golf|pga|ryder cup|dp world tour|liv golf'],
  ['horses', 'horse racing|racing replay|racing tv|galop|konjicki|preponsko|show jumping|equestrian'],
  ['tennis', 'теннис|тенис|tennis|tenis|atp|wta|wimbledon|roland garros|us open|australian open|davis cup'],
  ['football', 'voetbal|calcio|piłka nozna|футбол|фудбал|nogomet|fudbal|football|futbol|fussball|soccer|futsal|premier league|championship|league (?:one|two|1|2)|efl|epl|spfl|fa cup|carabao|bundesliga|la ?liga|serie a|ligue 1|eredivisie|liga prvaka|liga sampiona|champions league|europa liga|europa league|conference league|superliga|coppa italia|copa (?:libertadores|del rey|sudamericana)']
];

const PATTERNS = WORDS.map(([id, words]) => ({ id, pattern: new RegExp(`(?<![a-z0-9])(?:${words})(?![a-z0-9])`) }));
/** Words that are read as a stem, so an ending may follow ("skijaski", "borilacki sportovi"). */
const STEMS = /(?<![a-z0-9])(?:(skijask|nordijsk)|(borilack|kickbox)|(biciklistick)|(atletik|lakoatletik)|(kosark)|(rukomet)|(odbojk)|(nogomet|fudbal)|(tenis))[a-z]*/;
const STEM_SPORTS: readonly SportId[] = ['winter', 'combat', 'cycling', 'athletics', 'basketball', 'handball', 'volleyball', 'football', 'tennis'];

/** The sport some words name, or null. */
export function sportNamed(text: string): SportId | null {
  // foldText leaves ß, and folds й to и as every accent.
  const folded = foldText(text).replace(/ß/g, 'ss');
  // Table tennis is not tennis, and is no sport the page has.
  if (/stoln[iao]\w* tenis|stoni tenis|table tennis/.test(folded)) {
    return null;
  }
  // The sport a title opens with is the one it is, whatever follows it.
  const [opening] = folded.split(/\s*[:–]\s*|\s+-\s+/);
  for (const part of opening === folded ? [folded] : [opening, folded]) {
    const found = PATTERNS.find(entry => entry.pattern.test(part));
    if (found) {
      return found.id;
    }
    const stem = STEMS.exec(part);
    if (stem) {
      return STEM_SPORTS[stem.slice(1).findIndex(group => group !== undefined)];
    }
  }
  return null;
}

/** The sport of a programme: its title's words first, then its category's. */
export const sportOf = (programme: { title: string; category?: string }): SportId | null =>
  sportNamed(programme.title) ?? sportNamed(programme.category ?? '');

/**
 * Programmes about a sport rather than of it: magazines, news, highlights and
 * the filler a guide has where it knows nothing. Not what somebody opening
 * the page to watch a match is after.
 */
const ABOUT = new RegExp(
  '(?<![a-z0-9])(?:' +
    'pregled|magazin\\w*|najava\\w*|sazetak|sazetci|studio|vijesti|vesti|news|najbolje od|best of|highlights?|hlts|hls|review|preview|round ?up|' +
    'goals|golovi|show|podcast|interview|intervju|documentary|dokumentar\\w*|classics?|stories|story|prica|price|replay|desk|breakfast|catch-up|' +
    'emisija|program|program\\w* coming soon|top \\d+|legends|legende|heroes|countdown|build-up|specijal|specials|daily|weekly|fantasy|insiders|good morning|ref watch|talk|films|rewind|academy|school of|tales|plays of the (?:year|week)|anatomija|anatomy|sideline|flashpoint|reload|this is|serving|my ryder cup' +
    ')(?![a-z0-9])'
);

export const isAboutSport = (title: string): boolean => ABOUT.test(foldText(title));

/** Whether a guide marks the programme as live in its own words: "Live: ...", "(uživo)". */
export const saysLive = (title: string): boolean => /^live(?![a-z0-9])|[([]live[)\]]|(?<![a-z0-9])(?:uzivo|direktan prenos|izravni prijenos|en directo|en direct|in diretta)(?![a-z0-9])/.test(foldText(title));

/** Whether a channel shows mostly sport, by its name or its guide id: only those are read whole. */
const SPORT_CHANNEL =
  /sport|sky ?sp|(?<![a-z])tnt ?s|dazn|be ?in ?s|(?<![a-z])espn|(?<![a-z])sk ?\d|setanta|eleven|viaplay|ziggo|nba tv|nfl network|nhl network|mlb network|fight|golf|racing|motorvision|motowizja|tennis|futbol|football|laliga|la liga|bundesliga|premier league|arena ?(?:premium|adrenalin|tenis|\d)|red bull tv|supertennis|teledeporte|(?<![a-z])gol(?![a-z])|lfc ?tv|mutv/;
const NOT_SPORT_CHANNEL = /transport|passport/;

export const isSportChannel = (...names: readonly (string | undefined)[]): boolean =>
  names.some(name => {
    const folded = foldText((name ?? '').replace(/[._]/g, ' '));
    return SPORT_CHANNEL.test(folded) && !NOT_SPORT_CHANNEL.test(folded);
  });

/** What to look for in titles on channels that are not sports channels: a word in the title, in the guides' languages. */
export const SPORT_SEARCH_WORDS = ['nogomet', 'fudbal', 'football', 'fußball', 'futbol', 'kosarka', 'basketball', 'rukomet', 'handball', 'tenis', 'odbojka', 'formula 1', 'skijanje', 'calcio', 'voetbal', 'футбол', 'фудбал'] as const;

/** How many programmes one word may bring. */
export const SPORT_SEARCH_LIMIT = 200;
