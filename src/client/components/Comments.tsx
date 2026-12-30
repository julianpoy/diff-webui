import { FileDiff, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useDiffActions, type ComposerState } from '../diffContext.ts';
import {
  commentId,
  deleteComment,
  type ReviewComment,
  type SnippetLine,
} from '../state/review.ts';
import { parseBody, suggestedLines, suggestionBlock } from '../suggestion.ts';

function rangeText(
  side: ReviewComment['side'],
  start: number,
  end: number,
): string {
  if (side === 'file') return 'this file';
  const range = start === end ? `line ${start}` : `lines ${start} to ${end}`;
  return side === 'old' ? `removed ${range}` : range;
}

function rangeLabel(
  side: ReviewComment['side'],
  start: number,
  end: number,
): string {
  return `Comment on ${rangeText(side, start, end)}`;
}

const drafts = new Map<string, string>();

function draftKey(scope: string, composer: ComposerState): string {
  return `${scope}|${composer.path}|${composer.side}|${composer.editingId ?? 'new'}`;
}

export function Composer({
  composer,
  snippet,
}: {
  composer: ComposerState;
  snippet: SnippetLine[];
}) {
  const actions = useDiffActions();
  const key = draftKey(actions.reviewScope, composer);
  const [body, setBody] = useState(
    () => drafts.get(key) ?? composer.initialBody,
  );
  const areaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    area.focus({ preventScroll: true });
    area.setSelectionRange(area.value.length, area.value.length);
    const rect = area.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 40 || rect.top < 80) {
      area.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, []);

  useLayoutResize(areaRef, body);

  const save = () => {
    if (!body.trim()) return;
    drafts.delete(key);
    actions.saveComposer(body, snippet);
  };

  const cancel = () => {
    drafts.delete(key);
    actions.setComposer(null);
  };

  const original = suggestedLines(snippet);
  const canSuggest = composer.side === 'new' && original.length > 0;

  const suggest = () => {
    const area = areaRef.current;
    const at = area ? area.selectionEnd : body.length;
    const before = body.slice(0, at);
    const after = body.slice(at);
    const lead = before && !before.endsWith('\n') ? '\n' : '';
    const block = `${lead}${suggestionBlock(original)}\n`;
    const next = `${before}${block}${after}`;
    setBody(next);
    drafts.set(key, next);
    const cursor = before.length + block.length;
    requestAnimationFrame(() => {
      areaRef.current?.focus({ preventScroll: true });
      areaRef.current?.setSelectionRange(cursor, cursor);
    });
  };

  return (
    <div className="composer">
      <div className="composer-label">
        {rangeLabel(composer.side, composer.start, composer.end)}
        {composer.side !== 'file' && !composer.editingId ? (
          <>
            <span className="composer-hint hint-touch">
              Tap another line number to change the range.
            </span>
            <span className="composer-hint hint-pointer">
              Shift+click or drag line numbers to change the range.
            </span>
          </>
        ) : null}
      </div>
      <textarea
        ref={areaRef}
        value={body}
        placeholder="Leave a comment"
        rows={3}
        onChange={(event) => {
          setBody(event.target.value);
          drafts.set(key, event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          }
          if (event.key === 'Escape') cancel();
        }}
      />
      <div className="composer-actions">
        {canSuggest ? (
          <button
            type="button"
            className="button suggest-button"
            title="Suggest a change to the selected lines"
            aria-label="Suggest change"
            onClick={suggest}
          >
            <FileDiff size={16} /> Suggest
          </button>
        ) : null}
        <button type="button" className="button" onClick={cancel}>
          Cancel
        </button>
        <button
          type="button"
          className="button primary"
          disabled={!body.trim()}
          onClick={save}
        >
          {composer.editingId ? 'Update' : 'Comment'}
        </button>
      </div>
    </div>
  );
}

function useLayoutResize(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
) {
  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight + 2, 320)}px`;
  }, [ref, value]);
}

export function CommentCard({
  comment,
  origin,
}: {
  comment: ReviewComment;
  origin: ComposerState['origin'];
}) {
  const actions = useDiffActions();
  const outdated = actions.outdated.has(comment.id);
  return (
    <article className={`comment-card${outdated ? ' outdated' : ''}`}>
      <span className="comment-id">{commentId(comment)}</span>
      {outdated ? (
        <figure className="suggestion outdated-code">
          <figcaption className="suggestion-title">
            <span className="badge outdated-badge">Outdated</span>
            The code on {rangeText(
              comment.side,
              comment.start,
              comment.end,
            )}{' '}
            has changed since this comment.
          </figcaption>
          <SnippetLines lines={comment.snippet} />
        </figure>
      ) : null}
      {parseBody(comment.body).map((part, index) =>
        part.type === 'text' ? (
          <p key={index} className="comment-body">
            {part.text}
          </p>
        ) : (
          <Suggestion
            key={index}
            original={suggestedLines(comment.snippet)}
            lines={part.lines}
          />
        ),
      )}
      <div className="comment-actions">
        <button
          type="button"
          className="text-button"
          onClick={() =>
            actions.setComposer({
              path: comment.path,
              side: comment.side,
              start: comment.start,
              end: comment.end,
              editingId: comment.id,
              initialBody: comment.body,
              origin,
              rev: comment.rev,
            })
          }
        >
          <Pencil size={14} /> Edit
        </button>
        <button
          type="button"
          className="text-button danger"
          onClick={() => deleteComment(actions.reviewScope, comment.id)}
        >
          <Trash2 size={14} /> Delete
        </button>
      </div>
    </article>
  );
}

const markerClass: Record<SnippetLine['marker'], string> = {
  '+': 'add',
  '-': 'del',
  ' ': 'ctx',
};

function SnippetLines({ lines }: { lines: SnippetLine[] }) {
  return (
    <div className="suggestion-lines">
      {lines.map((line, index) => (
        <div
          key={index}
          className={`suggestion-line ${markerClass[line.marker]}`}
        >
          <span className="marker" aria-hidden="true">
            {line.marker}
          </span>
          <span className="suggestion-text">{line.text}</span>
        </div>
      ))}
    </div>
  );
}

function Suggestion({
  original,
  lines,
}: {
  original: string[];
  lines: string[];
}) {
  return (
    <figure className="suggestion">
      <figcaption className="suggestion-title">Suggested change</figcaption>
      <SnippetLines
        lines={[
          ...original.map((text): SnippetLine => ({ marker: '-', text })),
          ...lines.map((text): SnippetLine => ({ marker: '+', text })),
        ]}
      />
    </figure>
  );
}

interface ThreadProps {
  origin: ComposerState['origin'];
  comments: ReviewComment[];
  composer: ComposerState | null;
  snippet: SnippetLine[];
}

export function CommentThread({
  origin,
  comments,
  composer,
  snippet,
}: ThreadProps) {
  return (
    <div className="comment-thread">
      {comments.map((comment) =>
        composer?.editingId === comment.id ? (
          <Composer
            key={comment.id}
            composer={composer}
            snippet={comment.snippet}
          />
        ) : (
          <CommentCard key={comment.id} comment={comment} origin={origin} />
        ),
      )}
      {composer && !composer.editingId ? (
        <Composer key="new" composer={composer} snippet={snippet} />
      ) : null}
    </div>
  );
}
