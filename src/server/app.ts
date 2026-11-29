import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { basename, join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { compress } from 'hono/compress';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { ZodError } from 'zod';
import { defaultLayers, parseLayers } from '../shared/layers.ts';
import {
  anchorRequestSchema,
  hunkStageRequestSchema,
  snapshotRequestSchema,
  stageRequestSchema,
  stateRequestSchema,
  type AnchorResponse,
  type BranchesResponse,
  type FileDiffResponse,
  type HistoryResponse,
  type LinesResponse,
  type MetaResponse,
  type PathsResponse,
  type SnapshotResponse,
  type StateResponse,
} from '../shared/schema.ts';
import {
  checkRev,
  collect,
  contextLines,
  defaultBase,
  diffResponse,
  fileDiff,
  listBranches,
  readVersion,
  RequestError,
  sinceViewed,
  snapshotFiles,
  type DiffParams,
} from './diff.ts';
import { locateComments } from './anchors.ts';
import { GitError } from './git.ts';
import { fileHistory } from './history.ts';
import { getPalette } from './highlight.ts';
import { grepRepo, listPaths, searchDiff } from './search.ts';
import type { StateStore } from './state.ts';
import { stageHunk, stagePaths } from './stage.ts';
import type { WorktreeRegistry } from './worktrees.ts';

export interface AppOptions {
  registry: WorktreeRegistry;
  allowStaging: boolean;
  state: StateStore | null;
  client: ClientSource | null;
  port: number;
}

export type ClientSource =
  | { kind: 'dir'; dir: string }
  | { kind: 'embedded'; files: Map<string, Uint8Array> };

const clientTypes: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  ico: 'image/x-icon',
  json: 'application/json',
  webmanifest: 'application/manifest+json',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
};

function embeddedResponse(
  files: Map<string, Uint8Array>,
  pathname: string,
): Response | null {
  let path = pathname.replace(/^\/+/, '');
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  const found = files.get(path);
  const name = found ? path : 'index.html';
  const body = found ?? files.get('index.html');
  if (!body) return null;
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  return new Response(new Uint8Array(body), {
    headers: {
      'Content-Type': clientTypes[ext] ?? 'application/octet-stream',
      'Cache-Control': name.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    },
  });
}

export function hostAllowed(host: string | undefined, port: number): boolean {
  if (!host) return false;
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(host);
  if (!match) return false;
  if (match[2] !== String(port)) return true;
  const name = (match[1] ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  return (
    name === 'localhost' || name.endsWith('.localhost') || isIP(name) !== 0
  );
}

const imageTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
};

export function createApp(options: AppOptions) {
  const { registry } = options;
  const app = new Hono();

  app.use('*', async (c, next) => {
    if (!hostAllowed(c.req.header('host'), options.port))
      return c.json({ error: 'Host not allowed' }, 403);
    await next();
  });
  app.use('*', secureHeaders({ strictTransportSecurity: false }));
  app.use('/api/*', compress());
  app.use('/api/*', csrf());
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
  });

  async function worktreeFrom(c: Context): Promise<string> {
    const requested = c.req.query('wt');
    if (!requested) throw new RequestError(400, 'Missing worktree');
    const resolved = await registry.resolve(requested);
    if (!resolved) throw new RequestError(404, 'Unknown worktree');
    return resolved;
  }

  async function paramsFrom(c: Context): Promise<DiffParams> {
    const cwd = await worktreeFrom(c);
    const layers = parseLayers(c.req.query('layers')) ?? defaultLayers;
    const base = c.req.query('base') || null;
    const from = c.req.query('from') || null;
    const to = c.req.query('to') || null;
    if (to && !from) throw new RequestError(400, 'Missing range start');
    return {
      cwd,
      layers,
      base,
      range: from ? { from, to } : null,
      ignoreWhitespace: c.req.query('ws') === '1',
    };
  }

  function requiredPath(c: Context): string {
    const path = c.req.query('path');
    if (!path) throw new RequestError(400, 'Missing path');
    return path;
  }

  app.get('/api/meta', async (c) => {
    const worktrees = await registry.list(true);
    const body: MetaResponse = {
      repoName: basename(
        worktrees.find((entry) => entry.isMain)?.path ?? registry.root,
      ),
      defaultWorktree: registry.launchPath,
      worktrees,
      allowStaging: options.allowStaging,
      persist: options.state !== null,
    };
    return c.json(body);
  });

  function stateStore(): StateStore {
    if (!options.state)
      throw new RequestError(404, 'Saving is turned off on this server');
    return options.state;
  }

  app.get('/api/state', async (c) => {
    const body: StateResponse = await stateStore().read();
    return c.json(body);
  });

  app.post('/api/state', async (c) => {
    const request = stateRequestSchema.parse(await c.req.json());
    const body: StateResponse = await stateStore().apply(request.ops);
    return c.json(body);
  });

  app.get('/api/branches', async (c) => {
    const cwd = await worktreeFrom(c);
    const [branches, base] = await Promise.all([
      listBranches(cwd),
      defaultBase(cwd),
    ]);
    const body: BranchesResponse = { branches, defaultBase: base };
    return c.json(body);
  });

  app.get('/api/diff', async (c) =>
    c.json(await diffResponse(await paramsFrom(c))),
  );

  app.get('/api/fingerprint', async (c) => {
    const collected = await collect(await paramsFrom(c), null);
    const saved = options.state ? await options.state.read() : null;
    return c.json({
      fingerprint: collected.fingerprint,
      stateVersion: saved ? saved.version : null,
    });
  });

  app.get('/api/file', async (c) => {
    const params = await paramsFrom(c);
    const file = await fileDiff(
      params,
      requiredPath(c),
      c.req.query('oldPath') || null,
    );
    const body: FileDiffResponse = { file, palette: getPalette() };
    return c.json(body);
  });

  app.post('/api/snapshot', async (c) => {
    const params = await paramsFrom(c);
    const request = snapshotRequestSchema.parse(await c.req.json());
    const body: SnapshotResponse = {
      blobs: await snapshotFiles(params, request.files),
    };
    return c.json(body);
  });

  app.post('/api/anchors', async (c) => {
    const params = await paramsFrom(c);
    const request = anchorRequestSchema.parse(await c.req.json());
    const body: AnchorResponse = {
      anchors: await locateComments(params, request.comments),
    };
    return c.json(body);
  });

  app.get('/api/history', async (c) => {
    const body: HistoryResponse = await fileHistory(
      await worktreeFrom(c),
      requiredPath(c),
    );
    return c.json(body);
  });

  app.get('/api/since-viewed', async (c) => {
    const params = await paramsFrom(c);
    const file = await sinceViewed(
      params,
      requiredPath(c),
      c.req.query('blob') ?? '',
    );
    const body: FileDiffResponse = { file, palette: getPalette() };
    return c.json(body);
  });

  app.get('/api/lines', async (c) => {
    const params = await paramsFrom(c);
    const start = parseInt(c.req.query('start') ?? '', 10);
    const end = parseInt(c.req.query('end') ?? '', 10);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end - start > 5000
    ) {
      throw new RequestError(400, 'Invalid range');
    }
    const result = await contextLines(
      params,
      requiredPath(c),
      start,
      end,
      c.req.query('rev') || null,
    );
    const body: LinesResponse = { ...result, palette: getPalette() };
    return c.json(body);
  });

  function requiredQuery(c: Context): string {
    const query = c.req.query('q') ?? '';
    if (!query || query.length > 500 || query.includes('\n'))
      throw new RequestError(400, 'Invalid search');
    return query;
  }

  app.get('/api/paths', async (c) => {
    const body: PathsResponse = { paths: await listPaths(await paramsFrom(c)) };
    return c.json(body);
  });

  app.get('/api/grep', async (c) => {
    const params = await paramsFrom(c);
    return c.json(await grepRepo(params, requiredQuery(c), c.req.raw.signal));
  });

  app.get('/api/diff-search', async (c) => {
    const params = await paramsFrom(c);
    const paths = c.req.queries('p') ?? [];
    if (paths.length > 500) throw new RequestError(400, 'Too many paths');
    return c.json(await searchDiff(params, paths, requiredQuery(c)));
  });

  app.get('/api/blob', async (c) => {
    const params = await paramsFrom(c);
    const path = requiredPath(c);
    const side = c.req.query('side') === 'old' ? 'old' : 'new';
    const content = await readVersion(
      params,
      path,
      side,
      checkRev(c.req.query('rev') || null),
    );
    if (!content) throw new RequestError(404, 'Not found');
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
    return c.body(new Uint8Array(content), 200, {
      'Content-Type': imageTypes[ext] ?? 'application/octet-stream',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      'X-Content-Type-Options': 'nosniff',
    });
  });

  app.post('/api/stage', async (c) => {
    if (!options.allowStaging)
      throw new RequestError(400, 'Staging is disabled on this server');
    const request = stageRequestSchema.parse(await c.req.json());
    const cwd = await registry.resolve(request.worktree);
    if (!cwd) throw new RequestError(404, 'Unknown worktree');
    await stagePaths(cwd, request.action, request.paths);
    return c.json({ ok: true });
  });

  app.post('/api/stage-hunk', async (c) => {
    if (!options.allowStaging)
      throw new RequestError(400, 'Staging is disabled on this server');
    const request = hunkStageRequestSchema.parse(await c.req.json());
    const cwd = await registry.resolve(request.worktree);
    if (!cwd) throw new RequestError(404, 'Unknown worktree');
    await stageHunk(
      cwd,
      request.action,
      request.path,
      request.fileHash,
      request.hunkIndex,
    );
    return c.json({ ok: true });
  });

  app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

  const client = options.client;
  if (client?.kind === 'embedded') {
    app.get('*', (c) => {
      const response = embeddedResponse(
        client.files,
        new URL(c.req.url).pathname,
      );
      return response ?? c.json({ error: 'Not found' }, 404);
    });
  }
  const clientDir = client?.kind === 'dir' ? client.dir : null;
  if (clientDir) {
    app.use('/*', serveStatic({ root: clientDir }));
    app.get('*', async (c) => {
      const html = await readFile(join(clientDir, 'index.html'), 'utf8');
      return c.html(html);
    });
  }

  app.onError((error, c) => {
    if (error instanceof HTTPException)
      return c.json({ error: error.message || 'Forbidden' }, error.status);
    if (error instanceof RequestError)
      return c.json({ error: error.message }, error.status);
    if (error instanceof SyntaxError || error instanceof ZodError) {
      return c.json({ error: 'Invalid request' }, 400);
    }
    if (error instanceof GitError) {
      console.error(error.message);
      return c.json({ error: error.message }, 500);
    }
    console.error(error);
    return c.json({ error: 'Internal error' }, 500);
  });

  return app;
}
