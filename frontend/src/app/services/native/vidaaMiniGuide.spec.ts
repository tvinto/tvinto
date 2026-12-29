/** @jest-environment jsdom */
import { ChannelDirectory } from './nativePlayer';
import { VidaaMiniGuide } from './vidaaMiniGuide';

const directory: ChannelDirectory = {
  title: 'Croatia',
  channels: Array.from({ length: 20 }, (_, at) => ({ itemId: String(at), number: String(at + 1), name: `Channel ${at + 1}`, tags: '', hasGuide: false, now: null, next: null }))
};

describe('the mini guide on a VIDAA television', () => {
  let guide: VidaaMiniGuide;
  beforeEach(() => {
    document.body.textContent = '';
    guide = new VidaaMiniGuide(document.body);
  });
  afterEach(() => guide.close());

  it('has nothing to show before the list of channels has come', () => {
    expect(guide.show('3')).toBe(false);
    expect(guide.open).toBe(false);
  });

  it('opens on the channel playing, and goes to one only when it is another', () => {
    guide.setDirectory(directory);
    guide.show('3');
    expect(document.querySelector('.vidaa-guide .on')?.textContent).toContain('Channel 4');
    expect(guide.choose()).toBeNull();
    guide.show('3');
    guide.move(1);
    expect(guide.choose()).toBe('4');
    expect(guide.open).toBe(false);
  });

  it('goes round the end of the list, the highlight always on screen', () => {
    guide.setDirectory(directory);
    guide.show('0');
    guide.move(-1);
    expect(document.querySelector('.vidaa-guide .on')?.textContent).toContain('Channel 20');
  });
});
