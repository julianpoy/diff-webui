import type { HistoryCommit, HistoryResponse } from '../shared/schema.ts';
import { safeRelativePath } from './diff.ts';
import { git, resolveHead } from './git.ts';

const historyLimit = 200;

export function parseHistory(out: string): HistoryCommit[] {
  const commits: HistoryCommit[] = [];
  for (const record of out.split('\x1e')) {
    const fields = record.split('\0').map((field) => field.replace(/^\n/, ''));
    const [header, ...rest] = fields;
    if (!header) continue;
    const [sha, subject, author, date] = header.split('\x1f');
    const names = rest.filter((field) => field !== '');
    const status = names[0] ?? '';
    const path = names[names.length - 1];
    if (!sha || !path || names.length < 2 || status.startsWith('D')) continue;
    commits.push({
      sha,
      subject: subject ?? '',
      author: author ?? '',
      date: date ?? '',
      path,
    });
  }
  return commits;
}

export async function fileHistory(
  cwd: string,
  path: string,
): Promise<HistoryResponse> {
  const head = await resolveHead(cwd);
  if (!head) return { commits: [], truncated: false };
  const out = await git(
    [
      '--literal-pathspecs',
      'log',
      '--follow',
      `-n${historyLimit + 1}`,
      '-z',
      '--format=%x1e%H%x1f%s%x1f%an%x1f%aI',
      '--name-status',
      head,
      '--',
      safeRelativePath(path),
    ],
    { cwd },
  );
  const records = out.split('\x1e').filter((record) => record !== '');
  return {
    commits: parseHistory(records.slice(0, historyLimit).join('\x1e')),
    truncated: records.length > historyLimit,
  };
}
