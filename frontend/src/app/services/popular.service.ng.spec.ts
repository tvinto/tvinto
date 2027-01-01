import { webcrypto } from 'crypto';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { Stream } from '@shared/types';
import { TmdbTrending } from '@shared/tmdb/client';
import { API_URL } from './api-url';
import { LocalProfileService } from './local-profile.service';
import { AccountService } from './account.service';
import { AccountKeysService } from './account-keys.service';
import { PopularService } from './popular.service';
import { TmdbService } from './tmdb.service';
import { XtreamService } from './xtream.service';
import { SettingsService } from './settings.service';

/**
 * "Popular now": the week's trending titles from TMDB,
 * kept to the ones this library has, each with every copy of it -- and the
 * key it is asked with: the one typed on this device, else the sync
 * service's.
 */

const trend = (kind: 'movie' | 'tv', id: number, title: string, year: string): TmdbTrending => ({
  kind,
  id,
  title,
  originalTitle: title,
  overview: '',
  year,
  poster: `/${id}.jpg`
});

const stream = (id: number, name: string): Stream => ({ stream_id: String(id), name, icon: '' }) as Stream;

describe('PopularService', () => {
  let tmdbAsked: string[];
  let searched: string[];
  let libraryLooks = 0;
  let fetched: string[];
  /** This profile's settings: "Only titles in my languages" among them. */
  const settings = signal<Record<string, string>>({});

  /** TMDB's list, films and shows apart, twenty -- here two -- to a page. */
  const setup = (options: { trending?: TmdbTrending[]; held?: Record<string, Stream[]>; key?: boolean; perPage?: number; failFrom?: number; locked?: string[]; whole?: boolean; arrives?: boolean; libraryAt?: string } = {}) => {
    tmdbAsked = [];
    searched = [];
    libraryLooks = 0;
    fetched = [];
    // A library held whole unless a test says otherwise; `arrives` when downloading it works.
    let whole = options.whole ?? true;
    const perPage = options.perPage ?? 20;
    const client = {
      list: async (kind: 'movie' | 'tv', list: string, _language: string, page: number) => {
        tmdbAsked.push(list === 'trending' ? `${kind}:${page}` : `${kind}:${list}:${page}`);
        if (options.failFrom && page >= options.failFrom) {
          throw new Error('TMDB answered 503');
        }
        const all = (options.trending ?? []).filter(item => item.kind === kind);
        return { items: all.slice((page - 1) * perPage, page * perPage), pages: Math.max(1, Math.ceil(all.length / perPage)) };
      }
    };
    settings.set({});
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SettingsService, useValue: { get: (key: string) => settings()[key] ?? null } },
        { provide: TmdbService, useValue: { client: async () => (options.key === false ? null : client) } },
        {
          provide: XtreamService,
          useValue: {
            findHeld: async (type: string, query: string) => {
              searched.push(`search ${type}:${query}`);
              return options.held?.[`search ${type}:${query}`] ?? [];
            },
            findHeldTitles: async (type: string, titles: string[]) =>
              new Map(
                titles.map(title => {
                  searched.push(`${type}:${title}`);
                  return [title, options.held?.[`${type}:${title}`] ?? []];
                })
              ),
            getCategories: (type: string) => of(type === 'vod' ? [{ category_id: '5', category_name: '|EX-YU| STRANI FILMOVI' }] : []),
            libraryOwner: async () => 'owner',
            libraryAt: async () => (libraryLooks++, whole ? (options.libraryAt ?? 'T1') : null),
            fetchLibraryIfNeverHeld: async (type: string) => {
              fetched.push(type);
              whole = options.arrives ?? false;
              return whole;
            },
            allowed: (_type: string, held: Stream) => !(options.locked ?? []).includes(held.stream_id)
          }
        }
      ]
    });
    return TestBed.inject(PopularService);
  };

  beforeEach(() => localStorage.clear());

  it("reads any of TMDB's lists the same way, each kept apart", async () => {
    const service = setup({ trending: [trend('movie', 1, 'Sacrifice', '2025')], held: { 'vod:Sacrifice': [stream(10, 'EN - Sacrifice (2025)')] } });
    expect((await service.page('movie', 1, 'top')).found.map(entry => entry.item.id)).toEqual([1]);
    await service.page('movie', 1, 'genre-80');
    await service.page('movie', 1, 'top');
    expect(tmdbAsked).toEqual(['movie:top:1', 'movie:genre-80:1']);
  });

  it('keeps the trending titles this library has, films and shows apart, each with every copy, in TMDB order', async () => {
    const service = setup({
      trending: [trend('movie', 1, 'Sacrifice', '2025'), trend('tv', 2, 'The Bear', '2022'), trend('movie', 3, 'Dune: Part Two', '2024')],
      held: {
        'vod:Dune: Part Two': [stream(10, 'EN - Dune: Part Two (2024)'), stream(11, '[4K] - Dune Part Two 4K'), stream(12, 'EN - Dune (2021)')],
        'series:The Bear': [stream(20, '|EN| The Bear')]
      }
    });

    const films = await service.popular('movie');
    const shows = await service.popular('tv');

    expect(films.map(entry => [entry.item.title, entry.type, entry.versions.map(v => v.stream_id)])).toEqual([['Dune: Part Two', 'vod', ['10', '11']]]);
    expect(shows.map(entry => [entry.item.title, entry.type, entry.versions.map(v => v.stream_id)])).toEqual([['The Bear', 'series', ['20']]]);
  });

  it('reads on down the list a page at a time, for Show more', async () => {
    const titles = ['A', 'B', 'C', 'D', 'E'].map((title, index) => trend('movie', index + 1, title, '2025'));
    const service = setup({
      trending: titles,
      perPage: 2,
      held: { 'vod:A': [stream(1, 'A')], 'vod:D': [stream(4, 'D')], 'vod:E': [stream(5, 'E')] }
    });

    const pages = [await service.page('movie', 1), await service.page('movie', 2), await service.page('movie', 3)];

    expect(pages.map(page => page.found.map(entry => entry.item.title))).toEqual([['A'], ['D'], ['E']]);
    expect(pages.map(page => page.pages)).toEqual([3, 3, 3]);
    expect(pages.map(page => page.checked)).toEqual([2, 2, 1]);
  });

  it('asks TMDB once a day for a page, and nothing at all without a key', async () => {
    const service = setup({ trending: [trend('movie', 1, 'Sacrifice', '2025')] });
    await service.popular('movie');
    await service.popular('movie');
    expect(tmdbAsked).toEqual(['movie:1']); // a list of one page, asked once

    // Another launch the same day reads the kept pages.
    const again = setup({ trending: [trend('movie', 1, 'Sacrifice', '2025')] });
    await again.page('movie', 1);
    expect(tmdbAsked).toEqual([]);

    localStorage.clear();
    const keyless = setup({ key: false });
    expect(await keyless.popular('movie')).toEqual([]);
    expect(await keyless.page('movie', 1)).toEqual({ found: [], checked: 0, pages: 0 });
    expect(searched).toEqual([]);
  });

  it('mixes films and shows into one row by their places on their own lists, ten at most', async () => {
    const service = setup({
      trending: [trend('movie', 1, 'Hope', '2026'), trend('movie', 3, 'Sinners', '2025'), trend('tv', 4, 'Unheld', '2024'), trend('tv', 2, 'Severance', '2022')],
      held: { 'vod:Hope': [stream(1, 'Hope')], 'series:Severance': [stream(2, 'Severance')], 'vod:Sinners': [stream(3, 'Sinners')] }
    });

    // Hope is first among films; Sinners and Severance both second, and on a tie the film goes first.
    expect((await service.mixed()).map(entry => entry.item.title)).toEqual(['Hope', 'Sinners', 'Severance']);
    expect(await service.mixed(2)).toHaveLength(2);
  });

  // Over a minute on a user's TV, and For You did it on every visit (21 October).
  it('works the row out once a day, and keeps to what the lock still allows', async () => {
    localStorage.clear();
    const trending = [trend('movie', 1, 'Hope', '2026'), trend('tv', 2, 'Severance', '2022')];
    const held = { 'vod:Hope': [stream(1, 'Hope')], 'series:Severance': [stream(2, 'Severance')] };
    await setup({ trending, held }).mixed();

    const again = setup({ trending, held, locked: ['2'] });
    expect((await again.lastMixed())?.map(entry => entry.item.title)).toEqual(['Hope']);
    expect((await again.mixed()).map(entry => entry.item.title)).toEqual(['Hope']);
    expect(searched).toEqual([]);
  });

  it("lets last week's list stand in while TMDB is away", async () => {
    const titles = [trend('movie', 1, 'Hope', '2026')];
    const held = { 'vod:Hope': [stream(1, 'Hope')] };
    await setup({ trending: titles, held }).popular('movie');
    const kept = JSON.parse(localStorage.getItem('xtream_tmdb_trending_movie')!);
    localStorage.setItem('xtream_tmdb_trending_movie', JSON.stringify({ ...kept, at: Date.now() - 3 * 24 * 60 * 60 * 1000 }));

    const away = setup({ trending: titles, held, failFrom: 1 });
    expect((await away.popular('movie')).map(entry => entry.item.title)).toEqual(['Hope']);

    localStorage.setItem('xtream_tmdb_trending_movie', JSON.stringify({ ...kept, at: Date.now() - 8 * 24 * 60 * 60 * 1000 }));
    localStorage.removeItem('xtream_popular_pages');
    await expect(setup({ trending: titles, held, failFrom: 1 }).page('movie', 1)).rejects.toThrow('TMDB answered 503');
  });

  it("keeps a list's matched pages for the day, and shows the last while today's is worked out", async () => {
    const titles = [trend('movie', 1, 'Hope', '2026'), trend('movie', 2, 'Dune', '2021')];
    const held = { 'vod:Hope': [stream(1, 'Hope')], 'vod:Dune': [stream(2, 'Dune')] };
    await setup({ trending: titles, held }).popular('movie', 12, 'top');

    // Another visit the same day: nothing asked of TMDB, nothing looked up.
    const later = setup({ trending: titles, held, locked: ['2'] });
    expect((await later.popular('movie', 12, 'top')).map(entry => entry.item.title)).toEqual(['Hope']);
    expect([...tmdbAsked, ...searched]).toEqual([]);

    // A day on, the last row is there at once while today's is matched.
    const kept = JSON.parse(localStorage.getItem('xtream_popular_pages')!);
    localStorage.setItem('xtream_popular_pages', JSON.stringify(kept.map((page: { at: number }) => ({ ...page, at: page.at - 2 * 24 * 60 * 60 * 1000 }))));
    const tomorrow = setup({ trending: titles, held });
    expect((await tomorrow.lastPopular('movie', 12, 'top'))?.map(entry => entry.item.title)).toEqual(['Hope', 'Dune']);
    expect(searched).toEqual([]);
    expect(await tomorrow.lastPopular('movie', 12, 'trending')).toBeNull();
  });

  it('downloads a library never held whole before matching against it (24 November)', async () => {
    const titles = [trend('movie', 1, 'Dune', '2021')];
    const service = setup({ trending: titles, held: { 'vod:Dune': [stream(2, 'Dune')] }, whole: false, arrives: true });
    const page = await service.page('movie', 1, 'top');
    expect(fetched).toEqual(['vod']);
    expect(page.found.map(entry => entry.item.title)).toEqual(['Dune']);
    expect(page.incomplete).toBeUndefined();
  });

  it('never keeps a page or a row matched against a library not held whole', async () => {
    const titles = [trend('movie', 1, 'Hope', '2026'), trend('tv', 2, 'Severance', '2022')];
    const held = { 'vod:Hope': [stream(1, 'Hope')], 'series:Severance': [stream(3, 'Severance')] };
    // Only what the categories opened so far hold: nothing.
    const early = setup({ trending: titles, whole: false });
    const page = await early.page('movie', 1, 'top');
    expect(page).toEqual(expect.objectContaining({ found: [], incomplete: true }));
    expect(await early.mixed()).toEqual([]);
    expect(localStorage.getItem('xtream_popular_pages')).toBeNull();
    expect(localStorage.getItem('xtream_popular_row')).toBeNull();

    // A partial answer is not kept either.
    const partial = setup({ trending: titles, held: { 'vod:Hope': held['vod:Hope'] }, whole: false });
    expect((await partial.mixed()).map(entry => entry.item.title)).toEqual(['Hope']);
    expect(localStorage.getItem('xtream_popular_row')).toBeNull();

    // Once the library is there, the same day, the list is matched again and found.
    const later = setup({ trending: titles, held });
    expect((await later.page('movie', 1, 'top')).found.map(entry => entry.item.title)).toEqual(['Hope']);
    expect((await later.mixed()).map(entry => entry.item.title)).toEqual(['Hope', 'Severance']);
  });

  it('keeps a page or a row matched against the library held whole across a later download, read with no database look (card 35)', async () => {
    const titles = [trend('movie', 1, 'Hope', '2026'), trend('tv', 2, 'Severance', '2022')];
    const held = { 'vod:Hope': [stream(1, 'Hope')], 'series:Severance': [stream(3, 'Severance')] };
    const first = setup({ trending: titles, held, libraryAt: 'T1' });
    await first.mixed();
    await first.page('movie', 1);

    // The libraries downloaded again within the day: Back to Movies matched every page again behind it.
    const after = setup({ trending: titles, held, libraryAt: 'T2' });
    expect((await after.mixed()).map(entry => entry.item.title)).toEqual(['Hope', 'Severance']);
    expect((await after.page('movie', 1)).found.map(entry => entry.item.title)).toEqual(['Hope']);
    expect(searched).toEqual([]);
    expect(libraryLooks).toBe(0);
  });

  it('throws away once what versions before 25 November kept, the "none" of an empty library among it', async () => {
    const titles = [trend('movie', 1, 'Hope', '2026')];
    const held = { 'vod:Hope': [stream(1, 'Hope')] };
    // The shapes 1.0.130 left: every page found=0, fresh, with no library time.
    const empty = { found: [], checked: 20, pages: 25 };
    localStorage.setItem('xtream_popular_pages', JSON.stringify([{ key: 'movie:trending:1', at: Date.now(), library: 'owner', page: empty }]));
    localStorage.setItem('xtream_popular_row', JSON.stringify({ at: Date.now(), library: 'owner', limit: 10, found: [] }));
    localStorage.setItem('xtream_tmdb_genre_counts_movie', JSON.stringify({ at: Date.now(), counts: { 28: 0 } }));
    localStorage.setItem('xtream_tmdb_genre_counts_tv', JSON.stringify({ at: Date.now(), counts: { 18: 1 } }));

    const service = setup({ trending: titles, held });
    for (const key of ['xtream_popular_pages', 'xtream_popular_row', 'xtream_tmdb_genre_counts_movie', 'xtream_tmdb_genre_counts_tv']) {
      expect(localStorage.getItem(key)).toBeNull();
    }
    expect((await service.popular('movie')).map(entry => entry.item.title)).toEqual(['Hope']);

    // Once only: what this version keeps stays.
    const kept = localStorage.getItem('xtream_popular_pages');
    setup({ trending: titles, held });
    expect(localStorage.getItem('xtream_popular_pages')).toBe(kept);
  });

  it('keeps to titles made in the chosen languages or with a copy in one while "Only titles in my languages" is on, the default ones while none are chosen, and to everything when off', async () => {
    const service = setup({
      trending: [
        { ...trend('movie', 1, 'Dune', '2021'), originalLanguage: 'en' },
        { ...trend('movie', 2, 'Ljeto u Zagori', '2025'), originalLanguage: 'hr' },
        { ...trend('movie', 3, 'Never Surrender', '2026'), originalLanguage: 'en' },
        { ...trend('movie', 4, 'Fall 2', '2026'), originalLanguage: 'en' }
      ],
      held: {
        'vod:Dune': [{ ...stream(10, 'Dune (2021)'), category_id: '5' } as Stream],
        'vod:Ljeto u Zagori': [stream(20, 'Ljeto u Zagori (2025)')],
        'vod:Never Surrender': [stream(30, 'EN - Never Surrender (2026)'), stream(31, 'HR - Never Surrender (2026)')],
        'vod:Fall 2': [stream(40, 'EN - Fall 2 (2026)')]
      }
    });
    const ids = async () => (await service.page('movie', 1)).found.map(entry => entry.item.id);

    expect(await ids()).toEqual([1, 2, 3, 4]);
    service.keepShown('discover:movie', 'owner', 'every title');
    // On with no languages chosen: the app's own, as Settings says (English here).
    settings.set({ croatianOnly: 'on' });
    expect(await ids()).toEqual([1, 3, 4]);
    settings.set({ croatianOnly: 'on', languages: '["hr"]' });
    expect(await ids()).toEqual([1, 2, 3]);
    // What a page showed with the switch the other way is never shown again.
    expect(service.lastShown('discover:movie', 'owner')).toBeNull();
    expect(tmdbAsked).toEqual(['movie:1']);
    settings.set({ croatianOnly: 'off', languages: '["hr"]' });
    expect(await ids()).toEqual([1, 2, 3, 4]);
    expect(service.lastShown('discover:movie', 'owner')).toBe('every title');
  });

  it('looks up a list of titles in one go, each with its own copies', async () => {
    const service = setup({ held: { 'vod:Hope': [stream(1, 'Hope')] } });
    const copies = await service.copiesIn('vod', [trend('movie', 1, 'Hope', '2026'), trend('movie', 2, 'Unheld', '2020')]);
    expect(copies.get(1)?.map(held => held.stream_id)).toEqual(['1']);
    expect(copies.get(2)).toEqual([]);
  });

  it("finds a film's copies by all its names in one read, and searches by its title only when that finds none", async () => {
    const amelie = { title: 'Amelie', originalTitle: 'Le Fabuleux Destin', year: '2001' };
    const held = setup({ held: { 'vod:Le Fabuleux Destin': [stream(1, 'FR - Le Fabuleux Destin (2001)')] } });
    expect((await held.copiesOf(amelie, 'vod')).map(copy => copy.stream_id)).toEqual(['1']);
    expect(searched).toEqual(['vod:Amelie', 'vod:Le Fabuleux Destin']);

    const spelt = setup({ held: { 'search vod:Amelie': [stream(2, 'EN - Amelie (2001)')] } });
    expect((await spelt.copiesOf(amelie, 'vod')).map(copy => copy.stream_id)).toEqual(['2']);
    expect(searched).toEqual(['vod:Amelie', 'vod:Le Fabuleux Destin', 'search vod:Amelie']);
  });

  it('keeps what the row found when TMDB stops answering, and tells a page asked for on purpose', async () => {
    const titles = ['A', 'B', 'C', 'D'].map((title, index) => trend('movie', index + 1, title, '2025'));
    const service = setup({ trending: titles, perPage: 2, failFrom: 2, held: { 'vod:A': [stream(1, 'A')] } });

    expect((await service.popular('movie')).map(entry => entry.item.title)).toEqual(['A']);
    await expect(service.page('movie', 2)).rejects.toThrow('TMDB answered 503');
  });
});

describe('TmdbService', () => {
  const setup = (options: { serviceKey?: string | null; local?: boolean; tmdbStatus?: number } = {}) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { get: () => of({ data: { apiKey: options.serviceKey ?? null } }) } },
        { provide: API_URL, useValue: () => 'https://sync.example/api' },
        { provide: LocalProfileService, useValue: { active: signal(options.local ?? false) } }
      ]
    });
    const service = TestBed.inject(TmdbService);
    const used: string[] = [];
    service.fetchImpl = async url => {
      used.push(new URL(url).searchParams.get('api_key') ?? '');
      const status = options.tmdbStatus ?? 200;
      return { ok: status === 200, status, json: async () => ({ results: [] }) };
    };
    return { service, used };
  };

  beforeEach(() => localStorage.clear());

  it("uses the key typed on this device before the sync service's, and the service's otherwise", async () => {
    const { service, used } = setup({ serviceKey: 'service-key' });
    await (await service.client())!.trending('movie', 'en-US');
    await service.setOwnKey('  own-key  ');
    await (await service.client())!.trending('movie', 'en-US');
    service.clearOwnKey();
    await (await service.client())!.trending('movie', 'en-US');

    expect(used).toEqual(['service-key', 'own-key', 'own-key', 'service-key']);
    expect(localStorage.getItem('xtream_tmdb_key')).toBeNull();
  });

  it('has a client without an account only once a key is typed', async () => {
    const { service } = setup({ local: true, serviceKey: 'never-asked' });
    expect(await service.client()).toBeNull();
    await service.setOwnKey('own-key');
    expect(await service.client()).not.toBeNull();
  });

  it('keeps nothing TMDB refuses', async () => {
    const { service } = setup({ tmdbStatus: 401 });
    await expect(service.setOwnKey('wrong')).rejects.toThrow('TMDB answered 401');
    expect(service.ownKey()).toBe('');
    expect(localStorage.getItem('xtream_tmdb_key')).toBeNull();
  });
});

describe('TmdbService, signed in', () => {
  const MADE_UP = 'deadbeefdeadbeefdeadbeefdeadbeef';
  const ENC = new Uint8Array(32).fill(5);
  /** The sync service the account's devices share. */
  let kept: { payload: string } | null;

  /** One device of the account: a fresh TmdbService, as after clearing the app's data. */
  const device = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: HttpClient,
          useValue: {
            get: (url: string) => of({ data: url.endsWith('/tmdb/key') ? kept : { apiKey: 'service-key' } }),
            post: (_url: string, body: { payload: string }) => ((kept = body), of({ data: body })),
            delete: () => ((kept = null), of({ data: null }))
          }
        },
        { provide: API_URL, useValue: () => 'https://sync.example/api' },
        { provide: LocalProfileService, useValue: { active: signal(false) } },
        { provide: AccountService, useValue: { account: signal({ id: 1 }), deliberateSignOuts: signal(0) } },
        { provide: AccountKeysService, useValue: { sealingKey: () => ENC } }
      ]
    });
    const service = TestBed.inject(TmdbService);
    const used: string[] = [];
    service.fetchImpl = async url => {
      used.push(new URL(url).searchParams.get('api_key') ?? '');
      return { ok: true, status: 200, json: async () => ({ results: [] }) };
    };
    return { service, used };
  };

  beforeAll(() => Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }));

  beforeEach(() => {
    localStorage.clear();
    kept = null;
  });

  it('keeps a key on the account, sealed, for every device of it, and removing it there removes it everywhere', async () => {
    const one = device();
    await one.service.setOwnKey(MADE_UP);
    expect(kept?.payload).not.toContain(MADE_UP);
    expect(localStorage.getItem('xtream_tmdb_key')).toBeNull();

    const other = device();
    await (await other.service.client())!.trending('movie', 'en-US');
    expect(other.used).toEqual([MADE_UP]);

    await other.service.clearOwnKey();
    const third = device();
    await (await third.service.client())!.trending('movie', 'en-US');
    expect(third.used).toEqual(['service-key']);
  });

  it('gives a key this device kept to an account that has none', async () => {
    localStorage.setItem('xtream_tmdb_key', MADE_UP);
    await device().service.client();
    expect(kept).not.toBeNull();
    expect(localStorage.getItem('xtream_tmdb_key')).toBeNull();

    const other = device();
    await (await other.service.client())!.trending('movie', 'en-US');
    expect(other.used).toEqual([MADE_UP]);
  });
});
