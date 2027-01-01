import { Point, distance, polylineLength } from '../../src/kanji/stroke/geometry';
import { Character, Hand, brushWidth, linesOf, wetness } from './character';
import { Pose, posesOf } from './gesture';
import { Box, InkLayer, Paper, Sheet } from './ink';

declare const CHARACTERS: Character[];

interface Written {
  line: Point[];
  type?: string;
  handmade: boolean;
  flung: boolean;
  seed: number;
}

const SIDE = 109;
/** Slower than a master, quick enough to keep watching. */
const DEMO_PACE = 0.62;

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = byId<HTMLCanvasElement>('sheet');
const guide = byId<HTMLElement>('guide');
const field = byId<HTMLInputElement>('kanji');
const ink = byId<HTMLInputElement>('ink');
const weight = byId<HTMLInputElement>('weight');
const traced = byId<HTMLInputElement>('traced');
const free = byId<HTMLInputElement>('free');
const status = byId<HTMLElement>('status');

const size = Math.round(Math.min(880, Math.max(480, canvas.getBoundingClientRect().width * Math.min(2, devicePixelRatio))));
const scale = size / SIDE;
canvas.width = canvas.height = size;
const context = canvas.getContext('2d', { alpha: false })!;
const image = context.createImageData(size, size);
const sheet = new Sheet(new Paper(size, scale));
const layer = new InkLayer(size, scale);

let character = CHARACTERS.find(c => c.kanji === '永') ?? CHARACTERS[0];
let model = linesOf(character);
let written: Written[] = [];
let live: { points: Point[]; times: number[]; seed: number } | undefined;
let demo = 0;
let frame = 0;
let touched: Box | undefined;

const hand = (): Hand => ({ ink: Number(ink.value), weight: Number(weight.value) });
const isFree = () => free.checked;
const strokes = () => isFree() ? 5 : character.strokes.length;
const width = () => brushWidth(strokes()) * hand().weight;
const copy = (box: Box): Box => ({ ...box });
const joined = (a: Box | undefined, b: Box): Box => a
  ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
  : copy(b);

function show(box?: Box, wet?: InkLayer): void {
  const area = box ?? { x0: 0, y0: 0, x1: size - 1, y1: size - 1 };
  if (area.x1 < area.x0) {
    return;
  }
  sheet.paint(image.data, area, wet);
  const x = Math.max(0, area.x0);
  const y = Math.max(0, area.y0);
  context.putImageData(image, 0, 0, x, y, Math.min(size, area.x1 + 1) - x, Math.min(size, area.y1 + 1) - y);
}

const posesFor = (stroke: Written): Pose[] =>
  posesOf(stroke.line, { type: stroke.type, width: width(), flung: stroke.flung, handmade: stroke.handmade, seed: stroke.seed });

function rewrite(): void {
  sheet.clear();
  written.forEach((stroke, i) => {
    layer.clear();
    layer.draw(posesFor(stroke), width(), wetness(i, hand()), stroke.seed);
    sheet.absorb(layer);
  });
  layer.clear();
  show();
  report();
}

function report(): void {
  const total = character.strokes.length;
  status.textContent = isFree()
    ? written.length ? `${written.length} ${written.length === 1 ? 'streek' : 'streken'}` : 'Schrijf wat je wilt'
    : written.length < total ? `Streek ${written.length + 1} van ${total}` : `${character.kanji} is af`;
  guide.hidden = !traced.checked || isFree();
  guide.querySelectorAll('path').forEach((path, i) => {
    path.classList.toggle('next', i === written.length);
    path.classList.toggle('done', i < written.length);
  });
}

function stopDemo(): void {
  demo++;
}

function choose(next: Character): void {
  stopDemo();
  character = next;
  model = linesOf(next);
  written = [];
  field.value = next.kanji;
  guide.innerHTML = next.strokes.map(d => `<path d="${d}"/>`).join('');
  document.querySelectorAll<HTMLButtonElement>('#examples button')
    .forEach(button => button.setAttribute('aria-pressed', String(button.textContent === next.kanji)));
  rewrite();
}

// Writing ------------------------------------------------------------------

function toSheet(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width * SIDE, y: (event.clientY - rect.top) / rect.height * SIDE };
}

const typeOf = (index: number) => isFree() ? undefined : character.types[index];

function drawLive(): void {
  frame = 0;
  if (!live || live.points.length < 2) {
    return;
  }
  const index = written.length;
  const target = isFree() ? undefined : model[index];
  const towards = target?.[Math.min(4, target.length - 1)];
  const poses = posesOf(live.points, {
    type: typeOf(index), width: width(), open: true, handmade: true, seed: live.seed,
    expected: target && polylineLength(target),
    heading: target && towards && Math.atan2(towards.y - target[0].y, towards.x - target[0].x) * 180 / Math.PI,
  });
  const before = touched;
  layer.clear();
  layer.draw(poses, width(), wetness(index, hand()), live.seed);
  touched = copy(layer.box);
  show(joined(before, touched), layer);
}

canvas.addEventListener('pointerdown', event => {
  if (live || event.button !== 0) {
    return;
  }
  if (!isFree() && written.length >= character.strokes.length) {
    return;
  }
  event.preventDefault();
  stopDemo();
  canvas.setPointerCapture(event.pointerId);
  live = { points: [toSheet(event)], times: [event.timeStamp], seed: character.kanji.codePointAt(0)! + written.length * 7 + Math.floor(Math.random() * 1000) };
  touched = undefined;
});

canvas.addEventListener('pointermove', event => {
  if (!live) {
    return;
  }
  const events = event.getCoalescedEvents?.() ?? [];
  for (const move of events.length ? events : [event]) {
    const point = toSheet(move);
    if (distance(point, live.points[live.points.length - 1]) > 0.35) {
      live.points.push(point);
      live.times.push(move.timeStamp);
    }
  }
  frame ||= requestAnimationFrame(drawLive);
});

canvas.addEventListener('pointerup', event => {
  if (!live) {
    return;
  }
  const { points, times, seed } = live;
  live = undefined;
  cancelAnimationFrame(frame);
  frame = 0;
  // Speed over the last tenth of a second, in kanji units per second.
  let from = times.length - 1;
  while (from > 0 && event.timeStamp - times[from] < 90) {
    from--;
  }
  const speed = distance(points[from], points[points.length - 1]) / Math.max(0.03, (event.timeStamp - times[from]) / 1000);
  const index = written.length;
  const stroke: Written = { line: points, type: typeOf(index), handmade: true, flung: speed > 55, seed };
  const before = touched;
  layer.clear();
  layer.draw(posesFor(stroke), width(), wetness(index, hand()), seed);
  written.push(stroke);
  sheet.absorb(layer);
  const box = joined(before, layer.box);
  layer.clear();
  show(box);
  report();
});

canvas.addEventListener('pointercancel', () => {
  live = undefined;
  layer.clear();
  show();
});

// Demonstration ------------------------------------------------------------

async function demonstrate(): Promise<void> {
  stopDemo();
  const run = demo;
  if (isFree()) {
    free.checked = false;
  }
  written = [];
  rewrite();
  const seed = character.kanji.codePointAt(0)! + Math.floor(Math.random() * 500);
  for (let i = 0; i < model.length; i++) {
    const stroke: Written = { line: model[i], type: character.types[i], handmade: false, flung: true, seed: seed + i };
    const poses = posesFor(stroke);
    const wet = wetness(i, hand());
    layer.clear();
    await new Promise<void>(done => {
      let drawn = 0;
      let clock = 0;
      let last = performance.now();
      let due = 0;
      const tick = (now: number) => {
        if (run !== demo) {
          done();
          return;
        }
        clock += Math.min(50, now - last) / 1000 * DEMO_PACE;
        last = now;
        const from = drawn;
        while (drawn < poses.length && due + poses[drawn].dwell <= clock) {
          due += poses[drawn].dwell;
          drawn++;
        }
        layer.draw(poses, width(), wet, stroke.seed, from, drawn);
        show(layer.box, layer);
        if (drawn < poses.length) {
          requestAnimationFrame(tick);
        } else {
          done();
        }
      };
      requestAnimationFrame(tick);
    });
    if (run !== demo) {
      return;
    }
    written.push(stroke);
    sheet.absorb(layer);
    layer.clear();
    report();
    await new Promise(done => setTimeout(done, 170));
    if (run !== demo) {
      return;
    }
  }
}

// Controls -----------------------------------------------------------------

byId('show').addEventListener('click', () => void demonstrate());
byId('undo').addEventListener('click', () => {
  stopDemo();
  written.pop();
  rewrite();
});
byId('clear').addEventListener('click', () => {
  stopDemo();
  written = [];
  rewrite();
});
byId('random').addEventListener('click', () => choose(CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)]));
traced.addEventListener('change', report);
free.addEventListener('change', () => {
  stopDemo();
  written = [];
  rewrite();
});
for (const slider of [ink, weight]) {
  slider.addEventListener('input', () => {
    stopDemo();
    rewrite();
  });
}
field.addEventListener('input', () => {
  const found = [...field.value].reverse().map(k => CHARACTERS.find(c => c.kanji === k)).find(Boolean);
  if (found) {
    free.checked = false;
    choose(found);
  }
});
field.addEventListener('focus', () => field.select());

byId('examples').append(...[...'永花道心風愛九鳥力書'].map(k => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = k;
  button.addEventListener('click', () => {
    free.checked = false;
    choose(CHARACTERS.find(c => c.kanji === k)!);
  });
  return button;
}));

choose(character);
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  void demonstrate();
}
