import { Component, inject } from '@angular/core';
import { LowerCasePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonRouterLink,
  IonTitle,
  IonToolbar,
  NavController,
} from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { chevronForward } from 'ionicons/icons';

import { QuestionDataService } from '../review/question-data.service';
import { Question } from '../models/question';
import { AnswersComponent } from '../components/answers/answers.component';
import { FuriganaComponent } from '../components/furigana/furigana.component';
import { MenuButtonComponent } from '../components/nav-drawer/menu-button.component';

@Component({
  selector: 'app-summary',
  templateUrl: './summary-page.component.html',
  styleUrls: ['./summary-page.component.scss'],
  imports: [
    RouterLink,
    IonRouterLink,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonTitle,
    IonToolbar,
    LowerCasePipe,
    TranslatePipe,
    AnswersComponent,
    FuriganaComponent,
    MenuButtonComponent,
  ],
})
export class SummaryPageComponent {
  navCtrl = inject(NavController);
  private questionService = inject(QuestionDataService);

  // With their index in the session, to find the way back to each
  items: { question: Question; index: number }[];

  readonly ringCircumference = 2 * Math.PI * 52;

  constructor() {
    addIcons({ chevronForward });

    const all = this.questionService.questions();
    // Drop the final question if it was never checked, half typed or not: it
    // is the one on screen when the user tapped Stop. Earlier ones were
    // skipped on purpose and stay in the list.
    const lastUnanswered = all.length > 0 && all[all.length - 1].correct === undefined;
    const shown = lastUnanswered ? all.slice(0, -1) : all;
    this.items = shown.map((question, index) => ({ question, index }));
    this.questionService.resetAnsweredStatus();
  }

  get correctCount(): number {
    return this.items.filter(item => item.question.correct === true).length;
  }

  get skippedCount(): number {
    return this.items.filter(item => item.question.correct === undefined).length;
  }

  get answeredCount(): number {
    return this.items.length - this.skippedCount;
  }

  // How much of the score ring stays uncovered
  get ringOffset(): number {
    const share = this.answeredCount ? this.correctCount / this.answeredCount : 0;
    return this.ringCircumference * (1 - share);
  }

  /**
   * Return to a review question
   */
  goToQuestion(index: number) {
    this.questionService.index.set(index);
    this.navCtrl.navigateBack('/review');
  }
}
