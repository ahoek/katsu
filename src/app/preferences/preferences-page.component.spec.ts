import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { KanjiPaceService } from '../../kanji/kanji-pace.service';
import { KanjiViewService } from '../../kanji/kanji-view.service';
import { SettingsService } from '../shared/settings.service';
import { SpeechService } from '../shared/speech.service';
import { PreferencesPageComponent } from './preferences-page.component';

describe('PreferencesPageComponent', () => {
  const create = async () => {
    const fixture = TestBed.createComponent(PreferencesPageComponent);
    fixture.detectChanges();
    // ngModel writes its first value a microtask later
    await fixture.whenStable();
    fixture.detectChanges();
    const rows = [...fixture.nativeElement.querySelectorAll('.row')] as HTMLElement[];
    const row = (label: string) => rows.find(el => el.textContent?.includes(label))!;
    return {
      select: (label: string) => row(label).querySelector('select')!,
      toggle: (label: string) => row(label).querySelector('input')!,
    };
  };

  const choose = (select: HTMLSelectElement, text: string) => {
    select.selectedIndex = [...select.options].findIndex(option => option.text.trim() === text);
    select.dispatchEvent(new Event('change'));
  };

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        provideRouter([]),
        // jsdom has no speech synthesis
        { provide: SpeechService, useValue: { getVoices: () => [], setVoiceByName: () => undefined } },
      ],
    });
  });

  afterEach(() => localStorage.clear());

  it('shows no voice as a choice of its own', async () => {
    const { select } = await create();

    expect(select('setting.special.voice').selectedOptions[0].text).toContain('setting.special.none');
  });

  it('keeps the session length a number', async () => {
    const pace = TestBed.inject(KanjiPaceService);
    const { select } = await create();
    const other = pace.cap() === 10 ? 20 : 10;

    choose(select('preferences.kanji-cap'), String(other));

    expect(pace.cap()).toBe(other);
  });

  it('switches a setting and the pad marks', async () => {
    const settings = TestBed.inject(SettingsService);
    const view = TestBed.inject(KanjiViewService);
    const reverse = settings.reverse;
    const numbers = view.numbers();
    const { toggle } = await create();

    toggle('setting.special.reverse').click();
    toggle('preferences.kanji-numbers').click();

    expect(settings.reverse).toBe(!reverse);
    expect(view.numbers()).toBe(!numbers);
  });

  it('cannot leave out suru verbs while verbs are off', async () => {
    TestBed.inject(SettingsService).verb = false;
    const { toggle } = await create();

    expect(toggle('setting.special.no-suru').disabled).toBe(true);
  });
});
