import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { SettingsService } from '../../shared/settings.service';
import { ReviewSettingsComponent } from './review-settings.component';

describe('ReviewSettingsComponent', () => {
  const chip = (root: HTMLElement, label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('.chip')].find(el => el.textContent?.includes(label))!;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
  });

  it('gives only the chips with a note a tooltip', () => {
    const fixture = TestBed.createComponent(ReviewSettingsComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    expect(chip(root, 'setting.form.normal').hasAttribute('title')).toBe(false);
    expect(chip(root, 'setting.form.conditional').title).toBe('setting.form.conditional-note');
  });

  it('shows a verb form as off while verbs are off', () => {
    const settings = TestBed.inject(SettingsService);
    settings.potential = true;
    settings.verb = false;
    const fixture = TestBed.createComponent(ReviewSettingsComponent);
    fixture.detectChanges();

    const potential = chip(fixture.nativeElement, 'setting.form.potential');
    expect(potential.disabled).toBe(true);
    expect(potential.getAttribute('aria-pressed')).toBe('false');
  });
});
