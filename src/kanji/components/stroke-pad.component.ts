import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterRenderEffect,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { Hand, modelOf, modelPoses, wetness } from '../brush/character';
import { posesOf } from '../brush/gesture';
import { DrawnPoint, isFlung, timesOf } from '../brush/handwriting';
import { climbed } from '../brush/layout';
import { STYLES } from '../brush/style';
import { Glow, Ink, InkSurface } from '../brush/surface';
import { KanjiViewService } from '../kanji-view.service';
import { ARROW_POINTS, directionMarker } from '../stroke/direction';
import { Point, polylineLength } from '../stroke/geometry';
import { flattenPath } from '../stroke/svg-path';

/** KanjiVG draws every character in a 109x109 square. */
const VIEW_BOX = 109;

/** Ignore pointer moves smaller than this, in kanji units. */
const MIN_STEP = 0.6;

/** Writing pace, in milliseconds per unit of stroke length. */
const MS_PER_UNIT = 14;

/** Even a flick of a dot takes a moment to put down. */
const MIN_TRACE_MS = 200;

/**
 * A hand does not keep a steady pace over a long sweep either, and a stroke
 * that takes over a second and a half to appear outstays its welcome.
 */
const MAX_TRACE_MS = 1600;

/**
 * How long a stroke should take to draw itself, from how long the stroke is:
 * a dot is a flick, the long sweep of 一 takes its time. Exported because
 * anything stepping through strokes has to wait out the stroke being drawn.
 */
export function strokeTraceMs(path: string, scale = 1): number {
  const length = path ? polylineLength(flattenPath(path)) : 0;
  return Math.round(Math.min(MIN_TRACE_MS + length * MS_PER_UNIT, MAX_TRACE_MS) * scale);
}

/** How full the brush is dipped. */
const INK = 0.85;

const LANDED: Glow = {
  colour: '--app-color-ink-good',
  last: true,
  keyframes: [{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }],
  timing: { duration: 450, easing: 'ease-out' },
};

const FINISHED: Glow = {
  colour: '--app-color-ink-good',
  last: false,
  keyframes: [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }],
  timing: { duration: 700, easing: 'ease-out' },
};

// 活: lively. The ink drifts to the wordmark's own colour and back again.
const ALIVE: Glow = {
  colour: '--ink-yu-yake-deep',
  last: false,
  keyframes: [{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }],
  timing: { duration: 2400, delay: 350, easing: 'ease-in-out' },
};

/** The same character gets the same brush hairs, every time it is written. */
function seedOf(strokes: readonly string[]): number {
  let seed = strokes.length;
  for (const letter of strokes[0] ?? '') {
    seed = (seed * 31 + letter.charCodeAt(0)) % 100_003;
  }
  return seed;
}

const pathOf = (line: readonly Point[]): string =>
  `M${line.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join('L')}`;

/**
 * The square you write in: renders the strokes written so far, the hints the
 * learner asked for, and the ink under their finger. It knows nothing about
 * whether a stroke was right - it reports what was drawn and lets the page
 * judge it.
 */
@Component({
  selector: 'app-kanji-stroke-pad',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="pad"
      [class.pad--wrong]="feedback() === 'wrong'"
      [class.pad--complete]="feedback() === 'complete'"
      [class.pad--interactive]="interactive()"
      [class.pad--taking]="taking()"
      [class.pad--namesake]="finishedNamesake()"
      [style.--kanji-trace-duration]="traceMs() + 'ms'"
    >
      <!-- Under the ink. -->
      <svg class="under" [attr.viewBox]="'0 0 ' + viewBox + ' ' + viewBox" aria-hidden="true">
        <g class="grid">
          <rect x="0.5" y="0.5" [attr.width]="viewBox - 1" [attr.height]="viewBox - 1" rx="3" />
          <line [attr.x1]="viewBox / 2" y1="0" [attr.x2]="viewBox / 2" [attr.y2]="viewBox" />
          <line x1="0" [attr.y1]="viewBox / 2" [attr.x2]="viewBox" [attr.y2]="viewBox / 2" />
        </g>

        @if (showOutline()) {
          @for (path of paths(); track $index) {
            <path class="outline" [attr.d]="path" />
          }
        }
      </svg>

      <!-- The ink, and over it the colour that says a stroke counted, or which
           ones did not: where the stroke is, not in a line underneath. -->
      @if (brush()) {
        <canvas #ink aria-hidden="true"></canvas>
        <canvas #glow class="glow" aria-hidden="true"></canvas>
      }

      <svg
        class="over"
        [attr.viewBox]="'0 0 ' + viewBox + ' ' + viewBox"
        [attr.role]="interactive() ? 'application' : 'img'"
        [attr.aria-label]="label()"
        (pointerdown)="start($event)"
        (pointermove)="extend($event)"
        (pointerup)="finish($event)"
        (pointercancel)="cancel()"
      >
        @if (!brush()) {
          @for (path of lines(); track $index) {
            <path
              class="ink"
              [class.ink--landed]="$last && accepted()"
              [class.ink--off]="offStrokes().includes($index)"
              [attr.d]="path"
            />
          }
        }

        <!-- A hint is a note, so it is a line in the colour of notes. The brush
             writes a demonstration itself. -->
        @if (showStroke() && currentPath() && (interactive() || !brush())) {
          <!-- Re-created on every replay so the drawing animation restarts. -->
          @for (key of [replay()]; track key) {
            <path class="guide-stroke" [attr.d]="currentPath()" pathLength="100" />
          }
        }

        @if (showStart()) {
          @if (startPoint(); as point) {
            <circle class="start" [attr.cx]="point.x" [attr.cy]="point.y" r="4.5" />
          }
        }

        <!-- Both described by the pad's own label, so not read out separately. -->
        @if (showDirection()) {
          <g class="directions" aria-hidden="true">
            @for (marker of directions(); track $index) {
              <polygon
                [attr.points]="arrowPoints"
                [attr.transform]="'translate(' + marker.x + ' ' + marker.y + ') rotate(' + marker.angle + ')'"
              />
            }
          </g>
        }

        @if (showNumbers()) {
          <g class="numbers" aria-hidden="true">
            @for (number of visibleNumbers(); track $index) {
              <text [attr.x]="number.x" [attr.y]="number.y">{{ $index + 1 }}</text>
            }
          </g>
        }

        <!-- The number of a stroke that went differently, on the stroke itself:
             the list underneath says what was wrong with stroke 6, and this is
             where stroke 6 is. -->
        @for (fault of faults(); track fault.stroke) {
          <text class="fault" [attr.x]="fault.x" [attr.y]="fault.y" aria-hidden="true">{{ fault.stroke }}</text>
        }

        @if (livePath(); as path) {
          <path class="live" [attr.d]="path" />
        }
      </svg>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .pad {
      position: relative;
      overflow: hidden;
      width: 100%;
      aspect-ratio: 1;
      // Paper in both themes; see the palette in theme/variables.scss.
      background: var(--app-color-paper);
      border-radius: 10px;
      // No text selection popping its select/copy balloon mid-stroke, and no
      // double-tap zoom, whatever the pad is for.
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
      cursor: crosshair;

      &:not(.pad--interactive) {
        cursor: default;
      }

      // Gestures are the pad's only while there is a stroke left to make. A
      // finished character and a pad that is only being shown have nothing to
      // do with a drag, and taking it anyway leaves a page that will not
      // scroll under the biggest thing on it.
      &.pad--taking {
        touch-action: none;
      }
    }

    .under, .over, canvas {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }

    .glow {
      opacity: 0;
    }

    .fault {
      font-size: var(--kanji-fault-size, 11px);
      font-weight: 700;
      fill: var(--app-color-ink-off);
      paint-order: stroke;
      stroke: var(--app-color-paper);
      stroke-width: 2.5px;
      stroke-linejoin: round;
    }

    .pad--wrong {
      animation: nudge .3s ease-in-out;
    }

    .pad--complete {
      animation: settle .5s ease-out;

      .ink {
        animation: finished .7s ease-out;
      }
    }

    .grid {
      fill: none;
      stroke: var(--app-color-paper-rule);
      stroke-width: 1;
      opacity: .35;

      line {
        stroke-dasharray: 4 4;
      }
    }

    path {
      fill: none;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .outline {
      stroke: var(--app-color-paper-rule);
      stroke-width: 5;
      opacity: .3;
    }

    .ink {
      stroke: var(--app-color-ink);
      stroke-width: 5.5;
    }

    // Gated on the whole character being on the paper rather than on the
    // writing flow's own "complete": a demonstration never sets that, and this
    // is the page where 活 is watched being written.
    .pad--namesake .ink {
      animation: alive 2.4s ease-in-out .35s;
    }

    // Plays once, when the path is created: a stroke lands green and thickens
    // for a moment, then dries into ink like the ones before it.
    .ink--landed {
      animation: land .45s ease-out;
    }

    // A stroke pointed out as gone wrong, semi-transparent so the model's
    // stroke stays readable through it for the comparison.
    .ink--off {
      stroke: var(--app-color-ink-off);
      opacity: .65;
    }

    .live {
      stroke: var(--app-color-ink-wet);
      stroke-width: 5.5;
    }

    .guide-stroke {
      stroke: var(--app-color-paper-hint);
      stroke-width: 5.5;
      // Dash as long as the stroke (pathLength is 100) with a gap twice that.
      // An equal gap would put the start of the next dash exactly on the end
      // point, where a round cap paints it as a stray dot for the first frame.
      stroke-dasharray: 100 200;
      animation: trace var(--kanji-trace-duration, 1100ms) ease-in-out forwards;
    }

    .start {
      fill: var(--app-color-paper-hint);
      animation: pulse 1.4s ease-in-out infinite;
    }

    .directions polygon {
      // Knocked into the stroke it sits in, so it adds nothing to the outline
      // of the character. Ama-iro rather than paper: an arrow is a note about
      // how the stroke goes, and a note is written in blue, not left as a hole.
      fill: var(--app-color-ink-note);
      opacity: .85;
    }

    .numbers text {
      // KanjiVG lays these out for a font-size of 8 in the 109 unit square;
      // smaller keeps the digit clear of a 5.5 unit stroke. The position is the
      // start of the baseline, so a smaller digit stays inside the same gap.
      // A knob, because the pad is not always the width of the screen: at half
      // that, on a reveal beside the writing it judges, 4.5 units is a smudge.
      font-size: var(--kanji-number-size, 4.5px);
      fill: var(--app-color-paper-note);
      // A halo behind the digit, for where a number does touch a stroke.
      paint-order: stroke;
      stroke: var(--app-color-paper);
      stroke-width: 1.2;
      stroke-linejoin: round;
    }

    @keyframes trace {
      from { stroke-dashoffset: 100; }
      to { stroke-dashoffset: 0; }
    }

    @keyframes pulse {
      50% { opacity: .25; }
    }

    @keyframes nudge {
      25% { transform: translateX(-6px); }
      75% { transform: translateX(6px); }
    }

    @keyframes land {
      0% { stroke: var(--app-color-ink-good); stroke-width: 8; }
      45% { stroke: var(--app-color-ink-good); stroke-width: 6.5; }
      100% { stroke: var(--app-color-ink); stroke-width: 5.5; }
    }

    @keyframes finished {
      0%, 60% { stroke: var(--app-color-ink-good); }
      100% { stroke: var(--app-color-ink); }
    }

    // 活: lively. The ink drifts to the wordmark's own colour and back again.
    @keyframes alive {
      35%, 65% { stroke: var(--ink-yu-yake-deep); }
    }

    // The whole square breathes out once. Small on purpose: the character has
    // to stay readable through it, since reading it back is half the reward.
    @keyframes settle {
      40% { transform: scale(1.035); }
    }

    @media (prefers-reduced-motion: reduce) {
      .guide-stroke, .start, .pad--wrong, .pad--complete, .ink--landed {
        animation-duration: .01ms;
        animation-iteration-count: 1;
      }

      // Not a nicety: without it the success colour is the last frame drawn.
      .pad--complete .ink, .ink--landed, .pad--namesake .ink {
        animation: none;
      }
    }
  `,
})
export class StrokePadComponent {
  /** Every stroke of the kanji, as SVG paths in writing order. */
  readonly strokes = input.required<readonly string[]>();

  /** KanjiVG's type of each stroke, which says how the brush ends it. */
  readonly types = input<readonly string[]>([]);

  /** How many strokes are already written. */
  readonly written = input(0);

  /**
   * The learner's strokes as they were drawn. When given, the pad shows this
   * ink instead of the model's strokes, so what is on the pad is what the hand
   * actually did rather than what it was supposed to do.
   */
  readonly drawn = input<readonly (readonly DrawnPoint[])[]>([]);

  /** Indexes of drawn strokes to point out as having gone wrong. */
  readonly offStrokes = input<readonly number[]>([]);

  /** Numbers to write on the strokes that went differently, at their own ink. */
  readonly faults = input<readonly { stroke: number; x: number; y: number }[]>([]);

  /** Show the whole kanji faintly, as an example to trace. */
  readonly showOutline = input(false);

  /** Draw the stroke that comes next, animated in its writing direction. */
  readonly showStroke = input(false);

  /** Mark where the next stroke begins. */
  readonly showStart = input(false);

  /** Mark which way each finished stroke was written. */
  readonly showDirection = input(false);

  /**
   * Number the strokes, so the order can be read off once nothing is moving.
   * Optional, and off by default: on a dense kanji the numbers crowd the
   * character, and the arrows already carry the direction.
   */
  readonly showNumbers = input(false);

  readonly numbers = input<readonly Point[]>([]);

  /**
   * What the page made of the last stroke. `correct` and `complete` are told
   * apart because finishing a character deserves more than the stroke that
   * happened to be last.
   */
  readonly feedback = input<'none' | 'wrong' | 'correct' | 'complete'>('none');

  /** Off while a stroke order is being demonstrated. */
  readonly interactive = input(true);

  /**
   * The app is named after 活用, and 活 means lively. On its own page the ink
   * warms once to the colour the wordmark is written in, after the character
   * finishes - a hello from the app to the one character that is half its name,
   * quiet enough that only somebody who writes it will ever meet it.
   */
  readonly namesake = input(false);

  /**
   * Whether a stroke could still land here, which is not the same as being
   * interactive: the pad a character was just written on stays interactive so
   * the ink and its verdict keep their place, and it has nothing left to take.
   */
  protected readonly taking = computed(() =>
    this.interactive() && this.written() < this.strokes().length);

  /**
   * Scales the writing pace. A demonstration runs faster than a hint, so it can
   * step through fourteen strokes without testing anyone's patience.
   */
  readonly traceScale = input(1);

  readonly label = input('');

  /** A finished stroke, in the 109x109 kanji coordinate space. */
  readonly strokeDrawn = output<DrawnPoint[]>();

  protected readonly viewBox = VIEW_BOX;

  protected readonly arrowPoints = ARROW_POINTS;

  private readonly view = inject(KanjiViewService);
  private readonly zone = inject(NgZone);

  private readonly inkCanvas = viewChild<ElementRef<HTMLCanvasElement>>('ink');
  private readonly glowCanvas = viewChild<ElementRef<HTMLCanvasElement>>('glow');
  private readonly surface = signal<InkSurface | undefined>(undefined);

  /** The brush to write with, or nothing when the pad writes a plain line. */
  protected readonly brush = computed(() => {
    const style = this.view.style();
    return style === 'line' ? undefined : STYLES[style];
  });

  /** The stroke under the finger. Not a signal: a brush follows it on canvas. */
  private drawing: DrawnPoint[] = [];
  private frame = 0;

  /** The same stroke as a path, for the plain line. */
  protected readonly livePath = signal('');

  private readonly hand = computed<Hand>(() => ({ style: this.brush() ?? STYLES.large, ink: INK, weight: 1 }));

  private readonly seed = computed(() => seedOf(this.strokes()));

  /** The character as the brush writes it, which everything on the pad follows. */
  private readonly model = computed(() =>
    modelOf({ strokes: this.strokes(), types: this.types() }, this.hand(), this.seed()));

  protected readonly paths = computed<readonly string[]>(() =>
    this.brush() ? this.model().lines.map(pathOf) : this.strokes());

  /** What is written so far, as plain lines. */
  protected readonly lines = computed<readonly string[]>(() =>
    this.drawn().length ? this.drawn().map(pathOf) : this.strokes().slice(0, this.written()));

  protected readonly accepted = computed(() =>
    this.feedback() === 'correct' || this.feedback() === 'complete');

  protected readonly finishedNamesake = computed(() =>
    this.namesake() && this.written() >= this.strokes().length);

  private readonly modelInks = computed<readonly Ink[]>(() => {
    const model = this.model();
    const hand = this.hand();
    const seed = this.seed();
    return model.lines.map((_, index) => ({
      poses: () => modelPoses(model, hand, index, seed),
      width: model.width * model.weights[index],
      wet: wetness(index, hand),
      seed: seed + index,
      style: hand.style,
    }));
  });

  /** Ink per drawn stroke, so a stroke that is already dry is recognised. */
  private readonly drawnInks = computed(() => {
    this.model();
    return new WeakMap<readonly DrawnPoint[], Ink>();
  });

  private readonly inks = computed<readonly Ink[]>(() => {
    const drawn = this.drawn();
    if (!drawn.length) {
      return this.modelInks().slice(0, this.written());
    }
    const known = this.drawnInks();
    return drawn.map((points, index) => {
      const ink = known.get(points) ?? this.handInk(points, index, false);
      known.set(points, ink);
      return ink;
    });
  });

  /** The stroke a demonstration is writing now. */
  private readonly demonstrated = computed(() =>
    !this.interactive() && this.showStroke() ? this.modelInks()[this.written()] : undefined);

  /** Bumped to replay the stroke animation. */
  private readonly replayCount = signal(0);

  /**
   * Arrows for strokes that are finished. The one being drawn is left alone: its
   * own movement says which way it goes, and an arrow further along the stroke
   * than the ink has reached would float in mid air.
   */
  protected readonly directions = computed(() =>
    this.paths()
      .slice(0, this.written())
      .map(path => directionMarker(path))
      .filter((marker): marker is NonNullable<typeof marker> => !!marker));

  /**
   * Numbers for the strokes on the pad, including the one being drawn: a stroke
   * and its number belong together, so the number arrives with the stroke
   * rather than a stroke later.
   */
  protected readonly visibleNumbers = computed(() => {
    const drawing = this.showStroke() && this.currentPath() ? 1 : 0;
    const numbers = this.numbers().slice(0, this.written() + drawing);
    return this.brush() ? numbers.map(number => climbed(number, this.model().climb)) : numbers;
  });

  protected readonly currentPath = computed(() => this.paths()[this.written()] ?? '');

  /** Drawing time for the stroke on screen; a long stroke takes longer. */
  protected readonly traceMs = computed(() => strokeTraceMs(this.strokes()[this.written()] ?? '', this.traceScale()));

  protected readonly replay = computed(() => `${this.written()}-${this.replayCount()}`);

  protected readonly startPoint = computed<Point | undefined>(() =>
    this.currentPath() ? flattenPath(this.currentPath())[0] : undefined);

  constructor() {
    inject(DestroyRef).onDestroy(() => cancelAnimationFrame(this.frame));

    // The canvases come and go with the style, which can change while the page
    // waits behind the options.
    afterRenderEffect(onCleanup => {
      const canvas = this.inkCanvas()?.nativeElement;
      const glow = this.glowCanvas()?.nativeElement;
      // No canvas to draw on in a test, and nothing there to look at it.
      if (!canvas || !glow || typeof ResizeObserver === 'undefined') {
        return;
      }
      const surface = new InkSurface(canvas, glow);
      const observer = new ResizeObserver(([entry]) =>
        this.zone.runOutsideAngular(() => surface.fit(entry.contentRect.width)));
      observer.observe(canvas);
      this.zone.runOutsideAngular(() => surface.fit(canvas.clientWidth));
      onCleanup(() => {
        observer.disconnect();
        surface.destroy();
        this.surface.set(undefined);
      });
      this.surface.set(surface);
    });

    // One effect, because the order matters: a stroke dries before the next
    // one is begun.
    effect(() => {
      const surface = this.surface();
      if (!surface) {
        return;
      }
      const inks = this.inks();
      const off = this.offStrokes();
      const next = this.demonstrated();
      this.replay();
      this.zone.runOutsideAngular(() => untracked(() => {
        surface.write(inks, off, this.glowNow());
        if (next) {
          surface.trace(next, this.traceMs());
        }
      }));
    });
  }

  /** Play the stroke hint again from the start. */
  replayStroke(): void {
    this.replayCount.update(count => count + 1);
  }

  protected start(event: PointerEvent): void {
    if (!this.interactive() || !this.currentPath()) {
      return;
    }
    event.preventDefault();
    // Capture on the pad itself, so a stroke that runs off the edge still
    // reports its moves and its end.
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    this.drawing = [this.toKanjiSpace(event)];
  }

  protected extend(event: PointerEvent): void {
    if (this.drawing.length === 0) {
      return;
    }
    event.preventDefault();
    const moves = event.getCoalescedEvents?.() ?? [];
    for (const move of moves.length ? moves : [event]) {
      const point = this.toKanjiSpace(move, event.currentTarget as Element);
      const last = this.drawing[this.drawing.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= MIN_STEP) {
        this.drawing.push(point);
      }
    }
    if (!this.brush()) {
      this.livePath.set(pathOf(this.drawing));
      return;
    }
    this.zone.runOutsideAngular(() => {
      this.frame ||= requestAnimationFrame(() => {
        this.frame = 0;
        if (this.drawing.length > 1) {
          this.surface()?.live(this.handInk(this.drawing, this.written(), true));
        }
      });
    });
  }

  protected finish(event: PointerEvent): void {
    if (this.drawing.length === 0) {
      return;
    }
    event.preventDefault();
    // The move filter can swallow the last few pixels, and the end of a stroke
    // is exactly what stroke order is judged on.
    const points = [...this.drawing, this.toKanjiSpace(event)];
    this.putDown();
    this.strokeDrawn.emit(points);
  }

  protected cancel(): void {
    this.putDown();
  }

  /**
   * The wet ink waits one frame: by then a stroke that counted has dried in
   * its place, and only one that did not is still there to take away.
   */
  private putDown(): void {
    this.drawing = [];
    this.livePath.set('');
    this.zone.runOutsideAngular(() => {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.surface()?.lift();
      });
    });
  }

  /**
   * Ink for a stroke as the hand made it. Deliberately without the type of the
   * stroke that was due: the brush would add the hook that was forgotten.
   */
  private handInk(points: readonly DrawnPoint[], index: number, open: boolean): Ink {
    const { width, crowd } = this.model();
    const hand = this.hand();
    const seed = this.seed() + index;
    const line = [...points];
    return {
      poses: () => posesOf(line, {
        width, crowd, seed, open,
        style: hand.style,
        handmade: true,
        flung: !open && isFlung(line),
        times: timesOf(line),
      }),
      width,
      wet: wetness(index, hand),
      seed,
      style: hand.style,
    };
  }

  private glowNow(): Glow | undefined {
    switch (this.feedback()) {
      case 'correct':
        return LANDED;
      case 'complete':
        return FINISHED;
      default:
        return this.finishedNamesake() ? ALIVE : undefined;
    }
  }

  /**
   * Pointer position in kanji units. The pad is kept square by CSS, so scaling
   * each axis by the rendered size is exact.
   */
  private toKanjiSpace(event: PointerEvent, pad = event.currentTarget as Element): DrawnPoint {
    const rect = pad.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * VIEW_BOX,
      y: ((event.clientY - rect.top) / rect.height) * VIEW_BOX,
      t: event.timeStamp,
    };
  }
}
