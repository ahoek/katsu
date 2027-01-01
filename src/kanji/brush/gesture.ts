import { Point, distance, polylineLength, resample } from '../stroke/geometry';
import { noise } from './noise';
import { LARGE, Style } from './style';

/**
 * From the line of a stroke to what the hand does along it: where the brush
 * is, how hard it is pressed, which way its tip points and how long it stays.
 * The shape of the ink is never described here; it is what the brush in ink.ts
 * leaves behind when it is moved like this.
 */
export interface Pose {
  x: number;
  y: number;
  /** 1 is the pressure of a plain vertical. */
  press: number;
  /** Direction from the tip to the heel, in degrees; 45 is down and right. */
  lean: number;
  /** How far back from the line the tip sits, as a fraction of the footprint. */
  anchor: number;
  /** Seconds spent here. */
  dwell: number;
}

export interface GestureOptions {
  /** KanjiVG's `kvg:type`; left out, the line itself has to tell. */
  type?: string;
  /** Width of a plain vertical, in kanji units. */
  width: number;
  style?: Style;
  /** 0 in a roomy character, 1 in a packed one. */
  crowd?: number;
  /** Where the next stroke starts, which a quick hand already leans towards. */
  next?: Point;
  /** When each point was drawn, in milliseconds. */
  times?: readonly number[];
  /** The stroke is still being written, so it has no ending yet. */
  open?: boolean;
  /** Drawn by a fingertip, which trembles more than a brush can follow. */
  handmade?: boolean;
  /** Heading of the first stretch, for a stroke too short to show it yet. */
  heading?: number;
  /** Whether the hand was still moving as it left the paper, when nothing else says how a stroke ends. */
  flung?: boolean;
  /** Makes this stroke its own; the same seed is the same hand. */
  seed?: number;
  /** Expected full length, which is what an open stroke paces itself by. */
  expected?: number;
}

type Ending = 'stop' | 'sweep' | 'foot' | 'hook' | 'dot';
type Opening = 'level' | 'upright' | 'left' | 'light' | 'flick' | 'dot';

/** One key of the hand: at `s` units along the line. */
interface Key {
  s: number;
  press: number;
  lean: number;
  anchor: number;
  /** Units per second. */
  speed: number;
}

const STEP = 0.16;

const ENDINGS: Record<string, Ending> = {
  '㇀': 'sweep', '㇁': 'hook', '㇂': 'hook', '㇃': 'hook', '㇆': 'hook', '㇇': 'sweep',
  '㇈': 'hook', '㇉': 'hook', '㇊': 'hook', '㇋': 'sweep', '㇌': 'hook', '㇏': 'foot',
  '㇒': 'sweep', '㇓': 'sweep', '㇔': 'dot', '㇖': 'hook', '㇙': 'hook', '㇚': 'hook',
  '㇛': 'dot', '㇝': 'foot', '㇟': 'hook', '㇠': 'hook', '㇡': 'hook', '㇢': 'hook',
};

const degrees = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
const turn = (from: number, to: number) => ((to - from + 540) % 360) - 180;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Drops the tremor of a fingertip while leaving the corners standing. */
function steady(points: readonly Point[], reach: number): Point[] {
  const radius = Math.max(1, Math.round(reach / STEP));
  return points.map((point, i) => {
    const r = Math.min(radius, i, points.length - 1 - i);
    if (r === 0) {
      return point;
    }
    let x = 0;
    let y = 0;
    let total = 0;
    for (let k = -r; k <= r; k++) {
      const weight = 1 - Math.abs(k) / (r + 1);
      x += points[i + k].x * weight;
      y += points[i + k].y * weight;
      total += weight;
    }
    return { x: x / total, y: y / total };
  });
}

interface Corner {
  s: number;
  angle: number;
}

/** Where the line turns sharply enough that a hand stops and turns with it. */
function cornersOf(points: readonly Point[], width: number, sharp: number): Corner[] {
  const arm = Math.round(Math.max(1.6, width * 0.32) / STEP);
  const corners: Corner[] = [];
  let best: Corner | undefined;
  for (let i = arm; i < points.length - arm; i++) {
    const angle = Math.abs(turn(degrees(points[i - arm], points[i]), degrees(points[i], points[i + arm])));
    if (angle > sharp) {
      if (!best || angle > best.angle) {
        best = { s: i * STEP, angle };
      }
    } else if (best) {
      corners.push(best);
      best = undefined;
    }
  }
  if (best) {
    corners.push(best);
  }
  return corners;
}

/** A hook can also be rounded into, as in 九: where the line last leaves its final heading. */
function lateBend(points: readonly Point[], width: number): Corner | undefined {
  const n = points.length - 1;
  const r = Math.round(1.2 / STEP);
  const final = degrees(points[Math.max(0, n - r * 2)], points[n]);
  for (let i = n - r; i > r && (n - i) * STEP < Math.max(20, width * 2.4); i--) {
    const angle = Math.abs(turn(degrees(points[i - r], points[i]), final));
    if (angle > 62) {
      return { s: i * STEP, angle };
    }
  }
  return undefined;
}

function endingOf(type: string | undefined, points: readonly Point[], corners: Corner[], length: number, width: number): Ending {
  const symbol = [...(type ?? '')].find(c => c in ENDINGS || '㇐㇑㇕㇗㇄㇅㇍㇎㇘㇞㇜'.includes(c));
  const end = points.length - 1;
  const leaving = degrees(points[Math.max(0, end - Math.round(2.4 / STEP))], points[end]);
  // Without a type only a flick up or back can be told from a last 折れ.
  if (symbol ? ENDINGS[symbol] === 'hook' : leaving < -20 || leaving > 125) {
    const bend = lateBend(points, width);
    const known = corners[corners.length - 1];
    if (bend && !(known && known.angle > 60 && Math.abs(known.s - bend.s) < width * 1.2)) {
      corners.push(bend);
    }
  }
  const last = corners[corners.length - 1];
  const hooked = last && length - last.s < (symbol ? Math.max(width * 3.4, 26) : Math.max(width * 2, 17)) && last.angle > 60;
  if (symbol) {
    const ending = ENDINGS[symbol] ?? 'stop';
    return ending === 'hook' && !hooked ? ('㇙㇊'.includes(symbol) ? 'sweep' : 'stop') : ending;
  }
  const n = points.length - 1;
  const heading = degrees(points[Math.max(0, n - Math.round(length * 0.4 / STEP))], points[n]);
  if (hooked) {
    return 'hook';
  }
  if (length < width * 1.9) {
    return 'dot';
  }
  if (heading > 103 || heading < -130 || (heading < -14 && length < 45)) {
    return 'sweep';
  }
  return heading > 24 && heading < 66 ? 'foot' : 'stop';
}

function openingOf(type: string | undefined, heading: number, ending: Ending, short: boolean): Opening {
  if (ending === 'dot') {
    return 'dot';
  }
  if (ending === 'foot') {
    return 'light';
  }
  if (type?.includes('㇀')) {
    return 'flick';
  }
  if (heading > 112 || heading < -150) {
    return 'left';
  }
  if (heading < -18) {
    return short ? 'flick' : 'level';
  }
  return heading > 50 ? 'upright' : 'level';
}

/** Level strokes are written thinner than upright ones. */
function bodyFor(heading: number, level: number): Pick<Key, 'press' | 'lean' | 'anchor'> {
  const down = Math.abs(Math.sin(heading * Math.PI / 180));
  const left = heading > 90 || heading < -90 ? down : 0;
  // Going down and right the brush would travel along its own lean and draw a
  // thread, so the hand turns it out of the way.
  const along = Math.max(0, 1 - Math.abs(heading - 52) / 30);
  return {
    press: level + (0.99 - level) * down - 0.1 * left + 0.08 * along,
    lean: 47 - 6 * down + 14 * left - 22 * along,
    anchor: 0.5,
  };
}

/** The anchor that keeps the tip on the same edge while the heel is pressed out. */
const edge = (body: Pick<Key, 'press' | 'anchor'>, press: number) => body.press * body.anchor / press;

/** Eased from key to key without ever corning at one. */
function keyAt(keys: readonly Key[], s: number, field: keyof Key): number {
  if (s <= keys[0].s) {
    return keys[0][field];
  }
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i].s) {
      const a = keys[i - 1];
      const b = keys[i];
      const h = b.s - a.s;
      if (h < 1e-6) {
        return b[field];
      }
      const t = (s - a.s) / h;
      const slope = (b[field] - a[field]) / h;
      const before = i > 1 ? (a[field] - keys[i - 2][field]) / Math.max(1e-6, a.s - keys[i - 2].s) : slope;
      const after = i < keys.length - 1 ? (keys[i + 1][field] - b[field]) / Math.max(1e-6, keys[i + 1].s - b.s) : slope;
      const limit = (m: number) => m * slope <= 0 ? 0 : 2 * m * slope / (m + slope);
      const ma = limit(before);
      const mb = limit(after);
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * a[field] + (t3 - 2 * t2 + t) * h * ma
        + (3 * t2 - 2 * t3) * b[field] + (t3 - t2) * h * mb;
    }
  }
  return keys[keys.length - 1][field];
}

/** Steadies each run between two corners by itself, so the corners stay where they are. */
function calm(points: Point[], corners: Corner[]): Point[] {
  const marks = [0, ...corners.map(corner => Math.round(corner.s / STEP)), points.length - 1];
  const out: Point[] = [points[0]];
  for (let m = 1; m < marks.length; m++) {
    const run = points.slice(marks[m - 1], marks[m] + 1);
    out.push(...steady(steady(run, 4.5), 2.5).slice(1));
  }
  return out;
}

/**
 * A level stroke is drawn in one pull from the arm. What the skeleton or a
 * fingertip bends a little between its ends, the brush mostly does not.
 */
function straighten(points: Point[], corners: Corner[], w: number, handmade: boolean): Point[] {
  const marks = [0, ...corners.map(corner => Math.round(corner.s / STEP)), points.length - 1];
  const out = [...points];
  for (let m = 1; m < marks.length; m++) {
    const from = marks[m - 1];
    const to = marks[m];
    const a = points[from];
    const b = points[to];
    const span = distance(a, b);
    const level = Math.abs(b.y - a.y) < Math.abs(b.x - a.x) * 0.42 && b.x > a.x;
    const upright = handmade && Math.abs(b.x - a.x) < (b.y - a.y) * 0.2;
    if (span < w * 0.8 || !(level || upright)) {
      continue;
    }
    const nx = -(b.y - a.y) / span;
    const ny = (b.x - a.x) / span;
    const off = points.slice(from, to + 1).map(p => (p.x - a.x) * nx + (p.y - a.y) * ny);
    const keep = Math.max(...off.map(Math.abs)) < w * (level ? 0.42 : 0.22) ? 0.35 : 1;
    off.forEach((d, i) => {
      out[from + i] = { x: points[from + i].x - nx * d * (1 - keep), y: points[from + i].y - ny * d * (1 - keep) };
    });
  }
  return out;
}

/** Turns the very end of a stroke towards the next: 筆脈, the line that runs on in the air. */
function leanTo(points: Point[], next: Point, reach: number): Point[] {
  const end = points[points.length - 1];
  const gap = distance(end, next) || 1;
  const from = Math.max(0, points.length - 1 - Math.round(reach * 1.6 / STEP));
  return points.map((point, i) => {
    if (i <= from) {
      return point;
    }
    const t = ((i - from) / (points.length - 1 - from)) ** 2;
    return { x: point.x + (next.x - end.x) / gap * reach * t, y: point.y + (next.y - end.y) / gap * reach * t };
  });
}

/** A hand that hurries presses less, and one that lingers presses more. */
function tempo(raw: readonly Point[], times: readonly number[], count: number, effect: number): number[] {
  const total = polylineLength(raw) || 1;
  const rates: number[] = [];
  let walked = 0;
  let i = 1;
  for (let n = 0; n < count; n++) {
    const target = n / Math.max(1, count - 1) * total;
    while (i < raw.length - 1 && walked + distance(raw[i - 1], raw[i]) < target) {
      walked += distance(raw[i - 1], raw[i]);
      i++;
    }
    const a = Math.max(0, i - 4);
    const b = Math.min(raw.length - 1, i + 3);
    const rate = polylineLength(raw.slice(a, b + 1)) / Math.max(0.012, (times[b] - times[a]) / 1000);
    rates.push(clamp(Math.pow(85 / Math.max(6, rate), effect), 0.82, 1.14));
  }
  const reach = Math.round(5 / STEP);
  let sum = 0;
  const sums = [0, ...rates.map(rate => sum += rate)];
  return rates.map((_, n) => {
    const a = Math.max(0, n - reach);
    const b = Math.min(count, n + reach + 1);
    return (sums[b] - sums[a]) / (b - a);
  });
}

/** Where the foot of a 磔 turns to leave, measured back from its end. */
const kneeOf = (length: number, w: number) => Math.max(length - w * 2.3, length * 0.58);

/**
 * KanjiVG stops where the skeleton stops; a brush leaves the paper further on.
 * A はね is thrown clear of its stroke and a 磔 is drawn out sideways.
 */
function carryThrough(points: Point[], ending: Ending, corners: Corner[], w: number): Point[] {
  // 1 for the lying foot of 辶, 0 for the standing one of 人.
  const lying = clamp(1 - (points[points.length - 1].y - points[0].y) / (points[points.length - 1].x - points[0].x) / 0.7, 0, 1);
  if (ending === 'foot') {
    // The foot is pressed out below the line, so the line has to end higher to
    // stand level with the ㇒ across from it.
    const lift = w * 0.42 * (1 - lying) / (points.length - 1);
    points = points.map((point, i) => ({ x: point.x, y: point.y - lift * i }));
  }
  const end = points[points.length - 1];
  let from: number;
  let to: Point;
  let pull: number;
  if (ending === 'dot') {
    // Some dots curl back at the end in the skeleton; a 点 just lies down.
    let far = points.length - 1;
    points.forEach((point, i) => {
      if (distance(points[0], point) > distance(points[0], points[far])) {
        far = i;
      }
    });
    return points.slice(0, Math.max(3, far + 1));
  }
  if (ending === 'hook') {
    from = Math.round(corners[corners.length - 1].s / STEP);
    const corner = points[from];
    const reach = distance(corner, end);
    const long = Math.max(reach, w * 1.6) / Math.max(0.5, reach);
    to = { x: corner.x + (end.x - corner.x) * long, y: corner.y + (end.y - corner.y) * long };
    pull = 0.12;
  } else if (ending === 'foot') {
    from = Math.round(Math.max((points.length - 1) * (0.66 - 0.16 * lying), points.length - 1 - w * (1.4 + 2.4 * lying) / STEP));
    to = { x: end.x + w * 0.9, y: end.y + w * (0.3 + 0.4 * lying) };
    pull = 0;
  } else {
    return points;
  }
  const a = points[from];
  const span = distance(a, to);
  const count = Math.max(2, Math.round(span / STEP));
  const before = points[Math.max(0, from - 6)];
  const inX = (a.x - before.x) / (6 * STEP);
  const inY = (a.y - before.y) / (6 * STEP);
  // Leaves the way it was going and bends to where it ends.
  const c = ending === 'foot'
    ? { x: a.x + inX * span * 0.42, y: a.y + inY * span * 0.42 }
    : { x: (a.x + to.x) / 2 - (to.y - a.y) * pull, y: (a.y + to.y) / 2 + (to.x - a.x) * pull };
  const curve: Point[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const u = 1 - t;
    curve.push({
      x: u * u * a.x + 2 * u * t * c.x + t * t * to.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * to.y,
    });
  }
  const tail = resample(curve, Math.max(2, Math.round(polylineLength(curve) / STEP) + 1));
  return [...points.slice(0, from), ...tail];
}

/** The same line, drawn on for `reach` the way it was going. */
function carriedOn(line: readonly Point[], reach: number): Point[] {
  const end = line[line.length - 1];
  const from = line[Math.floor(line.length * 0.6)];
  const span = distance(from, end) || 1;
  return [...line, { x: end.x + (end.x - from.x) / span * reach, y: end.y + (end.y - from.y) / span * reach }];
}

export function posesOf(raw: readonly Point[], options: GestureOptions): Pose[] {
  const { type, width: w, open = false, style = LARGE, crowd = 0 } = options;
  const level = style.level[0] + (style.level[1] - style.level[0]) * crowd;
  const bodyOf = (heading: number) => bodyFor(heading, level);
  /** Brings a landing, turn or stop closer to the body of its own stroke. */
  const accent = (press: number, body: number) => body + (press - body) * style.accent * (1 - 0.35 * crowd);
  const rawLength = polylineLength(raw);
  if (raw.length === 0) {
    return [];
  }
  // A tap is a dot: give it the length the brush needs to lie down.
  const line = rawLength < 1.5
    ? [raw[0], { x: raw[0].x + w * 0.35, y: raw[0].y + w * 0.4 }]
    : raw;
  // The bottom of 金 at the left of 針: a level stroke on a slope, not a flick.
  const rising = type?.includes('㇀/㇐') ?? false;
  const path = rising && !open ? carriedOn(line, w * 0.75) : line;
  const count = Math.max(3, Math.round(polylineLength(path) / STEP) + 1);
  let points = steady(resample(path, count), 0.9);
  const corners = cornersOf(points, w, type ? 42 : 56);
  let ending = endingOf(type, points, corners, (points.length - 1) * STEP, w);
  if (!type && (open || options.flung === false) && ending !== 'dot' && ending !== 'hook') {
    ending = 'stop';
  }
  if (options.handmade) {
    points = calm(points, corners);
  }
  points = straighten(points, corners, w, options.handmade ?? false);
  if (!open) {
    points = carryThrough(points, ending, corners, w);
  }
  const length = (points.length - 1) * STEP;
  const planned = open ? Math.max(length + w * 0.4, options.expected ?? length * 1.35) : length;

  const headingAt = (s: number) => {
    const i = clamp(Math.round(s / STEP), 0, points.length - 1);
    const r = Math.round(w * 0.25 / STEP);
    return degrees(points[Math.max(0, i - r)], points[Math.min(points.length - 1, i + r)]);
  };
  const start = length < w * 1.2 && options.heading !== undefined
    ? options.heading
    : headingAt(Math.min(length * 0.3, w * 0.9));
  const opening = openingOf(type, start, ending, planned < w * 3.2);

  const keys: Key[] = [];
  // A short stroke has no room to land, run and stop: the three grow alike.
  const small = clamp(0.8 + planned / (w * 2.6) * 0.1 - 0.02, 0.84, 1);
  const pace = Math.min(104, 62 + planned * 0.6);

  // 起筆: the brush comes down on its tip and leans into its heel.
  const body = bodyOf(start);
  switch (opening) {
    case 'level':
      keys.push({ s: 0, press: accent(0.92 * small, body.press), lean: 52, anchor: edge(body, accent(0.92 * small, body.press)), speed: 26 });
      keys.push({ s: w * 0.28, press: accent(0.94 * small, body.press), lean: 50, anchor: edge(body, accent(0.94 * small, body.press)), speed: 34 });
      break;
    case 'upright':
      keys.push({ s: 0, press: accent(1.06 * small, body.press), lean: 38, anchor: 0.42, speed: 24 });
      keys.push({ s: w * 0.3, press: accent(1.07 * small, body.press), lean: 39, anchor: 0.47, speed: 34 });
      break;
    case 'left':
      keys.push({ s: 0, press: accent(1.02 * small, body.press), lean: 46, anchor: 0.42, speed: 26 });
      keys.push({ s: w * 0.35, press: accent(1 * small, body.press), lean: 48, anchor: 0.48, speed: 42 });
      break;
    case 'flick':
      keys.push({ s: 0, press: accent(0.98 * small, body.press), lean: 48, anchor: 0.42, speed: 24 });
      keys.push({ s: w * 0.3, press: accent(0.95 * small, body.press), lean: 50, anchor: 0.5, speed: 46 });
      break;
    case 'light':
      keys.push({ s: 0, press: 0.5, lean: 54, anchor: 0.42, speed: 40 });
      keys.push({ s: w * 0.7, press: 0.52, lean: 62, anchor: 0.46, speed: pace * 0.8 });
      break;
    case 'dot':
      keys.push({ s: 0, press: 0.4, lean: 42, anchor: 0.34, speed: 40 });
      break;
  }

  // 送筆, with a stop at every 折れ.
  const hookFrom = ending === 'hook' ? corners[corners.length - 1].s : undefined;
  const turns = corners.filter(corner => corner.s !== hookFrom);
  const marks = [0, ...turns.map(corner => corner.s), hookFrom ?? planned];
  if (ending !== 'dot' && ending !== 'foot') {
    for (let i = 1; i < marks.length; i++) {
      const from = marks[i - 1];
      const to = marks[i];
      const span = to - from;
      const lead = from + Math.min(w * 1.05, span * 0.42);
      const trail = to - Math.min(w * 0.95, span * 0.42);
      const leadBody = bodyOf(headingAt(Math.min(lead + w * 0.3, length)));
      const trailBody = bodyOf(headingAt(Math.min(trail, length)));
      const lean = ending === 'sweep' && i === marks.length - 1;
      keys.push({ s: lead, ...leadBody, speed: pace });
      if (!lean && span > w * 2.6) {
        const mid = (from + to) / 2;
        const midBody = bodyOf(headingAt(Math.min(mid, length)));
        // A long upright carries the character: steady and full, where a level one may hurry.
        const upright = Math.abs(Math.sin(headingAt(Math.min(mid, length)) * Math.PI / 180)) ** 4;
        keys.push({ s: mid, ...midBody, press: midBody.press * (0.93 + 0.05 * upright), speed: pace * (1.18 - 0.36 * upright) });
      }
      if (!lean) {
        // Into the flick of 九 a level stroke swells; it does not arrive thin and stop.
        const swell = hookFrom !== undefined && i === marks.length - 1 ? Math.max(0, 0.94 - trailBody.press) : 0;
        keys.push({ s: trail, ...trailBody, press: trailBody.press + swell, speed: pace });
      }
      if (i < marks.length - 1) {
        const into = bodyOf(headingAt(Math.min(to + w * 0.6, length)));
        const press = Math.max(into.press, trailBody.press) * (1 + 0.05 * style.accent);
        keys.push({ s: to, press, lean: 46, anchor: edge(trailBody, press), speed: 30 });
      }
    }
  }

  // 収筆
  const tail = ending === 'hook' && open ? Math.max(length, hookFrom! + w * 1.6) : planned;
  const last = bodyOf(headingAt(length - w * 0.5));
  switch (ending) {
    case 'stop': {
      if (open) {
        break;
      }
      const flat = Math.abs(Math.sin(headingAt(length - w * 0.5) * Math.PI / 180)) < 0.5;
      const press = last.press * (1 + (flat ? 0.18 : 0.05) * style.accent);
      keys.push({ s: tail, press, lean: flat ? 50 : last.lean + 3, anchor: flat ? edge(last, press) : 0.5, speed: 20 });
      break;
    }
    case 'sweep': {
      // Without a type it is only the last of the stroke that says it was thrown.
      const from = type ? marks[marks.length - 2] : Math.max(marks[marks.length - 2], tail - w * 5.5);
      const span = tail - from;
      const base = bodyOf(headingAt(from + span * 0.5));
      if (rising) {
        keys.push({ s: from + span * 0.6, press: base.press * 0.95, lean: base.lean, anchor: 0.5, speed: pace * 0.9 });
        keys.push({ s: from + span * 0.85, press: base.press * 0.7, lean: base.lean + 2, anchor: 0.48, speed: pace });
        keys.push({ s: tail, press: 0.24, lean: base.lean + 4, anchor: 0.46, speed: pace * 1.2 });
        break;
      }
      keys.push({ s: from + span * 0.5, press: base.press * 0.82, lean: base.lean + 4, anchor: 0.5, speed: pace * 1.15 });
      keys.push({ s: from + span * 0.78, press: base.press * 0.5, lean: base.lean + 6, anchor: 0.49, speed: pace * 1.4 });
      keys.push({ s: tail, press: 0.08, lean: base.lean + 8, anchor: 0.48, speed: pace * 1.75 });
      break;
    }
    case 'foot': {
      const knee = kneeOf(tail, w);
      // Let up evenly while it slides out, the heel draws a level sole and the
      // tip comes down to meet it.
      keys.push({ s: knee * 0.5, press: 0.72, lean: 80, anchor: 0.4, speed: pace * 0.9 });
      keys.push({ s: knee, press: 1 + 0.1 * style.accent, lean: 94, anchor: 0.3, speed: 34 });
      keys.push({ s: knee + (tail - knee) * 0.5, press: 0.6, lean: 92, anchor: 0.3, speed: 60 });
      keys.push({ s: tail, press: 0.08, lean: 84, anchor: 0.46, speed: pace * 1.3 });
      break;
    }
    case 'hook': {
      const from = hookFrom!;
      // The tip trails the flick, whichever way that goes, or it ends blunt.
      const flick = (headingAt((from + tail) / 2 + w * 0.2) + 360) % 180;
      const lean = 48 + (flick - 48) * 0.62;
      keys.push({ s: from, press: 1.04, lean: 48, anchor: 0.55, speed: 20 });
      keys.push({ s: from + (tail - from) * 0.4, press: 0.66, lean, anchor: 0.5, speed: 60 });
      keys.push({ s: tail, press: 0.08, lean, anchor: 0.47, speed: 130 });
      break;
    }
    case 'dot': {
      const left = Math.abs(headingAt(length * 0.5)) > 90;
      keys.push({ s: tail * 0.45, press: left ? 0.7 : 0.88, lean: left ? 78 : 46, anchor: left ? 0.5 : 0.42, speed: 40 });
      keys.push({ s: tail, press: left ? 0.96 : 1.12, lean: left ? 96 : 50, anchor: 0.6, speed: 18 });
      break;
    }
  }

  keys.sort((a, b) => a.s - b.s);

  if (style.flow && ending === 'stop' && !open && options.next) {
    points = leanTo(points, options.next, w * style.flow);
  }
  const quick = options.times ? tempo(raw, options.times, points.length, type ? 0.1 : 0.2) : undefined;

  const seed = options.seed ?? 1;
  const poses: Pose[] = points.map((point, i) => {
    const s = i * STEP;
    // Breath and pulse: slow, small, and never twice the same.
    const breath = noise(s * 0.085, 3.5, seed) - 0.5 + (noise(s * 0.31, 7.5, seed) - 0.5) * 0.4;
    const drift = w * 0.045;
    return {
      x: point.x + (noise(s * 0.07, 11.5, seed) - 0.5) * drift,
      y: point.y + (noise(s * 0.07, 17.5, seed) - 0.5) * drift,
      press: Math.max(0, keyAt(keys, s, 'press')) * (1 + breath * 0.11) * (quick ? quick[Math.min(i, quick.length - 1)] : 1),
      lean: keyAt(keys, s, 'lean'),
      anchor: keyAt(keys, s, 'anchor'),
      dwell: STEP / Math.max(8, keyAt(keys, s, 'speed')),
    };
  });

  // The brush lies down in place: pressure arriving before the hand moves on.
  const first = poses[0];
  const landing = opening === 'light' || opening === 'dot' ? 6 : 18;
  const down: Pose[] = [];
  for (let i = 1; i < landing; i++) {
    const t = i / landing;
    // The tip is already where it will be; only the heel is still coming down.
    const radians = first.lean * Math.PI / 180;
    const back = (1 - t) * first.press * first.anchor * w;
    down.push({
      ...first,
      x: first.x - Math.cos(radians) * back,
      y: first.y - Math.sin(radians) * back,
      press: first.press * t,
      dwell: opening === 'light' ? 0.004 : 0.008,
    });
  }
  return [...down, ...poses];
}
