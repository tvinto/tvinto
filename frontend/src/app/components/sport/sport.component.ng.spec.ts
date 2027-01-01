import { TestBed } from '@angular/core/testing';
import { WritableSignal, signal } from '@angular/core';
import { Navigation, NavigationStart, Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { Stream } from '@shared/types';
import { SportItem, SportSection } from '@shared/sport/page';
import { SportId } from '@shared/sport/sports';
import { ClockService } from '../../services/clock.service';
import { GuideService } from '../../services/guide.service';
import { LanguagesService } from '../../services/languages.service';
import { RemindersService } from '../../services/reminders.service';
import { SportService } from '../../services/sport.service';
import { ChoicePanelService } from '../../ui/choice-panel.service';
import { SportComponent } from './sport.component';

const HOUR = 3_600_000;

describe('SportComponent', () => {
  const now = Date.now();
  const airing = (id: number, name: string, start: number) => ({
    title: 'x', description: '', category: '', start, stop: start + 2 * HOUR, channelKey: String(id), channel: { stream_id: id, name } as unknown as Stream
  });
  const item = (more: Partial<SportItem<Stream>>): SportItem<Stream> => ({
    key: 'k', sport: 'football', title: 'Fulham – Arsenal', competition: 'Premier League', start: now - HOUR, stop: now + HOUR, onNow: true, status: 'live', score: '2–1', clock: "63'",
    airings: [airing(1, 'HR| Arena 1', now - HOUR)], ...more
  });
  let toggled: unknown[][];
  let went: unknown[][];

  const build = (items: SportItem<Stream>[], picked = 1, follow: SportId[] = []) => {
    toggled = [];
    went = [];
    const sections: SportSection<Stream>[] = items.length ? [{ sport: 'football', followed: false, items }] : [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ClockService, useValue: { minute: signal(now) } },
        { provide: GuideService, useValue: { supported: true } },
        { provide: LanguagesService, useValue: { names: signal('') } },
        { provide: RemindersService, useValue: { all: signal([]), has: () => false, toggleProgramme: (...args: unknown[]) => toggled.push(args) } },
        { provide: ChoicePanelService, useValue: { choose: (_title: string, choices: { value: unknown }[]) => Promise.resolve({ value: choices[picked].value }) } },
        {
          provide: SportService,
          useValue: { enter: () => undefined, leave: () => undefined, sections: signal(sections), settings: signal({ follow, languages: null }), save: () => undefined, ask: signal(false), ready: signal(true), looking: signal(false), hiddenByLanguage: signal(false), languageOf: () => 'hr' }
        }
      ]
    });
    jest.spyOn(TestBed.inject(Router), 'navigate').mockImplementation((...args) => (went.push(args), Promise.resolve(true)));
    const fixture = TestBed.createComponent(SportComponent);
    fixture.detectChanges();
    return fixture;
  };

  it('shows a live match with its score and plays its only channel', async () => {
    const fixture = build([item({})]);
    const card = (fixture.nativeElement as HTMLElement).querySelector('[data-sport-card]')!;
    expect(card.textContent).toContain("Live · 63'");
    expect(card.textContent).toContain('2–1');
    await fixture.componentInstance.activate(item({}));
    expect(went[0]).toEqual([['/tv'], { queryParams: expect.objectContaining({ play: '1', return: 1 }), state: expect.anything() }]);
  });

  it('asks which channel when there are several, of those on now', async () => {
    const both = item({ airings: [airing(1, 'HR| Arena 1', now - HOUR), airing(2, 'EN| Sky', now - HOUR), airing(3, 'RS| Arena', now + HOUR)] });
    await build([both]).componentInstance.activate(both);
    expect(went[0]).toEqual([['/tv'], { queryParams: expect.objectContaining({ play: '2' }), state: expect.anything() }]);
  });

  it('gives the channel keys the matches on now, in the page\'s order, with the channel picked', async () => {
    const both = item({ airings: [airing(1, 'HR| Arena 1', now - HOUR), airing(2, 'EN| Sky', now - HOUR)] });
    const other = item({ key: 'o', airings: [airing(5, 'HR| Arena 5', now - HOUR)] });
    const same = item({ key: 's', airings: [airing(5, 'HR| Arena 5', now - HOUR)] });
    const later = item({ key: 'l', start: now + HOUR, onNow: false, airings: [airing(9, 'HR| Arena 9', now + HOUR)] });
    await build([other, both, same, later]).componentInstance.activate(both);
    const { state } = went[0][1] as { state: { channels: Stream[]; channelsTitle: string } };
    expect(state.channels.map(channel => channel.stream_id)).toEqual([5, 2]);
    expect(state.channelsTitle).toBe('Sport');
  });

  it('sets a reminder for one that has not started, and plays nothing', async () => {
    const later = item({ start: now + HOUR, status: 'soon', onNow: false, score: '', clock: '', airings: [airing(1, 'HR| Arena 1', now + HOUR)] });
    await build([later]).componentInstance.activate(later);
    expect(went).toEqual([]);
    expect(toggled[0]).toEqual([later.airings[0].channel, { title: 'Fulham – Arsenal', start: now + HOUR, stop: now + 3 * HOUR }]);
  });

  it('keeps what is on now apart from what comes later, soonest first', () => {
    const later = (key: string, hours: number) => item({ key, title: key, start: now + hours * HOUR, stop: now + (hours + 2) * HOUR, status: 'listed', onNow: false, score: '', clock: '' });
    const fixture = build([item({}), later('Third', 3), later('First', 1)]);
    const page = fixture.nativeElement as HTMLElement;
    const keys = () => [...page.querySelectorAll<HTMLElement>('[data-sport-card]')].map(card => card.dataset['focusKey']);
    expect(keys()).toEqual(['sport-k']);
    expect(page.querySelector('[data-sport-times]')!.textContent).toMatch(/\(1\).*\(2\)/s);
    page.querySelector<HTMLElement>('[data-focus-key="sport-time-later"]')!.click();
    fixture.detectChanges();
    expect(keys()).toEqual(['sport-First', 'sport-Third']);
  });

  it('keeps to the sports followed, the others on a press', () => {
    const fixture = build([item({})], 1, ['tennis']);
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('[data-sport-card]')).toBeNull();
    expect(page.querySelector('[data-sport-none-followed]')).toBeTruthy();
    page.querySelector<HTMLElement>('[data-sport-others]')!.click();
    fixture.detectChanges();
    expect(page.querySelector('[data-sport-card]')).toBeTruthy();
  });

  it('gives focus back to the card before it plays from the list of channels, and Back finds the page as it was', async () => {
    const both = item({ airings: [airing(1, 'HR| Arena 1', now - HOUR), airing(2, 'EN| Sky', now - HOUR)] });
    const fixture = build([both], 1, ['tennis']);
    document.body.append(fixture.nativeElement as HTMLElement);
    fixture.componentInstance.withOthers.set(true);
    fixture.detectChanges();
    await fixture.componentInstance.activate(both);
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe('sport-k');

    const router = TestBed.inject(Router);
    (router.events as Subject<unknown>).next(new NavigationStart(1, '/tv'));
    expect(TestBed.inject(SportService).left).toMatchObject({ withOthers: true });
    const opened = (trigger: string) => {
      jest.spyOn(router, 'getCurrentNavigation').mockReturnValue({ trigger } as Navigation);
      return TestBed.createComponent(SportComponent).componentInstance.withOthers();
    };
    expect([opened('popstate'), opened('imperative')]).toEqual([true, false]);
    fixture.destroy();
  });

  it('says so when there is no sport', () => {
    expect((build([]).nativeElement as HTMLElement).querySelector('[data-sport-none]')).toBeTruthy();
  });

  it('narrows to one sport from its tab, each with how many it has', () => {
    const fixture = build([item({}), item({ key: 'two' })]);
    const sections = TestBed.inject(SportService).sections as unknown as WritableSignal<SportSection<Stream>[]>;
    sections.update(all => [...all, { sport: 'tennis', followed: false, items: [item({ key: 't', sport: 'tennis' })] }]);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const keys = () => [...page.querySelectorAll<HTMLElement>('[data-sport-card]')].map(card => card.dataset['focusKey']);
    expect(keys()).toEqual(['sport-k', 'sport-two', 'sport-t']);
    expect(page.querySelector('[data-focus-key="sport-tab-football"]')!.textContent).toContain('2');

    page.querySelector<HTMLElement>('[data-focus-key="sport-tab-tennis"]')!.click();
    fixture.detectChanges();
    expect(keys()).toEqual(['sport-t']);

    // The last of them finishes: the page goes back to all of it rather than empty.
    sections.update(all => all.slice(0, 1));
    fixture.detectChanges();
    expect(keys()).toEqual(['sport-k', 'sport-two']);
  });

  it('draws a long day a part at a time', () => {
    const fixture = build(Array.from({ length: 60 }, (_, index) => item({ key: String(index) })));
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelectorAll('[data-sport-card]')).toHaveLength(48);
    page.querySelector<HTMLElement>('[data-sport-more]')!.click();
    fixture.detectChanges();
    expect(page.querySelectorAll('[data-sport-card]')).toHaveLength(60);
    expect(page.querySelector('[data-sport-more]')).toBeNull();
  });
});
