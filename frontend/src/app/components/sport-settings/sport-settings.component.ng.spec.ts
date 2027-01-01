import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SportSettings } from '@shared/sport/settings';
import { SPORT_IDS } from '@shared/sport/sports';
import { LanguagesService } from '../../services/languages.service';
import { SportService } from '../../services/sport.service';
import { SportSettingsComponent } from './sport-settings.component';

describe('SportSettingsComponent', () => {
  const build = (settings: SportSettings) => {
    const saved: SportSettings[] = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: SportService, useValue: { settings: signal(settings), save: (value: SportSettings) => saved.push(value) } },
        { provide: LanguagesService, useValue: { names: signal('') } }
      ]
    });
    const fixture = TestBed.createComponent(SportSettingsComponent);
    fixture.componentRef.setInput('first', true);
    fixture.detectChanges();
    return { component: fixture.componentInstance, saved };
  };

  it('starts with every sport chosen, and keeps that as following none in particular', () => {
    const { component, saved } = build({ follow: [], languages: null });
    expect(component.follow()).toEqual(SPORT_IDS);
    component.save();
    component.follow.set(SPORT_IDS.filter(sport => sport !== 'golf'));
    component.save();
    expect(saved.map(value => value.follow.length)).toEqual([0, SPORT_IDS.length - 1]);
    component.follow.set([]);
    expect(component.incomplete()).toBe(true);
  });

  it('starts with the sports chosen before', () => {
    expect(build({ follow: ['tennis'], languages: null }).component.follow()).toEqual(['tennis']);
  });
});
