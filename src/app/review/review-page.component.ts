import { Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonToolbar,
  NavController,
} from '@ionic/angular/standalone';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import * as wanakana from 'wanakana';

import { Question } from '../models/question';
import { Verb } from '../models/conjugation/verb';
import { JishoDefinition } from '../models/jisho-interfaces';
import { SettingsService } from '../shared/settings.service';
import { SpeechService } from '../shared/speech.service';
import { QuestionDataService } from './question-data.service';
import { AnalyticsService } from '../shared/analytics.service';
import { AnswersComponent } from '../components/answers/answers.component';
import { FuriganaComponent } from '../components/furigana/furigana.component';
import { ReviewSettingsComponent } from '../components/review-settings/review-settings.component';

// Well-known words used to demonstrate the asked form
const EXAMPLE_WORDS: Record<string, JishoDefinition> = {
  verb: {
    japanese: [{ word: '食べる', reading: 'たべる' }],
    senses: [{ english_definitions: ['to eat'], parts_of_speech: ['Ichidan verb'] }],
    level: 5,
  } as JishoDefinition,
  iAdjective: {
    japanese: [{ word: '高い', reading: 'たかい' }],
    senses: [{ english_definitions: ['expensive'], parts_of_speech: ['I-adjective'] }],
    level: 5,
  } as JishoDefinition,
  naAdjective: {
    japanese: [{ word: '静か', reading: 'しずか' }],
    senses: [{ english_definitions: ['quiet'], parts_of_speech: ['Na-adjective'] }],
    level: 5,
  } as JishoDefinition,
};

import { MenuButtonComponent } from '../components/nav-drawer/menu-button.component';

@Component({
  selector: 'app-review',
  templateUrl: './review-page.component.html',
  styleUrls: ['./review-page.component.scss'],
  imports: [
    FormsModule,
    RouterLink,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonToolbar,
    TranslatePipe,
    AnswersComponent,
    FuriganaComponent,
    ReviewSettingsComponent,
    MenuButtonComponent,
  ],
})
export class ReviewPageComponent implements OnInit {
  navCtrl = inject(NavController);
  dataService = inject(QuestionDataService);
  settings = inject(SettingsService);
  private analytics = inject(AnalyticsService);
  private speech = inject(SpeechService);
  private translate = inject(TranslateService);

  @ViewChild('answerInput', { static: true })
  answerInput!: ElementRef<HTMLInputElement>;

  @ViewChild('settingsPanel', { static: true })
  settingsPanel!: ElementRef<HTMLDialogElement>;

  exampleVisible = false;

  get questions(): Question[] {
    return this.dataService.questions();
  }

  get index(): number {
    return this.dataService.index();
  }
  set index(value: number) {
    this.dataService.index.set(value);
  }

  constructor() {
    this.index = 0;
    this.dataService.questions.set([new Question()]);
  }

  // Set up the review page
  async ngOnInit() {
    // Safari has no `closedby`, so there a tap beside the panel needs help
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      this.settingsPanel.nativeElement.addEventListener('click', event => this.closeFromOutside(event));
    }
    await this.start();
  }

  private async start() {
    await this.dataService.load();
    if (this.started) {
      this.goToQuestion(this.index);
    } else {
      this.openSettings();
    }
  }

  // No type means the placeholder question, before there is a real one
  private get started(): boolean {
    return !!this.questions[this.index]?.type;
  }

  openSettings() {
    const panel = this.settingsPanel.nativeElement;
    if (!panel.open) {
      panel.showModal();
    }
  }

  private closeFromOutside(event: MouseEvent) {
    const panel = this.settingsPanel.nativeElement;
    // The backdrop is the dialog itself as far as a click can tell
    if (event.target !== panel) {
      return;
    }
    const { left, right, top, bottom } = panel.getBoundingClientRect();
    const inside = event.clientX >= left && event.clientX <= right
      && event.clientY >= top && event.clientY <= bottom;
    if (!inside) {
      panel.close();
    }
  }

  /**
   * A session that had nothing to ask begins once the settings allow it
   */
  onSettingsClosed() {
    if (!this.started && this.settings.hasQuestions) {
      this.start();
    }
  }

  ionViewDidEnter() {
    // Add IME to answer field
    const element = this.answerInput.nativeElement;
    const options = {
      IMEMode: true,
    };
    try {
      wanakana.bind(element, options);
    } catch (e) {
      console.error(e);
    }
    this.focusAnswerField();
  }

  focusAnswerField() {
    setTimeout(() => {
      this.answerInput.nativeElement.focus();
    }, 250);
  }

  /**
   * Tapping a button next to the answer field would move focus and close the
   * on-screen keyboard, which resizes the viewport and scrolls the question
   * out of view. Suppressing the pointer's focus keeps the field active;
   * the button stays reachable by keyboard.
   */
  keepKeyboardOpen(event: Event) {
    event.preventDefault();
  }

  /**
   * The question sentence, composed from the question type attributes
   * using the same terms as the settings screen. What is asked is kept apart
   * from the words that lead up to it, because it is set heavier.
   */
  get prompt(): { lead: string; asked: string } {
    const question = this.questions[this.index];
    if (!question?.type) {
      return { lead: '', asked: '' };
    }
    if (this.settings.reverse) {
      return { lead: '', asked: this.translate.instant('review.prompt-reverse') as string };
    }
    const asked = question.attributeTranslationKeys()
      .map(key => this.translate.instant(key) as string)
      // The dot holds on to the term before it, so no line starts with one
      .join('\u00a0\u00b7 ');
    return { lead: this.translate.instant('review.prompt') as string, asked };
  }

  toggleExample() {
    this.exampleVisible = !this.exampleVisible;
  }

  /**
   * The asked form applied to a well-known example word
   */
  get example(): { from: { word: string; reading: string }; to: { word: string; reading: string } } | undefined {
    const question = this.questions[this.index];
    if (!question?.type) {
      return undefined;
    }
    let definition = EXAMPLE_WORDS['verb'];
    if (question.isOfType('i-adjective')) {
      definition = EXAMPLE_WORDS['iAdjective'];
    } else if (question.isOfType('na-adjective')) {
      definition = EXAMPLE_WORDS['naAdjective'];
    }

    const exampleQuestion = Question.createFromVerbWithType(new Verb(definition), question.type);
    if (!exampleQuestion.isValid()) {
      return undefined;
    }
    const from = { word: exampleQuestion.word as string, reading: exampleQuestion.reading as string };
    const answer = exampleQuestion.answers[0];
    const to = { word: answer.word ?? answer.reading, reading: answer.reading };
    return this.settings.reverse ? { from: to, to: from } : { from, to };
  }

  nextQuestion() {
    if (this.index < this.questions.length - 1) {
      // Came back from the summary to an earlier question
      this.goToQuestion(this.index + 1);
    } else if (this.dataService.next()) {
      // Endless: generate a fresh question and move to it
      this.goToQuestion(this.index + 1);
    } else {
      // Nothing left to ask with these settings, so that is what to change
      this.openSettings();
    }
  }

  goToQuestion(index: number) {
    this.index = index;
    this.exampleVisible = false;

    this.speech.say(this.currentQuestion().reading);

    this.analytics.trackEvent('Question', 'show', this.questions[this.index].type, 1);
  }

  showSummary() {
    this.navCtrl.navigateForward('/summary');
  }

  /**
   * Check the given answer
   *
   * If correct, give good styling.
   * If incorrect, give 'bad' styling and show the correct answer.
   */
  // Clear the invalid-input warning as soon as the answer is edited
  onAnswerChange() {
    const question = this.questions[this.index];
    if (question?.invalid) {
      question.invalid = false;
    }
  }

  checkAnswer(question: Question) {
    if (!this.started) {
      return;
    }
    question.checkAnswer();

    // The answer could not be read as Japanese: show an error and wait.
    if (question.invalid) {
      return;
    }

    // If an answer is already given, go to the next question directly.
    if (question.answered === true) {
      this.nextQuestion();
      return;
    }

    question.answered = true;

    this.speech.say(question.answers[0].reading);

    this.analytics.trackEvent('Question', 'answer-check', question.correct ? 'correct' : 'incorrect', 1);
  }

  /**
   * Get the 'correct' and 'incorrect' class names
   */
  public classNames(): Record<string, boolean> {
    if (!this.questions[this.index]) {
      return {};
    }
    return {
      correct: this.questions[this.index].correct === true,
      incorrect: this.questions[this.index].correct === false,
      invalid: this.questions[this.index].invalid === true
    };
  }

  /**
   * Get the word to ask the conjugation
   */
  public currentQuestion(): { word: string; reading: string } {
    const question = this.questions[this.index];
    // No type means the placeholder question shown while loading
    if (!question?.type) {
      return { word: '', reading: '' };
    }

    const na = this.getNa(question);
    return {
      word: (question.word ?? question.reading) + na,
      reading: question.reading + na,
    };
  }

  // Get な if this is a na-adjective
  public getNa(question: Question): string {
    if (question.isOfType('na-adjective') && !this.settings.reverse) {
      return 'な';
    }
    return '';
  }

}
