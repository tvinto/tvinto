import { Category, Stream, StreamType } from '@shared/types';
import { CatalogueStore } from '@shared/xtream/catalogue';
import { breather } from '@shared/breathe';

/**
 * The desktop's catalogue, kept in IndexedDB.
 *
 * What MemoryCatalogueStore should have been. A catalogue that lasts only as
 * long as the window sounded like a shrug -- "one request per category per
 * launch" -- and was not, because of the one thing that is not per category:
 * the whole-library index behind search. Its freshness mark went with the
 * window, so every launch the first search rebuilt the index, and a user
 * watched "Getting every film for search -- once a day…" once a day became
 * once a session. Nothing was wrong with the rule; there was nowhere to
 * remember that it had been kept.
 *
 * IndexedDB wants nothing installed -- unlike SQLite on Electron, which needs a
 * native module rebuilt against its ABI -- and the quota runs to hundreds of
 * megabytes, where a slimmed library is a few.
 *
 * Rows are kept per category, so indexing writes a few hundred small records
 * rather than one enormous one. A mirror of them is held in memory and read
 * from for searching, which is no more memory than the memory store used after
 * an index anyway.
 *
 * A VIDAA television keeps its catalogue here too, on a processor many times
 * slower. So the mirror is filled behind the first screen rather than before
 * it, everything that goes through a whole library stops to let the page
 * answer (`breather`), and names are searched as one text per category, which
 * the browser does at once, rather than one by one.
 */

const DATABASE = 'iptv-catalogue';
const VERSION = 1;

const CATEGORIES = 'categories';
const STREAMS = 'streams';
const MARKS = 'marks';

interface CategoriesRow {
  provider: string;
  type: StreamType;
  categories: Category[];
}

interface StreamsRow {
  provider: string;
  type: StreamType;
  categoryId: string;
  streams: Stream[];
}

interface MarkRow {
  provider: string;
  type: StreamType;
  categoryId: string;
  at: string;
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/**
 * A transaction as a promise, resolved when it commits.
 *
 * A request can succeed and the transaction abort afterwards; reporting an
 * index as filed when nothing reached the disk is exactly the failure this
 * store exists to prevent.
 */
const committed = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('The catalogue transaction was abandoned'));
  });

/**
 * Every key belonging to one subscription.
 *
 * IndexedDB sorts arrays after every other kind of key, so `[provider, []]`
 * sits above `[provider, anything, anything]` and the range covers the
 * subscription exactly -- which is what lets a change of line be forgotten in
 * one delete rather than a cursor walking the library.
 */
const wholeProvider = (provider: string): IDBKeyRange =>
  IDBKeyRange.bound([provider], [provider, []]);

const openCatalogueDatabase = (name: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(name, VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(CATEGORIES)) {
        database.createObjectStore(CATEGORIES, { keyPath: ['provider', 'type'] });
      }
      if (!database.objectStoreNames.contains(STREAMS)) {
        database.createObjectStore(STREAMS, { keyPath: ['provider', 'type', 'categoryId'] });
      }
      if (!database.objectStoreNames.contains(MARKS)) {
        // Apart from the rows they describe, so an index cut short leaves rows
        // behind without a mark saying the library was filed.
        database.createObjectStore(MARKS, { keyPath: ['provider', 'type', 'categoryId'] });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Rows of streams read in one go while the mirror is filled. */
const ROWS_AT_ONCE = 3;

/** How many of the newest are worked out at once: more than any row shows. */
const NEWEST_KEPT = 200;

/** A category's names as one text, a line each, to look for words in. */
interface NameText {
  /** The rows it was made of: others mean it is out of date. */
  streams: Stream[];
  /** Folded as `foldText` folds: no accents, lower case. */
  text: string;
  /** Where each name begins, and where the text ends. */
  starts: Uint32Array;
}

const nameText = (streams: Stream[], joined: boolean): NameText => {
  let text = streams.map(stream => (stream.name ?? '').replace(/\s+/g, ' ')).join('\n');
  if (/[^\0-\x7f]/.test(text)) {
    text = text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd');
  }
  text = text.toLowerCase();
  if (joined) {
    // As `searchable` writes a name.
    text = text.replace(/[ \-:.'|_,/!&]/g, '');
  }
  const starts = new Uint32Array(streams.length + 1);
  for (let line = 1, at = -1; line < streams.length; line++) {
    at = text.indexOf('\n', at + 1);
    starts[line] = at + 1;
  }
  starts[streams.length] = text.length + 1;
  return { streams, text, starts };
};

/** The lines a word is on, in order. */
const linesWith = ({ text, starts }: NameText, word: string): number[] => {
  const lines: number[] = [];
  let line = 0;
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, starts[line + 1])) {
    let above = starts.length - 1;
    while (above - line > 1) {
      const middle = (line + above) >> 1;
      if (starts[middle] <= at) {
        line = middle;
      } else {
        above = middle;
      }
    }
    lines.push(line);
    if (starts[line + 1] >= text.length) {
      break;
    }
  }
  return lines;
};

export class IndexedDbCatalogueStore implements CatalogueStore {
  private database: IDBDatabase | null = null;

  /** The mirror searched and read from; the database is what makes it survive. */
  private readonly categories = new Map<StreamType, Category[]>();
  private readonly streams = new Map<string, Stream[]>();
  private readonly marks = new Map<string, string>();
  private readonly names = new Map<string, NameText>();
  private readonly newest = new Map<string, Stream[]>();
  /** Settles once the mirror holds everything the database does. */
  private filled: Promise<void> = Promise.resolve();
  /** Counts clearings, so that rows read before one are not put back after it. */
  private cleared = 0;

  constructor(
    /** Which subscription these rows belong to: two lines number films differently. */
    private readonly provider: string,
    private readonly databaseName = DATABASE
  ) {}

  /** Opens the database. The streams follow in the background (`fill`). */
  async initialise(): Promise<void> {
    this.database = await openCatalogueDatabase(this.databaseName);

    const transaction = this.database.transaction([CATEGORIES, MARKS], 'readonly');
    const [categories, marks] = await Promise.all([
      done(transaction.objectStore(CATEGORIES).getAll(wholeProvider(this.provider))),
      done(transaction.objectStore(MARKS).getAll(wholeProvider(this.provider)))
    ]);

    for (const row of categories as CategoriesRow[]) {
      this.categories.set(row.type, row.categories ?? []);
    }
    for (const row of marks as MarkRow[]) {
      this.marks.set(this.key(row.type, row.categoryId), row.at);
    }
    // Closed or refused half way: what was read is still right, and a category not among it is read when asked for.
    this.filled = this.fill().catch(() => undefined);
  }

  /** The rows of streams into the mirror, a few at a time: taking a whole library over at once stood a television still. */
  private async fill(): Promise<void> {
    const cleared = this.cleared;
    const rows = () => this.database?.transaction(STREAMS, 'readonly').objectStore(STREAMS);
    const keys = await done(rows()?.getAllKeys(wholeProvider(this.provider)) as IDBRequest<IDBValidKey[]>);
    for (let at = 0; at < keys.length; at += ROWS_AT_ONCE) {
      const last = keys[Math.min(at + ROWS_AT_ONCE, keys.length) - 1];
      const read = rows()?.getAll(IDBKeyRange.bound(keys[at], last));
      if (!read) {
        return;
      }
      const found = (await done(read)) as StreamsRow[];
      if (cleared !== this.cleared) {
        return;
      }
      found.forEach(row => this.hold(row));
    }
  }

  /** A row from the database, unless a newer one has been written since. */
  private hold(row: StreamsRow): void {
    const key = this.key(row.type, row.categoryId);
    if (!this.streams.has(key)) {
      this.streams.set(key, row.streams ?? []);
    }
  }

  async readCategories(type: StreamType): Promise<Category[]> {
    return this.categories.get(type) ?? [];
  }

  async writeCategories(type: StreamType, categories: Category[]): Promise<void> {
    this.categories.set(type, categories);
    await this.put<CategoriesRow>(CATEGORIES, { provider: this.provider, type, categories });
  }

  async readStreams(type: StreamType, categoryId: string): Promise<Stream[]> {
    const key = this.key(type, categoryId);
    const held = this.streams.get(key);
    if (held || !this.database) {
      return held ?? [];
    }
    // Not reached by `fill` yet, perhaps.
    const cleared = this.cleared;
    const row = (await done(
      this.database.transaction(STREAMS, 'readonly').objectStore(STREAMS).get([this.provider, type, categoryId])
    ).catch(() => undefined)) as StreamsRow | undefined;
    if (row && cleared === this.cleared) {
      this.hold(row);
    }
    return this.streams.get(key) ?? [];
  }

  async writeStreams(type: StreamType, categoryId: string, streams: Stream[]): Promise<void> {
    this.streams.set(this.key(type, categoryId), streams);
    this.newest.delete(type);
    await this.put<StreamsRow>(STREAMS, { provider: this.provider, type, categoryId, streams });
  }

  async lastFetchedAt(type: StreamType, categoryId: string): Promise<string | null> {
    return this.marks.get(this.key(type, categoryId)) ?? null;
  }

  async markFetched(type: StreamType, categoryId: string, at: string): Promise<void> {
    this.marks.set(this.key(type, categoryId), at);
    await this.put<MarkRow>(MARKS, { provider: this.provider, type, categoryId, at });
  }

  /** Any of the words (Catalogue.findTitles). */
  findStreamsWithAny(type: StreamType, words: string[], limit: number): Promise<Stream[]> {
    return this.find(type, limit, false, names => {
      const lines = new Set(words.flatMap(word => linesWith(names, word)));
      return [...lines].sort((a, b) => a - b);
    });
  }

  /** The coarse filter the interface asks for, over the mirror. */
  findStreams(type: StreamType, words: string[], limit: number, joined = false): Promise<Stream[]> {
    // The longest is on the fewest names.
    const [first, ...others] = [...words].sort((a, b) => b.length - a.length);
    return this.find(type, limit, joined, names =>
      first === undefined
        ? names.streams.map((_stream, line) => line)
        : linesWith(names, first).filter(line => {
            const name = names.text.slice(names.starts[line], names.starts[line + 1] - 1);
            return others.every(word => name.includes(word));
          })
    );
  }

  private async find(type: StreamType, limit: number, joined: boolean, lines: (names: NameText) => number[]): Promise<Stream[]> {
    await this.filled;
    const breathe = breather();
    const found: Stream[] = [];
    for (const [key, streams] of this.ofType(type)) {
      if (!streams.length) {
        continue;
      }
      const kept = joined ? `${key} joined` : key;
      let names = this.names.get(kept);
      if (names?.streams !== streams) {
        names = nameText(streams, joined);
        this.names.set(kept, names);
      }
      for (const line of lines(names)) {
        found.push(streams[line]);
        if (found.length >= limit) {
          return found;
        }
      }
      await breathe();
    }
    return found;
  }

  async allStreams(type: StreamType): Promise<Stream[]> {
    await this.filled;
    const breathe = breather();
    const all: Stream[] = [];
    for (const [key, streams] of this.ofType(type)) {
      const categoryId = key.slice(type.length + 1);
      for (const stream of streams) {
        all.push({ ...stream, category_id: stream.category_id ?? categoryId });
      }
      await breathe();
    }
    return all;
  }

  /** Worked out once, until streams of this type are written again. */
  async recentlyAdded(type: StreamType, limit: number): Promise<Stream[]> {
    await this.filled;
    const known = this.newest.get(type);
    if (known && known.length >= limit) {
      return known.slice(0, limit);
    }

    const breathe = breather();
    const cleared = this.cleared;
    const wanted = Math.max(limit, NEWEST_KEPT);
    const libraries = this.ofType(type);
    let newest: { added: number; stream: Stream; categoryId: string }[] = [];
    let oldest = 0;
    const cut = () => {
      newest = newest.sort((a, b) => b.added - a.added).slice(0, wanted);
      oldest = newest.length === wanted ? newest[wanted - 1].added : 0;
    };
    for (const [key, streams] of libraries) {
      const categoryId = key.slice(type.length + 1);
      for (const stream of streams) {
        const added = Number(stream.added);
        if (added > oldest) {
          newest.push({ added, stream, categoryId });
          if (newest.length >= wanted * 4) {
            cut();
          }
        }
      }
      await breathe();
    }
    cut();
    const answer = newest.map(({ stream, categoryId }) => ({ ...stream, category_id: categoryId }) as Stream);
    if (cleared === this.cleared && answer.length === wanted && libraries.every(([key, streams]) => this.streams.get(key) === streams)) {
      this.newest.set(type, answer);
    }
    return answer.slice(0, limit);
  }

  /** The categories of a library, as they are now: work that stops half way goes on with these. */
  private ofType(type: StreamType): [string, Stream[]][] {
    return [...this.streams].filter(([key]) => key.startsWith(`${type}:`));
  }

  /** Forgets this subscription entirely, for a sign-out or a changed line. */
  async clear(): Promise<void> {
    this.categories.clear();
    this.streams.clear();
    this.marks.clear();
    this.names.clear();
    this.newest.clear();
    this.cleared++;

    const database = this.database;
    if (!database) {
      return;
    }

    const transaction = database.transaction([CATEGORIES, STREAMS, MARKS], 'readwrite');
    for (const name of [CATEGORIES, STREAMS, MARKS]) {
      transaction.objectStore(name).delete(wholeProvider(this.provider));
    }
    await committed(transaction);
  }

  close(): void {
    this.database?.close();
    this.database = null;
  }

  /**
   * One row written, with the mirror already updated.
   *
   * A write that fails is left in memory rather than undone: the catalogue is
   * a cache, and a session that works but forgets on exit is what this store
   * replaced -- not a reason to fail the browsing that is happening now.
   */
  private async put<T>(store: string, row: T): Promise<void> {
    const database = this.database;
    if (!database) {
      return;
    }

    try {
      const transaction = database.transaction(store, 'readwrite');
      transaction.objectStore(store).put(row);
      await committed(transaction);
    } catch {
      // Kept in memory for this session; the next write may well succeed.
    }
  }

  private key(type: StreamType, categoryId: string): string {
    return `${type}:${categoryId}`;
  }
}
