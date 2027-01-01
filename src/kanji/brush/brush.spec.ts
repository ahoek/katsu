import strokeData from '../../assets/data/kanji/strokes.json';
import { polylineLength } from '../stroke/geometry';
import { flattenPath } from '../stroke/svg-path';
import { StrokeMatcher } from '../stroke/stroke-matcher';
import { Hand, modelOf, modelPoses } from './character';
import { posesOf } from './gesture';
import { isFlung } from './handwriting';
import { InkLayer, Paper, Sheet } from './ink';
import { leant } from './layout';
import { STYLES } from './style';

const hands: [string, Hand][] = Object.entries(STYLES).map(([name, style]) => [name, { style, ink: 0.85, weight: 1 }]);

describe('the brush', () => {
  // The pad shows the character as the brush composes it, and the matcher still
  // judges against KanjiVG. Tracing what is shown has to be right.
  it.each(hands)('lays every stroke of the deck where the matcher accepts it: %s', (_, hand) => {
    const refused: string[] = [];
    for (const character of strokeData.characters) {
      const { lines } = modelOf(character, hand, 1);
      const matcher = new StrokeMatcher(character.strokes);
      lines.forEach((line, i) => {
        if (matcher.match(line, i, lines.slice(0, i)).result !== 'correct') {
          refused.push(`${character.kanji}${i + 1}`);
        }
      });
    }
    expect(refused).toEqual([]);
  });

  // Each kanji that brings a type not seen before it: all of them, in little time.
  const seen = new Set<string>();
  const everyType = strokeData.characters.filter(({ types }) => {
    const fresh = types.some(type => !seen.has(type));
    types.forEach(type => seen.add(type));
    return fresh;
  });

  it.each(hands)('plans every type of stroke without a gap in it: %s', (_, hand) => {
    const broken: string[] = [];
    for (const character of everyType) {
      const model = modelOf(character, hand, 1);
      model.lines.forEach((line, i) => {
        const poses = modelPoses(model, hand, i, 1);
        const sound = poses.every(pose =>
          [pose.x, pose.y, pose.press, pose.lean, pose.anchor, pose.dwell].every(Number.isFinite));
        if (poses.length < 2 || !sound) {
          broken.push(`${character.kanji}${i + 1}`);
        }
      });
    }
    expect(broken).toEqual([]);
  });

  const kanji = (name: string) => strokeData.characters.find(character => character.kanji === name)!;
  const posesFor = (name: string, index: number, hand: Hand) => modelPoses(modelOf(kanji(name), hand, 1), hand, index, 1);

  it.each(hands)('flicks the hook of 手 up, not down: %s', (_, hand) => {
    const poses = posesFor('手', 3, hand);
    expect(poses.at(-1)!.y).toBeLessThan(poses.at(-12)!.y);
  });

  it.each(hands)('stands 人 on both its feet: %s', (_, hand) => {
    const left = posesFor('人', 0, hand).at(-1)!;
    const right = posesFor('人', 1, hand).at(-1)!;
    expect(Math.abs(left.y - right.y)).toBeLessThan(5);
  });

  it.each(hands)('keeps every stroke on the sheet: %s', (_, hand) => {
    for (const name of '十中千牛申') {
      const model = modelOf(kanji(name), hand, 1);
      const last = model.lines.length - 1;
      const end = modelPoses(model, hand, last, 1).at(-1)!;
      expect(end.y + model.width * model.weights[last] * 0.6).toBeLessThan(109);
    }
  });

  it('slides the ㇏ of 人 up its ㇒, but leaves the one of 夫 on the crossing', () => {
    const moved = (name: string) => {
      const { strokes, types } = kanji(name);
      const lines = strokes.map(d => flattenPath(d, 24));
      return lines.at(-1)![0].y - leant(lines, types).at(-1)![0].y;
    };
    expect(moved('人')).toBeGreaterThan(4);
    expect(moved('夫')).toBe(0);
  });

  it('knows a type for every stroke', () => {
    for (const { strokes, types } of [...strokeData.characters, ...strokeData.radicals]) {
      expect(types.filter(Boolean).length).toBe(strokes.length);
    }
  });

  it('leaves ink along the stroke and none elsewhere', () => {
    const size = 109;
    const sheet = new Sheet(new Paper(size, 1));
    const layer = new InkLayer(size, 1);
    const line = [{ x: 20, y: 50 }, { x: 90, y: 47 }];
    layer.draw(posesOf(line, { width: 9 }), 9, 1, 1);
    sheet.absorb(layer);

    expect(sheet.cover[49 * size + 55]).toBeGreaterThan(0.9);
    expect(sheet.cover[80 * size + 55]).toBe(0);
  });

  it('tells a thrown stroke from one that was put down', () => {
    const swing = Array.from({ length: 20 }, (_, i) => ({ x: i * 2, y: i * 2, t: i * 10 }));
    const rest = [...swing, { x: 38, y: 38, t: 400 }];

    expect(isFlung(swing)).toBe(true);
    expect(isFlung(rest)).toBe(false);
    expect(isFlung(swing.map(({ x, y }) => ({ x, y })))).toBe(false);
    expect(polylineLength(swing)).toBeGreaterThan(50);
  });
});
