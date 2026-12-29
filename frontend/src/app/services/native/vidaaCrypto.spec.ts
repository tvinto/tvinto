/** @jest-environment node */
import { webcrypto } from 'crypto';
import { makeKeyPair, openWith, sealFor } from '@shared/auth/keyPair';
import { open, seal } from '@shared/auth/secretBox';
import { hashPin } from '@shared/categoryLock';
import { webCrypto } from './vidaaCrypto';
import { webKdf } from './webKdf';

/** Runs the app's own code on one of the two. */
const on = async <T>(subtle: unknown, work: () => Promise<T>): Promise<T> => {
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { subtle, getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => webcrypto.getRandomValues(bytes) }
  });
  return work();
};
const ours = <T>(work: () => Promise<T>) => on(webCrypto, work);
const theirs = <T>(work: () => Promise<T>) => on(webcrypto.subtle, work);

const key = Uint8Array.from({ length: 32 }, (_, at) => at * 7);

describe('SubtleCrypto for a page without it', () => {
  it('derives what SubtleCrypto derives', async () => {
    const all = async () => [await webKdf.hkdf(key, 'tvinto enc', 32), await webKdf.sha256(key), await hashPin('1234', 'AAECAwQFBgcICQoLDA0ODw==')];
    expect(await ours(all)).toEqual(await theirs(all));
  });

  it('gives the digest a portal asks for', async () => {
    const data = new TextEncoder().encode('00:1A:79:00:00:01');
    expect(new Uint8Array(await webCrypto.digest('SHA-1', data))).toEqual(new Uint8Array(await webcrypto.subtle.digest('SHA-1', data)));
  });

  it('opens what the other sealed, both ways', async () => {
    const fromThem = await theirs(() => seal('žuta minuta', key));
    const fromUs = await ours(() => seal('žuta minuta', key));
    expect(await ours(() => open(fromThem, key))).toBe('žuta minuta');
    expect(await theirs(() => open(fromUs, key))).toBe('žuta minuta');
  });

  it('refuses a box that was changed, or another key', async () => {
    const sealed = await theirs(() => seal('text', key));
    expect(await ours(() => open(sealed, key.map(byte => byte ^ 1)))).toBeNull();
    expect(await ours(() => open(sealed.replace(/.{4}$/, 'AAAA'), key))).toBeNull();
  });

  it('shares family keys with a device that has SubtleCrypto', async () => {
    const here = await ours(makeKeyPair);
    const there = await theirs(makeKeyPair);
    const toUs = await theirs(() => sealFor('from there', here.publicKey));
    const toThem = await ours(() => sealFor('from here', there.publicKey));
    expect(await ours(() => openWith(toUs, here.privateKey))).toBe('from there');
    expect(await theirs(() => openWith(toThem, there.privateKey))).toBe('from here');
    // A private key made here is kept on the account, and read by the others.
    expect(await theirs(() => openWith(toUs, here.privateKey))).toBe('from there');
    expect(await ours(() => openWith(toThem, there.privateKey))).toBe('from here');
  });
});
