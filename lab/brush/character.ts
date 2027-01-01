import { Point, polylineLength } from '../../src/kanji/stroke/geometry';
import { flattenPath } from '../../src/kanji/stroke/svg-path';
import { Pose, posesOf } from './gesture';
import { InkLayer, Sheet } from './ink';

export interface Character {
  kanji: string;
  strokes: string[];
  types: string[];
}

/** The brush is held finer the more strokes have to share the square. */
export function brushWidth(strokes: number): number {
  return Math.min(10.4, 4.1 + 15.5 / Math.pow(strokes + 1.2, 0.62));
}

export interface Hand {
  /** Ink in the brush as it is dipped; 1 is well loaded. */
  ink: number;
  weight: number;
}

/** Ink left for stroke `index`: the brush is dipped again every few strokes. */
export function wetness(index: number, hand: Hand): number {
  return hand.ink * (1 - (index % 5) * 0.07);
}

export const linesOf = (character: Character): Point[][] => character.strokes.map(d => flattenPath(d, 24));

export function writeStroke(
  sheet: Sheet, layer: InkLayer, line: readonly Point[], type: string | undefined,
  index: number, strokes: number, hand: Hand, seed: number,
): Pose[] {
  const width = brushWidth(strokes) * hand.weight;
  const poses = posesOf(line, { type, width, seed: seed + index });
  layer.clear();
  layer.draw(poses, width, wetness(index, hand), seed + index);
  sheet.absorb(layer);
  return poses;
}

export { polylineLength };
