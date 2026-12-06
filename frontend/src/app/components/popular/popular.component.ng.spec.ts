import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { TmdbTrending } from '@shared/tmdb/client';
import { Stream } from '@shared/types';
import { PopularComponent } from './popular.component';
import { Popular, PopularService } from '../../services/popular.service';
import { XtreamService } from '../../services/xtream.service';
import { DiscoverService } from '../../services/discover.service';
import { AgeLockService } from '../../services/age-lock.service';
import { ParentalLockService } from '../../services/parental-lock.service';
import { ShowService } from '../../services/show.service';

describe('PopularComponent under the pills of Movies', () => {
  it('shows the pill pressed last, whatever the one before it answers late', async () => {
    global.IntersectionObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof IntersectionObserver;
    const film = (id: number, title: string): Popular => ({
      item: { kind: 'movie', id, title, originalTitle: title, overview: '', year: '2025', poster: '' } as TmdbTrending,
      type: 'vod',
      versions: [{ stream_id: String(id), name: title, category_id: '1' } as unknown as Stream],
      rank: id
    });
    const answers: Record<string, (found: Popular[]) => void> = {};
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: PopularService,
          useValue: {
            croatianOnly: signal(false),
            lastShown: () => null,
            keepShown: () => undefined,
            page: (_kind: string, _page: number, list: string) =>
              new Promise(resolve => (answers[list] = found => resolve({ found, pages: 1, checked: 20, incomplete: false })))
          }
        },
        { provide: XtreamService, useValue: { libraryOwner: async () => 'owner', getCategories: () => of([]), indexing: signal(null), indexProgress: signal(null) } },
        { provide: DiscoverService, useValue: { genres: async () => [] } },
        { provide: AgeLockService, useValue: { engaged: () => false, lockedLabel: () => null, covered: () => false } },
        { provide: ParentalLockService, useValue: {} },
        { provide: ShowService, useValue: { chosen: () => null } }
      ]
    });
    const fixture = TestBed.createComponent(PopularComponent);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise(resolve => setTimeout(resolve, 20));
      fixture.detectChanges();
    };
    const choose = async (list: string) => {
      fixture.componentRef.setInput('within', { kind: 'movie', list });
      await settle();
    };

    await choose('genre-28');
    await choose('genre-35');
    answers['genre-28']([film(1, 'Action film')]);
    await settle();
    answers['genre-35']([film(2, 'Comedy film')]);
    await settle();

    expect(fixture.componentInstance.cards().map(card => card.item.title)).toEqual(['Comedy film']);
    expect(fixture.componentInstance.working()).toBe(false);
    fixture.destroy();
  });
});
