import { z } from 'zod';

export const commentSideSchema = z.enum(['old', 'new', 'file']);
export type CommentSide = z.infer<typeof commentSideSchema>;

export const snippetLineSchema = z.object({
  marker: z.enum(['+', '-', ' ']),
  text: z.string().max(20000),
});
export type SnippetLine = z.infer<typeof snippetLineSchema>;

export const reviewCommentSchema = z.object({
  id: z.string().min(1).max(100),
  path: z.string().min(1).max(4096),
  side: commentSideSchema,
  start: z.number(),
  end: z.number(),
  body: z.string().max(100000),
  snippet: z.array(snippetLineSchema).max(2000),
  createdAt: z.number(),
  rev: z.string().max(64).nullable().default(null),
});
export type ReviewComment = z.infer<typeof reviewCommentSchema>;

export const reviewSchema = z.object({
  comments: z.array(reviewCommentSchema).catch([]),
  summary: z.string().catch(''),
});
export type Review = z.infer<typeof reviewSchema>;

export const viewedMarkSchema = z.preprocess(
  (value) => (typeof value === 'string' ? { hash: value, blob: null } : value),
  z.object({
    hash: z.string().max(100),
    blob: z.string().max(64).nullable().catch(null),
  }),
);
export type ViewedMark = z.infer<typeof viewedMarkSchema>;

export const viewedSchema = z.record(z.string(), viewedMarkSchema);
export type Viewed = z.infer<typeof viewedSchema>;

export const reviewStateSchema = z.object({
  reviews: z.record(z.string(), reviewSchema).catch({}),
  viewed: z.record(z.string(), viewedSchema).catch({}),
  instructions: z.string().nullable().catch(null),
});
export type ReviewState = z.infer<typeof reviewStateSchema>;

const scopeSchema = z.string().min(1).max(8192);

export const reviewOpSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('addComment'),
    scope: scopeSchema,
    comment: reviewCommentSchema,
  }),
  z.object({
    type: z.literal('updateComment'),
    scope: scopeSchema,
    id: z.string(),
    body: z.string().max(100000),
  }),
  z.object({
    type: z.literal('deleteComment'),
    scope: scopeSchema,
    id: z.string(),
  }),
  z.object({
    type: z.literal('setSummary'),
    scope: scopeSchema,
    summary: z.string().max(100000),
  }),
  z.object({ type: z.literal('clearReview'), scope: scopeSchema }),
  z.object({
    type: z.literal('setViewed'),
    scope: scopeSchema,
    entries: z
      .array(z.tuple([z.string().max(4096), viewedMarkSchema.nullable()]))
      .max(20000),
  }),
  z.object({
    type: z.literal('saveViewedBlobs'),
    scope: scopeSchema,
    entries: z
      .array(
        z.tuple([
          z.string().max(4096),
          z.string().max(100),
          z.string().max(64),
        ]),
      )
      .max(20000),
  }),
  z.object({
    type: z.literal('setInstructions'),
    instructions: z.string().max(100000).nullable(),
  }),
]);
export type ReviewOp = z.infer<typeof reviewOpSchema>;

export const emptyReview: Review = { comments: [], summary: '' };
export const emptyViewed: Viewed = {};
export const emptyState: ReviewState = {
  reviews: {},
  viewed: {},
  instructions: null,
};

export function isEmptyState(state: ReviewState): boolean {
  return (
    Object.keys(state.reviews).length === 0 &&
    Object.keys(state.viewed).length === 0 &&
    state.instructions === null
  );
}

function withReview(
  state: ReviewState,
  scope: string,
  change: (review: Review) => Review,
): ReviewState {
  const current = state.reviews[scope] ?? emptyReview;
  const next = change(current);
  if (next === current) return state;
  const reviews = { ...state.reviews };
  if (next.comments.length === 0 && !next.summary) delete reviews[scope];
  else reviews[scope] = next;
  return { ...state, reviews };
}

function withViewed(
  state: ReviewState,
  scope: string,
  change: (next: Viewed) => boolean,
): ReviewState {
  const next = { ...(state.viewed[scope] ?? emptyViewed) };
  if (!change(next)) return state;
  const viewed = { ...state.viewed };
  if (Object.keys(next).length === 0) delete viewed[scope];
  else viewed[scope] = next;
  return { ...state, viewed };
}

export function applyOp(state: ReviewState, op: ReviewOp): ReviewState {
  switch (op.type) {
    case 'addComment':
      return withReview(state, op.scope, (review) =>
        review.comments.some((comment) => comment.id === op.comment.id)
          ? review
          : { ...review, comments: [...review.comments, op.comment] },
      );
    case 'updateComment':
      return withReview(state, op.scope, (review) =>
        review.comments.some((comment) => comment.id === op.id)
          ? {
              ...review,
              comments: review.comments.map((comment) =>
                comment.id === op.id ? { ...comment, body: op.body } : comment,
              ),
            }
          : review,
      );
    case 'deleteComment':
      return withReview(state, op.scope, (review) =>
        review.comments.some((comment) => comment.id === op.id)
          ? {
              ...review,
              comments: review.comments.filter(
                (comment) => comment.id !== op.id,
              ),
            }
          : review,
      );
    case 'setSummary':
      return withReview(state, op.scope, (review) =>
        review.summary === op.summary
          ? review
          : { ...review, summary: op.summary },
      );
    case 'clearReview':
      return withReview(state, op.scope, (review) =>
        review.comments.length === 0 && !review.summary ? review : emptyReview,
      );
    case 'setInstructions':
      return state.instructions === op.instructions
        ? state
        : { ...state, instructions: op.instructions };
    case 'setViewed':
      return withViewed(state, op.scope, (next) => {
        let changed = false;
        for (const [path, mark] of op.entries) {
          const current = next[path];
          if (mark === null) {
            if (current) {
              delete next[path];
              changed = true;
            }
          } else if (
            current?.hash !== mark.hash ||
            current.blob !== mark.blob
          ) {
            next[path] = mark;
            changed = true;
          }
        }
        return changed;
      });
    case 'saveViewedBlobs':
      return withViewed(state, op.scope, (next) => {
        let changed = false;
        for (const [path, hash, blob] of op.entries) {
          const current = next[path];
          if (current?.hash !== hash || current.blob === blob) continue;
          next[path] = { hash, blob };
          changed = true;
        }
        return changed;
      });
  }
}

export function opsFromState(state: ReviewState): ReviewOp[] {
  const ops: ReviewOp[] = [];
  for (const [scope, review] of Object.entries(state.reviews)) {
    for (const comment of review.comments)
      ops.push({ type: 'addComment', scope, comment });
    if (review.summary)
      ops.push({ type: 'setSummary', scope, summary: review.summary });
  }
  for (const [scope, viewed] of Object.entries(state.viewed)) {
    const entries = Object.entries(viewed);
    if (entries.length > 0) ops.push({ type: 'setViewed', scope, entries });
  }
  if (state.instructions !== null)
    ops.push({ type: 'setInstructions', instructions: state.instructions });
  return ops;
}
