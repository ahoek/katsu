import { Point } from '../stroke/geometry';
import { flattenPath } from '../stroke/svg-path';
import { Pose, posesOf } from './gesture';
import { InkLayer, Sheet } from './ink';
import { climbOf, composed, leant, swung, weightsOf } from './layout';
import { Style } from './style';

/** The strokes as KanjiVG has them, with the type of each: ㇐, ㇚, ㇏. */
export interface Skeleton {
  strokes: readonly string[];
  types: readonly string[];
}

export interface Hand {
  style: Style;
  /** Ink in the brush as it is dipped; 1 is well loaded. */
  ink: number;
  weight: number;
}

/** A character as this hand is going to write it. */
export interface Model {
  lines: Point[][];
  types: readonly string[];
  weights: number[];
  width: number;
  crowd: number;
  climb: number;
}

/** Ink left for stroke `index`: the brush is dipped again every few strokes. */
export function wetness(index: number, hand: Hand): number {
  return Math.min(1.15, hand.ink * hand.style.wet) * (1 - (index % 5) * 0.045);
}

export function modelOf(character: Skeleton, hand: Hand, seed: number): Model {
  const flat = character.strokes.map(d => flattenPath(d, 24));
  const climb = climbOf(flat, hand.style);
  const lines = composed(swung(leant(flat, character.types), character.types), climb, hand.style, seed);
  const width = hand.style.width(lines.length) * hand.weight;
  return {
    lines,
    types: character.types,
    weights: weightsOf(lines, width, hand.style),
    width,
    climb,
    crowd: Math.min(1, Math.max(0, (lines.length - 5) / 9)),
  };
}

export const modelPoses = (model: Model, hand: Hand, index: number, seed: number): Pose[] =>
  posesOf(model.lines[index], {
    type: model.types[index],
    width: model.width * model.weights[index],
    style: hand.style,
    crowd: model.crowd,
    next: model.lines[index + 1]?.[0],
    seed: seed + index,
  });

export function writeCharacter(sheet: Sheet, layer: InkLayer, character: Skeleton, hand: Hand, seed: number): void {
  const model = modelOf(character, hand, seed);
  model.lines.forEach((_, i) => {
    layer.clear();
    const width = model.width * model.weights[i];
    layer.draw(modelPoses(model, hand, i, seed), width, wetness(i, hand), seed + i, 0, undefined, hand.style);
    sheet.absorb(layer);
  });
  layer.clear();
}
