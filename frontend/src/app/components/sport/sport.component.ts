import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBell, lucideBellRing, lucideLoaderCircle, lucideSlidersHorizontal, lucideTv } from '@ng-icons/lucide';
import { HlmButton } from '@spartan-ng/helm/button';
import { Stream } from '@shared/types';
import { Airing, SportItem } from '@shared/sport/page';
import { SportId } from '@shared/sport/sports';
import { CardGesturesDirective } from '../../directives/card-gestures.directive';
import { TPipe } from '../../pipes/t.pipe';
import { BackButtonService } from '../../services/back-button.service';
import { ClockService } from '../../services/clock.service';
import { GuideService } from '../../services/guide.service';
import { RemindersService } from '../../services/reminders.service';
import { SportPlace, SportService, SportTime } from '../../services/sport.service';
import { ChoicePanelService } from '../../ui/choice-panel.service';
import { channelDisplay, clockTime } from '../../utils/channel-display.utils';
import { t } from '../../utils/i18n';
import { languageNames } from '../../utils/languages';
import { SportSettingsComponent } from '../sport-settings/sport-settings.component';

/** Cards drawn at a time: a day of football is hundreds. */
const AT_A_TIME = 48;

/**
 * Sport: what is on now, and apart from it what comes in the next day, one
 * grid narrowed by sport, each match once with the channels here that show it. Pressing one
 * that is on plays it, asking which channel when there are several; one that
 * is not on yet sets a reminder.
 */
@Component({
  selector: 'app-sport',
  standalone: true,
  imports: [TPipe, NgIcon, HlmButton, RouterLink, CardGesturesDirective, SportSettingsComponent],
  providers: [provideIcons({ lucideBell, lucideBellRing, lucideLoaderCircle, lucideSlidersHorizontal, lucideTv })],
  templateUrl: './sport.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SportComponent {
  readonly sport = inject(SportService);
  readonly guide = inject(GuideService);
  private readonly clock = inject(ClockService);
  private readonly reminders = inject(RemindersService);
  private readonly panel = inject(ChoicePanelService);
  private readonly router = inject(Router);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Where Back returns to; opened afresh, the page starts from its top. */
  private readonly back = this.router.getCurrentNavigation()?.trigger === 'popstate' ? this.sport.left : null;

  readonly settingsOpen = signal(false);
  private readonly settingsButton = viewChild<ElementRef<HTMLElement>>('settingsButton');
  /** What can be watched now, or what comes later and can be reminded of. */
  readonly time = signal<SportTime>(this.back?.time ?? 'now');
  /** Whether the sports not followed are shown too. */
  readonly withOthers = signal(this.back?.withOthers ?? false);
  /** The one sport the page is narrowed to, from the tabs; null for all of them. */
  readonly only = signal<SportId | null>(this.back?.only ?? null);
  private readonly drawn = signal(this.back?.shown ?? AT_A_TIME);

  /** The sections of the time chosen; what comes later is by the clock alone. */
  private readonly inTime = computed(() => {
    const now = this.time() === 'now';
    return this.sport.sections().flatMap(section => {
      const items = section.items.filter(item => item.onNow === now);
      return items.length ? [{ ...section, items: now ? items : items.sort((a, b) => a.start - b.start) }] : [];
    });
  });

  /** Each time with how many matches it has of the sports followed. */
  readonly times = computed(() => {
    const mine = this.sport.settings().follow.length && !this.withOthers() ? this.sport.sections().filter(section => section.followed) : this.sport.sections();
    const items = mine.flatMap(section => section.items);
    const on = items.filter(item => item.onNow).length;
    return [
      { value: 'now' as const, label: `${t('sport.now')} (${on})` },
      { value: 'later' as const, label: `${t('sport.later')} (${items.length - on})` }
    ];
  });

  /** The sports followed, which is the page's filter; every one where none are, or when asked for. */
  private readonly shown = computed(() => {
    // Nothing is drawn behind the question: a television spends a second and
    // a half on every sport there is, of which the answer keeps a few.
    const all = this.sport.ask() ? [] : this.inTime();
    return this.withOthers() || !this.sport.settings().follow.length ? all : all.filter(section => section.followed);
  });
  /** How many sports the filter keeps back, or would. */
  readonly others = computed(() => (this.sport.settings().follow.length ? this.inTime().filter(section => !section.followed).length : 0));

  /** The sports with something in the time chosen, each with how much. */
  readonly tabs = computed(() => this.shown().map(section => ({ sport: section.sport, name: t(`sport.names.${section.sport}`), count: section.items.length })));

  /** The tab on; one whose matches have all finished falls back to all of them. */
  readonly chosen = computed(() => (this.tabs().some(tab => tab.sport === this.only()) ? this.only() : null));

  /** In the order of the sports followed for what is on now; what comes later, soonest first. */
  private readonly items = computed(() => {
    const chosen = this.chosen();
    const items = this.shown().filter(section => !chosen || section.sport === chosen).flatMap(section => section.items);
    return this.time() === 'now' ? items : [...items].sort((a, b) => a.start - b.start);
  });

  readonly total = computed(() => this.items().length);
  readonly more = computed(() => this.total() > this.drawn());

  readonly cards = computed(() => {
    const now = this.clock.minute();
    this.reminders.all();
    return this.items().slice(0, this.drawn()).map(item => ({
      item,
      sport: t(`sport.names.${item.sport}`),
      ...this.statusOf(item, now),
      percent: item.onNow ? Math.min(100, Math.max(0, ((now - item.start) / (item.stop - item.start)) * 100)) : 0,
      channels: this.channelsOf(item),
      later: !item.onNow,
      reminded: item.airings.some(airing => airing.start > now && this.reminders.has(airing.channel.stream_id, airing.start))
    }));
  });

  constructor() {
    this.sport.enter();
    inject(DestroyRef).onDestroy(() => this.sport.leave());
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        this.leaving();
      }
    });
    this.returnTo(this.back);
    inject(BackButtonService).bindTo(this.settingsOpen, () => this.closeSettings());
  }

  private leaving(): void {
    this.sport.left = {
      time: this.time(),
      withOthers: this.withOthers(),
      only: this.only(),
      shown: this.drawn(),
      top: this.scroller()?.scrollTop ?? 0
    };
  }

  /**
   * Scrolls the page to where it was, once its cards are drawn. The card
   * itself is PlaceMemoryService's; this is what it does not hold: the page
   * when that match has finished meanwhile.
   */
  private returnTo(place: SportPlace | null): void {
    let waiting = !!place;
    afterRenderEffect(() => {
      if (!waiting || !place || !this.cards().length) {
        return;
      }
      waiting = false;
      const page = this.scroller();
      if (page) {
        page.scrollTop = place.top;
      }
    });
  }

  /** What the page scrolls in, or null where all of it fits. */
  private scroller(): HTMLElement | null {
    let at = this.host.nativeElement.parentElement;
    while (at && !(at.scrollHeight > at.clientHeight && /auto|scroll/.test(getComputedStyle(at).overflowY))) {
      at = at.parentElement;
    }
    return at;
  }

  /** Back to the button that opened them, which is also the top of the page: what had focus is gone. */
  closeSettings(): void {
    this.settingsOpen.set(false);
    this.settingsButton()?.nativeElement.focus();
  }

  showTime(time: SportTime): void {
    this.time.set(time);
    this.drawn.set(AT_A_TIME);
  }

  showSport(sport: SportId | null): void {
    this.only.set(sport);
    this.drawn.set(AT_A_TIME);
  }

  showMore(): void {
    this.drawn.update(drawn => drawn + AT_A_TIME);
  }

  /** On now: watch it. Later: a reminder. On the one channel there is, or the one picked. */
  async activate(item: SportItem<Stream>): Promise<void> {
    const now = Date.now();
    const on = item.airings.filter(airing => airing.start <= now && airing.stop > now);
    const airings = on.length ? on : item.airings.filter(airing => airing.start > now);
    const airing = await this.pick(item, airings, on.length ? t('sport.watchOn') : t('sport.remindOn'));
    if (!airing) {
      return;
    }
    if (!on.length) {
      this.reminders.toggleProgramme(airing.channel, { title: item.title, start: airing.start, stop: airing.stop });
      return;
    }
    // The list of channels took focus from the card, and the card with focus
    // is what Back returns to (PlaceMemoryService).
    const cards = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[data-sport-card]'));
    cards.find(card => card.dataset['focusKey'] === `sport-${item.key}`)?.focus({ preventScroll: true });
    const { stream_id, name, stream_icon } = airing.channel;
    void this.router.navigate(['/tv'], {
      queryParams: { play: String(stream_id), kind: 'search', name, icon: stream_icon ?? '', return: 1 },
      state: { channels: this.channelsFrom(item, airing.channel), channelsTitle: t('nav.sport') }
    });
  }

  /**
   * What the channel keys step through: the matches on now in the page's
   * order, one channel each, which is the picked one for the match opened.
   */
  private channelsFrom(opened: SportItem<Stream>, picked: Stream): Stream[] {
    const now = Date.now();
    const channels = new Map<string, Stream>();
    for (const item of this.items()) {
      const channel = item.key === opened.key ? picked : item.airings.find(airing => airing.start <= now && airing.stop > now)?.channel;
      if (channel && !channels.has(String(channel.stream_id))) {
        channels.set(String(channel.stream_id), channel);
      }
    }
    return [...channels.values()].slice(0, 200);
  }

  private async pick(item: SportItem<Stream>, airings: Airing<Stream>[], question: string): Promise<Airing<Stream> | null> {
    if (airings.length < 2) {
      return airings[0] ?? null;
    }
    const nameOf = languageNames();
    const picked = await this.panel.choose<Airing<Stream> | null>(
      `${item.title}: ${question}`,
      airings.map(airing => {
        const language = this.sport.languageOf(airing.channel);
        const time = airing.start > Date.now() ? clockTime(airing.start) : '';
        const set = this.reminders.has(airing.channel.stream_id, airing.start) ? t('remind.setShort') : '';
        return { value: airing, label: channelDisplay(airing.channel.name).title, detail: [language && nameOf(language), time, set].filter(Boolean).join(' · ') };
      }),
      null
    );
    return picked?.value ?? null;
  }

  private statusOf(item: SportItem<Stream>, now: number): { when: string; live: boolean } {
    if (item.status === 'live') {
      return { when: [t('sport.live'), item.clock].filter(Boolean).join(' · '), live: true };
    }
    if (item.start <= now) {
      const until = t('sport.until', { time: clockTime(item.stop) });
      return { when: item.status === 'repeat' ? `${t('sport.repeat')} · ${until}` : until, live: false };
    }
    const today = new Date(item.start).toDateString() === new Date(now).toDateString();
    return { when: t(today ? 'search.todayAt' : 'search.tomorrowAt', { time: clockTime(item.start) }), live: false };
  }

  private channelsOf(item: SportItem<Stream>): string {
    const names = [...new Set(item.airings.map(airing => channelDisplay(airing.channel.name).title))];
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  }
}
