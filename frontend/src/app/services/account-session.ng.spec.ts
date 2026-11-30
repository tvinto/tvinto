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
});
