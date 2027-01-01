import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { SETTING_KEYS, Stream } from '@shared/types';
import { GuideProgramme } from '@shared/xtream/guide';
import { copyLanguage, orderCopies } from '@shared/tmdb/copies';
import { Fixture, boardAddresses, readBoard } from '@shared/sport/fixtures';
import { Airing, sportItems, sportSections, sportShown } from '@shared/sport/page';
import { SportSettings, channelInLanguages, readSportSettings, sportAsked, writeSportSettings } from '@shared/sport/settings';
import { SportId } from '@shared/sport/sports';
import { firstValueFrom } from 'rxjs';
import { AccountService } from './account.service';
import { ClockService } from './clock.service';
import { GuideService } from './guide.service';
import { LanguagesService } from './languages.service';
import { SettingsService } from './settings.service';
import { XtreamService } from './xtream.service';

const MINUTE = 60_000;
/** How far ahead the page looks. */
const AHEAD = 24 * 60 * MINUTE;
/** A match under way started at most this long ago, extra time and all. */
const BEHIND = 6 * 60 * MINUTE;
/** The guide is read again this often while the page is open: what was on has finished. */
const GUIDE_EVERY = 15 * MINUTE;
/** Scores of what is on, and the whole day of every sport found. */
const SCORES_EVERY = MINUTE;
const FIXTURES_EVERY = 10 * MINUTE;
const ANSWER_WITHIN = 10_000;
const TOGETHER = 300;

type OnChannel = { programme: GuideProgramme; copies: Stream[] };

/** What is on now, or what comes later. */
export type SportTime = 'now' | 'later';

/** How the page was left, for Back to it: what it was narrowed to, and how far it was scrolled. */
export interface SportPlace {
  time: SportTime;
  withOthers: boolean;
  /** The one sport shown, or every one. */
  only: SportId | null;
  /** How many of the cards were drawn. */
  shown: number;
  top: number;
}

/**
 * The Sport page's contents: sport in this device's guides on channels here,
 * with ESPN's scoreboard for what is really live and the score
 * (shared/sport). Kept between visits; read again only while the page is open.
 */
@Injectable({ providedIn: 'root' })
export class SportService {
  private readonly xtream = inject(XtreamService);
  private readonly guide = inject(GuideService);
  private readonly clock = inject(ClockService);
  private readonly settingsStore = inject(SettingsService);
  private readonly yourLanguages = inject(LanguagesService);
  private readonly accounts = inject(AccountService);

  readonly settings = computed(() => readSportSettings(this.settingsStore.get(SETTING_KEYS.sport)));
  /** Not asked yet which sports, on any device: known once the account's own settings are here. */
  readonly ask = computed(
    () => this.guide.supported && !sportAsked(this.settingsStore.get(SETTING_KEYS.sport)) && (this.settingsStore.loaded() || !this.accounts.getToken())
  );
  /** The channels' languages in effect; empty for every one. */
  readonly languages = computed(() => this.settings().languages ?? this.yourLanguages.languages());

  /** Whether the guide has been read once: until then nothing found means nothing yet. */
  readonly ready = signal(false);
  readonly looking = signal(false);

  /** Kept here because the page itself is built anew each time it is opened. */
  left: SportPlace | null = null;

  private readonly onSportChannels = signal<OnChannel[]>([]);
  private readonly onOtherChannels = signal<OnChannel[]>([]);
  private readonly categories = signal<ReadonlyMap<string, string>>(new Map());
  private readonly found = new Map<SportId, readonly Fixture[]>();
  private telling: ReturnType<typeof setTimeout> | null = null;
  private readonly fixtures = signal<ReadonlyMap<SportId, readonly Fixture[]>>(new Map());

  /** Each programme on the best copy of its channel, in the languages chosen. */
  private readonly airings = computed<Airing<Stream>[]>(() => {
    const languages = this.languages();
    const prefer4k = this.yourLanguages.prefer4k();
    const categories = this.categories();
    const categoryOf = (stream: Stream) => categories.get(String(stream.category_id)) ?? '';
    const best = new Map<Stream[], Stream | undefined>();
    return [...this.onSportChannels(), ...this.onOtherChannels()].flatMap(({ programme, copies }) => {
      if (!best.has(copies)) {
        const kept = copies.filter(stream => channelInLanguages(stream.name, categoryOf(stream), languages));
        best.set(copies, orderCopies(kept, this.yourLanguages.languages(), stream => ({ name: stream.name, category: categoryOf(stream) }), prefer4k)[0]);
      }
      const channel = best.get(copies);
      return channel ? [{ ...programme, programme, channel, channelKey: String(channel.stream_id) }] : [];
    });
  });

  readonly items = computed(() => sportItems(this.airings(), this.fixtures(), this.clock.minute()));
  readonly sections = computed(() => sportSections(this.items(), this.settings().follow));
  /** Sport was found, but on no channel in the languages chosen. */
  readonly hiddenByLanguage = computed(() => !this.airings().length && this.onSportChannels().length + this.onOtherChannels().length > 0);

  private open = false;
  private guideReadAt = 0;
  private readonly fixturesReadAt = new Map<SportId, { whole: number; any: number }>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** A seam for tests. */
  fetchImpl: (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }> = (url, init) => fetch(url, init);

  constructor() {
    // A guide loaded while the page is open is what it was waiting for.
    effect(() => {
      if (this.guide.lastReport()) {
        this.guideReadAt = 0;
        untracked(() => void this.tick());
      }
    });
  }

  /** The language a channel says it is in, as a code, or '': tells Croatia's Arena Sport 3 from Serbia's. */
  languageOf(stream: Stream): string {
    return copyLanguage(stream.name, this.categories().get(String(stream.category_id)) ?? '') ?? '';
  }

  save(settings: SportSettings): void {
    this.settingsStore.set(SETTING_KEYS.sport, writeSportSettings(settings));
  }

  /** The page is on screen: read, and keep reading until `leave`. */
  enter(): void {
    this.open = true;
    void this.tick();
  }

  leave(): void {
    this.open = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private ticking = false;

  private async tick(): Promise<void> {
    if (!this.open || this.ticking) {
      return;
    }
    this.ticking = true;
    if (this.timer) {
      clearTimeout(this.timer);
    }
    try {
      if (typeof document === 'undefined' || !document.hidden) {
        if (Date.now() - this.guideReadAt >= GUIDE_EVERY) {
          await this.readGuide();
        }
        await this.readFixtures();
      }
    } finally {
      this.ticking = false;
      if (this.open) {
        this.timer = setTimeout(() => void this.tick(), SCORES_EVERY);
        (this.timer as unknown as { unref?: () => void }).unref?.();
      }
    }
  }

  /** The sports channels first, which is nearly all of it, and shown at once; then every other channel. */
  private async readGuide(): Promise<void> {
    this.guideReadAt = Date.now();
    this.looking.set(true);
    try {
      // The channels are looked for in the list held here, which a device that
      // has only opened a category or two does not have whole.
      await this.xtream.fetchLibraryIfNeverHeld('live').catch(() => false);
      const from = Date.now();
      const names = await firstValueFrom(this.xtream.getCategories('live')).catch(() => []);
      this.categories.set(new Map(names.map(category => [String(category.category_id), category.category_name])));
      this.onSportChannels.set(await this.xtream.sportProgrammes('channels', from, from + AHEAD));
      this.ready.set(true);
      void this.readFixtures();
      this.onOtherChannels.set(await this.xtream.sportProgrammes('others', from, from + AHEAD));
    } catch (error) {
      // Tried again at the next minute; what was read before stays.
      console.info('Sport: the guide could not be read', error instanceof Error ? error.name : '');
      this.guideReadAt = 0;
    } finally {
      this.ready.set(true);
      this.looking.set(false);
    }
  }

  /** The whole day of each sport found, now and then; between, only today's of those with something on. */
  private async readFixtures(): Promise<void> {
    const now = Date.now();
    const onNow = new Map<SportId, boolean>();
    for (const airing of this.airings()) {
      const sport = airing.stop > now ? sportShown(airing) : null;
      if (sport) {
        onNow.set(sport, onNow.get(sport) || airing.start <= now);
      }
    }
    await Promise.all(
      [...onNow].map(([sport, on]) => {
        const last = this.fixturesReadAt.get(sport) ?? { whole: 0, any: 0 };
        const whole = now - last.whole >= FIXTURES_EVERY;
        if (!whole && !(on && now - last.any >= SCORES_EVERY / 2)) {
          return undefined;
        }
        this.fixturesReadAt.set(sport, { whole: whole ? now : last.whole, any: now });
        return this.readSport(sport, now - BEHIND, whole ? now + AHEAD : now);
      })
    );
  }

  private async readSport(sport: SportId, from: number, to: number): Promise<void> {
    const boards = await Promise.all(boardAddresses(sport, from, to).map(address => this.board(address)));
    const read = boards.flatMap(body => readBoard(sport, body));
    if (!read.length) {
      return;
    }
    const fresh = new Set(read.map(fixture => fixture.id));
    this.found.set(sport, [...(this.found.get(sport) ?? []).filter(fixture => !fresh.has(fixture.id) && fixture.start > from - AHEAD), ...read]);
    // The answers come one by one within a moment, and the whole page is
    // worked out again for each time it hears of any: once for those together.
    this.telling ??= setTimeout(() => {
      this.telling = null;
      this.fixtures.set(new Map(this.found));
    }, TOGETHER);
  }

  /** One scoreboard, or null: the page goes on from the guide alone. */
  private async board(address: string): Promise<unknown> {
    const stopper = new AbortController();
    const timer = setTimeout(() => stopper.abort(), ANSWER_WITHIN);
    try {
      const response = await this.fetchImpl(address, { signal: stopper.signal });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
