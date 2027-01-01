import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { provideTranslateService } from '@ngx-translate/core';

import { SettingsService } from '../shared/settings.service';
import { ReviewPageComponent } from './review-page.component';

const TABERU = {
  japanese: [{ word: '食べる', reading: 'たべる' }],
  senses: [{ english_definitions: ['to eat'], parts_of_speech: ['Ichidan verb'] }],
  level: 5,
};

describe('ReviewPageComponent', () => {
  let fixture: ComponentFixture<ReviewPageComponent>;
  let settings: SettingsService;
  let panel: HTMLDialogElement;

  // The settings come out of storage first, then the words are fetched
  const load = async () => {
    const http = TestBed.inject(HttpTestingController);
    await vi.waitFor(() => http.expectOne('assets/data/questions/words.json').flush({ verb: [TABERU] }));
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  };

  const text = (selector: string) => fixture.nativeElement.querySelector(selector)?.textContent.trim();

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideIonicAngular(),
        provideTranslateService(),
      ],
    });
    settings = TestBed.inject(SettingsService);
    fixture = TestBed.createComponent(ReviewPageComponent);
    fixture.detectChanges();
    panel = fixture.nativeElement.querySelector('dialog');
    // jsdom draws no dialogs
    panel.showModal = () => { panel.open = true; };
    panel.close = () => { panel.open = false; panel.dispatchEvent(new Event('close')); };
  });

  it('asks a question, checks it, and offers the next one on the same button', async () => {
    await load();
    expect(text('.word__japanese')).toContain('食');
    expect(text('.actions__go')).toBe('review.check');
    expect(panel.open).toBeFalsy();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('.field__input');
    input.value = fixture.componentInstance.questions[0].answers[0].reading;
    input.dispatchEvent(new Event('input'));
    fixture.nativeElement.querySelector('form').dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    expect(text('.feedback')).toBe('review.correct');
    expect(text('.actions__go')).toBe('review.next');
    expect(text('.actions__skip')).toBeUndefined();
  });

  it('keeps asking the open question the way it was made when Reverse is switched', async () => {
    await load();
    expect(text('.prompt p')).toContain('review.prompt');

    settings.reverse = true;
    fixture.detectChanges();

    expect(text('.prompt p')).not.toContain('review.prompt-reverse');
  });

  it('opens the settings when there is nothing to ask, and starts once there is', async () => {
    settings.normal = false;
    settings.store();
    await load();
    expect(panel.open).toBe(true);
    expect(text('.word__japanese')).toBe('');

    settings.normal = true;
    settings.store();
    panel.close();
    await load();
    expect(text('.word__japanese')).toContain('食');
  });

  it('closes the settings on a tap beside them where the browser does not', () => {
    panel.getBoundingClientRect = () => new DOMRect(0, 100, 300, 500);
    fixture.componentInstance.openSettings();

    panel.dispatchEvent(new MouseEvent('click', { clientX: 50, clientY: 200 }));
    expect(panel.open).toBe(true);
    panel.dispatchEvent(new MouseEvent('click', { clientX: 50, clientY: 20 }));
    expect(panel.open).toBe(false);
  });
});
