import { ChangeDetectionStrategy, Component, OnDestroy, computed, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { IonButton, IonIcon } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import { addIcons } from 'ionicons';
import { backspaceOutline, bulbOutline, checkmarkCircle, pencilOutline, playOutline, trashOutline } from 'ionicons/icons';

import { Attempt } from '../srs/srs';
import { Point, polylineLength } from '../stroke/geometry';
import { Misfit, StrokeMatcher, StrokeResult } from '../stroke/stroke-matcher';
import { flattenPath } from '../stroke/svg-path';
import { StrokeDemoComponent } from './stroke-demo.component';
import { StrokePadComponent } from './stroke-pad.component';

/** Misses on one stroke before the start point is given away. */
const HINT_START_AFTER = 2;

/** Misses on one stroke before the whole stroke is drawn for the learner. */
const HINT_STROKE_AFTER = 3;

/** How long the pad shows that a stroke was rejected. */
const WRONG_FEEDBACK_MS = 350;

/**
 * A touch this much shorter than the stroke that is due did not mean to be
 * that stroke: a palm against the screen, or a finger set down and lifted.
 * The shortest stroke the deck asks for is about eight units, so a fifth of
 * whatever is expected leaves every real attempt - a dot included - room to
 * be judged and turned down on its merits.
 */
const STRAY_SHARE = 0.2;

/**
 * Was this touch too small to have been meant as the stroke that is due? A
 * stray touch is not a mistake: it costs the review nothing and leaves no ink.
 */
export function isStrayTouch(points: readonly Point[], dueStroke: string): boolean {
  if (!dueStroke) {
    return false;
  }
  return polylineLength(points) < polylineLength(flattenPath(dueStroke)) * STRAY_SHARE;
}

/**
 * Strokes in a row before the count is worth naming. Below this it is not a run
 * yet, and a character of four strokes should not be congratulated on two.
 */
const RUN_WORTH_SAYING = 3;

/** Why a stroke was turned down, in the terms the reveal talks in. */
interface Fault {
  /** Names the translation key under `kanji.misfit`. */
  kind: Misfit | 'reversed' | 'out-of-order';
  /** The stroke it was read as, where the fault names one. */
  read?: number;
}

/**
 * What is worth telling the learner about a stroke that was turned down.
 *
 * Every way of being turned down gets a line, including the two that mean "right
 * stroke, wrong moment". Leaving those out is what made a 七 written in the other
 * order say only "2 streken gingen anders" and, for one of them, that it read as
 * some other stroke - true, useless, and not the thing that happened.
 */
function faultOf(result: StrokeResult): Fault | undefined {
  switch (result.result) {
    case 'correct':
      return undefined;
    case 'reversed':
      return { kind: 'reversed' };
    case 'out-of-order':
      return { kind: 'out-of-order', read: result.strokeIndex + 1 };
    case 'no-match':
      return {
        kind: result.reason,
        read: result.strokeIndex === undefined ? undefined : result.strokeIndex + 1,
      };
  }
}

type Feedback =
  | { kind: 'none' }
  | { kind: 'correct' }
  | { kind: 'wrong' }
  | { kind: 'reversed' }
  | { kind: 'out-of-order'; drawn: number }
  | { kind: 'complete' };

/**
 * Writing one kanji, stroke by stroke: the pad, the hints, and the running
 * commentary on what went wrong. Counts what the schedule needs to grade the
 * attempt and reports it when the last stroke lands.
 *
 * Hints run from weakest to strongest - the start of the next stroke, the stroke
 * itself, then watching the whole character written out - and the first two
 * appear on their own once a stroke has failed a few times, so being stuck is
 * never a dead end. The character is never simply printed next to the pad: that
 * would turn writing into copying.
 *
 * In deferred mode every stroke lands as drawn, right or wrong, and the
 * verdict waits until the character is finished: the learner's own sense of
 * what went wrong has to do the work the commentary normally does. Auto-hints
 * stay away for the same reason; the hint buttons remain for being truly stuck.
 */
/**
 * How many wrong strokes in a row make a writing that came apart rather than a
 * writing with mistakes in it. Two is a pair worth naming one by one; three in
 * a row is a derailment, and naming each of them says less than naming the
 * stroke it started at.
 */
const DERAILED_RUN = 3;


@Component({
  selector: 'app-kanji-writing-exercise',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonButton, IonIcon, TranslatePipe, StrokeDemoComponent, StrokePadComponent],
  template: `
    @if (watching()) {
      <app-kanji-stroke-demo
        [strokes]="strokes()"
        [types]="types()"
        [numbers]="numbers()"
        [label]="'kanji.pad-label' | translate: { meaning: meaning() }"
      >
        <ion-button expand="block" fill="outline" class="flow-cta" (click)="watching.set(false)">
          <ion-icon slot="start" name="pencil-outline"></ion-icon>
          {{ 'kanji.demo.write' | translate }}
        </ion-button>
      </app-kanji-stroke-demo>
    } @else {
    <!-- The pad is the width of the screen for as long as there is writing to
         do. Once it has been judged it halves and the model comes alongside:
         the whole point of the reveal is the comparison, and stacked full-width
         they can never be seen at once. -->
    <div class="written" [class.written--paired]="paired()">
      <div class="written__col">
        @if (paired()) {
          <p class="written__t">{{ 'kanji.reveal.yours' | translate }}</p>
        }
        <app-kanji-stroke-pad
          [strokes]="strokes()"
          [types]="types()"
          [written]="written()"
          [drawn]="inkPoints()"
          [offStrokes]="offStrokes()"
          [faults]="faultNumbers()"
          [showOutline]="exampleVisible()"
          [showStroke]="nextStrokeVisible()"
          [showStart]="startVisible()"
          [feedback]="padFeedback()"
          [label]="'kanji.pad-label' | translate: { meaning: meaning() }"
          (strokeDrawn)="judge($event)"
        ></app-kanji-stroke-pad>
      </div>

      <!-- Shown even for a clean writing: the matcher can be wrong too, and the
           learner's own eye should get to overrule a pass as well as a fail.
           Numbers and arrows carry the order and direction, which ink cannot. -->
      @if (paired()) {
        <div class="written__col">
          <p class="written__t">{{ 'kanji.reveal.model' | translate }}</p>
          <app-kanji-stroke-pad
            [strokes]="strokes()"
            [types]="types()"
            [written]="strokeCount()"
            [numbers]="numbers()"
            [showNumbers]="true"
            [showDirection]="true"
            [interactive]="false"
            [label]="'kanji.pad-label' | translate: { meaning: meaning() }"
          ></app-kanji-stroke-pad>
        </div>
      }
    </div>

    <!-- The pad's own tools, on the instrument. They leave with the writing:
         once the character is finished there is nothing they could still do.
         The erasers only exist where the ink lies as it fell - a guided
         stroke lands as the model stroke or not at all, so there is never
         anything worth erasing. -->
    @if (!complete() && (hints() || deferred())) {
      <div class="pad-tools" [class.pad-tools--rows]="hints() && deferred()">
        @if (hints()) {
          <button type="button" (click)="watchExample()">
            <ion-icon name="play-outline" aria-hidden="true"></ion-icon>
            {{ 'kanji.hint.example' | translate }}
          </button>

          <button type="button" (click)="showStrokeHint()">
            <ion-icon name="bulb-outline" aria-hidden="true"></ion-icon>
            {{ 'kanji.hint.stroke' | translate }}
          </button>
        }

        @if (deferred()) {
          <button type="button" (click)="undo()" [disabled]="written() === 0">
            <ion-icon name="backspace-outline" aria-hidden="true"></ion-icon>
            {{ 'kanji.undo' | translate }}
          </button>

          <button type="button" (click)="restart()" [disabled]="written() === 0">
            <ion-icon name="trash-outline" aria-hidden="true"></ion-icon>
            {{ 'kanji.restart' | translate }}
          </button>
        }
      </div>
    }

    <p
      class="status"
      role="status"
      [class.status--wrong]="mistake()"
      [class.status--done]="feedback().kind === 'complete' && offCount() === 0"
      [class.status--off]="feedback().kind === 'complete' && offCount() > 0"
    >
      @switch (feedback().kind) {
        @case ('complete') {
          <!-- Finished with strokes off is not a success to dress in green. -->
          @if (offCount() === 0) {
            <ion-icon name="checkmark-circle" aria-hidden="true"></ion-icon>
          }
          @if (flawless()) {
            {{ 'kanji.feedback.flawless' | translate }}
          } @else if (derailedFrom(); as from) {
            <!-- One place instead of a list: see derailedFrom. -->
            {{ 'kanji.feedback.off-from' | translate: { stroke: from } }}
          } @else if (offCount() === 1) {
            {{ 'kanji.feedback.off-one' | translate: { total: strokeCount() } }}
          } @else if (offCount() > 1) {
            {{ 'kanji.feedback.off' | translate: { count: offCount(), total: strokeCount() } }}
          } @else {
            {{ 'kanji.feedback.complete' | translate }}
          }
        }
        @case ('correct') {
          @if (run() >= RUN_WORTH_SAYING) {
            {{ 'kanji.feedback.run' | translate: { count: run() } }}
          } @else {
            {{ 'kanji.feedback.correct' | translate }}
          }
        }
        @case ('reversed') {
          {{ 'kanji.feedback.reversed' | translate }}
        }
        @case ('out-of-order') {
          {{ 'kanji.feedback.out-of-order' | translate: { drawn: drawnStroke(), expected: written() + 1 } }}
        }
        @case ('wrong') {
          {{ 'kanji.feedback.wrong' | translate }}
        }
        @default {
          @if (showTotal()) {
            {{ 'kanji.stroke-progress' | translate: { current: written() + 1, total: strokeCount() } }}
          } @else {
            {{ 'kanji.stroke-current' | translate: { current: written() + 1 } }}
          }
        }
      }
    </p>

    <!-- Why a stroke was turned down, one line each. It changes no verdict; it
         is the difference between a red stroke and knowing that the hook was
         missing. Only after the writing is finished, so it stays a test. -->
    @if (deferred() && complete() && !derailedFrom() && offReasons().length) {
      <ul class="misfits">
        @for (off of offReasons(); track off.stroke) {
          <li>
            <span class="misfits__n">{{ off.stroke }}</span>
            <span class="misfits__why">{{ off.key | translate: { read: off.read } }}</span>
          </li>
        }
      </ul>
    }

    }
  `,
  styles: `
    :host {
      display: block;
      // Writing means long presses and drags; none of them should start a text
      // selection with its select/copy balloon.
      -webkit-user-select: none;
      user-select: none;
    }

    // A list, not ten centred sentences. The number is a numeral of its own
    // rather than the first two words of every line, and it is the same numeral
    // that stands on the stroke up on the pad.
    .misfits {
      margin: 2px 0 0;
      padding: 0;
      list-style: none;

      li {
        display: flex;
        gap: 8px;
        align-items: baseline;
        padding: 1px 0;
      }
    }

    .misfits__n {
      flex: 0 0 1.3em;
      text-align: right;
      color: var(--app-color-ink-off);
      font-size: .82rem;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }

    .misfits__why {
      font-size: .82rem;
      line-height: 1.45;
      color: var(--ion-color-medium);
    }

    app-kanji-stroke-pad {
      display: block;
      border-radius: 10px;
      box-shadow: 0 1px 3px rgb(0 0 0 / .18);
    }

    .status {
      min-height: 2.4em;
      margin: 10px 0 0;
      text-align: center;
      font-size: .9rem;
      color: var(--ion-color-medium);

      // When it counts the strokes that went differently it is the heading of
      // the list under it, so it stands where those rows start rather than in
      // the middle of a line of its own.
      &.status--off {
        min-height: 0;
        margin-bottom: 4px;
        text-align: left;
        font-size: .82rem;
        color: var(--ion-color-danger);
      }

      ion-icon {
        vertical-align: -2px;
        color: var(--ion-color-success);
      }

      &--wrong {
        color: var(--ion-color-danger);
      }

      &--done {
        color: var(--ion-color-success);
        font-weight: 600;
      }
    }

    // Side by side once the writing has been judged, each half the width it
    // was. Bigger numbers on the model with it: they are laid out for a pad the
    // width of the screen.
    .written--paired {
      display: flex;
      gap: 10px;
      --kanji-number-size: 7px;

      .written__col {
        flex: 1 1 0;
        min-width: 0;
      }
    }

    .written__t {
      margin: 0 0 5px;
      text-align: center;
      font-size: .72rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: .04em;
      color: var(--ion-color-medium);
    }

  `,
})
export class WritingExerciseComponent implements OnDestroy {
  /** The strokes to write, in order. Changing them starts a new exercise. */
  readonly strokes = input.required<readonly string[]>();

  /** KanjiVG's type of each stroke, for the brush that writes the model. */
  readonly types = input<readonly string[]>([]);

  /** Used in the pad's label, so the exercise is described to screen readers. */
  readonly meaning = input('');

  /** Start with the whole character on screen, for a first guided go. */
  readonly example = input(false);

  /** Judge the character as a whole at the end, not stroke by stroke. */
  readonly deferred = input(false);

  /**
   * Offer the hint buttons. Off for a review, which is a test: whoever is
   * stuck writes what they can and meets the correct version at the end -
   * an error met by its correction teaches at least as well as an answer
   * looked up beforehand. The automatic scaffold after repeated misses
   * stays either way, so being stuck is still never a dead end.
   */
  readonly hints = input(true);

  /** Where to put each stroke's number, for the demonstration. */
  readonly numbers = input<readonly Point[]>([]);

  /** Reported once the last stroke is written. */
  readonly finished = output<Attempt>();

  /**
   * Watching the character written out, rather than writing it. Reset for the
   * next kanji like every other hint: watching is something you asked for about
   * the character in front of you.
   */
  readonly watching = linkedSignal({ source: this.strokes, computation: () => false });

  private readonly pad = viewChild(StrokePadComponent);

  // Per-exercise state, reset by linkedSignal as soon as another kanji arrives.
  readonly written = linkedSignal({ source: this.strokes, computation: () => 0 });
  private readonly misses = linkedSignal({ source: this.strokes, computation: () => 0 });

  /**
   * Strokes the pad turned down, which is a guided writing's whole tally: a
   * rejected stroke never lands, so nothing on the paper remembers it.
   */
  private readonly rejections = linkedSignal({ source: this.strokes, computation: () => 0 });
  private readonly hintsUsed = linkedSignal({ source: this.strokes, computation: () => this.example() });

  /**
   * The ink as it was drawn with its verdict, kept when judging is deferred, and
   * for a stroke that was turned down what turned it down. The reason decides
   * nothing; it is here so the reveal can say more than "this one was wrong".
   */
  protected readonly drawnInk = linkedSignal<
    readonly string[],
    { points: readonly Point[]; correct: boolean; fault?: Fault }[]
  >({
    source: this.strokes,
    computation: () => [],
  });

  /** Strokes accepted in a row, for the run the status line counts out. */
  protected readonly run = linkedSignal({ source: this.strokes, computation: () => 0 });

  readonly exampleVisible = linkedSignal({ source: this.strokes, computation: () => this.example() });
  private readonly strokeHintVisible = linkedSignal({ source: this.strokes, computation: () => false });
  readonly feedback = linkedSignal<readonly string[], Feedback>({
    source: this.strokes,
    computation: () => ({ kind: 'none' }),
  });

  readonly rejected = signal(false);

  private wrongTimer?: ReturnType<typeof setTimeout>;

  readonly strokeCount = computed(() => this.strokes().length);

  readonly complete = computed(() => this.strokeCount() > 0 && this.written() >= this.strokeCount());

  /**
   * How many strokes there are in total is only shown where the character is on
   * screen anyway. Writing from memory, "stroke 3 of 4" says how many are left
   * to go, which is part of what was being asked.
   */
  protected readonly showTotal = computed(() => this.example());

  readonly startVisible = computed(() =>
    !this.complete() && (this.strokeHintVisible() || this.misses() >= HINT_START_AFTER));

  readonly nextStrokeVisible = computed(() =>
    !this.complete() && (this.strokeHintVisible() || this.misses() >= HINT_STROKE_AFTER));

  readonly mistake = computed(() =>
    ['wrong', 'reversed', 'out-of-order'].includes(this.feedback().kind));

  /** Written straight through, no stroke turned down and nothing shown. */
  /**
   * What the review is graded on. Where the writing is judged at the end, the
   * ink on the paper *is* the record - so the count is read off it rather than
   * kept beside it. A second counter drifted from the ink the moment a stroke
   * was rubbed out: the mistake stayed counted, the reveal listed one fewer
   * reason than it announced, and a learner who spotted their own bad stroke
   * and wrote it again was marked down for the one they had erased. The gum
   * exists in this mode precisely so the writing can be put right before it is
   * judged.
   *
   * A guided writing has no such record, because a wrong stroke never lands.
   * There the rejections are the count, and rubbing out a stroke that *was*
   * accepted cannot unmake the misses that came before it.
   */
  private readonly mistakes = computed(() =>
    this.deferred()
      ? this.drawnInk().filter(stroke => !stroke.correct).length
      : this.rejections());

  /**
   * Whether the writing has been rubbed out at any point. Not a mistake and not
   * counted as one - the paper is what gets judged - but it is what keeps
   * "every stroke first time" honest, since a stroke written twice was not.
   */
  private readonly erased = linkedSignal({ source: this.strokes, computation: () => false });

  protected readonly flawless = computed(() =>
    this.mistakes() === 0 && !this.hintsUsed() && !this.erased());

  /** Strokes that went differently, for the reveal after a deferred writing. */
  protected readonly offCount = computed(() => (this.deferred() ? this.mistakes() : 0));

  /**
   * Where a writing came apart: the stroke a run of wrong ones starts at. A
   * stroke drawn in the wrong place is one mistake, and worth its own reason;
   * a stroke missed or drawn twice shifts every stroke after it, and each of
   * those is then judged against a model stroke it was never meant to be.
   * Three in a row is that, and one place to look beats a column of reasons -
   * whether the writing found its way back before the end or not.
   */
  protected readonly derailedFrom = computed(() => {
    if (!this.complete() || !this.deferred()) {
      return undefined;
    }
    let run = 0;
    for (const [index, stroke] of this.drawnInk().entries()) {
      run = stroke.correct ? 0 : run + 1;
      if (run === DERAILED_RUN) {
        return index + 2 - DERAILED_RUN;
      }
    }
    return undefined;
  });

  /** The ink as it fell: for the pad, and for judging where it is being written. */
  protected readonly inkPoints = computed(() => this.drawnInk().map(stroke => stroke.points));

  /**
   * Which drawn strokes to point out at the reveal, and only at the reveal:
   * pointed out earlier, they would be the running commentary this mode is
   * doing without.
   */
  /** Judged and done with, so the model can stand beside it. */
  protected readonly paired = computed(() => this.deferred() && this.complete());

  /**
   * Where to write the number of a stroke that went differently: at the start
   * of the learner's own stroke. Not at the model's, since a stroke that landed
   * somewhere else entirely would be numbered beside ink that is not it.
   */
  protected readonly faultNumbers = computed(() =>
    this.complete()
      ? this.drawnInk().flatMap((stroke, index) => {
          const start = stroke.points[0];
          return stroke.correct || !start
            ? []
            : [{ stroke: index + 1, x: start.x - 1, y: start.y - 3 }];
        })
      : []);

  protected readonly offStrokes = computed(() =>
    this.complete()
      ? this.drawnInk().flatMap((stroke, index) => (stroke.correct ? [] : [index]))
      : []);

  /**
   * The strokes that were turned down, each with the reason, for the reveal. One
   * line per stroke: two strokes can go wrong in two different ways, and "one of
   * them missed its hook" would leave the learner guessing which.
   */
  protected readonly offReasons = computed(() =>
    this.complete()
      ? this.drawnInk().flatMap((stroke, index) =>
          stroke.correct || !stroke.fault
            ? []
            : [{
                stroke: index + 1,
                key: `kanji.misfit.${stroke.fault.kind}`,
                read: stroke.fault.read ?? 0,
              }])
      : []);

  protected readonly RUN_WORTH_SAYING = RUN_WORTH_SAYING;

  /**
   * What the pad should say about the last stroke. A rejection outranks
   * anything else: it is the thing to fix, and it clears itself.
   */
  protected readonly padFeedback = computed<'none' | 'wrong' | 'correct' | 'complete'>(() => {
    if (this.rejected()) {
      return 'wrong';
    }
    const kind = this.feedback().kind;
    // A deferred writing with strokes off does not get the green flourish:
    // finished, but not something to celebrate.
    if (kind === 'complete' && this.offCount() > 0) {
      return 'none';
    }
    return kind === 'complete' || kind === 'correct' ? kind : 'none';
  });

  readonly drawnStroke = computed(() => {
    const feedback = this.feedback();
    return feedback.kind === 'out-of-order' ? feedback.drawn : 0;
  });

  private readonly matcher = computed(() => new StrokeMatcher(this.strokes()));

  constructor() {
    // The exercise brings its own icons, so any page can drop it in.
    addIcons({ backspaceOutline, bulbOutline, checkmarkCircle, pencilOutline, playOutline, trashOutline });
  }

  ngOnDestroy(): void {
    clearTimeout(this.wrongTimer);
  }

  /** Judge a stroke the learner just drew. */
  judge(points: Point[]): void {
    if (this.complete()) {
      return;
    }
    if (isStrayTouch(points, this.strokes()[this.written()] ?? '')) {
      return;
    }
    // Where the character is being written is only ours to know where the ink on
    // the pad is the learner's own. A guided writing lands each stroke as the
    // model's, so the model is what the next stroke is placed against.
    const result = this.matcher().match(points, this.written(), this.inkPoints());

    if (this.deferred()) {
      this.judgeQuietly(points, result);
      return;
    }

    switch (result.result) {
      case 'correct': {
        const written = this.written() + 1;
        this.written.set(written);
        this.misses.set(0);
        this.run.update(run => run + 1);
        this.strokeHintVisible.set(false);
        if (written >= this.strokeCount()) {
          this.feedback.set({ kind: 'complete' });
          this.finished.emit({ mistakes: this.mistakes(), hintsUsed: this.hintsUsed() });
        } else {
          this.feedback.set({ kind: 'correct' });
        }
        break;
      }
      case 'reversed':
        this.reject({ kind: 'reversed' });
        break;
      case 'out-of-order':
        this.reject({ kind: 'out-of-order', drawn: result.strokeIndex + 1 });
        break;
      case 'no-match':
        this.reject({ kind: 'wrong' });
        break;
    }
  }

  /**
   * A stroke lands as drawn and the verdict is kept to ourselves. Once the last
   * one is down, the example appears under the ink: the learner reads off what
   * went differently instead of being told along the way.
   */
  private judgeQuietly(points: Point[], result: StrokeResult): void {
    const correct = result.result === 'correct';
    this.drawnInk.update(ink =>
      [...ink, { points, correct, fault: faultOf(result) }]);
    const written = this.written() + 1;
    this.written.set(written);
    if (written >= this.strokeCount()) {
      this.feedback.set({ kind: 'complete' });
      this.finished.emit({ mistakes: this.mistakes(), hintsUsed: this.hintsUsed() });
    }
  }

  /**
   * Watch the character written out. This is the strongest hint there is, so it
   * counts against the review the same as being shown a stroke.
   */
  watchExample(): void {
    this.hintsUsed.set(true);
    this.watching.set(true);
  }

  /** Show the next stroke, or replay it when it is already showing. */
  showStrokeHint(): void {
    this.hintsUsed.set(true);
    if (this.strokeHintVisible()) {
      this.pad()?.replayStroke();
    } else {
      this.strokeHintVisible.set(true);
    }
  }

  /**
   * Undo and restart take strokes off the paper. Where the writing is judged at
   * the end that undoes their verdict with them, because the paper is the
   * record; where it is judged as it goes, a rejected stroke was never on the
   * paper to begin with and the misses behind it stand.
   */
  undo(): void {
    if (this.written() === 0) {
      return;
    }
    this.erased.set(true);
    this.written.update(written => written - 1);
    this.drawnInk.update(ink => ink.slice(0, -1));
    this.clearStrokeState();
  }

  restart(): void {
    if (this.written() > 0) {
      this.erased.set(true);
    }
    this.written.set(0);
    this.drawnInk.set([]);
    this.clearStrokeState();
  }

  private reject(feedback: Feedback): void {
    this.misses.update(misses => misses + 1);
    this.rejections.update(rejections => rejections + 1);
    this.run.set(0);
    this.feedback.set(feedback);
    this.rejected.set(true);
    clearTimeout(this.wrongTimer);
    this.wrongTimer = setTimeout(() => this.rejected.set(false), WRONG_FEEDBACK_MS);
  }

  private clearStrokeState(): void {
    this.misses.set(0);
    this.run.set(0);
    this.strokeHintVisible.set(false);
    this.feedback.set({ kind: 'none' });
  }
}
