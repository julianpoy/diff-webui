import { spawn } from 'node:child_process';

export class GitError extends Error {
  readonly code: number | null;
  readonly stderr: string;

  constructor(args: string[], code: number | null, stderr: string) {
    super(`git ${args.join(' ')} failed: ${stderr.trim() || `exit ${code}`}`);
    this.code = code;
    this.stderr = stderr;
  }
}

export interface GitOptions {
  cwd: string;
  input?: string | Buffer;
  okCodes?: number[];
  maxBytes?: number;
}

const gitEnv = {
  ...process.env,
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  LC_ALL: 'C',
};

const baseConfig = [
  '-c',
  'core.quotePath=false',
  '-c',
  'color.ui=false',
  '-c',
  'diff.noprefix=false',
  '-c',
  'diff.mnemonicPrefix=false',
];

export function gitBuffer(
  args: string[],
  options: GitOptions,
): Promise<Buffer> {
  const maxBytes = options.maxBytes ?? 512 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...baseConfig, ...args], {
      cwd: options.cwd,
      env: gitEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let size = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        child.kill();
        reject(new GitError(args, null, 'output too large'));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const okCodes = options.okCodes ?? [0];
      if (code !== null && okCodes.includes(code)) {
        resolve(Buffer.concat(chunks));
      } else {
        reject(new GitError(args, code, Buffer.concat(errChunks).toString()));
      }
    });
    child.stdin.on('error', () => {});
    if (options.input !== undefined) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

export async function git(
  args: string[],
  options: GitOptions,
): Promise<string> {
  const out = await gitBuffer(args, options);
  return out.toString('utf8');
}

export async function gitMaybe(
  args: string[],
  options: GitOptions,
): Promise<string | null> {
  try {
    return await git(args, options);
  } catch (error) {
    if (error instanceof GitError) return null;
    throw error;
  }
}

export async function resolveHead(cwd: string): Promise<string | null> {
  const out = await gitMaybe(['rev-parse', '--verify', '-q', 'HEAD'], { cwd });
  return out ? out.trim() : null;
}
