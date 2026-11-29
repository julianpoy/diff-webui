import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  applyOp,
  emptyState,
  reviewStateSchema,
  type ReviewOp,
  type ReviewState,
} from '../shared/reviewState.ts';
import { git } from './git.ts';

const fileSchema = z.object({
  version: z.number().int().nonnegative(),
  state: reviewStateSchema,
});

export interface StateSnapshot {
  version: number;
  state: ReviewState;
}

export async function stateFileFor(repo: string): Promise<string> {
  const common = await git(
    ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    { cwd: repo },
  );
  return join(common.trim(), 'diff-webui', 'state.json');
}

export class StateStore {
  readonly path: string;
  private snapshot: StateSnapshot = { version: 0, state: emptyState };
  private stamp = '';
  private queue: Promise<unknown> = Promise.resolve();

  constructor(path: string) {
    this.path = path;
  }

  private async fileStamp(): Promise<string> {
    try {
      const info = await stat(this.path, { bigint: true });
      return `${info.mtimeNs}:${info.size}:${info.ino}`;
    } catch {
      return '';
    }
  }

  private async refresh(): Promise<StateSnapshot> {
    const stamp = await this.fileStamp();
    if (stamp === this.stamp) return this.snapshot;
    this.stamp = stamp;
    if (!stamp) {
      this.snapshot = { version: 0, state: emptyState };
      return this.snapshot;
    }
    let raw: unknown = null;
    try {
      raw = JSON.parse(await readFile(this.path, 'utf8'));
    } catch {
      raw = null;
    }
    const parsed = fileSchema.safeParse(raw);
    if (parsed.success) this.snapshot = parsed.data;
    else {
      await rename(this.path, `${this.path}.bad-${Date.now()}`).catch(
        () => undefined,
      );
      this.stamp = '';
      this.snapshot = { version: this.snapshot.version, state: emptyState };
    }
    return this.snapshot;
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  read(): Promise<StateSnapshot> {
    return this.serial(() => this.refresh());
  }

  apply(ops: ReviewOp[]): Promise<StateSnapshot> {
    return this.serial(async () => {
      const current = await this.refresh();
      const state = ops.reduce(applyOp, current.state);
      if (state === current.state) return current;
      const next = { version: current.version + 1, state };
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.${process.pid}.tmp`;
      await writeFile(temp, `${JSON.stringify(next)}\n`);
      await rename(temp, this.path);
      this.snapshot = next;
      this.stamp = await this.fileStamp();
      return next;
    });
  }
}
