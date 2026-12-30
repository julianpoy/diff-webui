import { z } from 'zod';
import { reviewOpSchema, reviewStateSchema } from './reviewState.ts';

export const layerSchema = z.enum([
  'commits',
  'staged',
  'unstaged',
  'untracked',
]);
export type Layer = z.infer<typeof layerSchema>;

export const commitRangeSchema = z.object({
  from: z.string(),
  to: z.string().nullable(),
});
export type CommitRange = z.infer<typeof commitRangeSchema>;

export const segmentSchema = z.tuple([z.string(), z.number(), z.number()]);
export type Segment = z.infer<typeof segmentSchema>;

export const paletteEntrySchema = z.tuple([z.string(), z.string(), z.number()]);
export type PaletteEntry = z.infer<typeof paletteEntrySchema>;

export const lineKindSchema = z.enum(['add', 'del', 'ctx']);
export type LineKind = z.infer<typeof lineKindSchema>;

export const diffLineSchema = z.object({
  kind: lineKindSchema,
  oldNo: z.number().nullable(),
  newNo: z.number().nullable(),
  segs: z.array(segmentSchema),
  noEol: z.boolean(),
});
export type DiffLine = z.infer<typeof diffLineSchema>;

export const hunkSchema = z.object({
  header: z.string(),
  section: z.string(),
  oldStart: z.number(),
  oldLines: z.number(),
  newStart: z.number(),
  newLines: z.number(),
  lines: z.array(diffLineSchema),
});
export type Hunk = z.infer<typeof hunkSchema>;

export const fileStatusSchema = z.enum([
  'added',
  'deleted',
  'modified',
  'renamed',
  'copied',
  'untracked',
]);
export type FileStatus = z.infer<typeof fileStatusSchema>;

export const deferredSchema = z.enum(['large', 'generated']);

export const diffFileSchema = z.object({
  path: z.string(),
  oldPath: z.string().nullable(),
  status: fileStatusSchema,
  additions: z.number(),
  deletions: z.number(),
  binary: z.boolean(),
  image: z.boolean(),
  submodule: z.boolean(),
  oldMode: z.string().nullable(),
  newMode: z.string().nullable(),
  similarity: z.number().nullable(),
  hash: z.string(),
  lang: z.string().nullable(),
  deferred: deferredSchema.nullable(),
  tooLarge: z.boolean(),
  hunks: z.array(hunkSchema),
  newTotalLines: z.number().nullable(),
  canStage: z.boolean(),
  canUnstage: z.boolean(),
  viewedBlob: z.string().nullable(),
});
export type DiffFile = z.infer<typeof diffFileSchema>;

export const commitSchema = z.object({
  sha: z.string(),
  subject: z.string(),
  author: z.string(),
  date: z.string(),
});
export type Commit = z.infer<typeof commitSchema>;

export const baseInfoSchema = z.object({
  name: z.string(),
  mergeBase: z.string().nullable(),
  ahead: z.number(),
  behind: z.number(),
  commits: z.array(commitSchema),
  truncated: z.boolean(),
});
export type BaseInfo = z.infer<typeof baseInfoSchema>;

export const diffResponseSchema = z.object({
  fingerprint: z.string(),
  layers: z.array(layerSchema),
  base: baseInfoSchema.nullable(),
  headSha: z.string().nullable(),
  oldRev: z.string().nullable(),
  files: z.array(diffFileSchema),
  palette: z.array(paletteEntrySchema),
  hunkStaging: z.enum(['stage', 'unstage']).nullable(),
});
export type DiffResponse = z.infer<typeof diffResponseSchema>;

export const fileDiffResponseSchema = z.object({
  file: diffFileSchema.nullable(),
  palette: z.array(paletteEntrySchema),
});
export type FileDiffResponse = z.infer<typeof fileDiffResponseSchema>;

export const fingerprintResponseSchema = z.object({
  fingerprint: z.string(),
  stateVersion: z.number().nullable(),
});

export const stateResponseSchema = z.object({
  version: z.number(),
  state: reviewStateSchema,
});
export type StateResponse = z.infer<typeof stateResponseSchema>;

export const stateRequestSchema = z.object({
  ops: z.array(reviewOpSchema).min(1).max(5000),
});
export type StateRequest = z.infer<typeof stateRequestSchema>;

export const linesResponseSchema = z.object({
  start: z.number(),
  lines: z.array(z.array(segmentSchema)),
  total: z.number(),
  lang: z.string().nullable(),
  palette: z.array(paletteEntrySchema),
});
export type LinesResponse = z.infer<typeof linesResponseSchema>;

export const pathsResponseSchema = z.object({
  paths: z.array(z.string()),
});
export type PathsResponse = z.infer<typeof pathsResponseSchema>;

export const grepMatchSchema = z.object({
  path: z.string(),
  line: z.number(),
  text: z.string(),
  clippedStart: z.boolean(),
  clippedEnd: z.boolean(),
});
export type GrepMatch = z.infer<typeof grepMatchSchema>;

export const grepResponseSchema = z.object({
  matches: z.array(grepMatchSchema),
  truncated: z.boolean(),
});
export type GrepResponse = z.infer<typeof grepResponseSchema>;

export const diffHitSchema = z.object({
  side: z.enum(['old', 'new']),
  line: z.number(),
  kind: lineKindSchema,
  ranges: z.array(z.tuple([z.number(), z.number()])),
});
export type DiffHit = z.infer<typeof diffHitSchema>;

export const diffSearchResponseSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      hash: z.string(),
      hits: z.array(diffHitSchema),
    }),
  ),
});
export type DiffSearchResponse = z.infer<typeof diffSearchResponseSchema>;

export const worktreeSchema = z.object({
  path: z.string(),
  name: z.string(),
  branch: z.string().nullable(),
  head: z.string().nullable(),
  locked: z.boolean(),
  missing: z.boolean(),
  isMain: z.boolean(),
  changes: z.number().nullable(),
  unmerged: z.number().nullable(),
  committedAt: z.number().nullable(),
});
export type Worktree = z.infer<typeof worktreeSchema>;

export const metaResponseSchema = z.object({
  repoName: z.string(),
  defaultWorktree: z.string(),
  worktrees: z.array(worktreeSchema),
  allowStaging: z.boolean(),
  persist: z.boolean(),
});
export type MetaResponse = z.infer<typeof metaResponseSchema>;

export const branchesResponseSchema = z.object({
  branches: z.array(z.string()),
  defaultBase: z.string().nullable(),
});
export type BranchesResponse = z.infer<typeof branchesResponseSchema>;

export const stageRequestSchema = z.object({
  worktree: z.string(),
  action: z.enum(['stage', 'unstage']),
  paths: z.array(z.string()).min(1),
});
export type StageRequest = z.infer<typeof stageRequestSchema>;

export const hunkStageRequestSchema = z.object({
  worktree: z.string(),
  action: z.enum(['stage', 'unstage']),
  path: z.string(),
  fileHash: z.string(),
  hunkIndex: z.number().int().min(0),
});
export type HunkStageRequest = z.infer<typeof hunkStageRequestSchema>;

export const snapshotRequestSchema = z.object({
  files: z
    .array(
      z.object({
        path: z.string().min(1).max(4096),
        oldPath: z.string().min(1).max(4096).nullable(),
        hash: z.string().max(100),
      }),
    )
    .min(1)
    .max(20000),
});
export type SnapshotRequest = z.infer<typeof snapshotRequestSchema>;

export const snapshotResponseSchema = z.object({
  blobs: z.record(z.string(), z.string()),
});
export type SnapshotResponse = z.infer<typeof snapshotResponseSchema>;

export const anchorRequestSchema = z.object({
  comments: z
    .array(
      z.object({
        id: z.string().max(100),
        path: z.string().min(1).max(4096),
        side: z.enum(['old', 'new']),
        start: z.number().int().min(1),
        lines: z.array(z.string().max(20000)).min(1).max(2000),
      }),
    )
    .max(5000),
});
export type AnchorRequest = z.infer<typeof anchorRequestSchema>;

export const anchorsSchema = z.record(
  z.string(),
  z.object({ start: z.number(), end: z.number() }).nullable(),
);
export type Anchors = z.infer<typeof anchorsSchema>;

export const anchorResponseSchema = z.object({ anchors: anchorsSchema });
export type AnchorResponse = z.infer<typeof anchorResponseSchema>;

export const historyCommitSchema = z.object({
  sha: z.string(),
  subject: z.string(),
  author: z.string(),
  date: z.string(),
  path: z.string(),
});
export type HistoryCommit = z.infer<typeof historyCommitSchema>;

export const historyResponseSchema = z.object({
  commits: z.array(historyCommitSchema),
  truncated: z.boolean(),
});
export type HistoryResponse = z.infer<typeof historyResponseSchema>;

export const okResponseSchema = z.object({ ok: z.literal(true) });

export const errorResponseSchema = z.object({ error: z.string() });
