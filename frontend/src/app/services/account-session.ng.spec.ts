import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { firstValueFrom, Observable, throwError, TimeoutError } from 'rxjs';
import { API_URL } from './api-url';
import { AccountKeysService } from './account-keys.service';
import { AccountService } from './account.service';
import { LocalProfileService } from './local-profile.service';
import { ProviderAccessService } from './provider-access.service';
import { ServiceKindService } from './service-kind.service';
import { VAULT_KEY, readVault } from '../utils/profile-vault.utils';

/**
 * The check of a kept session at launch (30 November): a television woken
 * from standby often has no network for a few seconds, and a server having a
 * bad minute is not the account being refused. Only a refusal signs out.
 */
describe('AccountService keeping a session at launch', () => {
  function accountsAnswering(answer: () => Observable<never>): AccountService {
    for (const store of [localStorage, sessionStorage]) {
      store.setItem('xtream_session_token', 'kept');
    }
    localStorage.setItem('xtream_account', JSON.stringify({ id: 'a', username: 'ana' }));
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { get: answer } },
        { provide: API_URL, useValue: () => 'https://sync.example/api' },
        { provide: ProviderAccessService, useValue: {} },
        { provide: AccountKeysService, useValue: { deriving: signal(0) } },
        { provide: ServiceKindService, useValue: {} },
        { provide: LocalProfileService, useValue: { active: () => false } }
      ]
    });
    return TestBed.inject(AccountService);
  }

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([
    ['no answer in time', () => new TimeoutError()],
    ['no network', () => new HttpErrorResponse({ status: 0 })],
    ['a server error', () => new HttpErrorResponse({ status: 503 })]
  ])('stays signed in on %s', async (_, error) => {
    const accounts = accountsAnswering(() => throwError(error));

    expect(await firstValueFrom(accounts.refresh())).toBe(true);
    expect(accounts.getToken()).toBe('kept');
    expect(accounts.account()?.username).toBe('ana');
  });

  it('signs out only when the server refuses the session', async () => {
    const accounts = accountsAnswering(() => throwError(() => new HttpErrorResponse({ status: 401 })));

    expect(await firstValueFrom(accounts.refresh())).toBe(false);
    expect(accounts.getToken()).toBeNull();
  });

  // Somebody added to the household by name only has nothing to type into a sign-in form.
  describe('a household profile whose session is refused', () => {
    const refusedAs = (role: string, pin: boolean) => {
      const lock = pin ? { parentalLock: JSON.stringify({ hash: 'h', salt: 's' }) } : {};
      localStorage.setItem(
        VAULT_KEY,
        JSON.stringify({
          home: 'petar',
          active: 'ana',
          scope: 'full',
          lastSeenAt: null,
          household: [{ id: 2, username: 'ana', role }],
          stash: { petar: { xtream_session_token: 'homes', xtream_settings: JSON.stringify(lock) } }
        })
      );
      const accounts = accountsAnswering(() => throwError(() => new HttpErrorResponse({ status: 401 })));
      accounts.account.set({ id: 2, username: 'ana', createdAt: '', role: role as 'kid' });
      // Two requests under way are refused alike; the second must not cost the home account its session.
      accounts.sessionRefused();
      accounts.sessionRefused();
      return readVault(localStorage)!;
    };

    beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined)); // jsdom cannot navigate
    afterEach(() => jest.restoreAllMocks());

    it('hands the device back to the account that signed in on it', () => {
      expect(refusedAs('member', true).active).toBe('petar');
      expect(localStorage.getItem('xtream_session_token')).toBe('homes');
    });

    it("but not out of a kid's profile into an account with a PIN", () => {
      expect(refusedAs('kid', true).active).toBe('ana');
      localStorage.clear();
      TestBed.resetTestingModule();
      expect(refusedAs('kid', false).active).toBe('petar');
    });
  });
});
