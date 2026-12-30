import { describe, expect, it } from 'vitest';
import { searchComments } from '../../src/client/commentSearch.ts';
import type { ReviewComment } from '../../src/shared/reviewState.ts';

function comment(
  number: number,
  path: string,
  body: string,
  code: string,
): ReviewComment {
  return {
    id: `id-${number}`,
    path,
    side: 'new',
    start: 1,
    end: 1,
    body,
    snippet: [{ marker: '+', text: code }],
    createdAt: number,
    rev: null,
    number,
  };
}

const comments = [
  comment(1, 'src/upload.ts', 'Raise the retry limit.', '  retries: 3,'),
  comment(4, 'src/download.ts', 'Same limit here.', '  const c4 = 1;'),
  comment(14, 'docs/readme.md', 'Fix the Typo.', 'Uplaod files'),
];

function found(query: string): number[] {
  return searchComments(comments, query).map((item) => item.comment.number);
}

describe('searchComments', () => {
  it('shows every comment without a query', () => {
    expect(found('')).toEqual([1, 4, 14]);
    expect(found('  ')).toEqual([1, 4, 14]);
  });

  it('finds comments by their exact IDs', () => {
    expect(found('C4')).toEqual([4]);
    expect(found('c1')).toEqual([1]);
    expect(found('C14, C1')).toEqual([1, 14]);
    expect(found('C99')).toEqual([]);
  });

  it('finds text in the comment, the path and the code', () => {
    expect(found('limit')).toEqual([1, 4]);
    expect(found('Typo')).toEqual([14]);
    expect(found('download')).toEqual([4]);
    expect(found('retries')).toEqual([1]);
    expect(found('nothing')).toEqual([]);
  });

  it('shows the code line when only the code matches', () => {
    const [item] = searchComments(comments, 'retries');
    expect(item?.code).toEqual({ text: 'retries: 3,', ranges: [[0, 7]] });
    expect(searchComments(comments, 'retry')[0]).toMatchObject({
      ranges: [[10, 15]],
      code: null,
    });
  });
});
