import { epgShareUrl } from './epgShare';
import { guideAddressForPage } from './guideRelay';

describe('a guide asked for by a web page', () => {
  const sync = 'https://my-sync.someone.workers.dev/api';

  it('takes EPG Share through the relay beside the sync service', () => {
    expect(guideAddressForPage(epgShareUrl('HR1'), sync)).toBe('https://tvinto-guide.someone.workers.dev/epg_ripper_HR1.xml.gz');
  });

  it("never sends another guide's address there: it may hold a password", () => {
    const provider = 'http://tv.example/xmltv.php?username=a&password=b';
    expect(guideAddressForPage(provider, sync)).toBe(provider);
  });

  it('asks directly without a sync service on workers.dev', () => {
    for (const service of [null, 'https://sync.example/api', 'nonsense']) {
      expect(guideAddressForPage(epgShareUrl('HR1'), service)).toBe(epgShareUrl('HR1'));
    }
  });
});
