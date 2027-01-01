import { Point, distance, polylineLength } from '../../src/kanji/stroke/geometry';
import { Hand, Model, Skeleton, modelOf, modelPoses, wetness, writeCharacter } from '../../src/kanji/brush/character';
import { Pose, posesOf } from '../../src/kanji/brush/gesture';
import { Box, InkLayer, Paper, Sheet } from '../../src/kanji/brush/ink';
import { LARGE, LETTER } from '../../src/kanji/brush/style';

interface Character extends Skeleton {
  kanji: string;
}

declare const CHARACTERS: Character[];

interface Written {
  line: Point[];
  /** The stroke of the model this is, unless it was written freely. */
  index?: number;
  times?: number[];
  handmade: boolean;
  flung: boolean;
  seed: number;
}

const SIDE = 109;
/** Slower than a master, quick enough to keep watching. */
const DEMO_PACE = 0.8;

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
let model: Model;
let written: Written[] = [];
let live: { points: Point[]; times: number[]; seed: number } | undefined;
let demo = 0;
let showing = false;
let frame = 0;
let touched: Box | undefined;

const letter = byId<HTMLInputElement>('letter');
const hand = (): Hand => ({ style: letter.checked ? LETTER : LARGE, ink: Number(ink.value), weight: Number(weight.value) });
const isFree = () => free.checked;
const widthFor = (index?: number) => index === undefined
  ? hand().style.width(5) * hand().weight
  : model.width * model.weights[index];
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

/** What a stroke of the model passes on to the hand that writes it. */
const known = (index?: number) => index === undefined ? {} : {
  type: model.types[index], crowd: model.crowd, next: model.lines[index + 1]?.[0],
};

const posesFor = (stroke: Written): Pose[] => stroke.handmade
  ? posesOf(stroke.line, {
    ...known(stroke.index), width: widthFor(stroke.index), style: hand().style,
    flung: stroke.flung, handmade: true, times: stroke.times, seed: stroke.seed,
  })
  : modelPoses(model, hand(), stroke.index!, stroke.seed - stroke.index!);

function put(stroke: Written, position: number): void {
  layer.clear();
  layer.draw(posesFor(stroke), widthFor(stroke.index), wetness(position, hand()), stroke.seed, 0, undefined, hand().style);
}

function rewrite(): void {
  sheet.clear();
  written.forEach((stroke, i) => {
    put(stroke, i);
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
  // An SVG has the attribute but not the property.
  guide.toggleAttribute('hidden', !traced.checked || isFree());
  guide.querySelectorAll('path').forEach((path, i) => {
    path.classList.toggle('next', i === written.length);
    path.classList.toggle('done', i < written.length);
  });
}

function stopDemo(): void {
  demo++;
  showing = false;
}

function remodel(): void {
  model = modelOf(character, hand(), character.kanji.codePointAt(0)!);
  guide.innerHTML = model.lines
    .map(line => `<path d="M${line.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}"/>`).join('');
}

function choose(next: Character): void {
  stopDemo();
  character = next;
  written = [];
  field.value = next.kanji;
  remodel();
  document.querySelectorAll<HTMLButtonElement>('#examples button')
    .forEach(button => button.setAttribute('aria-pressed', String(button.textContent === next.kanji)));
  rewrite();
}

// Writing ------------------------------------------------------------------

function toSheet(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width * SIDE, y: (event.clientY - rect.top) / rect.height * SIDE };
}

function drawLive(): void {
  frame = 0;
  if (!live || live.points.length < 2) {
    return;
  }
  const index = written.length;
  const at = isFree() ? undefined : index;
  const target = isFree() ? undefined : model.lines[index];
  const towards = target?.[Math.min(4, target.length - 1)];
  const poses = posesOf(live.points, {
    ...known(at), width: widthFor(at), style: hand().style, times: live.times, open: true, handmade: true, seed: live.seed,
    expected: target && polylineLength(target),
    heading: target && towards && Math.atan2(towards.y - target[0].y, towards.x - target[0].x) * 180 / Math.PI,
  });
  const before = touched;
  layer.clear();
  layer.draw(poses, widthFor(at), wetness(index, hand()), live.seed, 0, undefined, hand().style);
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
  const stroke: Written = { line: points, index: isFree() ? undefined : index, times, handmade: true, flung: speed > 55, seed };
  const before = touched;
  put(stroke, index);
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
  showing = true;
  if (isFree()) {
    free.checked = false;
  }
  written = [];
  rewrite();
  const seed = character.kanji.codePointAt(0)! + Math.floor(Math.random() * 500);
  for (let i = 0; i < model.lines.length; i++) {
    const stroke: Written = { line: model.lines[i], index: i, handmade: false, flung: true, seed: seed + i };
    const poses = posesFor(stroke);
    const wet = wetness(i, hand());
    layer.clear();
    layer.fresh();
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
        clock += Math.min(100, now - last) / 1000 * DEMO_PACE;
        last = now;
        const from = drawn;
        while (drawn < poses.length && due + poses[drawn].dwell <= clock) {
          due += poses[drawn].dwell;
          drawn++;
        }
        layer.draw(poses, widthFor(i), wet, stroke.seed, from, drawn, hand().style);
        show(layer.fresh(), layer);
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
  showing = false;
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
function restyle(): void {
  stopDemo();
  remodel();
  rewrite();
  compare();
}
for (const control of [ink, weight]) {
  control.addEventListener('input', restyle);
}
for (const choice of document.querySelectorAll('input[name=style]')) {
  choice.addEventListener('change', () => {
    const wrote = showing || written.length > 0 && !written.some(stroke => stroke.handmade);
    restyle();
    if (wrote) {
      void demonstrate();
    }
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

byId('examples').append(...[...'永花新道心風愛九力書'].map(k => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = k;
  button.addEventListener('click', () => {
    free.checked = false;
    choose(CHARACTERS.find(c => c.kanji === k)!);
  });
  return button;
}));

// Overview -----------------------------------------------------------------

const CELL = 264;
const cellPaper = new Paper(CELL, CELL / SIDE, 8);
const cellLayer = new InkLayer(CELL, CELL / SIDE);
const words = byId<HTMLInputElement>('words');
const bands = [...document.querySelectorAll<HTMLElement>('.band')];
let comparing = 0;
let inView = false;

/** The same characters at every weight, a few at a time so writing goes on meanwhile. */
function compare(): void {
  const run = ++comparing;
  const shown = [...words.value].map(k => CHARACTERS.find(c => c.kanji === k)).filter(c => !!c).slice(0, 12);
  const jobs: (() => void)[] = [];
  for (const band of bands) {
    const mine = Number(band.dataset['weight']);
    band.querySelector('button')!.setAttribute('aria-pressed', String(Math.abs(mine - Number(weight.value)) < 0.01));
    const row = band.querySelector('.cells')!;
    while (row.children.length > shown.length) {
      row.lastElementChild!.remove();
    }
    shown.forEach((entry, i) => {
      let cell = row.children[i] as HTMLCanvasElement | undefined;
      if (!cell) {
        cell = document.createElement('canvas');
        cell.width = cell.height = CELL;
        row.append(cell);
      }
      const target = cell;
      jobs.push(() => {
        const own = new Sheet(cellPaper);
        writeCharacter(own, cellLayer, entry, { ...hand(), weight: mine }, entry.kanji.codePointAt(0)!);
        const pixels = target.getContext('2d')!.createImageData(CELL, CELL);
        own.paint(pixels.data);
        target.getContext('2d')!.putImageData(pixels, 0, 0);
      });
    });
  }
  const work = () => {
    if (run !== comparing || !inView) {
      return;
    }
    jobs.shift()?.();
    if (jobs.length) {
      setTimeout(work, live || showing ? 90 : 12);
    }
  };
  setTimeout(work, 250);
}

const sight = new IntersectionObserver(([entry]) => {
  const arrived = entry.isIntersecting && !inView;
  inView = entry.isIntersecting;
  if (arrived) {
    compare();
  }
}, { rootMargin: '120px' });
sight.observe(byId('overview').querySelector('.band')!);

words.addEventListener('input', compare);
for (const band of bands) {
  band.querySelector('button')!.addEventListener('click', () => {
    weight.value = band.dataset['weight']!;
    restyle();
  });
}

choose(character);
compare();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  void demonstrate();
}
