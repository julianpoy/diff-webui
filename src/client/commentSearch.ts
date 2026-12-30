import { commentId, type ReviewComment } from '../shared/reviewState.ts';
import { matcher, type Range } from '../shared/search.ts';

export interface FoundComment {
  comment: ReviewComment;
  ranges: Range[];
  code: { text: string; ranges: Range[] } | null;
}

function byId(comments: ReviewComment[], query: string): FoundComment[] {
  const ids = query
    .toUpperCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!ids.every((id) => /^C\d+$/.test(id))) return [];
  return comments
    .filter((comment) => ids.includes(commentId(comment)))
    .map((comment) => ({ comment, ranges: [], code: null }));
}

export function searchComments(
  comments: ReviewComment[],
  query: string,
): FoundComment[] {
  const find = matcher(query.trim());
  if (!find)
    return comments.map((comment) => ({ comment, ranges: [], code: null }));
  const named = byId(comments, query);
  if (named.length > 0) return named;
  return comments.flatMap((comment): FoundComment[] => {
    const ranges = find.ranges(comment.body);
    if (ranges.length > 0 || find.test(comment.path))
      return [{ comment, ranges, code: null }];
    const line = comment.snippet.find(({ text }) => find.test(text));
    if (!line) return [];
    const text = line.text.trim();
    return [{ comment, ranges, code: { text, ranges: find.ranges(text) } }];
  });
}
