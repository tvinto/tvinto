import 'fake-indexeddb/auto';

import { Stream, StreamType } from '@shared/types';
import { IndexedDbCatalogueStore } from './indexedDbCatalogueStore';

/**
 * The desktop's catalogue store.
 *
 * The test that matters is the last one: what a second launch finds. The
 * memory store this replaces passed everything else and still made the app
 * re-index the whole library at every launch, because nothing it wrote
 * survived the window closing.
 */

let databases = 0;

const freshName = (): string => `catalogue-test-${++databases}`;

const open = async (provider: string, name: string): Promise<IndexedDbCatalogueStore> => {
  const store = new IndexedDbCatalogueStore(provider, name);
  await store.initialise();
  return store;
};

const film = (id: string, name: string, added = 0): Stream =>
  ({ stream_id: id, name, added: String(added) }) as unknown as Stream;

const VOD: StreamType = 'vod';

describe('IndexedDbCatalogueStore', () => {
  it('keeps categories and streams, and reads them back', async () => {
    const store = await open('line-a', freshName());

    await store.writeCategories(VOD, [{ category_id: '1', category_name: 'HR' }] as never);
    await store.writeStreams(VOD, '1', [film('10', 'Ne diraj mi mamu')]);

    expect(await store.readCategories(VOD)).toHaveLength(1);
    expect(await store.readStreams(VOD, '1')).toHaveLength(1);
    expect(await store.readStreams(VOD, '2')).toEqual([]);
  });

  it('remembers when a category was asked about, empty or not', async () => {
    const store = await open('line-a', freshName());

    expect(await store.lastFetchedAt(VOD, '7')).toBeNull();
    await store.markFetched(VOD, '7', '2026-09-16T10:00:00.000Z');

    expect(await store.lastFetchedAt(VOD, '7')).toBe('2026-09-16T10:00:00.000Z');
  });

  it('finds streams by every word, across categories, up to the limit', async () => {
    const store = await open('line-a', freshName());
    await store.writeStreams(VOD, '1', [film('10', 'EN - X-Men Apocalypse'), film('11', 'EN - Logan')]);
    await store.writeStreams(VOD, '2', [film('12', 'EN - X-Men First Class')]);

    expect(await store.findStreams(VOD, ['x-men'], 10)).toHaveLength(2);
    expect(await store.findStreams(VOD, ['x-men', 'logan'], 10)).toEqual([]);
    expect(await store.findStreams(VOD, ['en'], 1)).toHaveLength(1);
  });

  it('lists what was added most recently, with the category it is in', async () => {
    const store = await open('line-a', freshName());
    await store.writeStreams(VOD, '1', [film('10', 'Older', 1000), film('11', 'No date')]);
    await store.writeStreams(VOD, '2', [film('12', 'Newer', 2000)]);

    const recent = await store.recentlyAdded(VOD, 5);

    expect(recent.map(stream => stream.name)).toEqual(['Newer', 'Older']);
    expect((recent[0] as unknown as { category_id: string }).category_id).toBe('2');
  });

  it('is still there on the next launch, which is the whole point', async () => {
    const name = freshName();
    const first = await open('line-a', name);
    await first.writeStreams(VOD, '1', [film('10', 'X-Men')]);
    await first.markFetched(VOD, '__whole_library__', '2026-09-16T10:00:00.000Z');
    first.close();

    const second = await open('line-a', name);

    expect(await second.readStreams(VOD, '1')).toHaveLength(1);
    expect(await second.lastFetchedAt(VOD, '__whole_library__')).toBe('2026-09-16T10:00:00.000Z');
    expect(await second.findStreams(VOD, ['x-men'], 5)).toHaveLength(1);
  });

  it('keeps two subscriptions apart', async () => {
    const name = freshName();
    const mine = await open('line-a', name);
    await mine.writeStreams(VOD, '1', [film('10', 'Mine')]);
    mine.close();

    const other = await open('line-b', name);

    expect(await other.readStreams(VOD, '1')).toEqual([]);
    expect(await other.lastFetchedAt(VOD, '1')).toBeNull();
  });

  it('forgets one subscription without touching the other', async () => {
    const name = freshName();
    const mine = await open('line-a', name);
    const other = await open('line-b', name);
    await mine.writeStreams(VOD, '1', [film('10', 'Mine')]);
    await other.writeStreams(VOD, '1', [film('20', 'Theirs')]);

    await mine.clear();
    mine.close();
    other.close();

    const reopenedMine = await open('line-a', name);
    const reopenedOther = await open('line-b', name);

    expect(await reopenedMine.readStreams(VOD, '1')).toEqual([]);
    expect(await reopenedOther.readStreams(VOD, '1')).toHaveLength(1);
  });

  it('answers for a category before the rest of the library is read, and keeps a newer one over it', async () => {
    const name = freshName();
    const first = await open('line-a', name);
    for (let at = 0; at < 20; at++) {
      await first.writeStreams(VOD, String(at), [film(String(at), `Film ${at}`, at + 1)]);
    }
    first.close();

    const second = await open('line-a', name);
    const written = second.writeStreams(VOD, '19', [film('190', 'Noviji')]);
    expect((await second.readStreams(VOD, '18'))[0].name).toBe('Film 18');
    await written;
    expect((await second.findStreams(VOD, ['film'], 100)).length).toBe(19);
    expect(await second.findStreams(VOD, ['noviji'], 100)).toHaveLength(1);
  });

  it('finds a name whatever its accents, at either end of a category, and by any of several words once', async () => {
    const store = await open('line-a', freshName());
    await store.writeStreams(VOD, '1', [film('1', 'HR - Čuvar  Đerdapa'), film('2', ''), film('3', 'EN - X-Men'), film('4', 'Zadnji čuvar')]);
    const ids = (found: Stream[]) => found.map(stream => stream.stream_id);

    expect(ids(await store.findStreams(VOD, ['cuvar'], 9))).toEqual(['1', '4']);
    expect(ids(await store.findStreams(VOD, ['cuvar', 'derdapa'], 9))).toEqual(['1']);
    expect(ids(await store.findStreams(VOD, ['xmen'], 9, true))).toEqual(['3']);
    expect(ids(await store.findStreamsWithAny(VOD, ['zadnji', 'cuvar', 'men'], 9))).toEqual(['1', '3', '4']);
  });

  it('works the newest out again once more are written', async () => {
    const store = await open('line-a', freshName());
    await store.writeStreams(VOD, '1', Array.from({ length: 300 }, (_, at) => film(String(at), `Film ${at}`, at + 1)));
    expect((await store.recentlyAdded(VOD, 2)).map(stream => stream.stream_id)).toEqual(['299', '298']);
    await store.writeStreams(VOD, '2', [film('900', 'Novo', 5000)]);
    expect((await store.recentlyAdded(VOD, 2)).map(stream => stream.stream_id)).toEqual(['900', '299']);
  });
});
