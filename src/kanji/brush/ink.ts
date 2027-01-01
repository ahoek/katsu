import type { Pose } from './gesture';
import { noise, random } from './noise';
import { LARGE, Style } from './style';

const BRISTLES = 460;

/** Above this the paper is soaked and more ink changes nothing. */
const SOAKED = 7;

interface Bristles {
  /** 0 at the tip, 1 at the heel. */
  along: Float32Array;
  /** Sideways, in half widths of the footprint. */
  across: Float32Array;
  /** How much ink this hair carries. */
  load: Float32Array;
  /** Pressure under which this hair has left the paper. */
  lift: Float32Array;
  /** How far the hair strays from its place. */
  stray: Float32Array;
}

/** Half width of the footprint from tip to heel: a drop, not an ellipse. */
function outline(along: number): number {
  return Math.pow(along, 0.62) * Math.sqrt(Math.max(0, 1 - Math.pow(along, 3.4))) * 1.17;
}

function bristlesOf(seed: number): Bristles {
  const next = random(seed);
  const along = new Float32Array(BRISTLES);
  const across = new Float32Array(BRISTLES);
  const load = new Float32Array(BRISTLES);
  const lift = new Float32Array(BRISTLES);
  const stray = new Float32Array(BRISTLES);
  for (let i = 0; i < BRISTLES; i++) {
    let bestA = 0;
    let bestB = 0;
    let bestGap = -1;
    // Best of a few candidates: spread out like hair, without a grid to see.
    for (let tries = 0; tries < 7; tries++) {
      let a: number;
      let b: number;
      do {
        a = next();
        b = next() * 2 - 1;
      } while (Math.abs(b) > outline(a));
      let gap = 9;
      for (let j = 0; j < i; j++) {
        gap = Math.min(gap, (along[j] - a) ** 2 * 2.1 + (across[j] - b) ** 2);
      }
      if (gap > bestGap) {
        bestGap = gap;
        bestA = a;
        bestB = b;
      }
    }
    along[i] = bestA;
    across[i] = bestB;
    // Hair hangs together in tufts, and a tuft runs dry as one.
    const tuft = noise(bestA * 3.2 + 7, bestB * 4.5 + 7, seed);
    // The point is thin but it is where the ink runs to.
    load[i] = (0.6 + 0.6 * tuft + 0.25 * next()) * (0.75 + 0.9 * Math.pow(1 - bestA, 2));
    lift[i] = 0.02 + 0.2 * noise(bestA * 2 + 31, bestB * 5 + 31, seed + 5) * next();
    stray[i] = next();
  }
  return { along, across, load, lift, stray };
}

const brushes = new Map<number, Bristles>();

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** What one stroke has left on the paper, before the paper has its say. */
export class InkLayer {
  readonly soak: Float32Array;
  private readonly near: number;
  private readonly recent: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  readonly box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  /** `scale` is pixels per kanji unit. */
  constructor(readonly size: number, readonly scale: number) {
    this.soak = new Float32Array(size * size);
    this.near = Math.max(1, Math.round(scale * 0.26));
  }

  /** Wet ink pulls its own edge straight, so it is read a little smoothed. */
  pulled(at: number): number {
    const { soak, size, near } = this;
    const a = at - near;
    const b = at + near;
    const c = at - near * size;
    const d = at + near * size;
    if (c < near || d >= soak.length - near) {
      return soak[at];
    }
    return soak[at] * 0.28 + (soak[a] + soak[b] + soak[c] + soak[d]) * 0.11
      + (soak[c - near] + soak[c + near] + soak[d - near] + soak[d + near]) * 0.07;
  }

  /** What was touched since this was last asked. */
  fresh(): Box {
    const { recent } = this;
    const taken = { ...recent };
    recent.x0 = recent.y0 = Infinity;
    recent.x1 = recent.y1 = -Infinity;
    return taken;
  }

  clear(): void {
    const { box, size } = this;
    for (let y = Math.max(0, box.y0); y <= Math.min(size - 1, box.y1); y++) {
      this.soak.fill(0, y * size + Math.max(0, box.x0), y * size + Math.min(size - 1, box.x1) + 1);
    }
    box.x0 = box.y0 = Infinity;
    box.x1 = box.y1 = -Infinity;
  }

  /** Moves the brush through these poses. `wet` is the ink left in it, 0..1. */
  draw(poses: readonly Pose[], width: number, wet: number, seed: number, from = 0, to = poses.length, style: Style = LARGE): void {
    const [footLength, footWidth] = style.foot;
    const { size, scale, soak, near } = this;
    const areas = [this.box, this.recent];
    const key = seed % 6;
    const hair = brushes.get(key) ?? bristlesOf(key * 977 + 11);
    brushes.set(key, hair);

    for (let n = from; n < to; n++) {
      const pose = poses[n];
      if (pose.press < 0.02) {
        continue;
      }
      const before = poses[Math.max(0, n - 1)];
      const radians = pose.lean * Math.PI / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const length = footLength * width * pose.press;
      const half = footWidth * width * pose.press / 2;
      const tipX = pose.x - cos * length * pose.anchor;
      const tipY = pose.y - sin * length * pose.anchor;

      // A quick hand leaves less behind, but never as little as its speed says:
      // ink runs to the point as the brush lifts.
      const step = Math.hypot(pose.x - before.x, pose.y - before.y) || 0.16;
      const speed = step / pose.dwell;
      const dose = 30 * step / 80 * Math.pow(80 / speed, 0.62) / Math.pow(Math.max(0.12, pose.press), 0.86) * wet;

      // What a fast, light or spent brush does is open up into its hairs: 飛白.
      const run = n * 0.16;
      const dry = Math.min(1, Math.max(0,
        (speed - 118) / 210 + (1 - wet) * 0.9 + run * 0.0013 + Math.max(0, 0.45 - pose.press) * 0.5 - 0.06));
      const dx = step > 0 ? (pose.x - before.x) / step : 1;
      const dy0 = step > 0 ? (pose.y - before.y) / step : 0;

      // Where the brush rests, the ink closes over its hairs.
      const rest = Math.max(0, 1 - speed / 42);
      const radius = (0.3 + 0.16 * Math.min(1, pose.press) + 0.26 * rest) * scale * Math.sqrt(width / 9);
      const reach = 1 / (radius * radius);
      const share = dose * length * half * 2 * 0.72 * scale * scale / (BRISTLES / 2) * reach * 0.95;

      // Every other hair per step: the kernel overlaps its neighbour anyway.
      for (let i = n & 1; i < BRISTLES; i += 2) {
        if (pose.press < hair.lift[i]) {
          continue;
        }
        const a = hair.along[i];
        const sway = (noise(n * (0.045 + 0.4 * rest) + i * 3.1, i * 0.7, 91) - 0.5) * (0.11 * hair.stray[i] + 0.1 * rest);
        const along = (a + sway * 0.6) * length;
        const across = (hair.across[i] + sway) * half;
        const x = (tipX + cos * along - sin * across) * scale;
        const y = (tipY + sin * along + cos * across) * scale;
        let amount = share * hair.load[i];
        if (dry > 0) {
          // The same hairs run over the same line, so what is missing is a line.
          const track = (x / scale - pose.x) * -dy0 + (y / scale - pose.y) * dx;
          const streak = noise(track * 3.1 + 50, run * 0.05 + 9, seed) * 0.62
            + noise(track * 7.3 + 90, run * 0.11 + 9, seed + 1) * 0.38;
          const open = Math.min(1, Math.max(0, (streak - 0.16 - dry * 0.42) * 6));
          amount *= 1 - dry * 0.45 - (1 - open) * Math.min(1, dry * 2.6) * 0.55;
        }

        const x0 = Math.max(0, Math.ceil(x - radius));
        const x1 = Math.min(size - 1, Math.floor(x + radius));
        const y0 = Math.max(0, Math.ceil(y - radius));
        const y1 = Math.min(size - 1, Math.floor(y + radius));
        for (let py = y0; py <= y1; py++) {
          const dy = (py - y) * (py - y);
          const row = py * size;
          for (let px = x0; px <= x1; px++) {
            const k = 1 - ((px - x) * (px - x) + dy) * reach;
            if (k > 0) {
              const at = row + px;
              soak[at] = Math.min(SOAKED, soak[at] + amount * k);
            }
          }
        }
        for (const area of areas) {
          if (x0 - near < area.x0) area.x0 = x0 - near;
          if (y0 - near < area.y0) area.y0 = y0 - near;
          if (x1 + near > area.x1) area.x1 = x1 + near;
          if (y1 + near > area.y1) area.y1 = y1 + near;
        }
      }
    }
  }
}

/** 半紙: the tooth that catches a dry brush, and the fibres ink creeps along. */
export class Paper {
  readonly tooth: Float32Array;
  readonly tint: Float32Array;

  constructor(readonly size: number, scale: number, seed = 3) {
    this.tooth = new Float32Array(size * size);
    this.tint = new Float32Array(size * size);
    const next = random(seed);
    const fibres = new Float32Array(size * size);
    for (let f = 0; f < 900; f++) {
      let x = next() * size;
      let y = next() * size;
      let angle = (next() < 0.7 ? 0 : Math.PI / 2) + (next() - 0.5) * 1.5;
      const bend = (next() - 0.5) * 0.06;
      const strength = 0.25 + 0.75 * next();
      const length = (2 + next() * 9) * scale;
      for (let s = 0; s < length; s++) {
        const px = Math.floor(x);
        const py = Math.floor(y);
        if (px >= 0 && py >= 0 && px < size && py < size) {
          fibres[py * size + px] = Math.max(fibres[py * size + px], strength);
        }
        angle += bend / scale * 4;
        x += Math.cos(angle);
        y += Math.sin(angle);
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / scale;
        const v = y / scale;
        // Turned against the axes, or a straight edge picks up the lattice.
        const fine = noise(u * 4.1 + v * 2.2, v * 3.9 - u * 2.1, seed);
        const grain = noise(u * 1.5 - v * 1.1, v * 1.6 + u * 1.2, seed + 1);
        const wide = noise(u * 0.3, v * 0.24, seed + 2);
        const at = y * size + x;
        this.tooth[at] = Math.min(1, Math.max(0,
          0.5 + (fine - 0.5) * 0.75 + (grain - 0.5) * 0.6 + (wide - 0.5) * 0.25 - fibres[at] * 0.12));
        this.tint[at] = (wide - 0.5) * 0.45 + (grain - 0.5) * 0.3 + (fine - 0.5) * 0.45 + fibres[at] * 0.42;
      }
    }
  }
}

const smooth = (t: number) => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

/** Everything that has dried: how covered the paper is, and how black. */
export class Sheet {
  readonly cover: Float32Array;
  readonly depth: Float32Array;

  constructor(readonly paper: Paper) {
    this.cover = new Float32Array(paper.size ** 2);
    this.depth = new Float32Array(paper.size ** 2);
  }

  clear(): void {
    this.cover.fill(0);
    this.depth.fill(0);
  }

  absorb(layer: InkLayer): void {
    const { size } = this.paper;
    this.each(layer, (at, cover, depth) => {
      this.cover[at] = 1 - (1 - this.cover[at]) * (1 - cover);
      this.depth[at] = Math.min(1.4, this.depth[at] + depth);
    }, size);
  }

  private each(layer: InkLayer, put: (at: number, cover: number, depth: number) => void, size: number): void {
    const { box } = layer;
    for (let y = Math.max(0, box.y0); y <= Math.min(size - 1, box.y1); y++) {
      for (let x = Math.max(0, box.x0); x <= Math.min(size - 1, box.x1); x++) {
        const at = y * size + x;
        const soak = layer.pulled(at);
        if (soak > 0.02) {
          put(at, coverOf(soak, this.paper.tooth[at]), depthOf(soak));
        }
      }
    }
  }

  /**
   * Paints the sheet, and the stroke still being made on it, into RGBA. With
   * `clear` only the ink and a veil of fibres, for over paper of any colour.
   */
  paint(out: Uint8ClampedArray, box?: Box, wet?: InkLayer, clear = false): void {
    const { size, tint, tooth } = this.paper;
    const x0 = Math.max(0, box?.x0 ?? 0);
    const y0 = Math.max(0, box?.y0 ?? 0);
    const x1 = Math.min(size - 1, box?.x1 ?? size - 1);
    const y1 = Math.min(size - 1, box?.y1 ?? size - 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const at = y * size + x;
        let cover = this.cover[at];
        let depth = this.depth[at];
        const soak = wet ? wet.pulled(at) : 0;
        if (soak > 0.02) {
          cover = 1 - (1 - cover) * (1 - coverOf(soak, tooth[at]));
          depth = Math.min(1.4, depth + depthOf(soak));
        }
        const shade = tint[at] * 9;
        const p = at * 4;
        const black = Math.min(1, depth);
        // 墨: a warm black that turns brown-grey where it lies thin.
        const r = 74 - 54 * black + tint[at] * 5;
        const g = 70 - 52 * black + tint[at] * 5;
        const b = 68 - 49 * black + tint[at] * 5;
        if (clear) {
          const veil = Math.max(0, 4.5 - shade) / 244;
          const alpha = 1 - (1 - cover) * (1 - veil);
          const share = alpha > 0 ? cover / alpha : 0;
          out[p] = r * share;
          out[p + 1] = g * share;
          out[p + 2] = b * share;
          out[p + 3] = alpha * 255;
          continue;
        }
        out[p] = (244 + shade) * (1 - cover) + r * cover;
        out[p + 1] = (239 + shade) * (1 - cover) + g * cover;
        out[p + 2] = (228 + shade) * (1 - cover) + b * cover;
        out[p + 3] = 255;
      }
    }
  }
}

/** Every bit of ink in one colour: what is on `sheet`, or only what is in `layer`. */
export function stain(out: Uint8ClampedArray, colour: readonly number[], strength: number, sheet: Sheet, layer?: InkLayer): void {
  const { size, tooth } = sheet.paper;
  for (let at = 0; at < size * size; at++) {
    const cover = layer ? coverOf(layer.pulled(at), tooth[at]) : sheet.cover[at];
    const p = at * 4;
    out[p] = colour[0];
    out[p + 1] = colour[1];
    out[p + 2] = colour[2];
    out[p + 3] = cover * strength * 255;
  }
}

function coverOf(soak: number, tooth: number): number {
  return smooth((soak - 0.3 - tooth * 0.62) / (0.3 + soak * 0.12));
}

function depthOf(soak: number): number {
  return 1 - Math.exp(-soak * 0.86);
}
