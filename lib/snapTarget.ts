/**
 * Where a dragged row comes to rest: the step nearest to where the throw would
 * carry it. `v` is the scroll speed at release, in px/ms. A clear flick always
 * moves at least one step, even on a row of full-width photos.
 */
export function snapTarget(points: number[], from: number, now: number, v: number): number {
  const nearest = (x: number) => points.reduce((best, p) => (Math.abs(p - x) < Math.abs(best - x) ? p : best), points[0] ?? x);
  const start = nearest(from);
  const target = nearest(now + v * 200);
  if (target !== start || Math.abs(v) < 0.3) return target;
  const onward = points.filter((p) => (v > 0 ? p > start : p < start));
  return onward.length === 0 ? target : v > 0 ? Math.min(...onward) : Math.max(...onward);
}
