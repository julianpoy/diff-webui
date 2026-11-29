import type { Review, ReviewComment } from '../shared/reviewState.ts';

export interface ReviewContext {
  branch: string | null;
  worktreeName: string;
  comparison: string;
  languages: Map<string, string | null>;
  instructions: string;
}

const fenceLanguages: Record<string, string> = {
  typescript: 'ts',
  javascript: 'js',
  shellscript: 'sh',
  python: 'py',
};

function lineLabel(comment: ReviewComment): string {
  if (comment.side === 'file') return 'Whole file';
  const range =
    comment.start === comment.end
      ? `Line ${comment.start}`
      : `Lines ${comment.start}-${comment.end}`;
  return comment.side === 'old'
    ? `${range} (removed lines, old numbering)`
    : range;
}

function fence(snippet: ReviewComment['snippet'], lang: string | null): string {
  const body = snippet.map((line) => `${line.marker}${line.text}`).join('\n');
  const longestRun = Math.max(
    2,
    ...(body.match(/`+/g) ?? []).map((run) => run.length),
  );
  const ticks = '`'.repeat(longestRun + 1);
  const tag = lang ? (fenceLanguages[lang] ?? lang) : '';
  return `${ticks}diff${tag ? ` ${tag}` : ''}\n${body}\n${ticks}`;
}

export function reviewToMarkdown(
  review: Review,
  context: ReviewContext,
): string {
  const where = context.branch
    ? `\`${context.branch}\``
    : `the \`${context.worktreeName}\` worktree`;
  const parts: string[] = [];
  const instructions = context.instructions.trim();
  if (instructions) parts.push(instructions, '---');
  parts.push(`Review of ${where} (${context.comparison}).`);
  const summary = review.summary.trim();
  if (summary) parts.push(summary);
  if (review.comments.length > 0) {
    parts.push('Please address these comments:');
    const byPath = new Map<string, ReviewComment[]>();
    for (const comment of review.comments) {
      const list = byPath.get(comment.path) ?? [];
      list.push(comment);
      byPath.set(comment.path, list);
    }
    for (const [path, comments] of byPath) {
      const sorted = [...comments].sort((a, b) => {
        if (a.side === 'file' || b.side === 'file')
          return a.side === 'file' ? -1 : 1;
        return a.start - b.start;
      });
      const section = [`### \`${path}\``];
      for (const comment of sorted) {
        const lines = [`**${lineLabel(comment)}**`];
        if (comment.snippet.length > 0)
          lines.push(
            fence(comment.snippet, context.languages.get(path) ?? null),
          );
        lines.push(comment.body.trim());
        section.push(lines.join('\n'));
      }
      parts.push(section.join('\n\n'));
    }
  }
  return parts.join('\n\n') + '\n';
}
