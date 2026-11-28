import { z } from 'zod';
import { keyedStores, useStore } from './store.ts';

const viewedSchema = z.record(z.string(), z.string());

const viewedStores = keyedStores('diff-webui:viewed', viewedSchema, () => ({}));

export function useViewed(scope: string): Record<string, string> {
  return useStore(viewedStores(scope));
}

export function setViewed(
  scope: string,
  entries: Array<[string, string | null]>,
) {
  viewedStores(scope).update((previous) => {
    const next = { ...previous };
    for (const [path, hash] of entries) {
      if (hash === null) delete next[path];
      else next[path] = hash;
    }
    return next;
  });
}

export const commentSideSchema = z.enum(['old', 'new', 'file']);
export type CommentSide = z.infer<typeof commentSideSchema>;

export const snippetLineSchema = z.object({
  marker: z.enum(['+', '-', ' ']),
  text: z.string(),
});
export type SnippetLine = z.infer<typeof snippetLineSchema>;

export const reviewCommentSchema = z.object({
  id: z.string(),
  path: z.string(),
  side: commentSideSchema,
  start: z.number(),
  end: z.number(),
  body: z.string(),
  snippet: z.array(snippetLineSchema),
  createdAt: z.number(),
});
export type ReviewComment = z.infer<typeof reviewCommentSchema>;

const reviewSchema = z.object({
  comments: z.array(reviewCommentSchema).catch([]),
  summary: z.string().catch(''),
});
export type Review = z.infer<typeof reviewSchema>;

const reviewStores = keyedStores('diff-webui:review', reviewSchema, () => ({
  comments: [],
  summary: '',
}));

export function useReview(scope: string): Review {
  return useStore(reviewStores(scope));
}

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function addComment(
  scope: string,
  comment: Omit<ReviewComment, 'id' | 'createdAt'>,
): string {
  const id = newId();
  reviewStores(scope).update((previous) => ({
    ...previous,
    comments: [...previous.comments, { ...comment, id, createdAt: Date.now() }],
  }));
  return id;
}

export function updateComment(scope: string, id: string, body: string) {
  reviewStores(scope).update((previous) => ({
    ...previous,
    comments: previous.comments.map((comment) =>
      comment.id === id ? { ...comment, body } : comment,
    ),
  }));
}

export function deleteComment(scope: string, id: string) {
  reviewStores(scope).update((previous) => ({
    ...previous,
    comments: previous.comments.filter((comment) => comment.id !== id),
  }));
}

export function setSummary(scope: string, summary: string) {
  reviewStores(scope).update((previous) => ({ ...previous, summary }));
}

export function clearReview(scope: string) {
  reviewStores(scope).set({ comments: [], summary: '' });
}

export function commentAnchor(side: CommentSide, line: number): string {
  return `${side}:${line}`;
}
