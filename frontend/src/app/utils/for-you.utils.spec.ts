import { WatchProgress } from '@shared/types';
import { continueWatching, hideShow, latestPerShow, oneCopyPerShow, programmeOnNow, readHiddenShows, watchedWhen } from './for-you.utils';

const entry = (overrides: Partial<WatchProgress>): WatchProgress => ({
  type: 'vod',
  itemId: '1',
  name: 'Film',
  positionSeconds: 600,
  durationSeconds: 6000,
  completed: false,
  updatedAt: '2026-09-14T20:00:00Z',
  ...overrides
});

describe('continueWatching', () => {
  it('mixes the libraries newest first, and leaves out what was finished', () => {
    const result = continueWatching([
      [entry({ type: 'live', itemId: 'c', name: 'HRT 1', durationSeconds: 0, updatedAt: '2026-09-14T21:00:00Z' })],
      [
        entry({ itemId: 'f1', name: 'Tri zime', updatedAt: '2026-09-14T19:00:00Z' }),
        entry({ itemId: 'f2', name: 'Done', completed: true, positionSeconds: 5990, updatedAt: '2026-09-14T22:00:00Z' })
      ],
      [entry({ type: 'series', itemId: 'e1', name: 'Novine', seriesId: 's1', updatedAt: '2026-09-14T20:30:00Z' })]
    ]);

    expect(result.map(item => item.name)).toEqual(['HRT 1', 'Novine', 'Tri zime']);
  });

  it('gives a show one card, for its latest episode', () => {
    const result = continueWatching([
      [
        entry({ type: 'series', itemId: 'e1', seriesId: 's1', name: 'Novine', episodeNum: 1, updatedAt: '2026-09-14T18:00:00Z' }),
        entry({ type: 'series', itemId: 'e2', seriesId: 's1', name: 'Novine', episodeNum: 2, updatedAt: '2026-09-14T19:00:00Z' })
      ]
    ]);
    expect(result.map(item => item.itemId)).toEqual(['e2']);
  });

  it('gives a show on two providers one card, the newer', () => {
    const result = continueWatching([
      [
        entry({ type: 'series', itemId: '501', seriesId: '50', name: 'EN - Dark (2017)', updatedAt: '2026-09-14T18:00:00Z' }),
        entry({ type: 'series', itemId: 'p2~902', seriesId: 'p2~90', name: 'Dark (2017)', updatedAt: '2026-09-14T19:00:00Z' }),
        entry({ type: 'series', itemId: '601', seriesId: '60', name: 'Dark (2030)', updatedAt: '2026-09-14T17:00:00Z' })
      ],
      [entry({ itemId: '77', name: 'Inception (2010)' }), entry({ itemId: 'p2~88', name: 'HR - Inception (2010)', updatedAt: '2026-09-14T21:00:00Z' })]
    ]);
    expect(result.map(item => item.itemId)).toEqual(['p2~88', 'p2~902', '601']);
  });

  it('keeps no more than it is asked for', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      entry({ itemId: String(i), name: `Film ${i}`, updatedAt: new Date(Date.UTC(2026, 8, 1, i)).toISOString() })
    );
    expect(continueWatching([many], 5)).toHaveLength(5);
  });
});

describe('a show in Continue watching', () => {
  const show = (itemId: string, seriesId: string, updatedAt: string, completed = false) =>
    entry({ type: 'series', itemId, seriesId, name: seriesId, completed, positionSeconds: completed ? 2990 : 600, durationSeconds: 3000, updatedAt });

  it('stays when its latest episode was finished: there is a next one', () => {
    const result = continueWatching([[show('e4', 'novine', '2026-09-14T20:00:00Z', true)]]);

    expect(result.map(item => item.seriesId)).toEqual(['novine']);
  });

  it('is left out once taken out, and comes back when watched again', () => {
    const hidden = { novine: '2026-09-14T21:00:00Z' };

    expect(latestPerShow([show('e4', 'novine', '2026-09-14T20:00:00Z')], hidden)).toEqual([]);
    expect(latestPerShow([show('e5', 'novine', '2026-09-14T22:00:00Z')], hidden).map(item => item.itemId)).toEqual(['e5']);
  });

  it('reads a damaged list of taken-out shows as none', () => {
    expect(readHiddenShows('{nope')).toEqual({});
    expect(readHiddenShows(JSON.stringify({ a: '2026-09-14T21:00:00Z', b: 3 }))).toEqual({ a: '2026-09-14T21:00:00Z' });
  });
});

describe('watchedWhen', () => {
  const now = new Date(2026, 8, 14, 21, 0);

  it('says today, last night, yesterday, a weekday, or a date', () => {
    expect(watchedWhen(new Date(2026, 8, 14, 9).toISOString(), now)).toBe('today');
    expect(watchedWhen(new Date(2026, 8, 13, 22).toISOString(), now)).toBe('last night');
    expect(watchedWhen(new Date(2026, 8, 13, 10).toISOString(), now)).toBe('yesterday');
    expect(watchedWhen(new Date(2026, 8, 10, 10).toISOString(), now)).toBe('Thursday');
    expect(watchedWhen(new Date(2026, 7, 30, 10).toISOString(), now)).toBe('30 Aug');
  });

  it('says nothing for a date it cannot read', () => {
    expect(watchedWhen('not a date', now)).toBe('');
  });
});

describe('programmeOnNow', () => {
  const now = Date.parse('2026-09-14T20:00:00Z');

  it('finds the programme on air, with the time left and how far through', () => {
    const rows = [
      { title: 'Vijesti', start: '2026-09-14T19:00:00Z', stop: '2026-09-14T19:30:00Z' },
      { title: 'Dnevnik', start_timestamp: now / 1000 - 600, stop_timestamp: now / 1000 + 1800 }
    ];
    expect(programmeOnNow(rows, now)).toEqual({ title: 'Dnevnik', left: '30 min left', percent: 25 });
  });

  it('says nothing when nothing is on or there is no guide', () => {
    expect(programmeOnNow([{ title: 'Later', start: now + 60_000, stop: now + 120_000 }], now)).toBeNull();
    expect(programmeOnNow(undefined, now)).toBeNull();
  });
});

describe('oneCopyPerShow', () => {
  it('keeps the first copy of a show, so the one watched last', () => {
    const ids = new Map([['hp-4k', 7], ['hp-hd', 7], ['other', 8], ['hp-de', 7]]);
    expect(oneCopyPerShow(['hp-hd', 'other', 'hp-4k', 'hp-de'], ids)).toEqual(['hp-hd', 'other']);
  });

  it('keeps shows TMDB has not named yet', () => {
    expect(oneCopyPerShow(['a', 'b'], new Map())).toEqual(['a', 'b']);
  });
});

describe('hideShow', () => {
  const copy = (seriesId: string, name: string, updatedAt: string) => entry({ type: 'series', itemId: `e${seriesId}`, seriesId, name, updatedAt });
  const history = [
    copy('1', 'EN - Ring Saga HD (2022)', '2026-12-30T20:00:00Z'),
    copy('2', 'DE - Ring Saga (2022)', '2026-12-30T19:00:00Z'),
    copy('3', 'Another Show (2022)', '2026-12-30T18:00:00Z')
  ];

  it('takes out every copy of the show and no other show', () => {
    const hidden = hideShow(history[0], history, { old: 'x' }, '2026-12-30T21:00:00Z');
    expect(Object.keys(hidden).sort()).toEqual(['1', '2', 'old']);
    expect(continueWatching([history], 12, hidden).map(shown => shown.seriesId)).toEqual(['3']);
  });

  it('brings the show back once a copy is watched again', () => {
    const hidden = hideShow(history[0], history, {}, '2026-12-30T21:00:00Z');
    const again = { ...history[1], updatedAt: '2026-12-30T22:00:00Z' };
    expect(continueWatching([[history[0], again, history[2]]], 12, hidden).map(shown => shown.seriesId)).toEqual(['2', '3']);
  });
});
