import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, signal, viewChild, viewChildren } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationStart, Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideBell, lucideLoaderCircle, lucideSlidersHorizontal } from '@ng-icons/lucide';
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
import { SportPlace, SportService } from '../../services/sport.service';
import { ChoicePanelService } from '../../ui/choice-panel.service';
import { channelDisplay, clockTime } from '../../utils/channel-display.utils';
import { t } from '../../utils/i18n';
import { languageNames } from '../../utils/languages';
import { SportSettingsComponent } from '../sport-settings/sport-settings.component';

/** Cards in a row before "Show all": two days of football is hundreds. */
const IN_A_ROW = 24;

/**
 * Sport: what is on now and in the next day, by sport, each match once with
 * the channels here that show it. Pressing one that is on plays it, asking
 * which channel when there are several; one that is not on yet sets a
 * reminder.
 */
@Component({
  selector: 'app-sport',
  standalone: true,
  imports: [TPipe, NgIcon, HlmButton, RouterLink, CardGesturesDirective, SportSettingsComponent],
  providers: [provideIcons({ lucideBell, lucideLoaderCircle, lucideSlidersHorizontal })],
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
  private readonly rows = viewChildren<ElementRef<HTMLElement>>('row');

  readonly settingsOpen = signal(false);
  private readonly settingsButton = viewChild<ElementRef<HTMLElement>>('settingsButton');
  /** Whether the sports not followed are shown too. */
  readonly withOthers = signal(this.back?.withOthers ?? false);
  private readonly whole = signal<ReadonlySet<SportId>>(this.back?.whole ?? new Set());

  /** The sports followed, which is the page's filter; every one where none are, or when asked for. */
  private readonly shown = computed(() => {
    // Nothing is drawn behind the question: a television spends a second and
    // a half on every sport there is, of which the answer keeps a few.
    const all = this.sport.ask() ? [] : this.sport.sections();
    return this.withOthers() || !this.sport.settings().follow.length ? all : all.filter(section => section.followed);
  });
  /** How many sports the filter keeps back, or would. */
  readonly others = computed(() => (this.sport.settings().follow.length ? this.sport.sections().filter(section => !section.followed).length : 0));

  readonly sections = computed(() => {
    const now = this.clock.minute();
    this.reminders.all();
    return this.shown().map(section => {
      const shown = this.whole().has(section.sport) ? section.items : section.items.slice(0, IN_A_ROW);
      return {
        ...section,
        name: t(`sport.names.${section.sport}`),
        more: section.items.length > shown.length,
        cards: shown.map(item => ({
          item,
          ...this.statusOf(item, now),
          channels: this.channelsOf(item),
          reminded: item.airings.some(airing => airing.start > now && this.reminders.has(airing.channel.stream_id, airing.start))
        }))
      };
    });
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
      withOthers: this.withOthers(),
      whole: this.whole(),
      top: this.scroller()?.scrollTop ?? 0,
      rows: new Map(this.rows().map(({ nativeElement: row }) => [row.dataset['sportRow'] ?? '', row.scrollLeft]))
    };
  }

  /**
   * Scrolls the page and its rows to where they were, once they are drawn.
   * The card itself is PlaceMemoryService's; this is what it does not hold:
   * the other rows, and the page when that match has finished meanwhile.
   */
  private returnTo(place: SportPlace | null): void {
    let waiting = !!place;
    afterRenderEffect(() => {
      const rows = this.rows();
      if (!waiting || !place || !rows.length) {
        return;
      }
      waiting = false;
      for (const { nativeElement: row } of rows) {
        row.scrollLeft = place.rows.get(row.dataset['sportRow'] ?? '') ?? 0;
      }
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

  showAll(sport: SportId): void {
    this.whole.update(open => new Set(open).add(sport));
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
    void this.router.navigate(['/tv'], { queryParams: { play: String(stream_id), kind: 'search', name, icon: stream_icon ?? '', return: 1 } });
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
      return { when: `${t(item.status === 'repeat' ? 'sport.repeat' : 'sport.onNow')} · ${t('sport.until', { time: clockTime(item.stop) })}`, live: false };
    }
    const today = new Date(item.start).toDateString() === new Date(now).toDateString();
    return { when: t(today ? 'search.todayAt' : 'search.tomorrowAt', { time: clockTime(item.start) }), live: false };
  }

  private channelsOf(item: SportItem<Stream>): string {
    const names = [...new Set(item.airings.map(airing => channelDisplay(airing.channel.name).title))];
    return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
  }
}
