import { createContext, useContext } from 'react';
import type { DiffFile, DiffHit, LineKind } from '../shared/schema.ts';
import { matcher, type Matcher, type Range } from '../shared/search.ts';
import type { LineSide } from './lineDrag.ts';

export interface FindMatch {
  path: string;
  side: LineSide;
  line: number;
  kind: LineKind;
  start: number;
  end: number;
}

export interface RemoteHits {
  hash: string;
  hits: DiffHit[];
}

export interface FindState {
  matcher: Matcher | null;
  changedOnly: boolean;
  current: FindMatch | null;
}

export const FindContext = createContext<FindState>({
  matcher: null,
  changedOnly: false,
  current: null,
});

export function useFind(): FindState {
  return useContext(FindContext);
}

export function sameMatch(a: FindMatch | null, b: FindMatch | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.path === b.path &&
    a.side === b.side &&
    a.line === b.line &&
    a.start === b.start
  );
}

export function lineMarks(
  find: Matcher | null,
  changedOnly: boolean,
  kind: LineKind,
  text: string,
): Range[] | null {
  if (!find) return null;
  if (changedOnly && kind === 'ctx') return null;
  const ranges = find.ranges(text);
  return ranges.length ? ranges : null;
}

export function diffMatches(
  files: DiffFile[],
  query: string,
  changedOnly: boolean,
  remote: Map<string, RemoteHits>,
): FindMatch[] {
  const find = matcher(query);
  if (!find) return [];
  const matches: FindMatch[] = [];
  for (const file of files) {
    if (file.deferred) {
      const loaded = remote.get(file.path);
      if (!loaded || loaded.hash !== file.hash) continue;
      for (const hit of loaded.hits) {
        if (changedOnly && hit.kind === 'ctx') continue;
        for (const [start, end] of hit.ranges)
          matches.push({
            path: file.path,
            side: hit.side,
            line: hit.line,
            kind: hit.kind,
            start,
            end,
          });
      }
      continue;
    }
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        if (changedOnly && line.kind === 'ctx') continue;
        const number = line.kind === 'del' ? line.oldNo : line.newNo;
        if (number === null) continue;
        const text = line.segs.map((segment) => segment[0]).join('');
        for (const [start, end] of find.ranges(text))
          matches.push({
            path: file.path,
            side: line.kind === 'del' ? 'old' : 'new',
            line: number,
            kind: line.kind,
            start,
            end,
          });
      }
    }
  }
  return matches;
}

export function textMatches(
  path: string,
  lines: string[],
  first: number,
  query: string,
): FindMatch[] {
  const find = matcher(query);
  if (!find) return [];
  const matches: FindMatch[] = [];
  lines.forEach((text, index) => {
    for (const [start, end] of find.ranges(text))
      matches.push({
        path,
        side: 'new',
        line: first + index,
        kind: 'ctx',
        start,
        end,
      });
  });
  return matches;
}
