/** @jest-environment jsdom */
import { AheadEpisode } from '../../utils/film-presentation.utils';
import { NextCard } from './vidaaNextCard';

const episode: AheadEpisode = { itemId: '2', url: 'http://tv.example/2.mkv', showName: 'Show', title: 'S1 E2', cardHeading: 'Show · S1', cardTitle: 'E2', label: 'E2' };
const seconds = (card: NextCard, count: number) => Array.from({ length: count }, () => card.count());

describe('the next episode on a VIDAA television', () => {
  it('starts by itself after ten seconds within a season', () => {
    const card = new NextCard(document.body);
    expect(card.offer({ ahead: [episode] })).toBe(true);
    expect(seconds(card, 9)).not.toContain(true);
    expect(card.count()).toBe(true);
  });

  it('waits for a press before a new season, and after the last episode', () => {
    for (const ahead of [{ ahead: [], end: 'Show · end of season 1', nextSeason: episode }, { ahead: [], end: 'Show · end of season 1' }]) {
      const card = new NextCard(document.body);
      expect(card.offer(ahead)).toBe(true);
      expect(seconds(card, 30)).not.toContain(true);
    }
  });

  it('offers nothing where nothing is known', () => {
    const card = new NextCard(document.body);
    expect(card.offer({ ahead: [] })).toBe(false);
    expect(card.open).toBe(false);
  });
});
