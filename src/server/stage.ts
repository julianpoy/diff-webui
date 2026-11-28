import type { Layer } from '../shared/schema.ts';
import {
  buildDiff,
  fileHash,
  rawHunkPatch,
  RequestError,
  safeRelativePath,
} from './diff.ts';
import { git, GitError, resolveHead } from './git.ts';

function gitFailure(error: unknown): never {
  if (error instanceof GitError) {
    const message = error.stderr.trim().split('\n').slice(0, 3).join(' ');
    throw new RequestError(409, message || 'git command failed');
  }
  throw error;
}

export async function stagePaths(
  cwd: string,
  action: 'stage' | 'unstage',
  paths: string[],
): Promise<void> {
  const safe = paths.map(safeRelativePath);
  try {
    if (action === 'stage') {
      await git(['--literal-pathspecs', 'add', '-A', '--', ...safe], { cwd });
      return;
    }
    const head = await resolveHead(cwd);
    if (head) {
      await git(['--literal-pathspecs', 'reset', '-q', head, '--', ...safe], {
        cwd,
      });
    } else {
      await git(
        [
          '--literal-pathspecs',
          'rm',
          '--cached',
          '-r',
          '-q',
          '--ignore-unmatch',
          '--',
          ...safe,
        ],
        {
          cwd,
        },
      );
    }
  } catch (error) {
    gitFailure(error);
  }
}

export async function stageHunk(
  cwd: string,
  action: 'stage' | 'unstage',
  path: string,
  expectedHash: string,
  hunkIndex: number,
): Promise<void> {
  const layers: Layer[] = action === 'stage' ? ['unstaged'] : ['staged'];
  const target = safeRelativePath(path);
  const built = await buildDiff(
    { cwd, layers, base: null, range: null, ignoreWhitespace: false },
    [target],
    { deferLarge: false },
  );
  const file = built.parsed.get(target);
  if (!file || file.status !== 'modified' || file.typeChange) {
    throw new RequestError(
      409,
      'This file can no longer be staged by hunk. Refresh and try again.',
    );
  }
  if (fileHash(file) !== expectedHash) {
    throw new RequestError(
      409,
      'The file changed since it was loaded. Refresh and try again.',
    );
  }
  if (file.raw.includes('\uFFFD')) {
    throw new RequestError(
      409,
      'This file has non UTF-8 content. Stage the whole file instead.',
    );
  }
  const patch = rawHunkPatch(file, hunkIndex);
  if (!patch)
    throw new RequestError(409, 'Hunk not found. Refresh and try again.');
  const args = ['apply', '--cached', '--whitespace=nowarn', '--recount'];
  if (action === 'unstage') args.push('--reverse');
  args.push('-');
  try {
    await git(args, { cwd, input: patch });
  } catch (error) {
    gitFailure(error);
  }
}
