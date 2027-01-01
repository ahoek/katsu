import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular/standalone';
import { provideTranslateService } from '@ngx-translate/core';

import { Verb } from '../models/conjugation/verb';
import { JishoDefinition } from '../models/jisho-interfaces';
import { Question } from '../models/question';
import { QuestionDataService } from '../review/question-data.service';
import { SummaryPageComponent } from './summary-page.component';

const TABERU = {
  japanese: [{ word: '食べる', reading: 'たべる' }],
  senses: [{ english_definitions: ['to eat'], parts_of_speech: ['Ichidan verb'] }],
  level: 5,
} as JishoDefinition;

describe('SummaryPageComponent', () => {
  const ask = (given?: string): Question => {
    const question = Question.createFromVerbWithType(new Verb(TABERU), 'te-form');
    if (given !== undefined) {
      question.givenAnswer = given;
      question.checkAnswer();
    }
    return question;
  };

  const render = (questions: Question[]) => {
    TestBed.inject(QuestionDataService).questions.set(questions);
    const fixture = TestBed.createComponent(SummaryPageComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    return {
      root,
      score: root.querySelector('.score__count')?.textContent,
      items: [...root.querySelectorAll('.item')].map(el => el.textContent!.replace(/\s+/g, ' ')),
    };
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideRouter([]),
        provideIonicAngular(),
        provideTranslateService(),
      ],
    });
  });

  it('shows what was asked with each answer', () => {
    const { score, items } = render([ask('たべて'), ask('たべって'), ask()]);

    expect(score).toBe('1/2');
    expect(items.length).toBe(2);
    expect(items[0]).toContain('setting.form.te-form');
    expect(items[0]).not.toContain('summary.right-answer');
    expect(items[1]).toContain('たべって');
    expect(items[1]).toContain('summary.right-answer');
  });

  it('leaves out a last answer that was typed but never checked', () => {
    const typing = ask();
    typing.givenAnswer = 'たべ';

    const { score, items } = render([ask('たべて'), typing]);

    expect(score).toBe('1/1');
    expect(items.length).toBe(1);
  });

  it('keeps a skipped question out of the score, but not an empty answer', () => {
    const { root, score, items } = render([ask(), ask(''), ask('たべて')]);

    expect(score).toBe('1/2');
    expect(root.querySelector('.score__note')?.textContent).toContain('1');
    expect(items[0]).toContain('summary.skipped');
    expect(items[1]).toContain('summary.no-answer');
  });

  it('says so when nothing was answered', () => {
    const { root, score } = render([new Question()]);

    expect(score).toBeUndefined();
    expect(root.querySelector('.empty')?.textContent).toBe('summary.empty');
  });
});
