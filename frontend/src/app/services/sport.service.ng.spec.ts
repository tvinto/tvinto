import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { Stream } from '@shared/types';
import { AccountService } from './account.service';
import { ClockService } from './clock.service';
import { GuideService } from './guide.service';
import { LanguagesService } from './languages.service';
import { SettingsService } from './settings.service';
import { SportService } from './sport.service';
import { XtreamService } from './xtream.service';

const HOUR = 3_600_000;
const stream = (id: number, name: string) => ({ stream_id: id, name, category_id: '1' }) as unknown as Stream;

describe('SportService', () => {
  const now = Date.now();
  const kickOff = now - HOUR;
  const programme = (title: string, start = kickOff) => ({ channel: 'x', title, description: '', category: '', start, stop: start + 2 * HOUR });
  const board = {
    events: [
      {
        id: '7',
        date: new Date(kickOff).toISOString(),
        competitions: [
          {
            id: '7',
            date: new Date(kickOff).toISOString(),
            status: { type: { state: 'in', shortDetail: "63'" } },
            competitors: [
              { homeAway: 'home', score: '2', team: { displayName: 'Fulham' } },
              { homeAway: 'away', score: '1', team: { displayName: 'Arsenal' } }
            ]
          }
        ]
      }
    ]
  };

  const loaded = signal(true);
  const build = (sport: string | null, answer: () => Promise<{ ok: boolean; json(): Promise<unknown> }>) => {
    const settings = signal<string | null>(sport);
    let held = false;
    loaded.set(true);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ClockService, useValue: { minute: signal(now) } },
        { provide: GuideService, useValue: { supported: true, lastReport: signal(null) } },
        { provide: AccountService, useValue: { getToken: () => 'token' } },
        { provide: LanguagesService, useValue: { languages: signal(['hr', 'en']), prefer4k: signal(true) } },
        { provide: SettingsService, useValue: { loaded, get: () => settings(), set: (_key: string, value: string) => settings.set(value) } },
        {
          provide: XtreamService,
          useValue: {
            getCategories: () => of([]),
            // As on a device that has opened no channels yet.
            fetchLibraryIfNeverHeld: () => Promise.resolve((held = true)),
            sportProgrammes: (part: string) =>
              Promise.resolve(
                !held ? [] : part === 'channels'
                  ? [
                      { programme: programme('Nogomet – Premier League: Fulham – Arsenal'), copies: [stream(1, 'HR| Arena 1 SD'), stream(2, 'HR| Arena 1 FHD')] },
                      { programme: programme('Fußball: Fulham – Arsenal'), copies: [stream(3, 'DE| Sky Sport')] }
                    ]
                  : [{ programme: programme('Rukomet: Zagreb – Nexe'), copies: [stream(4, 'HR| HRT 2')] }]
              )
          }
        }
      ]
    });
    const service = TestBed.inject(SportService);
    const asked: string[] = [];
    service.fetchImpl = url => {
      asked.push(url);
      return answer();
    };
    return { service, asked };
  };

  const settle = async () => {
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    await new Promise(resolve => setTimeout(resolve, 350));
  };

  afterEach(() => TestBed.inject(SportService).leave());

  it('says what is live with its score, on the best copy of the channels in your languages', async () => {
    const { service, asked } = build(null, async () => ({ ok: true, json: async () => board }));
    service.enter();
    await settle();
    const [football, handball] = service.sections();
    expect(football.items).toHaveLength(1);
    expect(football.items[0]).toMatchObject({ status: 'live', score: '2–1', clock: "63'" });
    expect(football.items[0].airings.map(airing => airing.channel.stream_id)).toEqual([2]);
    expect(handball.items[0]).toMatchObject({ status: 'listed', score: '' });
    expect(asked.every(url => url.startsWith('https://site.api.espn.com/apis/site/v2/sports/soccer/all/'))).toBe(true);
  });

  it('puts the sports followed first and offers every language when asked to', async () => {
    const { service } = build('{"follow":["handball"],"languages":[]}', async () => ({ ok: true, json: async () => board }));
    service.enter();
    await settle();
    expect(service.sections().map(section => section.sport)).toEqual(['handball', 'football']);
    expect(service.sections()[1].items[0].airings.map(airing => airing.channel.stream_id)).toEqual([2, 3]);
    service.save({ follow: [], languages: ['de'] });
    expect(service.sections().map(section => section.sport)).toEqual(['football']);
    service.save({ follow: [], languages: ['fr'] });
    expect(service.hiddenByLanguage()).toBe(true);
  });

  it('asks which sports once, and only when the account has been read', () => {
    const { service } = build(null, async () => ({ ok: true, json: async () => board }));
    expect(service.ask()).toBe(true);
    loaded.set(false);
    expect(service.ask()).toBe(false);
    loaded.set(true);
    service.save({ follow: [], languages: null });
    expect(service.ask()).toBe(false);
  });

  it('shows the guide alone when the scoreboard does not answer', async () => {
    const { service } = build(null, () => Promise.reject(new Error('offline')));
    service.enter();
    await settle();
    expect(service.sections()[0].items[0]).toMatchObject({ status: 'listed', score: '', title: 'Fulham – Arsenal' });
  });
});
