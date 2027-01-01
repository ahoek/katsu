import type { Pose } from './gesture';
import { Box, InkLayer, Paper, Sheet, stain } from './ink';
import { Style } from './style';

/** One stroke as it is to be laid down. Compared by identity, so keep it. */
export interface Ink {
  poses: () => Pose[];
  width: number;
  /** Ink left in the brush, 0 to 1. */
  wet: number;
  seed: number;
  style: Style;
}

/** A colour passing over the ink: the whole character, or its last stroke. */
export interface Glow {
  /** Custom property holding the colour. */
  colour: string;
  last: boolean;
  keyframes: Keyframe[];
  timing: KeyframeAnimationOptions;
}

const SIDE = 109;

/** More than this is not seen on a phone, and is paid for in every frame. */
const MAX_SIZE = 864;
const SIZE_STEP = 96;

/** Time a rebuild may take before the page gets its turn. */
const SLICE_MS = 8;

// Paper and scratch ink are the same for every pad of one size.
const papers = new Map<number, Paper>();
const scratches = new Map<number, InkLayer>();

function kept<T>(from: Map<number, T>, size: number, make: () => T): T {
  const found = from.get(size) ?? make();
  from.set(size, found);
  return found;
}

const nothing = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

const around = (a: Box, b: Box): Box => ({
  x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
});

const calmly = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The ink on a pad: what has dried, the stroke being made, and the colour that
 * passes over it. Knows nothing about the character or whether it is right.
 */
export class InkSurface {
  private sheet?: Sheet;
  private wet?: InkLayer;
  private image?: ImageData;
  private inks: readonly Ink[] = [];
  private off: readonly number[] = [];
  /** What the wet layer covers on the canvas now. */
  private wetBox = nothing();
  /** The stroke the wet layer holds in full, if it does. */
  private whole?: Ink;
  private tracing?: { ink: Ink; poses: Pose[]; total: number; ms: number; from?: number; drawn: number; due: number };
  private frame = 0;
  private job?: ReturnType<typeof setTimeout>;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly overlay: HTMLCanvasElement) {}

  /** A pad that shrinks keeps its pixels; only a larger one is drawn again. */
  fit(width: number): void {
    const wanted = Math.ceil(width * Math.min(2, devicePixelRatio) / SIZE_STEP) * SIZE_STEP;
    const size = Math.min(MAX_SIZE, wanted);
    if (size <= 0 || size <= (this.sheet?.paper.size ?? 0)) {
      return;
    }
    this.canvas.width = this.canvas.height = size;
    this.overlay.width = this.overlay.height = size;
    this.sheet = new Sheet(kept(papers, size, () => new Paper(size, size / SIDE)));
    this.wet = new InkLayer(size, size / SIDE);
    this.image = new ImageData(size, size);
    this.wetBox = nothing();
    this.whole = undefined;
    if (this.tracing) {
      this.tracing.drawn = this.tracing.due = 0;
    }
    this.rebuild();
  }

  /** What is on the paper now, and which of it went wrong. */
  write(inks: readonly Ink[], off: readonly number[], glow?: Glow): void {
    const before = this.inks;
    const sameOff = off.length === this.off.length && off.every((index, i) => index === this.off[i]);
    const grown = inks.length === before.length + 1;
    const same = inks.length >= before.length && before.every((ink, i) => ink === inks[i]);
    this.inks = inks;
    this.off = off;
    if (same && sameOff && inks.length === before.length) {
      return;
    }
    this.stopTracing();
    if (!(same && grown && this.sheet && !this.job)) {
      this.rebuild();
      return;
    }
    const ink = inks[inks.length - 1];
    const layer = this.whole === ink ? this.wet! : this.scratch(ink);
    this.sheet.absorb(layer);
    const box = around(this.wetBox, layer.box);
    if (glow) {
      this.pass(glow, layer);
    }
    this.clearWet();
    this.show(box);
    if (!sameOff) {
      this.rebuild();
    }
  }

  /** The stroke under the finger, all of it again each time. */
  live(ink: Ink): void {
    if (!this.wet) {
      return;
    }
    const before = this.wetBox;
    this.stopTracing();
    this.clearWet();
    this.wet.draw(ink.poses(), ink.width, ink.wet, ink.seed, 0, undefined, ink.style);
    this.wetBox = { ...this.wet.box };
    this.show(around(before, this.wetBox));
  }

  /** Takes a stroke that did not land off the paper again. */
  lift(): void {
    const before = this.wetBox;
    this.stopTracing();
    this.clearWet();
    this.show(before);
  }

  /** Writes a stroke out in `ms`, at the pace a hand has along it. */
  trace(ink: Ink, ms: number): void {
    this.lift();
    const poses = ink.poses();
    const total = poses.reduce((sum, pose) => sum + pose.dwell, 0);
    this.tracing = { ink, poses, total, ms: calmly() ? 0 : ms, drawn: 0, due: 0 };
    this.frame = requestAnimationFrame(now => this.step(now));
  }

  destroy(): void {
    this.stopTracing();
    clearTimeout(this.job);
  }

  private step(now: number): void {
    const tracing = this.tracing;
    if (!tracing) {
      return;
    }
    if (this.wet) {
      const { ink, poses, total, ms } = tracing;
      tracing.from ??= now;
      const clock = ms > 0 ? (now - tracing.from) / ms * total : Infinity;
      const start = tracing.drawn;
      while (tracing.drawn < poses.length && tracing.due + poses[tracing.drawn].dwell <= clock + 1e-6) {
        tracing.due += poses[tracing.drawn++].dwell;
      }
      this.wet.draw(poses, ink.width, ink.wet, ink.seed, start, tracing.drawn, ink.style);
      this.wetBox = { ...this.wet.box };
      this.show(this.wet.fresh());
      if (tracing.drawn >= poses.length) {
        this.tracing = undefined;
        this.whole = ink;
        return;
      }
    }
    this.frame = requestAnimationFrame(next => this.step(next));
  }

  private stopTracing(): void {
    cancelAnimationFrame(this.frame);
    this.tracing = undefined;
  }

  private scratch(ink: Ink): InkLayer {
    const { size } = this.sheet!.paper;
    const layer = kept(scratches, size, () => new InkLayer(size, size / SIDE));
    layer.clear();
    layer.draw(ink.poses(), ink.width, ink.wet, ink.seed, 0, undefined, ink.style);
    return layer;
  }

  /**
   * Everything again, a few strokes at a time. What was on the canvas stays
   * until it is done, so a pad never blinks.
   */
  private rebuild(): void {
    clearTimeout(this.job);
    this.job = undefined;
    if (!this.sheet) {
      return;
    }
    const { paper } = this.sheet;
    const dry = new Sheet(paper);
    const wrong = this.off.length ? new Sheet(paper) : undefined;
    const { inks, off } = this;
    let at = 0;
    const work = () => {
      const until = performance.now() + SLICE_MS;
      while (at < inks.length && performance.now() < until) {
        (wrong && off.includes(at) ? wrong : dry).absorb(this.scratch(inks[at]));
        at++;
      }
      if (at < inks.length) {
        this.job = setTimeout(work);
        return;
      }
      this.job = undefined;
      this.sheet = dry;
      this.show();
      this.mark(wrong);
    };
    work();
  }

  /** Strokes that went differently, thin enough to read the model through. */
  private mark(wrong?: Sheet): void {
    this.overlay.getAnimations().forEach(animation => animation.cancel());
    this.overlay.style.opacity = wrong ? '1' : '0';
    if (wrong) {
      this.tint('--app-color-ink-off', 0.65, wrong);
    }
  }

  private pass(glow: Glow, layer: InkLayer): void {
    if (calmly()) {
      return;
    }
    this.mark();
    this.tint(glow.colour, 1, this.sheet!, glow.last ? layer : undefined);
    this.overlay.animate(glow.keyframes, glow.timing);
  }

  private tint(name: string, strength: number, sheet: Sheet, layer?: InkLayer): void {
    const { size } = sheet.paper;
    const image = new ImageData(size, size);
    stain(image.data, this.colour(name), strength, sheet, layer);
    this.overlay.getContext('2d')?.putImageData(image, 0, 0);
  }

  /** The theme's colours are oklch; a canvas pixel is what turns them into rgb. */
  private colour(name: string): number[] {
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d')!;
    context.fillStyle = getComputedStyle(this.overlay).getPropertyValue(name).trim();
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data];
  }

  private clearWet(): void {
    this.wet?.clear();
    this.wet?.fresh();
    this.wetBox = nothing();
    this.whole = undefined;
  }

  private show(box?: Box): void {
    const { sheet, image } = this;
    const context = this.canvas.getContext('2d');
    if (!sheet || !image || !context) {
      return;
    }
    const { size } = sheet.paper;
    const x = Math.max(0, box?.x0 ?? 0);
    const y = Math.max(0, box?.y0 ?? 0);
    const width = Math.min(size - 1, box?.x1 ?? size - 1) - x + 1;
    const height = Math.min(size - 1, box?.y1 ?? size - 1) - y + 1;
    if (!(width > 0 && height > 0)) {
      return;
    }
    sheet.paint(image.data, box, this.wet, true);
    context.putImageData(image, 0, 0, x, y, width, height);
  }
}
