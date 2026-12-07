import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { API_URL } from './api-url';
import { AccountService } from './account.service';
import { SettingsService } from './settings.service';
import { LanguagesService } from './languages.service';
import { prefers4k } from '../utils/languages';

/** Prefer 4K, an account setting since card 61, and the device value card 56 kept. */
describe('LanguagesService and Prefer 4K', () => {
  let posted: Record<string, string>[];

  const build = (account: Record<string, string>, scope: 'full' | 'setup' = 'full') => {
    posted = [];
    const http = {
      get: () => of({ success: true, data: account }),
      post: (_url: string, body: Record<string, string>) => {
        posted.push(body);
        return of({ success: true, data: { ...account, ...body } });
      }
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: http },
        { provide: API_URL, useValue: () => 'https://sync.example/api' },
        {
          provide: AccountService,
          useValue: {
            account: signal({ id: 1 }),
            getToken: () => 'token',
            profileScope: signal(scope),
            localProfile: { active: () => false },
            deliberateSignOuts: signal(0)
          }
        }
      ]
    });
    const languages = TestBed.inject(LanguagesService);
    TestBed.tick();
    return { languages, settings: TestBed.inject(SettingsService) };
  };

  beforeEach(() => localStorage.clear());

  it("reads the account's value, on by default", () => {
    expect(build({}).languages.prefer4k()).toBe(true);
    expect(prefers4k()).toBe(true);
    expect(build({ prefer4k: 'off' }).languages.prefer4k()).toBe(false);
    expect(prefers4k()).toBe(false);
  });

  it('writes to the account', () => {
    const { languages } = build({});
    languages.setPrefer4k(false);
    TestBed.tick();
    expect(posted).toEqual([{ prefer4k: 'off' }]);
    expect(prefers4k()).toBe(false);
  });

  it("moves a device's off to an account with no value, then forgets the device key", () => {
    localStorage.setItem('xtream.prefer4k', 'off');
    const { languages } = build({});
    expect(posted).toEqual([{ prefer4k: 'off' }]);
    expect(languages.prefer4k()).toBe(false);
    expect(localStorage.getItem('xtream.prefer4k')).toBeNull();
  });

  it('never overwrites what the account already has', () => {
    localStorage.setItem('xtream.prefer4k', 'off');
    const { languages } = build({ prefer4k: 'on' });
    expect(posted).toEqual([]);
    expect(languages.prefer4k()).toBe(true);
    expect(localStorage.getItem('xtream.prefer4k')).toBeNull();
  });

  it("sets up a member's own, held for Save, and leaves this device's alone", () => {
    localStorage.setItem('xtream.prefer4k', 'off');
    const { languages, settings } = build({}, 'setup');
    expect(languages.prefer4k()).toBe(true);
    languages.setPrefer4k(false);
    TestBed.tick();
    expect(posted).toEqual([]);
    expect(settings.holding()).toBe(true);
    expect(languages.prefer4k()).toBe(false);
    expect(localStorage.getItem('xtream.prefer4k')).toBe('off');
  });
});
