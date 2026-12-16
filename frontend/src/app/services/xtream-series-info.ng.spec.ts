import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AccountService } from './account.service';
import { API_URL } from './api-url';
import { GuideService } from './guide.service';
import { GuideSourcesService } from './guide-sources.service';
import { LocalUserDataService } from './local-user-data.service';
import { NativePlayerService } from './native-player.service';
import { ParentalLockService } from './parental-lock.service';
import { ProviderAccessService } from './provider-access.service';
import { ServiceKindService } from './service-kind.service';
import { SettingsService } from './settings.service';
import { XtreamService } from './xtream.service';

const KEPT = { info: { name: 'Supernatural' }, episodes: { '1': [{ id: '11', episode_num: 1, season: 1 }] } };

// TVINTO-H (card 65): the provider's answer was asked for up front, and a
// timeout nobody was listening to any more surfaced as an unhandled rejection.
describe('a show kept on the device', () => {
  it('asks the provider only when listened to, so a timeout after the kept answer is nobody\'s rejection', async () => {
    const getSeriesInfo = jest.fn(() => Promise.reject(new Error('Request to Xtream server timed out')));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        { provide: API_URL, useValue: '' },
        { provide: AccountService, useValue: { hasAccess: () => true } },
        { provide: ProviderAccessService, useValue: { supported: true, direct: async () => ({ providerUsername: 'u', client: { getSeriesInfo } }) } },
        { provide: SettingsService, useValue: {} },
        { provide: GuideService, useValue: {} },
        { provide: ServiceKindService, useValue: {} },
        { provide: GuideSourcesService, useValue: {} },
        { provide: LocalUserDataService, useValue: {} },
        { provide: NativePlayerService, useValue: {} },
        { provide: ParentalLockService, useValue: {} }
      ]
    });
    const service = TestBed.inject(XtreamService);
    (service as unknown as { seriesCache: unknown }).seriesCache = { get: async () => KEPT, put: async () => undefined };
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      expect(await firstValueFrom(service.getSeriesInfo('7'))).toEqual(KEPT);
      await new Promise(resolve => setTimeout(resolve, 10));
      expect(getSeriesInfo).not.toHaveBeenCalled();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
