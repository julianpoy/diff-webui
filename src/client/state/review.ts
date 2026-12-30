import { useSyncExternalStore } from 'react';
import {
  applyOp,
  emptyReview,
  emptyViewed,
  isEmptyReview,
  isEmptyState,
  opsFromState,
  reviewSchema,
  reviewStateSchema,
  viewedSchema,
  type CommentSide,
  type Review,
  type ReviewComment,
  type ReviewOp,
  type ReviewState,
  type Viewed,
  type ViewedMark,
} from '../../shared/reviewState.ts';
import { api } from '../api.ts';
import { createStore, readStorage, writeStorage } from './store.ts';

export {
  commentId,
  commentSideSchema,
  reviewCommentSchema,
  snippetLineSchema,
  type CommentSide,
  type Review,
  type ReviewComment,
  type SnippetLine,
} from '../../shared/reviewState.ts';

const reviewPrefix = 'diff-webui:review:';
const viewedPrefix = 'diff-webui:viewed:';
const cacheKey = 'diff-webui:state-cache';
const instructionsKey = 'diff-webui:instructions';

type Mode = 'local' | 'connecting' | 'server';

function legacyKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (
        key &&
        (key.startsWith(reviewPrefix) ||
          key.startsWith(viewedPrefix) ||
          key === instructionsKey)
      )
        keys.push(key);
    }
  } catch {
    return keys;
  }
  return keys;
}

function readLegacy(): ReviewState {
  const reviews: ReviewState['reviews'] = {};
  const viewed: ReviewState['viewed'] = {};
  for (const key of legacyKeys()) {
    if (key === instructionsKey) continue;
    if (key.startsWith(reviewPrefix)) {
      const parsed = reviewSchema.safeParse(readStorage(key));
      if (parsed.success && !isEmptyReview(parsed.data))
        reviews[key.slice(reviewPrefix.length)] = parsed.data;
    } else {
      const parsed = viewedSchema.safeParse(readStorage(key));
      if (parsed.success && Object.keys(parsed.data).length > 0)
        viewed[key.slice(viewedPrefix.length)] = parsed.data;
    }
  }
  const stored = readStorage(instructionsKey);
  return {
    reviews,
    viewed,
    instructions: typeof stored === 'string' ? stored : null,
  };
}

function removeLegacy() {
  try {
    for (const key of legacyKeys()) window.localStorage.removeItem(key);
  } catch {
    return;
  }
}

function writeLegacyScope(state: ReviewState, op: ReviewOp) {
  if (op.type === 'setInstructions') {
    if (state.instructions === null)
      try {
        window.localStorage.removeItem(instructionsKey);
      } catch {
        return;
      }
    else writeStorage(instructionsKey, state.instructions);
  } else if (op.type === 'setViewed' || op.type === 'saveViewedBlobs')
    writeStorage(`${viewedPrefix}${op.scope}`, state.viewed[op.scope] ?? {});
  else
    writeStorage(
      `${reviewPrefix}${op.scope}`,
      state.reviews[op.scope] ?? emptyReview,
    );
}

function readCache(): ReviewState | null {
  const parsed = reviewStateSchema.safeParse(readStorage(cacheKey));
  return parsed.success ? parsed.data : null;
}

let mode: Mode = 'connecting';
let base: ReviewState = readCache() ?? readLegacy();
let version = -1;
let pending: ReviewOp[] = [];
let sending = false;
let fetching = false;
let failed = false;
let onError: (message: string) => void = () => undefined;

const store = createStore<ReviewState>(base);

function publish() {
  store.set(pending.reduce(applyOp, base));
}

function acceptServer(next: { version: number; state: ReviewState }) {
  version = next.version;
  base = next.state;
  writeStorage(cacheKey, base);
  publish();
}

async function flush() {
  if (mode !== 'server' || sending || pending.length === 0) return;
  sending = true;
  const batch = pending.slice();
  try {
    const result = await api.saveState(batch);
    pending = pending.slice(batch.length);
    failed = false;
    acceptServer(result);
  } catch {
    if (!failed) onError('Could not save your review. Retrying.');
    failed = true;
    window.setTimeout(() => void flush(), 3000);
  } finally {
    sending = false;
  }
  if (!failed) void flush();
}

function dispatch(op: ReviewOp) {
  if (mode === 'local') {
    base = applyOp(base, op);
    writeLegacyScope(base, op);
    publish();
    return;
  }
  pending.push(op);
  publish();
  void flush();
}

export async function startSync(
  persist: boolean,
  reportError: (message: string) => void,
) {
  onError = reportError;
  if (!persist) {
    mode = 'local';
    let state = readLegacy();
    for (const op of pending) {
      state = applyOp(state, op);
      writeLegacyScope(state, op);
    }
    base = state;
    pending = [];
    publish();
    return;
  }
  try {
    const remote = await api.state();
    const legacy = readLegacy();
    if (isEmptyState(remote.state) && !isEmptyState(legacy)) {
      const uploaded = await api.saveState(opsFromState(legacy));
      removeLegacy();
      acceptServer(uploaded);
    } else {
      if (!isEmptyState(legacy)) removeLegacy();
      acceptServer(remote);
    }
    mode = 'server';
    void flush();
  } catch {
    reportError('Could not load the saved review from the server.');
    window.setTimeout(() => void startSync(persist, reportError), 5000);
  }
}

export async function noticeStateVersion(next: number | null) {
  if (mode !== 'server' || next === null || next === version) return;
  if (sending || fetching || pending.length > 0) return;
  fetching = true;
  try {
    const remote = await api.state();
    if (!sending && pending.length === 0) acceptServer(remote);
  } catch {
    return;
  } finally {
    fetching = false;
  }
}

export function useReview(scope: string): Review {
  return useSyncExternalStore(
    store.subscribe,
    () => store.get().reviews[scope] ?? emptyReview,
  );
}

export function useViewed(scope: string): Viewed {
  return useSyncExternalStore(
    store.subscribe,
    () => store.get().viewed[scope] ?? emptyViewed,
  );
}

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function setViewed(
  scope: string,
  entries: Array<[string, ViewedMark | null]>,
) {
  dispatch({ type: 'setViewed', scope, entries });
}

export function saveViewedBlobs(
  scope: string,
  entries: Array<[string, string, string]>,
) {
  if (entries.length > 0) dispatch({ type: 'saveViewedBlobs', scope, entries });
}

export function addComment(
  scope: string,
  comment: Omit<ReviewComment, 'id' | 'createdAt' | 'number'>,
): string {
  const id = newId();
  dispatch({
    type: 'addComment',
    scope,
    comment: { ...comment, id, createdAt: Date.now(), number: null },
  });
  return id;
}

export function updateComment(scope: string, id: string, body: string) {
  dispatch({ type: 'updateComment', scope, id, body });
}

export function deleteComment(scope: string, id: string) {
  dispatch({ type: 'deleteComment', scope, id });
}

export function setSummary(scope: string, summary: string) {
  dispatch({ type: 'setSummary', scope, summary });
}

export function clearReview(scope: string) {
  dispatch({ type: 'clearReview', scope });
}

export function resetNumbering(scope: string) {
  dispatch({ type: 'setNextNumber', scope, next: 1 });
}

export function commentAnchor(side: CommentSide, line: number): string {
  return `${side}:${line}`;
}

export function useInstructions(): string | null {
  return useSyncExternalStore(store.subscribe, () => store.get().instructions);
}

export function setInstructions(instructions: string | null) {
  dispatch({ type: 'setInstructions', instructions });
}

export function restoreReview(scope: string, review: Review) {
  for (const comment of review.comments)
    dispatch({ type: 'addComment', scope, comment });
  if (review.summary)
    dispatch({ type: 'setSummary', scope, summary: review.summary });
}
