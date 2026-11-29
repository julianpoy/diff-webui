import { diffEnds } from '../shared/layers.ts';
import type { AnchorRequest, Anchors } from '../shared/schema.ts';
import {
  assertListed,
  readSide,
  RequestError,
  sideContext,
  type DiffParams,
} from './diff.ts';

export function locateLines(
  lines: string[],
  want: string[],
  start: number,
): number | null {
  if (want.length === 0) return null;
  const matchesAt = (index: number) =>
    index >= 0 &&
    index + want.length <= lines.length &&
    want.every((line, offset) => lines[index + offset] === line);
  if (matchesAt(start - 1)) return start;
  let best: number | null = null;
  for (let index = 0; index + want.length <= lines.length; index++) {
    if (!matchesAt(index)) continue;
    const line = index + 1;
    if (best === null || Math.abs(line - start) < Math.abs(best - start))
      best = line;
  }
  return best;
}

function splitLines(content: Buffer): string[] {
  const text = content.toString('utf8');
  const lines = text.split('\n');
  if (text.endsWith('\n')) lines.pop();
  return lines.map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

export async function locateComments(
  params: DiffParams,
  comments: AnchorRequest['comments'],
): Promise<Anchors> {
  const ctx = await sideContext(params);
  const ends = diffEnds(params.layers);
  const contents = new Map<string, Promise<string[] | null>>();
  const linesOf = (side: 'old' | 'new', path: string) => {
    const key = `${side}\0${path}`;
    let pending = contents.get(key);
    if (!pending) {
      const end =
        side === 'old' ? (ends?.from ?? 'head') : (ends?.to ?? 'worktree');
      pending = (async () => {
        try {
          if (end === 'worktree') await assertListed(params.cwd, path);
          const content = await readSide(params.cwd, end, path, ctx);
          return content ? splitLines(content) : null;
        } catch (error) {
          if (error instanceof RequestError) return null;
          throw error;
        }
      })();
      contents.set(key, pending);
    }
    return pending;
  };
  const anchors: Anchors = {};
  for (const comment of comments) {
    const lines = await linesOf(comment.side, comment.path);
    const start = lines
      ? locateLines(lines, comment.lines, comment.start)
      : null;
    anchors[comment.id] =
      start === null ? null : { start, end: start + comment.lines.length - 1 };
  }
  return anchors;
}
