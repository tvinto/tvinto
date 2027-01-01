import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Recording } from '@shared/recording/recording';
import { ConfirmService } from '../../services/confirm.service';
import { NativePlayerService } from '../../services/native-player.service';
import { RecordingsService } from '../../services/recordings.service';
import { ToastService } from '../../services/toast.service';
import { RecordingsComponent } from './recordings.component';

describe('RecordingsComponent', () => {
  const one = (id: string, state: Recording['state']): Recording => ({ id, title: id, channel: 'HRT 1', channelId: '1', startedAt: 1, endsAt: 2, state, bytes: 2e9, path: `file:///${id}.ts` });
  let played: string[];
  let removed: string[];

  const build = (recordings: Recording[]) => {
    played = [];
    removed = [];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: RecordingsService,
          useValue: {
            recordings: signal(recordings), planned: signal([]), rules: signal([]), available: computed(() => true), deviceKey: 'me',
            volumes: signal([{ id: 'a', label: '', removable: false, chosen: true, freeBytes: 2.12e11 }]),
            options: signal({ beforeMin: 1, afterMin: 2, keepDays: null }),
            refresh: () => Promise.resolve(), remove: (id: string) => (removed.push(id), Promise.resolve())
          }
        },
        { provide: NativePlayerService, useValue: { play: (what: { url: string }) => (played.push(what.url), Promise.resolve(null)) } },
        { provide: ConfirmService, useValue: { ask: () => Promise.resolve(true) } },
        { provide: ToastService, useValue: {} }
      ]
    });
    const fixture = TestBed.createComponent(RecordingsComponent);
    fixture.detectChanges();
    return { fixture, page: fixture.nativeElement as HTMLElement };
  };

  it('plays from the row, and one that failed plays nothing but can be deleted', async () => {
    const { page } = build([one('good', 'done'), one('bad', 'failed')]);
    const rows = [...page.querySelectorAll<HTMLButtonElement>('[data-recording-play]')];
    expect(rows.map(row => row.disabled)).toEqual([false, true]);

    rows[0].click();
    page.querySelectorAll<HTMLElement>('[data-recording-delete]')[1].click();
    await Promise.resolve();

    expect(played).toEqual(['file:///good.ts']);
    expect(removed).toEqual(['bad']);
  });

  it('says how much room there is, and keeps how it records behind its button', () => {
    const { fixture, page } = build([one('good', 'done')]);
    expect(page.querySelector('[data-recordings-free]')!.textContent).toContain('212.0 GB');
    expect(page.querySelector('[data-recording-options]')).toBeNull();

    page.querySelector<HTMLElement>('[data-recording-options-button]')!.click();
    fixture.detectChanges();

    expect(page.querySelectorAll('[data-option]')).toHaveLength(3);
  });
});
