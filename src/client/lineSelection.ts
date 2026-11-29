import type { CommentSide } from '../shared/reviewState.ts';

export type LineSide = Exclude<CommentSide, 'file'>;

export type SelectionOrigin = 'diff' | 'viewer';

export interface LineTarget {
  path: string;
  side: LineSide;
  line: number;
  origin: SelectionOrigin;
}

export interface LineSelection {
  path: string;
  side: LineSide;
  start: number;
  end: number;
  anchor: number;
  origin: SelectionOrigin;
}

export type PickMode = 'single' | 'extend' | 'tap';

function sameTarget(
  selection: LineSelection | null,
  target: Omit<LineTarget, 'line'>,
): selection is LineSelection {
  return Boolean(
    selection &&
    selection.path === target.path &&
    selection.side === target.side &&
    selection.origin === target.origin,
  );
}

function single(target: LineTarget): LineSelection {
  return {
    path: target.path,
    side: target.side,
    start: target.line,
    end: target.line,
    anchor: target.line,
    origin: target.origin,
  };
}

export function nextSelection(
  current: LineSelection | null,
  target: LineTarget,
  mode: PickMode,
): LineSelection | null {
  if (!sameTarget(current, target)) return single(target);
  const { line } = target;
  const isOnly = current.start === line && current.end === line;
  if (mode === 'single') return isOnly ? null : single(target);
  if (mode === 'extend')
    return {
      ...current,
      start: Math.min(current.anchor, line),
      end: Math.max(current.anchor, line),
    };
  if (isOnly) return null;
  if (line >= current.start && line <= current.end) return single(target);
  return {
    ...current,
    start: Math.min(current.start, line),
    end: Math.max(current.end, line),
  };
}

export function selectionCovers(
  selection: LineSelection | null,
  target: LineTarget,
): selection is LineSelection {
  return (
    sameTarget(selection, target) &&
    target.line >= selection.start &&
    target.line <= selection.end
  );
}

export function selectionFor(
  selection: LineSelection | null,
  path: string,
  origin: SelectionOrigin,
): LineSelection | null {
  return selection && selection.path === path && selection.origin === origin
    ? selection
    : null;
}
