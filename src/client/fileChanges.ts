import type { DiffLine, Hunk, Segment } from '../shared/schema.ts';
import { first } from './gaps.ts';

export interface FileChanges {
  added: Map<number, Segment[]>;
  removed: Map<number, DiffLine[]>;
}

export const noChanges: FileChanges = { added: new Map(), removed: new Map() };

function textOf(segs: Segment[]): string {
  return segs.map(([text]) => text).join('');
}

export function fileChanges(hunks: Hunk[]): FileChanges {
  const added = new Map<number, Segment[]>();
  const removed = new Map<number, DiffLine[]>();
  for (const hunk of hunks) {
    let next = first(hunk.newStart, hunk.newLines);
    for (const line of hunk.lines) {
      if (line.kind === 'del') {
        const list = removed.get(next) ?? [];
        list.push(line);
        removed.set(next, list);
        continue;
      }
      if (line.newNo === null) continue;
      if (line.kind === 'add') added.set(line.newNo, line.segs);
      next = line.newNo + 1;
    }
  }
  return { added, removed };
}

export function changesFit(changes: FileChanges, texts: string[]): boolean {
  for (const [line, segs] of changes.added) {
    if (line <= texts.length && texts[line - 1] !== textOf(segs)) return false;
  }
  return true;
}
