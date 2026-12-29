/** @jest-environment jsdom */
import { TextDecoder } from 'node:util';
import { remoteKey, setupFromHash, takeVidaaSetup } from './vidaa';
import { linesAt } from './vidaaCues';
import { waysToPlay } from './vidaaPlayer';

// Every Chromium has it; jsdom does not.
Object.assign(globalThis, { TextDecoder });

const hashOf = (value: unknown): string => `#setup=${Buffer.from(JSON.stringify(value)).toString('base64url')}`;
const RECORDS = 'xtream_provider_records';
const stored = (): { serverUrl: string; tag: string }[] => JSON.parse(localStorage.getItem(RECORDS) ?? '[]');

describe('a VIDAA remote', () => {
  it('knows Back by each of the numbers sets send for it', () => {
    for (const keyCode of [8, 461, 10009]) {
      expect(remoteKey({ key: 'Unidentified', keyCode })).toBe('back');
    }
  });

  it('leaves a key it does not know alone', () => {
    expect(remoteKey({ key: 'a', keyCode: 65 })).toBeNull();
  });
});

describe("the provider in a tile's address", () => {
  const open = (hash: string) => {
    window.history.replaceState(null, '', `/${hash}`);
    takeVidaaSetup();
  };

  beforeEach(() => localStorage.clear());

  it('reads what tile.html writes, letters outside ASCII included', () => {
    expect(setupFromHash(hashOf(['http://tv.example:8080', 'walk', 'šifra']))).toEqual({
      serverUrl: 'http://tv.example:8080',
      username: 'walk',
      password: 'šifra'
    });
  });

  it('refuses anything else', () => {
    for (const hash of ['', '#guide', '#setup=%%%', hashOf(['javascript:alert(1)', 'a', 'b']), hashOf(['http://tv.example', '', 'b']), hashOf({})]) {
      expect(setupFromHash(hash)).toBeNull();
    }
  });

  it('keeps the provider and takes it out of the address', () => {
    open(hashOf(['http://tv.example', 'walk', 'walk']));
    expect(stored()).toMatchObject([{ kind: 'xtream', tag: '', serverUrl: 'http://tv.example' }]);
    expect(window.location.href).not.toContain('setup');
  });

  it('does not put back a provider removed on the television since', () => {
    const hash = hashOf(['http://tv.example', 'walk', 'walk']);
    open(hash);
    localStorage.removeItem(RECORDS);
    open(hash);
    expect(stored()).toEqual([]);
  });

  it('takes a new address over the old one, and keeps other providers', () => {
    localStorage.setItem(RECORDS, JSON.stringify([{ tag: '', serverUrl: 'http://old.example' }, { tag: 'b', serverUrl: 'http://b.example' }]));
    open(hashOf(['http://new.example', 'walk', 'walk']));
    expect(stored().map(one => one.serverUrl)).toEqual(['http://new.example', 'http://b.example']);
  });

  it('brings the sync service to sign in to, and not as part of the provider', () => {
    open(hashOf(['http://tv.example', 'walk', 'walk', 'https://sync.example/api']));
    expect(localStorage.getItem('xtream_server_url')).toBe('https://sync.example/api');
    expect(JSON.stringify(stored())).not.toContain('sync.example');
  });

  it('leaves a signed-in television to its account', () => {
    localStorage.setItem('xtream_session_token', 'token');
    open(hashOf(['http://tv.example', 'walk', 'walk']));
    expect(stored()).toEqual([]);
  });
});

describe('ways to open a stream', () => {
  const live = 'http://tv.example/live/walk/walk/7.m3u8';

  it('tries an Xtream channel as HLS and as MPEG-TS, read by the page and by the television', () => {
    expect(waysToPlay(live, true)).toEqual([
      { way: 'native', url: 'http://tv.example/live/walk/walk/7.ts' },
      { way: 'native-hls', url: live },
      { way: 'hls', url: live },
      { way: 'mpegts', url: 'http://tv.example/live/walk/walk/7.ts' }
    ]);
  });

  it('starts with what worked last time', () => {
    expect(waysToPlay(live, true, 'hls').map(one => one.way)).toEqual(['hls', 'native', 'native-hls', 'mpegts']);
  });

  it('gives a film to the television', () => {
    expect(waysToPlay('http://tv.example/movie/walk/walk/7.mkv', false, 'hls')).toEqual([{ way: 'native', url: 'http://tv.example/movie/walk/walk/7.mkv' }]);
  });

  it('does not make up an MPEG-TS address for a playlist channel', () => {
    expect(waysToPlay('http://tv.example/a/index.m3u8?token=1', true).map(one => one.way)).toEqual(['native-hls', 'hls']);
  });
});

describe('subtitles drawn over a film', () => {
  const cues = [
    { startTime: 1, endTime: 3, text: '<i>Dobro jutro.</i>' },
    { startTime: 2, endTime: 4, text: '{\\an8}Gore' }
  ];

  it('shows what is said now, without its markup', () => {
    expect(linesAt(cues, 2.5)).toBe('Dobro jutro.\nGore');
    expect(linesAt(cues, 3.5)).toBe('Gore');
  });

  it('shows nothing between lines, or before a track is read', () => {
    expect(linesAt(cues, 4)).toBe('');
    expect(linesAt(null, 2)).toBe('');
  });
});
