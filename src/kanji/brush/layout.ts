import { Point, distance, polylineLength } from '../stroke/geometry';
import { random } from './noise';
import type { Style } from './style';

/** Halfway the 109 units KanjiVG draws in. */
const MIDDLE = 54.5;

/** How much steeper this character has to climb to be written like `style`. */
export function climbOf(lines: readonly Point[][], style: Style): number {
  let run = 0;
  let rise = 0;
  for (const line of lines) {
    const a = line[0];
    const b = line[line.length - 1];
    const dx = b.x - a.x;
    if (dx > 14 && Math.abs(b.y - a.y) < dx * 0.35) {
      run += dx;
      rise += a.y - b.y;
    }
  }
  return run ? Math.min(0.085, Math.max(0, style.rise - rise / run)) : 0;
}

/** Where something beside the strokes, a stroke number, goes along with them. */
export const climbed = (point: Point, climb: number): Point =>
  ({ x: point.x, y: point.y - climb * (point.x - MIDDLE) });

/**
 * KanjiVG is a skeleton to learn stroke order from, drawn nearly square. A hand
 * lets its level strokes climb and carries a last upright further down.
 */
export function composed(lines: readonly Point[][], climb: number, style: Style, seed: number): Point[][] {
  const next = random(seed);
  return lines.map((line, i) => {
    const middle = line[Math.floor(line.length / 2)];
    const angle = (next() - 0.5) * 0.045 * style.loose;
    const size = 1 + (next() - 0.5) * 0.04 * style.loose;
    const dx = (next() - 0.5) * 1.5 * style.loose;
    const dy = (next() - 0.5) * 1.5 * style.loose;
    const cos = Math.cos(angle) * size;
    const sin = Math.sin(angle) * size;
    const moved = line.map(p => ({
      x: middle.x + (p.x - middle.x) * cos - (p.y - middle.y) * sin + dx,
      y: middle.y + (p.x - middle.x) * sin + (p.y - middle.y) * cos + dy - climb * (p.x - MIDDLE),
    }));
    const a = moved[0];
    const b = moved[moved.length - 1];
    // Not below a hook: 手 ends on its way up.
    const falling = b.y > moved[moved.length - 2].y;
    if (falling && i === lines.length - 1 && b.y - a.y > 38 && Math.abs(b.x - a.x) < 5 && b.y > 80 && b.y < 101) {
      // As far as the sheet allows: the brush itself reaches half its width further.
      const room = 105 - style.width(lines.length) * 0.63 - b.y;
      moved.push({ x: b.x, y: b.y + Math.min(4, Math.max(0.1, room)) });
    }
    return moved;
  });
}

/** How far down a ㇒ the ㇏ leaning on it may start. */
const LEAN = 0.4;

/**
 * KanjiVG lets the ㇏ of 人 start halfway down its ㇒, where a brush leaves the
 * two short-legged. It slides up along the ㇒; its foot stays where it is.
 */
export function leant(lines: Point[][], types: readonly string[]): Point[][] {
  return lines.map((line, i) => {
    const post = lines[i - 1];
    if (!types[i]?.includes('㇏') || !types[i - 1]?.includes('㇒')) {
      return line;
    }
    const top = post[0].y;
    const height = post[post.length - 1].y - top;
    const at = (line[0].y - top) / height;
    const start = post.reduce((a, b) => distance(a, line[0]) < distance(b, line[0]) ? a : b);
    // In 大 or 夫 it starts where the strokes cross, and there it has to stay.
    const crossed = lines.some((other, j) => j !== i && j !== i - 1 && other.some(p => distance(p, line[0]) < 7));
    if (height < 50 || at < LEAN || at > 0.55 || distance(start, line[0]) > 4 || crossed) {
      return line;
    }
    const goal = post.find(p => p.y >= top + height * LEAN)!;
    return line.map((p, k) => {
      const left = (1 - k / (line.length - 1)) ** 1.5;
      return { x: p.x + (goal.x - start.x) * left, y: p.y + (goal.y - start.y) * left };
    });
  });
}

/**
 * KanjiVG cuts its ㇒ short and keeps it stiff: 父 and 月 stand on tiptoe. A hand
 * swings it out to the left, flatter towards the end.
 */
export function swung(lines: Point[][], types: readonly string[]): Point[][] {
  return lines.map((line, i) => {
    const a = line[0];
    const b = line[line.length - 1];
    const fall = b.y - a.y;
    if (!/[㇒㇓]/.test(types[i] ?? '') || fall < 26 || b.x > a.x) {
      return line;
    }
    const reach = Math.min(distance(a, b) * 0.085, Math.max(0, b.x - 6));
    return line.map(p => ({ x: p.x - reach * Math.max(0, (p.y - a.y) / fall) ** 3, y: p.y }));
  });
}

/**
 * How heavy each stroke may be, against its neighbours: pressed where there is
 * room for it, held back where strokes lie close together side by side.
 */
export function weightsOf(lines: readonly Point[][], width: number, style: Style): number[] {
  return lines.map((line, i) => {
    const length = polylineLength(line);
    if (length < width * 1.2) {
      return 1;
    }
    const rooms: number[] = [];
    for (const part of [0.2, 0.35, 0.5, 0.65, 0.8]) {
      const at = Math.min(line.length - 2, Math.max(1, Math.round(part * (line.length - 1))));
      const p = line[at];
      const span = distance(line[at - 1], line[at + 1]) || 1;
      const tx = (line[at + 1].x - line[at - 1].x) / span;
      const ty = (line[at + 1].y - line[at - 1].y) / span;
      let left = 30;
      let right = 30;
      lines.forEach((other, j) => {
        for (let k = 1; k < other.length; k++) {
          if (j === i && Math.abs(k - at) < line.length * 0.35) {
            continue;
          }
          const a = other[k - 1];
          const b = other[k];
          const along = (a.x - p.x) * tx + (a.y - p.y) * ty;
          const after = (b.x - p.x) * tx + (b.y - p.y) * ty;
          const step = distance(a, b);
          // Only what runs alongside takes up room; a crossing stroke does not.
          if (along * after > 0 || step === 0 || Math.abs(after - along) / step < 0.7) {
            continue;
          }
          const side = (a.x - p.x) * -ty + (a.y - p.y) * tx;
          if (side > 0.5) {
            right = Math.min(right, side);
          } else if (side < -0.5) {
            left = Math.min(left, -side);
          }
        }
      });
      rooms.push(Math.min(left, right) * 0.7 + Math.min(30, (left + right) / 2) * 0.3);
    }
    rooms.sort((a, b) => a - b);
    const room = rooms[2] / width;
    const fit = Math.min(1.14, Math.max(0.68, 0.48 + room * 0.27));
    // The long upright of 針 is its backbone; among many thin strokes it has to stand out.
    const a = line[0];
    const b = line[line.length - 1];
    const backbone = fit > 1 && b.y - a.y > 65 && Math.abs(b.x - a.x) < 8;
    const extra = backbone ? 0.2 * Math.min(1, Math.max(0, (lines.length - 3) / 7)) : 0;
    return 1 + (fit - 1 + extra) * style.balance;
  });
}
