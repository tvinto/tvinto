import { PlayingRecord, readPlayingRecord, recoveredProgress, recoveredViewings, reachedAtOf } from './playback-checkpoint.utils';

describe('a viewing that never closed', () => {
  const record: PlayingRecord = {
    at: 1_000,
    entries: {
      e1: { type: 'series', itemId: 'e1', seriesId: 's', season: 1, episodeNum: 1, name: 'Severance', episodeTitle: 'One', icon: null, containerExtension: 'mkv' },
      e2: { type: 'series', itemId: 'e2', seriesId: 's', season: 1, episodeNum: 2, name: 'Severance', episodeTitle: 'Two', icon: null, containerExtension: 'mkv' }
    }
  };

  it('is saved as the entry the page wrote down, at the position the player kept', () => {
    expect(recoveredProgress(record, { itemId: 'e2', positionSeconds: 1200, durationSeconds: 3000, at: 5_000 })).toEqual({
      ...record.entries['e2'],
      positionSeconds: 1200,
      durationSeconds: 3000
    });
  });

  it('is not saved when the player kept nothing, or nothing useful', () => {
    expect(recoveredProgress(record, null)).toBeNull();
    expect(recoveredProgress(record, {})).toBeNull();
    expect(recoveredProgress(record, { itemId: 'e1', positionSeconds: 0, durationSeconds: 3000, at: 5_000 })).toBeNull();
  });

  it('is not saved for an item the page did not write down, or from an older play', () => {
    expect(recoveredProgress(record, { itemId: 'film', positionSeconds: 60, durationSeconds: 3000, at: 5_000 })).toBeNull();
    expect(recoveredProgress(record, { itemId: 'e1', positionSeconds: 60, durationSeconds: 3000, at: 500 })).toBeNull();
    expect(recoveredProgress(null, { itemId: 'e1', positionSeconds: 60, durationSeconds: 3000, at: 5_000 })).toBeNull();
  });

  it('saves the episodes the player went on from too, each dated when it left, before where it ended up', () => {
    const viewings = recoveredViewings(record, {
      itemId: 'e2',
      positionSeconds: 30,
      durationSeconds: 3000,
      at: 9_000,
      left: [{ itemId: 'e1', positionSeconds: 2950, durationSeconds: 3000, at: 8_000 }]
    });

    expect(viewings.map(one => [one.progress.itemId, one.progress.positionSeconds, one.at])).toEqual([
      ['e1', 2950, new Date(8_000).toISOString()],
      ['e2', 30, new Date(9_000).toISOString()]
    ]);
  });

  it('saves an episode the player went on from when the next had not started yet', () => {
    const viewings = recoveredViewings(record, { left: [{ itemId: 'e1', positionSeconds: 2950, durationSeconds: 3000, at: 8_000 }] });

    expect(viewings.map(one => one.progress.itemId)).toEqual(['e1']);
  });

  it('reads back only a record it wrote', () => {
    expect(readPlayingRecord(JSON.stringify(record))).toEqual(record);
    expect(readPlayingRecord(null)).toBeNull();
    expect(readPlayingRecord('{"at":"x"}')).toBeNull();
    expect(readPlayingRecord('not json')).toBeNull();
  });
});

describe('reachedAtOf', () => {
  it("is the player's own time, an older APK's closing time, or nothing", () => {
    expect(reachedAtOf({ reachedAt: 2_000, closedOutOfSightAt: 3_000 })).toBe(new Date(2_000).toISOString());
    expect(reachedAtOf({ closedOutOfSightAt: 3_000 })).toBe(new Date(3_000).toISOString());
    expect(reachedAtOf({ reachedAt: null, closedOutOfSightAt: null })).toBeUndefined();
  });
});
