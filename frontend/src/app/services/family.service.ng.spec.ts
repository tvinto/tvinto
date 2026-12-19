import { webcrypto } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { toBase64 } from '@shared/auth/accountKeys';
import { makeKeyPair, openPrivateKey, openWith, sealFor, sealPrivateKey } from '@shared/auth/keyPair';
import { open, seal } from '@shared/auth/secretBox';
import { emptyChangeSet } from '@shared/sync';
import { API_URL } from './api-url';
import { AccountService } from './account.service';
import { AccountKeysService } from './account-keys.service';
import { ProviderAccessService } from './provider-access.service';
import { GuideSourcesService } from './guide-sources.service';
import { SettingsService } from './settings.service';
import { FamilyService } from './family.service';
import { VAULT_KEY, readVault } from '../utils/profile-vault.utils';

const API = 'https://sync.example/api';
const key = (fill: number) => new Uint8Array(32).fill(fill);

/**
 * People in the household without a password, from the manager's device: what
 * is sent when one is added, and that giving one a sign-in seals everything
 * they have again under it.
 */
describe('FamilyService and somebody without a sign-in', () => {
  beforeAll(() => Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true }));

  const MANAGER_ENC = key(1);
  const OLD_ENC = key(2);
  const NEW_ENC = key(3);

  const build = async (options: { oldServer?: boolean; refuse?: boolean } = {}) => {
    const manager = await makeKeyPair();
    const hers = await makeKeyPair();
    const named = options.oldServer ? {} : { displayName: null, hasSignIn: true };
    const view = {
      me: { id: 1, username: 'petar', ...named, role: 'admin', managerId: null, household: false, publicKey: manager.publicKey, sealedPrivateKey: await sealPrivateKey(manager, MANAGER_ENC) },
      managers: [],
      members: [
        {
          id: 2, username: 'home-1', displayName: 'Mama', hasSignIn: false, role: 'member', managerId: 1, household: true,
          createdAt: '', lastUsedAt: null, devices: 0, publicKey: hers.publicKey,
          sealedEnc: await sealFor(toBase64(OLD_ENC), manager.publicKey),
          sealedPrivateKey: await sealPrivateKey(hers, OLD_ENC)
        }
      ]
    };
    /** What the service holds of hers, each sealed under her key. */
    const store: Record<string, string> = {
      provider: await seal('subscription', OLD_ENC),
      guide: await seal('guide', OLD_ENC),
      '/subtitles/account': await seal('subtitles login', OLD_ENC),
      '/tmdb/key': await seal('tmdb key', OLD_ENC)
    };
    const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
    const http = {
      get: (url: string) => {
        const path = url.slice(API.length);
        const data =
          path === '/family' ? view
          : path === '/accounts/providers' ? [{ id: 'p', payload: store['provider'], active: true }]
          : path === '/devices/changes' ? { ...emptyChangeSet(), guideSources: [{ id: 'g', payload: store['guide'], updatedAt: '' }] }
          : { payload: store[path] };
        return of({ data });
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      post: (url: string, body: any) => {
        const path = url.slice(API.length);
        sent.push({ path, body });
        if (path.endsWith('/password') && options.refuse) {
          return throwError(() => new Error('That username is taken'));
        }
        if (path === '/accounts/providers') {
          store['provider'] = body.payload;
        } else if (path === '/devices/changes') {
          for (const source of body.guideSources ?? []) {
            store['guide'] = source.payload;
          }
        } else if (body.payload) {
          store[path] = body.payload;
        }
        return of({ data: path.endsWith('/session') ? { token: 'setup' } : { id: 2 } });
      }
    };
    const passwords: string[] = [];
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: http },
        { provide: API_URL, useValue: () => API },
        { provide: AccountService, useValue: { adoptFamilyPlace: () => undefined, account: signal({ username: 'petar' }), managesFamily: () => true } },
        {
          provide: AccountKeysService,
          useValue: {
            sealingKey: () => MANAGER_ENC,
            freshSalt: () => ({}),
            deriveDetached: async (password: string) => {
              passwords.push(password);
              return { keys: { auth: 'derived' }, enc: NEW_ENC };
            },
            sealFor: seal,
            openFor: open
          }
        },
        { provide: ProviderAccessService, useValue: { records: signal([]) } },
        { provide: GuideSourcesService, useValue: { sources: signal([]), mappings: signal({}) } },
        { provide: SettingsService, useValue: { get: () => null, set: () => undefined } }
      ]
    });
    const service = TestBed.inject(FamilyService);
    await service.load();
    return { service, view, store, sent, passwords, manager, hers };
  };

  beforeEach(() => localStorage.clear());

  it('adds one by name, with a password nobody is told and nothing sends', async () => {
    const { service, sent, passwords, manager } = await build();
    await service.addHouseholdMember({ displayName: 'Tata Željko', role: 'member' });

    const added = sent.find(request => request.path === '/family/members')!.body;
    expect(added).toMatchObject({ displayName: 'Tata Željko', hasSignIn: false, household: true });
    expect(added['username']).toMatch(/^[a-z0-9._-]{3,32}$/);
    expect(await openWith((added['managedKeys'] as { sealedEnc: string }[])[0].sealedEnc, manager.privateKey)).toBe(toBase64(NEW_ENC));

    expect(passwords[0].length).toBeGreaterThanOrEqual(40);
    expect(JSON.stringify(sent)).not.toContain(passwords[0]);
    expect(JSON.stringify({ ...localStorage })).not.toContain(passwords[0]);

    await service.addHouseholdMember({ displayName: 'Mama', role: 'member' });
    expect(passwords[1]).not.toBe(passwords[0]);
  });

  it('makes nobody on a server from before names', async () => {
    const { service, sent } = await build({ oldServer: true });
    await expect(service.addHouseholdMember({ displayName: 'Mama', role: 'member' })).rejects.toThrow('server-too-old');
    expect(sent.filter(request => request.path === '/family/members')).toEqual([]);
  });

  it('gives one a sign-in with everything they have sealed again under it', async () => {
    const { service, view, store, sent, hers } = await build();
    localStorage.setItem(
      VAULT_KEY,
      JSON.stringify({ home: 'petar', active: 'petar', scope: 'full', lastSeenAt: null, household: [], stash: { 'home-1': { xtream_session_token: 'ended' } } })
    );
    localStorage.setItem('xtream_local_data:home-1', JSON.stringify({ favourites: [{ streamId: '7' }] }));

    await service.resetPassword(view.members[0] as never, 'their-own-password', 'mama.k');

    for (const [name, text] of Object.entries({ provider: 'subscription', guide: 'guide', '/subtitles/account': 'subtitles login', '/tmdb/key': 'tmdb key' })) {
      expect(await open(store[name], NEW_ENC)).toBe(text);
    }
    const reset = sent.find(request => request.path === '/family/members/2/password')!.body;
    expect(reset).toMatchObject({ username: 'mama.k', publicKey: hers.publicKey });
    // The same key pair, so whoever she looks after is still hers to open.
    expect(await openPrivateKey(reset['sealedPrivateKey'] as string, NEW_ENC)).toBe(hers.privateKey);

    // And this device keeps what it held of her, under the new username, without the ended session.
    expect(localStorage.getItem('xtream_local_data:home-1')).toBeNull();
    expect(localStorage.getItem('xtream_local_data:mama.k')).toContain('"7"');
    expect(readVault(localStorage)!.stash['home-1']).toBeUndefined();
  });

  it('puts everything back when the username is taken', async () => {
    const { service, view, store } = await build({ refuse: true });
    await expect(service.resetPassword(view.members[0] as never, 'their-own-password', 'ana')).rejects.toThrow('taken');
    for (const sealed of Object.values(store)) {
      expect(await open(sealed, OLD_ENC)).not.toBeNull();
    }
  });

  it('refuses what would leave one nobody can open', async () => {
    const { service, view, sent } = await build();
    const mama = view.members[0] as never;
    await expect(service.changeMember(mama, { household: false })).rejects.toThrow('no-sign-in');
    await expect(service.release(mama)).rejects.toThrow('no-sign-in');
    expect(sent).toEqual([]);
  });
});
