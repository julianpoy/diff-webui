import {
  commentId,
  type Review,
  type ReviewComment,
} from '../shared/reviewState.ts';
import { fenceFor, parseBody } from './suggestion.ts';

export interface ReviewContext {
  branch: string | null;
  worktreeName: string;
  comparison: string;
  languages: Map<string, string | null>;
  instructions: string;
  outdated: ReadonlySet<string>;
}

const fenceLanguages: Record<string, string> = {
  typescript: 'ts',
  javascript: 'js',
  shellscript: 'sh',
  python: 'py',
};

function lineLabel(comment: ReviewComment, outdated: boolean): string {
  const at = comment.rev
    ? ` in the file as it was at commit ${comment.rev.slice(0, 12)}`
    : '';
  if (comment.side === 'file') return `Whole file${at}`;
  const range =
    comment.start === comment.end
      ? `Line ${comment.start}${at}`
      : `Lines ${comment.start}-${comment.end}${at}`;
  if (outdated)
    return `${range}, outdated: this code has changed since the comment was written, and the code below shows how it was`;
  return comment.side === 'old'
    ? `${range} (removed lines, old numbering)`
    : range;
}

function languageTag(lang: string | null): string {
  return lang ? (fenceLanguages[lang] ?? lang) : '';
}

function fence(snippet: ReviewComment['snippet'], lang: string | null): string {
  const body = snippet.map((line) => `${line.marker}${line.text}`).join('\n');
  const ticks = fenceFor(body);
  const tag = languageTag(lang);
  return `${ticks}diff${tag ? ` ${tag}` : ''}\n${body}\n${ticks}`;
}

function bodyToMarkdown(comment: ReviewComment, lang: string | null): string {
  const target =
    comment.side === 'file' ? 'the whole file' : 'the lines shown above';
  return parseBody(comment.body)
    .map((part) => {
      if (part.type === 'text') return part.text;
      if (part.lines.length === 0) return `Suggested change: delete ${target}.`;
      const body = part.lines.join('\n');
      const ticks = fenceFor(body);
      return `Suggested change: replace ${target} with exactly this:\n${ticks}${languageTag(lang)}\n${body}\n${ticks}`;
    })
    .join('\n\n');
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
        const lang = context.languages.get(path) ?? null;
        const lines = [
          `**${commentId(comment)}: ${lineLabel(comment, context.outdated.has(comment.id))}**`,
        ];
        if (comment.snippet.length > 0)
          lines.push(fence(comment.snippet, lang));
        lines.push(bodyToMarkdown(comment, lang));
        section.push(lines.join('\n'));
      }
      parts.push(section.join('\n\n'));
    }
  }
  return parts.join('\n\n') + '\n';
}
