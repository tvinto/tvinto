/**
 * The parts of SubtleCrypto this app uses, in JavaScript, for a VIDAA
 * television.
 *
 * Browsers offer SubtleCrypto to pages from https only, and a page on such a
 * television has to come from http, or it may not load from an http provider.
 * Without it, signing in, the sealed subscription and the lock's PIN do not
 * work. The work is done by @noble's audited libraries, loaded at first use.
 *
 * What it answers is byte for byte what SubtleCrypto answers
 * (vidaaCrypto.spec.ts), so an account opens the same here as anywhere else.
 * Anything the app does not use is refused.
 */

interface MadeKey {
  type: 'secret' | 'public' | 'private';
  bytes: Uint8Array;
}

type Bytes = ArrayBuffer | ArrayBufferView;
type Algorithm = string | { name: string; hash?: string; salt?: Bytes; info?: Bytes; iterations?: number; iv?: Bytes; public?: MadeKey };

const bytesOf = (data: Bytes): Uint8Array =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)) : new Uint8Array(data.slice(0));

const bufferOf = (bytes: Uint8Array): ArrayBuffer => Uint8Array.from(bytes).buffer;

const refused = (what: string): Error => new Error(`Not offered on this television: ${what}`);

const nameOf = (algorithm: Algorithm): string => (typeof algorithm === 'string' ? algorithm : algorithm.name);

/** PKCS#8 around a P-256 private key, up to the 32 bytes of the key itself (RFC 5915 inside RFC 5208). */
const PKCS8_HEAD = [
  0x30, 0x81, 0x87, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07,
  0x04, 0x6d, 0x30, 0x6b, 0x02, 0x01, 0x01, 0x04, 0x20
];
/** Between the private key and the public point that follows it. */
const PKCS8_MIDDLE = [0xa1, 0x44, 0x03, 0x42, 0x00];

const hashes = () => import('@noble/hashes/sha2.js');
const curve = async () => (await import('@noble/curves/nist.js')).p256;
const gcm = async (key: Uint8Array, iv: Uint8Array) => (await import('@noble/ciphers/aes.js')).gcm(key, iv);

export const webCrypto = {
  async digest(algorithm: Algorithm, data: Bytes): Promise<ArrayBuffer> {
    switch (nameOf(algorithm)) {
      case 'SHA-256':
        return bufferOf((await hashes()).sha256(bytesOf(data)));
      case 'SHA-1':
        return bufferOf((await import('@noble/hashes/legacy.js')).sha1(bytesOf(data)));
      default:
        throw refused(nameOf(algorithm));
    }
  },

  async importKey(format: string, data: Bytes, algorithm: Algorithm): Promise<MadeKey> {
    const bytes = bytesOf(data);
    if (nameOf(algorithm) !== 'ECDH') {
      if (format !== 'raw') {
        throw refused(format);
      }
      return { type: 'secret', bytes };
    }
    if (format === 'raw') {
      // Throws for bytes that are no point on the curve.
      (await curve()).Point.fromBytes(bytes).assertValidity();
      return { type: 'public', bytes };
    }
    const head = PKCS8_HEAD.length;
    if (format !== 'pkcs8' || bytes.length < head + 32 || PKCS8_HEAD.some((byte, at) => bytes[at] !== byte)) {
      throw refused(`this ${format} key`);
    }
    return { type: 'private', bytes: bytes.slice(head, head + 32) };
  },

  async generateKey(algorithm: Algorithm): Promise<{ publicKey: MadeKey; privateKey: MadeKey }> {
    if (nameOf(algorithm) !== 'ECDH') {
      throw refused(nameOf(algorithm));
    }
    const p256 = await curve();
    const secret = p256.utils.randomSecretKey();
    return { privateKey: { type: 'private', bytes: secret }, publicKey: { type: 'public', bytes: p256.getPublicKey(secret, false) } };
  },

  async exportKey(format: string, key: MadeKey): Promise<ArrayBuffer> {
    if (format === 'raw' && key.type === 'public') {
      return bufferOf(key.bytes);
    }
    if (format === 'pkcs8' && key.type === 'private') {
      const point = (await curve()).getPublicKey(key.bytes, false);
      return bufferOf(Uint8Array.from([...PKCS8_HEAD, ...key.bytes, ...PKCS8_MIDDLE, ...point]));
    }
    throw refused(format);
  },

  async deriveBits(algorithm: Algorithm, key: MadeKey, length: number): Promise<ArrayBuffer> {
    if (typeof algorithm === 'string') {
      throw refused(algorithm);
    }
    if (algorithm.name === 'ECDH' && algorithm.public) {
      // The x coordinate alone, which is what SubtleCrypto gives.
      const shared = (await curve()).getSharedSecret(key.bytes, algorithm.public.bytes, true);
      return bufferOf(shared.slice(1, 1 + length / 8));
    }
    if (algorithm.hash !== 'SHA-256' || !algorithm.salt) {
      throw refused(`${algorithm.name} ${algorithm.hash ?? ''}`);
    }
    const { sha256 } = await hashes();
    if (algorithm.name === 'HKDF') {
      const { hkdf } = await import('@noble/hashes/hkdf.js');
      return bufferOf(hkdf(sha256, key.bytes, bytesOf(algorithm.salt), bytesOf(algorithm.info ?? new Uint8Array(0)), length / 8));
    }
    if (algorithm.name === 'PBKDF2' && algorithm.iterations) {
      const { pbkdf2Async } = await import('@noble/hashes/pbkdf2.js');
      return bufferOf(await pbkdf2Async(sha256, key.bytes, bytesOf(algorithm.salt), { c: algorithm.iterations, dkLen: length / 8 }));
    }
    throw refused(algorithm.name);
  },

  async encrypt(algorithm: Algorithm, key: MadeKey, data: Bytes): Promise<ArrayBuffer> {
    if (typeof algorithm === 'string' || algorithm.name !== 'AES-GCM' || !algorithm.iv) {
      throw refused(nameOf(algorithm));
    }
    return bufferOf((await gcm(key.bytes, bytesOf(algorithm.iv))).encrypt(bytesOf(data)));
  },

  async decrypt(algorithm: Algorithm, key: MadeKey, data: Bytes): Promise<ArrayBuffer> {
    if (typeof algorithm === 'string' || algorithm.name !== 'AES-GCM' || !algorithm.iv) {
      throw refused(nameOf(algorithm));
    }
    return bufferOf((await gcm(key.bytes, bytesOf(algorithm.iv))).decrypt(bytesOf(data)));
  }
};

/** Puts it where the app looks for SubtleCrypto, on a page that has none. */
export const offerWebCrypto = (): void => {
  if (globalThis.crypto && !globalThis.crypto.subtle) {
    Object.defineProperty(globalThis.crypto, 'subtle', { configurable: true, value: webCrypto });
  }
};
