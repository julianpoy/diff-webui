import { caseSensitive, matcher, type Range } from '../shared/search.ts';

export interface FuzzyMatch {
  score: number;
  ranges: Range[];
}

const hit = 16;
const boundary = 10;
const inName = 4;
const consecutive = 12;
const gapStart = 6;
const gapStep = 0.2;

function isUpper(code: number): boolean {
  return code >= 65 && code <= 90;
}

function isWord(code: number): boolean {
  return (
    isUpper(code) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57)
  );
}

function startsWord(path: string, index: number): boolean {
  if (index === 0) return true;
  const before = path.charCodeAt(index - 1);
  return (
    !isWord(before) || (isUpper(path.charCodeAt(index)) && !isUpper(before))
  );
}

function contains(text: string, term: string): boolean {
  let from = 0;
  for (const char of term) {
    const index = text.indexOf(char, from);
    if (index === -1) return false;
    from = index + char.length;
  }
  return true;
}

function matchTerm(
  path: string,
  text: string,
  term: string,
): { score: number; positions: number[] } | null {
  if (!contains(text, term)) return null;
  const nameStart = path.lastIndexOf('/') + 1;
  let previous: number[] = [];
  const cameFrom: number[][] = [];
  for (let row = 0; row < term.length; row++) {
    const scores: number[] = [];
    const from: number[] = [];
    let best = row === 0 ? 0 : -Infinity;
    let bestAt = -1;
    for (let index = 0; index < text.length; index++) {
      if (row > 0 && index > 1) {
        const candidate = (previous[index - 2] ?? -Infinity) - gapStart;
        best -= gapStep;
        if (candidate > best) {
          best = candidate;
          bestAt = index - 2;
        }
      }
      if (text[index] !== term[row]) {
        scores.push(-Infinity);
        from.push(-1);
        continue;
      }
      const adjacent =
        row > 0 && index > 0
          ? (previous[index - 1] ?? -Infinity) + consecutive
          : -Infinity;
      const next = adjacent >= best;
      scores.push(
        (next ? adjacent : best) +
          hit +
          (startsWord(path, index) ? boundary : 0) +
          (index >= nameStart ? inName : 0),
      );
      from.push(next ? index - 1 : bestAt);
    }
    previous = scores;
    cameFrom.push(from);
  }
  let end = -1;
  let score = -Infinity;
  previous.forEach((value, index) => {
    if (value > score) {
      score = value;
      end = index;
    }
  });
  if (end === -1) return null;
  const positions: number[] = [];
  for (let row = term.length - 1; row >= 0 && end >= 0; row--) {
    positions.unshift(end);
    end = cameFrom[row]?.[end] ?? -1;
  }
  return { score, positions };
}

function toRanges(positions: number[]): Range[] {
  const ranges: Range[] = [];
  for (const position of [...new Set(positions)].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && last[1] === position) last[1] = position + 1;
    else ranges.push([position, position + 1]);
  }
  return ranges;
}

export function fuzzyMatch(path: string, query: string): FuzzyMatch | null {
  const sensitive = caseSensitive(query);
  const text = sensitive ? path : path.toLowerCase();
  if (text.length !== path.length) return null;
  let score = 0;
  const positions: number[] = [];
  for (const term of query.split(/\s+/).filter(Boolean)) {
    const match = matchTerm(path, text, sensitive ? term : term.toLowerCase());
    if (!match) return null;
    score += match.score;
    positions.push(...match.positions);
  }
  return { score, ranges: toRanges(positions) };
}

export interface FoundFile {
  path: string;
  ranges: Range[];
}

const changedBonus = 8;

export function matchPaths(
  paths: Iterable<string>,
  changed: ReadonlySet<string>,
  query: string,
): FoundFile[] {
  const find = matcher(query);
  if (!find) return [];
  return [...new Set([...changed, ...paths])]
    .flatMap((path) => {
      const ranges = find.ranges(path);
      const last = ranges.at(-1);
      if (!last) return [];
      return [{ path, ranges, named: last[1] > path.lastIndexOf('/') + 1 }];
    })
    .sort((a, b) => Number(b.named) - Number(a.named))
    .map(({ path, ranges }) => ({ path, ranges }));
}

export function findFiles(
  paths: Iterable<string>,
  changed: ReadonlySet<string>,
  query: string,
): FoundFile[] {
  const all = [...new Set([...changed, ...paths])];
  if (!query.trim()) return all.map((path) => ({ path, ranges: [] }));
  return all
    .flatMap((path) => {
      const match = fuzzyMatch(path, query);
      if (!match) return [];
      const bonus = changed.has(path) ? changedBonus : 0;
      return [{ path, ranges: match.ranges, score: match.score + bonus }];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.path.length - b.path.length ||
        a.path.localeCompare(b.path),
    )
    .map(({ path, ranges }) => ({ path, ranges }));
}
