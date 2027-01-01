import { boardDays, boardAddresses, fixtureOf, readBoard, Fixture } from './fixtures';
import { Airing, sportItems, sportSections } from './page';
import { channelInLanguages, isEverySport, readSportSettings, sportAsked, writeSportSettings } from './settings';
import { isAboutSport, isSportChannel, saysLive, sportNamed, sportOf, SPORT_IDS, SportId } from './sports';
import { competitionOf, isTeam, matchKey, teamsOf } from './teams';

describe('sportOf', () => {
  it.each([
    ['Nogomet – Premier League: Fulham – Arsenal', 'football'],
    ['Fudbal - Engleska liga: Fulham - Arsenal', 'football'],
    ['Live EFL: Wrexham v Blackburn', 'football'],
    ['Američki fudbal - NFL: Cincinnati Bengals - Baltimore Ravens', 'americanFootball'],
    ['Košarka – Aba Liga: Studentski Centar – Zadar', 'basketball'],
    ['Hokej Na Ledu – Spengler Kup: Polufinale 2', 'hockey'],
    ['Alpsko Skijanje: Svjetski Kup – Bormio (m): Spust', 'winter'],
    ['Skijaški Skokovi: Svjetski Kup (4 Skakaonice) – Oberstdorf: Hs137', 'winter'],
    ['Pikado – Svjetsko Prvenstvo: London', 'darts'],
    ['Snuker - UK prvenstvo: Finale: Džad Tramp - Wu Yize', 'snooker'],
    ['Džudo, Grand Slam Dušanbe', 'combat'],
    ['Rukomet – Ep (ž): Polufinale 2', 'handball'],
    ['Moto Sport: WRC Hrvatska', 'motorsport'],
    ['Vaterpolo – Liga Prvaka: Jadran – Pro Recco', 'waterpolo']
  ])('reads %s', (title, sport) => expect(sportOf({ title })).toBe(sport));

  it('falls back on the category, and knows when it does not know', () => {
    expect(sportOf({ title: 'Inter - Lazio', category: 'Fudbal' })).toBe('football');
    expect(sportOf({ title: 'Dnevnik', category: 'Vijesti' })).toBeNull();
    expect(sportOf({ title: 'Spužva Bob Skockani' })).toBeNull();
    expect(sportOf({ title: 'Bob – Svjetski Kup, Altenberg (m)' })).toBe('winter');
    expect(sportNamed('Stolni tenis: Europsko prvenstvo')).toBeNull();
  });

  it('tells magazines from matches, and a guide that says live', () => {
    expect(isAboutSport('Magazin Lige Prvaka')).toBe(true);
    expect(isAboutSport('EFL Highlights')).toBe(true);
    expect(isAboutSport('Najava Programa')).toBe(true);
    expect(isAboutSport('Nogomet – Premier League: Fulham – Arsenal')).toBe(false);
    expect(saysLive('Live: EFL Championship')).toBe(true);
    expect(saysLive('Liverpool v Everton')).toBe(false);
  });

  it('knows a sports channel by name', () => {
    expect(['Arena.Sport.1.HD.hr', 'SkySp.Fball.HD.uk', 'TNT Sports 1', 'Eurosport 2', 'Arena.PREMIUM.1.rs', 'MAXSport 1'].every(name => isSportChannel(name))).toBe(true);
    expect(['HRT 1', 'U.and.Transport.uk', 'Cinemax'].some(name => isSportChannel(name))).toBe(false);
  });
});

describe('teams', () => {
  it('reads both sides and the competition', () => {
    const title = 'Nogomet – Premier League: Fulham – Arsenal';
    const teams = teamsOf('football', title);
    expect(teams).toEqual({ home: 'Fulham', away: 'Arsenal' });
    expect(competitionOf(title, teams)).toBe('Premier League');
    expect(teamsOf('football', 'Live EFL: West Brom v Stoke City')).toEqual({ home: 'West Brom', away: 'Stoke City' });
    expect(teamsOf('football', 'Live: EFL Championship', 'Burnley play host to Sheffield United at Turf Moor in the Sky Bet Championship.')).toEqual({
      home: 'Burnley',
      away: 'Sheffield United'
    });
  });

  it('takes no competition, stage or race for a team', () => {
    expect(teamsOf('football', 'Nogomet – Europa Liga')).toBeNull();
    expect(teamsOf('winter', 'Alpsko Skijanje: Svjetski Kup – Bormio')).toBeNull();
    expect(teamsOf('football', 'Football', 'Fans take on the weather in this film.')).toBeNull();
    expect(competitionOf('Alpsko Skijanje: Svjetski Kup – Bormio (m): Spust', null)).toBe('Alpsko Skijanje: Svjetski Kup – Bormio (m): Spust');
  });

  it('knows a team by a short name, a nickname and one wrong letter, and not another by half its name', () => {
    expect(isTeam('Nottingham', ['Nottingham Forest'])).toBe(true);
    expect(isTeam('Wolves', ['Wolverhampton Wanderers'])).toBe(true);
    expect(isTeam('Ny Giants', ['New York Giants'])).toBe(true);
    expect(isTeam('Liverpoool', ['Liverpool'])).toBe(true);
    expect(isTeam('Cincinanati', ['Cincinnati Bengals'])).toBe(true);
    expect(isTeam('Crvena zvezda', ['Red Star Belgrade'])).toBe(true);
    expect(isTeam('Manchester City', ['Manchester United'])).toBe(false);
    expect(isTeam('Atletico Madrid', ['Real Madrid'])).toBe(false);
  });

  it('is one match whichever side is first', () => {
    expect(matchKey({ home: 'Wolves', away: 'Millwall' })).toBe(matchKey({ home: 'Millwall', away: 'Wolverhampton Wanderers' }));
  });
});

const KICK_OFF = Date.parse('2026-12-30T19:30Z');
const MIN = 60_000;

const board = (state: string, scores = ['0', '0']) => ({
  events: [
    {
      id: '1',
      date: '2026-12-30T19:30Z',
      competitions: [
        {
          id: '1',
          date: '2026-12-30T19:30Z',
          status: { displayClock: "63'", type: { state, shortDetail: "63'" } },
          competitors: [
            { homeAway: 'home', score: scores[0], team: { displayName: 'Fulham', shortDisplayName: 'Fulham' } },
            { homeAway: 'away', score: scores[1], team: { displayName: 'Arsenal', shortDisplayName: 'Arsenal' } }
          ]
        }
      ]
    }
  ]
});

describe('the scoreboard', () => {
  it('reads a match, with a score only once it is played', () => {
    expect(readBoard('football', board('in', ['1', '2']))[0]).toMatchObject({ start: KICK_OFF, state: 'playing', score: '1–2', clock: "63'" });
    expect(readBoard('football', board('pre'))[0]).toMatchObject({ state: 'before', score: '', clock: '' });
  });

  it('reads tennis from its groupings, a race by session and a fight night whole', () => {
    const tennis = { events: [{ id: '9', date: '2026-12-30T05:00Z', groupings: [{ competitions: [{ id: '91', date: '2026-12-30T10:00Z', competitors: [{ athlete: { displayName: 'Novak Djokovic' } }, { athlete: { displayName: 'Marin Cilic' } }] }] }] }] };
    const [match] = readBoard('tennis', tennis);
    expect(fixtureOf([match], { home: 'Čilić', away: 'Đoković' }, '', match.start)).toBe(match);
    const parts = { events: [{ id: '7', date: '2026-12-30T10:00Z', competitions: [{ id: 'a', date: '2026-12-30T10:00Z', status: { type: { state: 'post' } } }, { id: 'b', date: '2026-12-30T14:00Z', status: { type: { state: 'pre' } } }] }] };
    expect(readBoard('motorsport', parts).map(one => one.state)).toEqual(['over', 'before']);
    expect(readBoard('combat', parts)).toHaveLength(1);
    expect(readBoard('combat', parts)[0].state).toBe('playing');
  });

  it.each([null, 'x', {}, { events: [null, {}, { competitions: [{}] }] }])('reads %j as nothing', body => {
    expect(readBoard('football', body)).toEqual([]);
  });

  it('asks for the days as New York has them, and only where there is a scoreboard', () => {
    expect(boardDays(Date.parse('2026-12-31T02:00Z'), Date.parse('2026-12-31T20:00Z'))).toEqual(['20261230', '20261231']);
    expect(boardAddresses('handball', 0, 1)).toEqual([]);
    expect(boardAddresses('football', KICK_OFF, KICK_OFF)).toEqual(['https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=20261230&limit=900']);
  });
});

describe('sportItems', () => {
  const airing = (title: string, channel: string, startMin = 0, minutes = 120): Airing<string> => ({
    title, description: '', category: '', channel, channelKey: channel, start: KICK_OFF + startMin * MIN, stop: KICK_OFF + (startMin + minutes) * MIN
  });
  const fixtures = (state = 'in', scores = ['1', '2']): Map<SportId, Fixture[]> => new Map([['football', readBoard('football', board(state, scores))]]);
  const now = KICK_OFF + 63 * MIN;

  it('puts one match on every channel that shows it, live with its score', () => {
    const items = sportItems([airing('Nogomet – Premier League: Fulham – Arsenal', 'Arena 1'), airing('Fudbal - Engleska liga: Fulham - Arsenal', 'Premium 2'), airing('Live EPL: Fulham v Arsenal', 'Sky', -30, 180)], fixtures(), now);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: 'live', title: 'Fulham – Arsenal', score: '1–2', clock: "63'", onNow: true });
    expect(items[0].airings.map(one => one.channel)).toEqual(['Sky', 'Arena 1', 'Premium 2']);
  });

  it('gives a repeat no score', () => {
    const [item] = sportItems([airing('Nogomet: Fulham – Arsenal', 'Arena 3', 600)], fixtures('post'), KICK_OFF + 610 * MIN);
    expect(item).toMatchObject({ status: 'repeat', score: '' });
  });

  it('does not call a guide an hour late a repeat', () => {
    expect(sportItems([airing('Fudbal: Fulham - Arsenal', 'Arena', 60)], fixtures(), now)[0].status).toBe('listed');
  });

  it('says only what the guide says without a scoreboard, and calls the second showing a repeat', () => {
    const items = sportItems([airing('Rukomet – Liga: Zagreb – Nexe', 'Arena 1'), airing('Rukomet – Liga: Zagreb – Nexe', 'Arena 1', 300), airing('Rukomet – Liga: Zagreb – Nexe', 'Arena 1', 600)], new Map(), KICK_OFF + 310 * MIN);
    // What has been on already is no longer in the list, so the first of the two left is all that is known.
    expect(items.map(item => item.status)).toEqual(['listed']);
    const overlapping = sportItems([airing('Rukomet – Liga: Zagreb – Nexe', 'Arena 1', 0, 200), airing('Rukomet – Liga: Zagreb – Nexe', 'Arena 2', 90)], new Map(), KICK_OFF + 100 * MIN);
    expect(overlapping.map(item => item.status)).toEqual(['listed', 'repeat']);
  });

  it('knows the sport in other languages the guides are in', () => {
    expect(['Fußball: Bayern – Köln', 'Футбол. Спартак – Зенит', 'Calcio: Roma – Lazio', 'Piłka nożna: Legia – Lech', 'Хоккей: СКА – ЦСКА'].map(title => sportOf({ title }))).toEqual([
      'football', 'football', 'football', 'football', 'hockey'
    ]);
  });

  it('takes the teams from the description when the title is only the competition', () => {
    expect(teamsOf('football', 'Live Premier League', 'Fulham v Arsenal (Kick-off 7.30pm). Coverage of the match.')).toEqual({ home: 'Fulham', away: 'Arsenal' });
  });

  it('reads a round before the names as the round', () => {
    expect(teamsOf('snooker', 'Snuker - Šangaj Masters: Finale, Kajren Vilson - Džad Tramp')).toEqual({ home: 'Kajren Vilson', away: 'Džad Tramp' });
    expect(teamsOf('tennis', 'Tenis - ATP Masters Montreal: Toronto - finale singla')).toBeNull();
  });

  it('waits for kick-off, however early a channel says live', () => {
    const [item] = sportItems([airing('Live Premier League: Fulham v Arsenal', 'Sky', -120, 240), airing('Nogomet: Fulham – Arsenal', 'Arena')], fixtures('pre'), KICK_OFF - 30 * MIN);
    expect(item).toMatchObject({ status: 'soon', start: KICK_OFF, onNow: true });
    expect(item.airings).toHaveLength(2);
  });

  it('knows a match later today is live then, from its kick-off rather than its studio', () => {
    const [item] = sportItems([airing('Nogomet: Fulham – Arsenal', 'Arena 1', -30, 180)], fixtures('pre'), KICK_OFF - 60 * MIN);
    expect(item).toMatchObject({ status: 'soon', start: KICK_OFF, score: '', onNow: false });
  });

  it('leaves out magazines, what has finished and what is no sport', () => {
    expect(sportItems([airing('Magazin Lige prvaka', 'A'), airing('Nogomet: Roma – Lazio', 'A', -300), airing('Dnevnik', 'A')], new Map(), now)).toEqual([]);
  });

  it('puts the followed sports first, in the order chosen, live before the rest', () => {
    const items = sportItems([airing('Nogomet: Roma – Lazio', 'A', 10), airing('Nogomet: Fulham – Arsenal', 'B'), airing('Tenis: Sinner – Alcaraz', 'C'), airing('Rukomet: Zagreb – Nexe', 'D')], fixtures(), now);
    const sections = sportSections(items, ['handball', 'tennis']);
    expect(sections.map(section => section.sport)).toEqual(['handball', 'tennis', 'football']);
    expect(sections[2].items.map(item => item.title)).toEqual(['Fulham – Arsenal', 'Roma – Lazio']);
  });
});

describe('the settings', () => {
  it('reads what it wrote, and nonsense as nothing chosen', () => {
    const chosen = { follow: ['tennis', 'football'] as SportId[], languages: ['hr', 'en'] };
    expect(readSportSettings(writeSportSettings(chosen))).toEqual(chosen);
    expect(readSportSettings(writeSportSettings({ follow: [], languages: [] }))).toEqual({ follow: [], languages: [] });
    expect([isEverySport(SPORT_IDS), isEverySport([...SPORT_IDS].reverse()), isEverySport([])]).toEqual([true, false, false]);
    expect([null, '', '{"follow":["tennis"]}', writeSportSettings({ follow: [], languages: null })].map(sportAsked)).toEqual([false, false, false, true]);
    expect(readSportSettings('{"follow":["chess","tennis"],"languages":["xx"]}')).toEqual({ follow: ['tennis'], languages: null });
    expect(readSportSettings('nonsense')).toEqual({ follow: [], languages: null });
  });

  it('keeps channels in the chosen languages, and those that do not say', () => {
    expect(channelInLanguages('UK: Sky Sports 1', '', ['hr', 'en'])).toBe(true);
    expect(channelInLanguages('Arena Sport 1', 'RS| SPORT', ['hr'])).toBe(true);
    expect(channelInLanguages('DE: DAZN 1', '', ['hr', 'en'])).toBe(false);
    expect(channelInLanguages('DE: DAZN 1', '', [])).toBe(true);
    expect(channelInLanguages('Eurosport 1', '', ['hr'])).toBe(true);
  });
});
