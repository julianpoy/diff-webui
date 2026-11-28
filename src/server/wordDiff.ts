import { diffArrays } from 'diff';

export type Marks = Array<[number, number]>;

const tokenPattern = /\w+|\s+|[^\w\s]/gu;

function tokens(text: string): string[] {
  return text.match(tokenPattern) ?? [];
}

const maxLength = 1000;

export function wordMarks(
  oldText: string,
  newText: string,
): [Marks, Marks] | null {
  if (oldText.length > maxLength || newText.length > maxLength) return null;
  if (oldText === newText) return [[], []];
  const changes = diffArrays(tokens(oldText), tokens(newText));
  const oldMarks: Marks = [];
  const newMarks: Marks = [];
  let oldOffset = 0;
  let newOffset = 0;
  let common = 0;
  for (const change of changes) {
    const length = change.value.reduce((sum, token) => sum + token.length, 0);
    if (change.added) {
      pushMark(newMarks, newOffset, newOffset + length);
      newOffset += length;
    } else if (change.removed) {
      pushMark(oldMarks, oldOffset, oldOffset + length);
      oldOffset += length;
    } else {
      if (change.value.some((token) => token.trim() !== '')) common += length;
      oldOffset += length;
      newOffset += length;
    }
  }
  const longest = Math.max(oldText.trim().length, newText.trim().length);
  if (longest > 0 && common / longest < 0.4) return null;
  return [oldMarks, newMarks];
}

function pushMark(marks: Marks, start: number, end: number) {
  if (end <= start) return;
  const last = marks[marks.length - 1];
  if (last && last[1] === start) {
    last[1] = end;
    return;
  }
  marks.push([start, end]);
}
