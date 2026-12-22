import type { z } from 'zod';
import { serializeLayers } from '../shared/layers.ts';
import type { ReviewOp } from '../shared/reviewState.ts';
import {
  anchorResponseSchema,
  branchesResponseSchema,
  diffResponseSchema,
  diffSearchResponseSchema,
  errorResponseSchema,
  fileDiffResponseSchema,
  fingerprintResponseSchema,
  grepResponseSchema,
  historyResponseSchema,
  linesResponseSchema,
  metaResponseSchema,
  okResponseSchema,
  pathsResponseSchema,
  snapshotResponseSchema,
  stateResponseSchema,
  type AnchorRequest,
  type CommitRange,
  type HunkStageRequest,
  type Layer,
  type SnapshotRequest,
  type StageRequest,
} from '../shared/schema.ts';

export interface ViewParams {
  worktree: string;
  layers: Layer[];
  base: string | null;
  range: CommitRange | null;
  ignoreWhitespace: boolean;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function query(params: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) search.set(key, value);
  }
  return search.toString();
}

function viewQuery(
  view: ViewParams,
  extra: Record<string, string | null> = {},
): string {
  return query({
    wt: view.worktree,
    layers: serializeLayers(view.layers),
    base: view.layers.includes('commits') ? view.base : null,
    from: view.layers.includes('commits') ? (view.range?.from ?? null) : null,
    to: view.layers.includes('commits') ? (view.range?.to ?? null) : null,
    ws: view.ignoreWhitespace ? '1' : null,
    ...extra,
  });
}

async function request<T extends z.ZodType>(
  schema: T,
  path: string,
  init?: RequestInit,
): Promise<z.infer<T>> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error;
    throw new ApiError(0, 'Could not reach the server');
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const parsed = errorResponseSchema.safeParse(body);
    throw new ApiError(
      response.status,
      parsed.success
        ? parsed.data.error
        : `Request failed (${response.status})`,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new ApiError(response.status, 'Unexpected response from server');
  return parsed.data;
}

export const api = {
  meta: (signal?: AbortSignal) =>
    request(metaResponseSchema, './api/meta', { signal }),
  branches: (worktree: string, signal?: AbortSignal) =>
    request(
      branchesResponseSchema,
      `./api/branches?${query({ wt: worktree })}`,
      { signal },
    ),
  diff: (view: ViewParams, signal?: AbortSignal) =>
    request(diffResponseSchema, `./api/diff?${viewQuery(view)}`, { signal }),
  fingerprint: (view: ViewParams, signal?: AbortSignal) =>
    request(fingerprintResponseSchema, `./api/fingerprint?${viewQuery(view)}`, {
      signal,
    }),
  file: (view: ViewParams, path: string, oldPath: string | null) =>
    request(
      fileDiffResponseSchema,
      `./api/file?${viewQuery(view, { path, oldPath })}`,
    ),
  lines: (
    view: ViewParams,
    path: string,
    start: number,
    end: number,
    signal?: AbortSignal,
    rev: string | null = null,
  ) =>
    request(
      linesResponseSchema,
      `./api/lines?${viewQuery(view, { path, start: String(start), end: String(end), rev })}`,
      { signal },
    ),
  history: (worktree: string, path: string, signal?: AbortSignal) =>
    request(
      historyResponseSchema,
      `./api/history?${query({ wt: worktree, path })}`,
      { signal },
    ),
  anchors: (
    view: ViewParams,
    comments: AnchorRequest['comments'],
    signal?: AbortSignal,
  ) =>
    request(anchorResponseSchema, `./api/anchors?${viewQuery(view)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ comments }),
      signal,
    }),
  sinceViewed: (
    view: ViewParams,
    path: string,
    blob: string,
    signal?: AbortSignal,
  ) =>
    request(
      fileDiffResponseSchema,
      `./api/since-viewed?${viewQuery(view, { path, blob })}`,
      { signal },
    ),
  snapshot: (view: ViewParams, files: SnapshotRequest['files']) =>
    request(snapshotResponseSchema, `./api/snapshot?${viewQuery(view)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files }),
    }),
  paths: (view: ViewParams, signal?: AbortSignal) =>
    request(pathsResponseSchema, `./api/paths?${viewQuery(view)}`, { signal }),
  grep: (view: ViewParams, q: string, signal?: AbortSignal) =>
    request(grepResponseSchema, `./api/grep?${viewQuery(view, { q })}`, {
      signal,
    }),
  diffSearch: (
    view: ViewParams,
    q: string,
    paths: string[],
    signal?: AbortSignal,
  ) => {
    const search = new URLSearchParams(viewQuery(view, { q }));
    for (const path of paths) search.append('p', path);
    return request(
      diffSearchResponseSchema,
      `./api/diff-search?${search.toString()}`,
      { signal },
    );
  },
  blobUrl: (
    view: ViewParams,
    path: string,
    side: 'old' | 'new',
    version: string,
    rev: string | null = null,
  ) => `./api/blob?${viewQuery(view, { path, side, v: version, rev })}`,
  state: () => request(stateResponseSchema, './api/state'),
  saveState: (ops: ReviewOp[]) =>
    request(stateResponseSchema, './api/state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ops }),
    }),
  stage: (body: StageRequest) =>
    request(okResponseSchema, './api/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  stageHunk: (body: HunkStageRequest) =>
    request(okResponseSchema, './api/stage-hunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};
