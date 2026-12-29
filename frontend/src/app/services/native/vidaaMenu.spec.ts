/** @jest-environment jsdom */
import { FilmTracksWanted, SubtitleLook, VidaaFilmMenu } from './vidaaMenu';

const look: SubtitleLook = { subtitleScale: 100, subtitleColour: '#fff', subtitleBackground: 'none', subtitleEdge: 'none', languageName: code => code };
const wanted: FilmTracksWanted = { subtitlesEnabled: true, subtitleLanguage: 'hr', subtitleTitle: '', audioLanguage: '', audioTitle: '' };

/** As the television gave them for an MKV with a Croatian and an English track. */
const film = () => {
  const video = document.createElement('video');
  const tracks = ['und', 'en'].map(language => ({ kind: '', language, label: '', mode: 'disabled', cues: [] }));
  Object.defineProperty(video, 'textTracks', { value: tracks });
  return { video, tracks };
};
const modes = (tracks: { mode: string }[]) => tracks.map(track => track.mode);

describe("a film's own subtitles on a VIDAA television", () => {
  const menus: VidaaFilmMenu[] = [];
  const menuFor = (video: HTMLVideoElement, subtitles = wanted) => {
    const menu = new VidaaFilmMenu(document.body, [], subtitles, look);
    menus.push(menu);
    menu.started(video);
    return menu;
  };
  afterEach(() => menus.splice(0).forEach(menu => menu.close()));

  it('shows the one the set could not name when the wanted language is not among them', () => {
    const { video, tracks } = film();
    menuFor(video);
    expect(modes(tracks)).toEqual(['showing', 'disabled']);
  });

  it('shows none when subtitles are off, and each in turn from the menu', () => {
    const { video, tracks } = film();
    const menu = menuFor(video, { ...wanted, subtitlesEnabled: false });
    expect(modes(tracks)).toEqual(['disabled', 'disabled']);
    menu.show();
    menu.press('right');
    expect(modes(tracks)).toEqual(['showing', 'disabled']);
    menu.press('right');
    expect(modes(tracks)).toEqual(['disabled', 'showing']);
    menu.press('right');
    expect(modes(tracks)).toEqual(['disabled', 'disabled']);
  });

  it('keeps the wanted language when the chosen track has no name', () => {
    const { video } = film();
    const menu = menuFor(video, { ...wanted, subtitlesEnabled: false });
    menu.show();
    menu.press('right');
    expect(menu.chosen).toMatchObject({ subtitlesEnabled: true, subtitleLanguage: 'hr' });
  });

  it('says when the set itself would not draw them', () => {
    const set = window as unknown as { Hisense_GetSubtitleStatus?: () => string };
    const said = () => document.querySelectorAll('.vidaa-menu p').length;
    document.body.textContent = '';
    set.Hisense_GetSubtitleStatus = () => 'onWhenMute';
    const menu = menuFor(film().video);
    menu.show();
    expect(said()).toBe(1);
    set.Hisense_GetSubtitleStatus = () => 'on';
    menu.show();
    expect(said()).toBe(0);
    delete set.Hisense_GetSubtitleStatus;
  });
});
