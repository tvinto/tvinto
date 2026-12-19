import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AccountService } from './account.service';
import { sessionInterceptor } from '../interceptors/session.interceptor';

describe('a 409', () => {
  const hasSubscription = signal(true);
  const navigate = jest.fn();

  beforeEach(() => {
    hasSubscription.set(true);
    navigate.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate } },
        { provide: AccountService, useValue: { getToken: () => 'token', hasSubscription } }
      ]
    });
  });

  const refuse = (url: string): void => {
    TestBed.inject(HttpClient).post(url, {}).subscribe({ error: () => undefined });
    TestBed.inject(HttpTestingController).expectOne(url).flush({}, { status: 409, statusText: 'Conflict' });
  };

  it('asks for a subscription when the catalogue has none to answer with', () => {
    refuse('https://sync.test/api/streams/live');
    expect(hasSubscription()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/subscription']);
  });

  it.each(['family/members', 'family/members/2/password', 'accounts/password', 'subtitles/account'])(
    'stays on the page when %s refuses',
    path => {
      refuse(`https://sync.test/api/${path}`);
      expect(hasSubscription()).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
    }
  );
});
