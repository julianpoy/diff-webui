import type { SnippetLine } from '../shared/reviewState.ts';

export type BodyPart =
  { type: 'text'; text: string } | { type: 'suggestion'; lines: string[] };

const openFence = /^(`{3,})suggestion[ \t]*$/;

export function fenceFor(text: string): string {
  const longest = Math.max(
    2,
    ...(text.match(/`+/g) ?? []).map((run) => run.length),
  );
  return '`'.repeat(longest + 1);
}

export function suggestionBlock(lines: string[]): string {
  const ticks = fenceFor(lines.join('\n'));
  return `${ticks}suggestion\n${lines.map((line) => `${line}\n`).join('')}${ticks}`;
}

export function suggestedLines(snippet: SnippetLine[]): string[] {
  return snippet.filter((line) => line.marker !== '-').map((line) => line.text);
}

export function parseBody(body: string): BodyPart[] {
  const parts: BodyPart[] = [];
  const lines = body.split('\n');
  let text: string[] = [];
  const flush = () => {
    const joined = text.join('\n').trim();
    if (joined) parts.push({ type: 'text', text: joined });
    text = [];
  };
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const ticks = openFence.exec(line)?.[1];
    if (ticks) {
      const close = lines.findIndex(
        (candidate, at) => at > index && candidate.trimEnd() === ticks,
      );
      if (close !== -1) {
        flush();
        parts.push({
          type: 'suggestion',
          lines: lines.slice(index + 1, close),
        });
        index = close + 1;
        continue;
      }
    }
    text.push(line);
    index++;
  }
  flush();
  return parts;
}
