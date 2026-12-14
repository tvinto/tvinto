import { historyOf, positionsByEpisode, ReadName } from './progressAcrossCopies';
import { WatchProgress } from './types';

// The platform's posterTitle in small: "EN - Name (2019)".
const read: ReadName = name => {
  const match = /^(?:[A-Z]{2} - )?(.*?)(?: \((\d{4})\))?$/.exec(name);
  return { title: match?.[1] ?? name, year: match?.[2] ? Number(match[2]) : null };
};

const entry = (over: Partial<WatchProgress>): WatchProgress => ({
  type: 'series',
  itemId: 'e',
  name: 'Show',
  positionSeconds: 600,
  durationSeconds: 1200,
  completed: false,
  updatedAt: '2026-12-14T10:00:00Z',
  ...over
});

// Provider A's episode 2, and provider B's copy of the same show under other ids.
const onA = entry({ itemId: '501', seriesId: '50', season: 1, episodeNum: 2, name: 'EN - Dark (2017)' });
const bEpisodes = [
  { id: 'p2~901', season: 1, episode_num: 1 },
  { id: 'p2~902', season: 1, episode_num: 2 }
];

describe('progress across providers', () => {
  it("finds provider A's episode for provider B's copy of the same show", () => {
    expect(historyOf({ title: 'Dark', originalTitle: 'Dark', year: '2017' }, [onA], read)).toEqual([onA]);
    expect(positionsByEpisode(bEpisodes, [onA])).toEqual({ 'p2~902': onA });
  });

  it("finds provider A's film for provider B's copy", () => {
    const film = entry({ type: 'vod', itemId: '77', name: 'HR - Inception (2010)' });
    expect(historyOf({ title: 'Inception', originalTitle: 'Inception', year: '2010' }, [film], read)).toEqual([film]);
  });

  it('keeps apart shows of the same name from another year', () => {
    const remake = entry({ itemId: '601', seriesId: '60', season: 1, episodeNum: 2, name: 'Dark (2030)' });
    expect(historyOf({ title: 'Dark', originalTitle: 'Dark', year: '2017' }, [onA, remake], read)).toEqual([onA]);
  });

  it('takes the newest position of an episode, whichever provider it was on', () => {
    const onB = entry({ itemId: 'p2~902', seriesId: 'p2~90', season: 1, episodeNum: 2, name: 'Dark', positionSeconds: 900, updatedAt: '2026-12-14T11:00:00Z' });
    expect(positionsByEpisode(bEpisodes, [onA, onB])['p2~902']).toBe(onB);
  });

  it('leaves a show only on one provider as it was', () => {
    const own = [{ id: '501', season: 1, episode_num: 2 }];
    expect(positionsByEpisode(own, [onA])).toEqual({ '501': onA });
    const unnumbered = entry({ itemId: '501', seriesId: '50' });
    expect(positionsByEpisode([{ id: '501' }], [unnumbered])).toEqual({ '501': unnumbered });
  });
});
