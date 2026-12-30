import { describe, expect, it } from 'vitest';
import type { Review, ReviewComment } from '../../src/shared/reviewState.ts';
import {
  defaultInstructions,
  resolveInstructions,
} from '../../src/client/reviewInstructions.ts';
import { reviewToMarkdown } from '../../src/client/reviewMarkdown.ts';
import {
  parseBody,
  suggestedLines,
  suggestionBlock,
} from '../../src/client/suggestion.ts';

const renameComment: ReviewComment = {
  id: 'one',
  path: 'src/app.ts',
  side: 'new',
  start: 3,
  end: 3,
  body: 'Rename this.',
  snippet: [{ marker: '+', text: 'const a = 1;' }],
  createdAt: 1,
  rev: null,
  number: 4,
};

const review: Review = {
  summary: '',
  comments: [renameComment],
  nextNumber: 5,
};

function markdown(instructions: string) {
  return reviewToMarkdown(review, {
    branch: 'feat/x',
    worktreeName: 'app',
    comparison: 'All uncommitted changes',
    languages: new Map([['src/app.ts', 'typescript']]),
    instructions,
    outdated: new Set<string>(),
  });
}

describe('review instructions in the copied review', () => {
  it('puts the default instructions above the review', () => {
    const text = markdown(resolveInstructions(null));
    expect(text.startsWith('These instructions come from diff-webui')).toBe(
      true,
    );
    expect(text).toContain('\n\n---\n\nReview of `feat/x`');
    expect(text.indexOf('---')).toBeLessThan(text.indexOf('Rename this.'));
  });

  it('keeps the default free of tool specific names', () => {
    expect(defaultInstructions).toContain('CLAUDE.md/AGENTS.md');
    expect(defaultInstructions).not.toMatch(/CLAUDE\.md(?!\/AGENTS\.md)/);
  });

  it('tells the agent to use the comment IDs', () => {
    expect(defaultInstructions).toContain('Refer to comments by ID');
    expect(defaultInstructions).toContain(
      '"C4, C7 (retry limits in upload and download): I suggest we..."',
    );
    expect(markdown('')).toContain('**C4: Line 3**');
  });

  it('leaves the instructions out when they are empty', () => {
    expect(markdown('  ').startsWith('Review of `feat/x`')).toBe(true);
    expect(resolveInstructions('')).toBe('');
  });
});

describe('suggested changes', () => {
  it('splits a comment body into text and suggestions', () => {
    expect(
      parseBody('Use a constant.\n```suggestion\nconst b = 2;\n```\nThanks'),
    ).toEqual([
      { type: 'text', text: 'Use a constant.' },
      { type: 'suggestion', lines: ['const b = 2;'] },
      { type: 'text', text: 'Thanks' },
    ]);
    expect(parseBody('```suggestion\nnot closed')).toEqual([
      { type: 'text', text: '```suggestion\nnot closed' },
    ]);
    expect(parseBody('```suggestion\n```')).toEqual([
      { type: 'suggestion', lines: [] },
    ]);
  });

  it('uses a longer fence when the code holds backticks', () => {
    const block = suggestionBlock(['const s = ```;']);
    expect(block).toBe('````suggestion\nconst s = ```;\n````');
    expect(parseBody(block)).toEqual([
      { type: 'suggestion', lines: ['const s = ```;'] },
    ]);
  });

  it('starts a suggestion from the lines that are in the new file', () => {
    expect(
      suggestedLines([
        { marker: '-', text: 'old' },
        { marker: '+', text: 'new' },
        { marker: ' ', text: 'same' },
      ]),
    ).toEqual(['new', 'same']);
  });

  it('exports a suggestion as a replacement for the lines', () => {
    const text = reviewToMarkdown(
      {
        summary: '',
        comments: [
          {
            id: 'two',
            path: 'src/app.ts',
            side: 'new',
            start: 3,
            end: 3,
            body: 'Use b.\n```suggestion\nconst b = 1;\n```',
            snippet: [{ marker: '+', text: 'const a = 1;' }],
            createdAt: 1,
            rev: null,
            number: 1,
          },
        ],
        nextNumber: 2,
      },
      {
        branch: 'feat/x',
        worktreeName: 'app',
        comparison: 'All uncommitted changes',
        languages: new Map([['src/app.ts', 'typescript']]),
        instructions: '',
        outdated: new Set<string>(),
      },
    );
    expect(text).toContain(
      'Use b.\n\nSuggested change: replace the lines shown above with exactly this:\n```ts\nconst b = 1;\n```',
    );
    expect(text).not.toContain('```suggestion');
  });
});

describe('outdated comments in the copied review', () => {
  it('says the code changed and shows it as it was', () => {
    const text = reviewToMarkdown(review, {
      branch: 'feat/x',
      worktreeName: 'app',
      comparison: 'All uncommitted changes',
      languages: new Map(),
      instructions: '',
      outdated: new Set(['one']),
    });
    expect(text).toContain(
      '**C4: Line 3, outdated: this code has changed since the comment was written, and the code below shows how it was**',
    );
    expect(text).toContain('+const a = 1;');
  });
});

describe('comments on an older version', () => {
  it('names the commit the lines belong to', () => {
    const text = reviewToMarkdown(
      {
        summary: '',
        comments: [{ ...renameComment, rev: 'a'.repeat(40) }],
        nextNumber: 5,
      },
      {
        branch: 'feat/x',
        worktreeName: 'app',
        comparison: 'All uncommitted changes',
        languages: new Map(),
        instructions: '',
        outdated: new Set<string>(),
      },
    );
    expect(text).toContain(
      `**C4: Line 3 in the file as it was at commit ${'a'.repeat(12)}**`,
    );
  });
});
