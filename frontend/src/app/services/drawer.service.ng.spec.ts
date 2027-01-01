import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DrawerService } from './drawer.service';
import { TvNavigationService } from './tv-navigation.service';

/** What Left and Back open and close, and where focus goes when they do. */
describe('DrawerService', () => {
  let drawer: DrawerService;
  let television: ReturnType<typeof signal<boolean>>;
  let focused: string[];

  beforeEach(() => {
    television = signal(true);
    focused = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: TvNavigationService, useValue: { isTelevision: television, focusItem: (key: string) => (focused.push(key), true), focusContentWhenReady: () => focused.push('content') } }
      ]
    });
    drawer = TestBed.inject(DrawerService);
    document.body.innerHTML = '<button data-focus-key="guide-1">One</button>';
    document.querySelector('button')!.focus();
  });

  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));

  it('goes through the categories to the menu, and back the same way', async () => {
    drawer.offersCategories.set(true);
    drawer.deeper();
    expect(drawer.level()).toBe('categories');
    drawer.deeper();
    expect(drawer.level()).toBe('navigation');
    expect(drawer.deeper()).toBe(false);

    drawer.shallower();
    expect(drawer.level()).toBe('categories');
    drawer.shallower();
    expect(drawer.level()).toBe('closed');
    await frame();
    expect(focused).toEqual(['guide-1']);
  });

  it('opens the menu alone for Back, and closes it in one step', async () => {
    drawer.offersCategories.set(true);
    expect(drawer.toMenu()).toBe(true);
    expect(drawer.level()).toBe('navigation');
    expect(drawer.openedByBack()).toBe(true);

    drawer.shallower();
    expect(drawer.level()).toBe('closed');
    expect(drawer.openedByBack()).toBe(false);
    await frame();
    expect(focused).toEqual(['guide-1']);
  });

  it('is not there off a television', () => {
    television.set(false);
    expect(drawer.toMenu()).toBe(false);
    expect(drawer.deeper()).toBe(false);
    expect(drawer.open()).toBe(false);
  });
});
