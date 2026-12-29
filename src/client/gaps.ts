import type { Hunk } from '../shared/schema.ts';

export interface Gap {
  start: number;
  end: number | null;
  delta: number;
}

export function first(start: number, lines: number): number {
  return lines === 0 ? start + 1 : start;
}

export function computeGaps(hunks: Hunk[], total: number | null): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 0; i <= hunks.length; i++) {
    const previous = hunks[i - 1];
    const next = hunks[i];
    const start = previous
      ? first(previous.newStart, previous.newLines) + previous.newLines
      : 1;
    if (next) {
      const end = first(next.newStart, next.newLines) - 1;
      const delta =
        first(next.oldStart, next.oldLines) -
        first(next.newStart, next.newLines);
      gaps.push({ start, end, delta });
    } else if (previous) {
      const delta =
        first(previous.oldStart, previous.oldLines) + previous.oldLines - start;
      gaps.push({ start, end: total, delta });
    } else {
      gaps.push({ start, end: 0, delta: 0 });
    }
  }
  return gaps;
}

export function headerFrom(hunk: Hunk, linesAbove: number): string {
  if (linesAbove === 0) return hunk.header;
  const range = (start: number, lines: number) =>
    `${first(start, lines) - linesAbove},${lines + linesAbove}`;
  return `@@ -${range(hunk.oldStart, hunk.oldLines)} +${range(hunk.newStart, hunk.newLines)} @@`;
}
