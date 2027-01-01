/** What sets one way of writing apart from another, for the same strokes. */
export interface Style {
  /** Width of a plain vertical for a character of this many strokes. */
  width: (strokes: number) => number;
  /** Pressure of a level stroke against an upright one, roomy and crowded. */
  level: readonly [number, number];
  /** How much harder than its body a stroke lands, turns and stops. */
  accent: number;
  /** Footprint of the brush at pressure 1, against the width. */
  foot: readonly [length: number, width: number];
  /** How much of the stroke weight follows the room around it. */
  balance: number;
  /** Slope a level stroke climbs at: 0.11 is six degrees. */
  rise: number;
  /** How far the hand strays from the model, in kanji units. */
  loose: number;
  /** How far a stroke leans towards where the next one starts, in widths. */
  flow: number;
  /** Ink left in the brush; a small brush hardly ever runs dry. */
  wet: number;
}

/** 大筆: one big brush, a sheet of 半紙 and all the time in the world. */
export const LARGE: Style = {
  width: n => Math.min(10.4, 2.9 + 15.8 / Math.pow(n + 1.2, 0.56)),
  level: [0.78, 0.66],
  accent: 1,
  foot: [1.5, 1.04],
  balance: 1,
  rise: 0.105,
  loose: 0.35,
  flow: 0,
  wet: 1,
};

/** 小筆: the hand of a letter. Thin, even, a little quick, never pressed. */
export const LETTER: Style = {
  width: n => Math.min(5, 2.3 + 5.4 / Math.pow(n + 1.2, 0.5)),
  level: [0.8, 0.74],
  accent: 0.35,
  foot: [1.32, 1.02],
  balance: 0.55,
  rise: 0.125,
  loose: 0.9,
  flow: 0.55,
  wet: 1.25,
};

export const STYLES = { large: LARGE, letter: LETTER } as const;

export type Brush = keyof typeof STYLES;
