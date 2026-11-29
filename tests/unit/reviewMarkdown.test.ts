import { describe, expect, it } from 'vitest';
import {
  defaultInstructions,
  resolveInstructions,
} from '../../src/client/reviewInstructions.ts';
import { reviewToMarkdown } from '../../src/client/reviewMarkdown.ts';

const review = {
  summary: '',
  comments: [
    {
      id: 'one',
      path: 'src/app.ts',
      side: 'new' as const,
      start: 3,
      end: 3,
      body: 'Rename this.',
      snippet: [{ marker: '+' as const, text: 'const a = 1;' }],
      createdAt: 1,
    },
  ],
};

function markdown(instructions: string) {
  return reviewToMarkdown(review, {
    branch: 'feat/x',
    worktreeName: 'app',
    comparison: 'All uncommitted changes',
    languages: new Map([['src/app.ts', 'typescript']]),
    instructions,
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
    expect(defaultInstructions).toContain(
      'ignore their posted order and do not reference it',
    );
  });

  it('leaves the instructions out when they are empty', () => {
    expect(markdown('  ').startsWith('Review of `feat/x`')).toBe(true);
    expect(resolveInstructions('')).toBe('');
  });
});
