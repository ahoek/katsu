import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { SettingsService } from './settings.service';

describe('SettingsService', () => {
  const create = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    return TestBed.inject(SettingsService);
  };

  let settings: SettingsService;

  beforeEach(() => {
    localStorage.clear();
    settings = create();
  });

  it('has something to ask by default', () => {
    expect(settings.hasQuestions).toBe(true);
  });

  it('has nothing to ask without a form', () => {
    settings.normal = false;
    expect(settings.hasQuestions).toBe(false);
  });

  it('has nothing to ask when a group the form needs is empty', () => {
    settings.past = false;
    settings.nonPast = false;
    expect(settings.hasQuestions).toBe(false);
  });

  it('leaves verb forms out while verbs are off, and brings them back after', () => {
    settings.iAdjective = true;
    settings.potential = true;
    settings.verb = false;

    expect(settings.isActive('potential')).toBe(false);
    expect(settings.getQuestionTypeOptions().filter(type => !type.includes('adjective'))).toEqual([]);

    settings.verb = true;
    expect(settings.isActive('potential')).toBe(true);
  });

  it('restores a selection as it was left', async () => {
    await settings.userSettings();
    settings.iAdjective = true;
    settings.potential = true;
    settings.verb = false;
    settings.store();
    await new Promise(resolve => setTimeout(resolve, 20));

    const restored = await create().userSettings();
    expect(restored.verb).toBe(false);
    expect(restored.iAdjective).toBe(true);
    expect(restored.potential).toBe(true);
  });
});
