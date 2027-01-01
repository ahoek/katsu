import { Point, distance } from '../stroke/geometry';

/** A point as a hand drew it: `t` is when, in milliseconds. */
export interface DrawnPoint extends Point {
  t?: number;
}

/** How far back to look for whether the brush was still moving as it left. */
const LEAVING_MS = 90;

/** Kanji units per second above which a stroke was thrown, not put down. */
const THROWN = 55;

export const timesOf = (points: readonly DrawnPoint[]): number[] | undefined =>
  points.every(point => point.t !== undefined) ? points.map(point => point.t!) : undefined;

/** Did the hand leave the paper in full swing, as it does for a はらい? */
export function isFlung(points: readonly DrawnPoint[]): boolean {
  const times = timesOf(points);
  if (!times || points.length < 2) {
    return false;
  }
  const end = times.length - 1;
  let from = end;
  while (from > 0 && times[end] - times[from] < LEAVING_MS) {
    from--;
  }
  return distance(points[from], points[end]) / Math.max(0.03, (times[end] - times[from]) / 1000) > THROWN;
}
