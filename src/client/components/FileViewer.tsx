import {
  Copy,
  Diff,
  FilePen,
  FolderTree,
  Highlighter,
  History,
  Menu as MenuIcon,
  Search,
  X,
} from 'lucide-react';
import {
  Fragment,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import type {
  DiffFile,
  DiffLine,
  FileStatus,
  HistoryCommit,
  Hunk,
  Segment,
} from '../../shared/schema.ts';
import { stagedRev } from '../../shared/layers.ts';
import { matcher, type Range } from '../../shared/search.ts';
import { api, ApiError, type ViewParams } from '../api.ts';
import { copyText } from '../clipboard.ts';
import { atFileLevel, useDiffActions } from '../diffContext.ts';
import { changesFit, fileChanges, noChanges } from '../fileChanges.ts';
import { sameMatch, textMatches, type FindMatch } from '../find.ts';
import { lineOf, useLineDrag } from '../lineDrag.ts';
import { selectionFor } from '../lineSelection.ts';
import { keepLine, restoreLine, type LinePosition } from '../scrollAnchor.ts';
import {
  commentAnchor,
  type ReviewComment,
  type SnippetLine,
} from '../state/review.ts';
import { isTyping } from '../typing.ts';
import { AddButton, hoverHandlers } from './AddButton.tsx';
import { Code } from './Code.tsx';
import { CommentThread } from './Comments.tsx';
import type { ViewedState } from './FileDiff.tsx';
import { FindBar } from './FindBar.tsx';
import { HistoryPanel } from './HistoryPanel.tsx';
import { selectedText } from './SelectionBar.tsx';
import { StatusIcon } from './StatusIcon.tsx';
import { toast } from './Toasts.tsx';
import { ViewedToggle } from './ViewedToggle.tsx';

const chunkSize = 2000;
const maxLines = 20000;
const blockSize = 400;
const emptyHunks: Hunk[] = [];
const changeLabels: Record<FileStatus, string> = {
  added: 'New',
  untracked: 'New',
  deleted: 'Deleted',
  modified: 'Changed',
  renamed: 'Renamed',
  copied: 'Copied',
};
const imageExtensions = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'avif',
  'ico',
  'bmp',
]);

export function isImagePath(path: string): boolean {
  const dot = path.lastIndexOf('.');
  return dot !== -1 && imageExtensions.has(path.slice(dot + 1).toLowerCase());
}

function viewSignature(view: ViewParams): string {
  return JSON.stringify([
    view.worktree,
    view.layers,
    view.base,
    view.range,
    view.ignoreWhitespace,
  ]);
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404)
      return 'This file does not exist in the version being compared.';
    if (error.status === 415) return 'Binary file not shown.';
    return error.message;
  }
  return 'Could not load the file';
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

interface FileLines {
  key: string;
  first: number;
  lines: Segment[][];
  total: number;
  done: boolean;
  error: string | null;
}

function emptyLines(key: string): FileLines {
  return { key, first: 1, lines: [], total: 0, done: false, error: null };
}

export interface ViewerRev {
  sha: string;
  from: string;
}

function useWholeFile(
  view: ViewParams,
  path: string,
  rev: string | null,
  onLang: (path: string, lang: string | null) => void,
): FileLines {
  const { mergePalette } = useDiffActions();
  const key = `${viewSignature(view)}|${path}|${rev ?? ''}`;
  const [state, setState] = useState<FileLines>(() => emptyLines(key));
  const viewRef = useRef(view);
  viewRef.current = view;
  const langRef = useRef(onLang);
  langRef.current = onLang;

  useEffect(() => {
    if (isImagePath(path)) {
      setState({ ...emptyLines(key), done: true });
      return;
    }
    const controller = new AbortController();
    setState(emptyLines(key));
    const run = async () => {
      let lines: Segment[][] = [];
      try {
        for (;;) {
          const start = lines.length + 1;
          const response = await api.lines(
            viewRef.current,
            path,
            start,
            start + chunkSize - 1,
            controller.signal,
            rev,
          );
          mergePalette(response.palette);
          langRef.current(path, response.lang);
          lines = lines.concat(response.lines);
          const limit = Math.min(response.total, maxLines);
          const done = lines.length >= limit || response.lines.length === 0;
          setState({
            key,
            first: 1,
            lines,
            total: response.total,
            done,
            error: null,
          });
          if (done) return;
        }
      } catch (error) {
        if (isAbort(error)) return;
        setState({ ...emptyLines(key), done: true, error: errorText(error) });
      }
    };
    void run();
    return () => controller.abort();
  }, [key, path, rev, mergePalette]);

  return state.key === key ? state : emptyLines(key);
}

function useDiffHunks(view: ViewParams, file: DiffFile | null): Hunk[] {
  const { mergePalette } = useDiffActions();
  const [loaded, setLoaded] = useState<{ key: string; hunks: Hunk[] } | null>(
    null,
  );
  const viewRef = useRef(view);
  viewRef.current = view;
  const path = file?.path ?? '';
  const oldPath = file?.oldPath ?? null;
  const key =
    file?.deferred && !file.tooLarge
      ? `${viewSignature(view)}|${path}|${file.hash}`
      : '';

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    api
      .file(viewRef.current, path, oldPath)
      .then((response) => {
        if (cancelled) return;
        mergePalette(response.palette);
        keepLine(() =>
          flushSync(() =>
            setLoaded({ key, hunks: response.file?.hunks ?? [] }),
          ),
        );
      })
      .catch((error) => {
        if (!cancelled) toast(errorText(error), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [key, path, oldPath, mergePalette]);

  if (key) return loaded?.key === key ? loaded.hunks : emptyHunks;
  return file?.hunks ?? emptyHunks;
}

interface ViewerLineProps {
  number: number;
  segs: Segment[];
  marks: Range[] | null;
  current: number;
  selected: boolean;
  commented: boolean;
  target: boolean;
  selectionEnd: boolean;
  canComment: boolean;
  added: boolean;
}

const ViewerLine = memo(function ViewerLine({
  number,
  segs,
  marks,
  current,
  selected,
  commented,
  target,
  selectionEnd,
  canComment,
  added,
}: ViewerLineProps) {
  const [hover, setHover] = useState(false);
  return (
    <div
      className={`ln ${added ? 'ln-add' : 'ln-ctx'}${selected ? ' ln-selected' : ''}${target ? ' ln-target' : ''}`}
      data-side="new"
      data-line={number}
      {...hoverHandlers(setHover)}
    >
      <span
        className={`gutter${commented ? ' has-comment' : ''}`}
        data-gutter=""
      >
        {number}
        {canComment && (selectionEnd || hover) ? (
          <AddButton selection={selectionEnd} />
        ) : null}
      </span>
      <span className="marker" aria-hidden="true">
        {added ? '+' : ' '}
      </span>
      <span className="code">
        <Code segs={segs} marks={marks} current={current} />
      </span>
    </div>
  );
});

const RemovedLines = memo(function RemovedLines({
  lines,
}: {
  lines: DiffLine[];
}) {
  return lines.map((line) => (
    <div key={line.oldNo} className="ln ln-del ln-removed">
      <span className="gutter">{line.oldNo}</span>
      <span className="marker" aria-hidden="true">
        -
      </span>
      <span className="code">
        <Code segs={line.segs} />
      </span>
    </div>
  ));
});

function digitsStyle(last: number): CSSProperties {
  return { '--gutter-digits': String(String(Math.max(1, last)).length) };
}

function splitPath(path: string): [string, string] {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? ['', path]
    : [path.slice(0, slash + 1), path.slice(slash + 1)];
}

export interface ViewerFindRequest {
  query: string;
  nonce: number;
}

interface FileViewerProps {
  path: string;
  line: number | null;
  position: LinePosition | null;
  rev: ViewerRev | null;
  hasCurrent: boolean;
  onOpenVersion: (commit: HistoryCommit | null) => void;
  view: ViewParams;
  diffFile: DiffFile | null;
  fullDiff: DiffFile | null;
  plain: boolean;
  onPlain: (plain: boolean) => void;
  viewedState: ViewedState;
  isWide: boolean;
  active: boolean;
  comments: ReviewComment[];
  findRequest: ViewerFindRequest | null;
  onClose: () => void;
  onShowChanges: () => void;
  onOpenDrawer: () => void;
  onOpenTree: () => void;
  onLang: (path: string, lang: string | null) => void;
}

export function FileViewer(props: FileViewerProps) {
  const { path, view, active, diffFile, onClose } = props;
  const actions = useDiffActions();
  const sha = props.rev?.sha ?? null;
  const staged = sha === stagedRev;
  const file = useWholeFile(view, path, sha, props.onLang);
  const [historyOpen, setHistoryOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<FindMatch | null>(null);
  const deferredQuery = useDeferredValue(query);
  const [target, setTarget] = useState<number | null>(props.line);
  const scrolledFor = useRef<string | null>(null);
  const restored = useRef<LinePosition | null>(null);

  const texts = useMemo(
    () => file.lines.map((segs) => segs.map((segment) => segment[0]).join('')),
    [file.lines],
  );
  const hunks = useDiffHunks(view, props.fullDiff);
  const showChanges = hunks.length > 0 && !props.plain && !file.error;
  const changes = useMemo(() => {
    if (!showChanges || (texts.length === 0 && !file.done)) return noChanges;
    const next = fileChanges(hunks);
    return changesFit(next, texts) ? next : noChanges;
  }, [showChanges, hunks, texts, file.done]);
  const removedAtEnd =
    file.done && file.lines.length === file.total
      ? changes.removed.get(file.total + 1)
      : undefined;
  const matches = useMemo(
    () => (findOpen ? textMatches(path, texts, file.first, deferredQuery) : []),
    [findOpen, path, texts, file.first, deferredQuery],
  );
  const find = useMemo(
    () => (findOpen ? matcher(deferredQuery) : null),
    [findOpen, deferredQuery],
  );
  const currentIndex = current
    ? matches.findIndex((match) => sameMatch(match, current))
    : -1;

  const scrollToLine = useCallback((number: number, smooth: boolean) => {
    const body = bodyRef.current;
    const row = body?.querySelector(`.ln[data-line="${number}"]`);
    if (!body || !row) return false;
    const box = row.getBoundingClientRect();
    const frame = body.getBoundingClientRect();
    body.scrollTo({
      top: body.scrollTop + box.top - frame.top - frame.height / 3,
      behavior: smooth ? 'smooth' : 'auto',
    });
    return true;
  }, []);

  useEffect(() => {
    setTarget(props.line);
    scrolledFor.current = null;
  }, [path, props.line]);

  const { position } = props;
  useLayoutEffect(() => {
    const key = `${path}:${props.line ?? 0}`;
    if (position && restored.current !== position) {
      if (restoreLine(position)) {
        restored.current = position;
        scrolledFor.current = key;
        return;
      }
      if (!file.done) return;
      restored.current = position;
    }
    if (scrolledFor.current === key) return;
    if (props.line === null) {
      if (file.lines.length > 0) {
        bodyRef.current?.scrollTo({ top: 0 });
        scrolledFor.current = key;
      }
      return;
    }
    if (file.lines.length < props.line && !file.done) return;
    if (scrollToLine(Math.min(props.line, file.lines.length), false))
      scrolledFor.current = key;
  }, [path, props.line, position, file.lines.length, file.done, scrollToLine]);

  const anchor = useRef<FindMatch | null>(null);

  const reveal = useCallback(() => {
    const body = bodyRef.current;
    const mark = body?.querySelector('mark.find-current');
    if (!body || !mark) return;
    const box = mark.getBoundingClientRect();
    const frame = body.getBoundingClientRect();
    const top = frame.top + 12;
    const bottom = frame.bottom - 24;
    if (box.top < top || box.bottom > bottom)
      body.scrollTop += box.top - top - (bottom - top) / 3;
    const lines = mark.closest('.hunks');
    const gutter = mark.closest('.ln')?.querySelector('.gutter');
    if (lines instanceof HTMLElement) {
      const edge = lines.getBoundingClientRect();
      const left =
        Math.max(edge.left, gutter?.getBoundingClientRect().right ?? 0) + 24;
      const right = edge.right - 24;
      if (box.left < left || box.right > right)
        lines.scrollLeft += box.left - (left + (right - left) / 3);
    }
  }, []);

  const goTo = useCallback(
    (match: FindMatch | undefined) => {
      if (!match) return;
      anchor.current = match;
      setCurrent(match);
      setTarget(null);
      requestAnimationFrame(reveal);
    },
    [reveal],
  );

  useEffect(() => {
    if (!findOpen || !deferredQuery) {
      setCurrent(null);
      return;
    }
    if (current && matches.some((match) => sameMatch(match, current))) return;
    if (matches.length === 0) {
      setCurrent(null);
      return;
    }
    let from = anchor.current;
    if (!from) {
      const body = bodyRef.current;
      let visible = 1;
      if (body) {
        const frameTop = body.getBoundingClientRect().top;
        for (const row of body.querySelectorAll('.ln[data-line]')) {
          if (row.getBoundingClientRect().bottom > frameTop) {
            visible = Number(row.getAttribute('data-line')) || 1;
            break;
          }
        }
      }
      from = {
        path,
        side: 'new',
        line: visible,
        kind: 'ctx',
        start: 0,
        end: 0,
      };
    }
    const start = from;
    goTo(
      matches.find(
        (match) =>
          match.line > start.line ||
          (match.line === start.line && match.start >= start.start),
      ) ?? matches[0],
    );
  }, [findOpen, deferredQuery, matches, current, path, goTo]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (matches.length === 0) return;
      const index =
        currentIndex === -1
          ? direction === 1
            ? 0
            : matches.length - 1
          : (currentIndex + direction + matches.length) % matches.length;
      goTo(matches[index]);
    },
    [matches, currentIndex, goTo],
  );

  const keepPlace = useCallback((change: () => void) => {
    const body = bodyRef.current;
    const before = body?.getBoundingClientRect().top ?? 0;
    flushSync(change);
    if (body) body.scrollTop += body.getBoundingClientRect().top - before;
  }, []);

  const openFind = useCallback(
    (text: string | null) => {
      keepPlace(() => {
        setFindOpen(true);
        if (text !== null) setQuery(text);
      });
      findInput.current?.focus();
      findInput.current?.select();
    },
    [keepPlace],
  );

  const closeFind = useCallback(() => {
    keepPlace(() => {
      setFindOpen(false);
      setQuery('');
    });
    anchor.current = null;
  }, [keepPlace]);

  const request = props.findRequest;
  useEffect(() => {
    if (request) openFind(request.query);
  }, [request, openFind]);

  const hasSelection = actions.selection?.origin === 'viewer';
  const { clearSelection, toggleViewed } = actions;

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const command = (event.metaKey || event.ctrlKey) && !event.altKey;
      const letter = event.key.toLowerCase();
      if (command && !event.shiftKey && letter === 'f') {
        event.preventDefault();
        openFind(selectedText());
        return;
      }
      if ((command && letter === 'g') || event.key === 'F3') {
        event.preventDefault();
        if (findOpen && query) step(event.shiftKey ? -1 : 1);
        else if (!event.shiftKey) openFind(selectedText());
        return;
      }
      if (
        isTyping(event.target) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key === '/') openFind(selectedText());
      else if (event.key === 'v' && diffFile) toggleViewed(diffFile);
      else if (event.key === 'n' && findOpen && query) step(1);
      else if (event.key === 'N' && findOpen && query) step(-1);
      else if (event.key === 'Escape') {
        if (hasSelection) clearSelection();
        else if (findOpen) closeFind();
        else onClose();
      } else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    active,
    findOpen,
    query,
    step,
    openFind,
    closeFind,
    onClose,
    hasSelection,
    clearSelection,
    diffFile,
    toggleViewed,
  ]);

  const composer =
    actions.composer?.origin === 'viewer' &&
    actions.composer.path === path &&
    actions.composer.side === 'new' &&
    !atFileLevel(actions.composer, actions.outdated)
      ? actions.composer
      : null;
  const fileComposer =
    actions.composer?.origin === 'viewer' &&
    actions.composer.path === path &&
    atFileLevel(actions.composer, actions.outdated)
      ? actions.composer
      : null;

  const drag = useLineDrag((side, start, end, dragged, detail) => {
    if (side !== 'new') return;
    if (dragged) {
      actions.selectRange({
        path,
        side,
        start,
        end,
        anchor: detail.anchor,
        origin: 'viewer',
      });
      return;
    }
    actions.pickLine(
      { path, side, line: start, origin: 'viewer' },
      detail.shift ? 'extend' : 'single',
    );
  }, bodyRef);

  const selection = selectionFor(actions.selection, path, 'viewer');
  const highlight = drag.span ?? composer ?? selection;
  const lineComments = props.comments.filter(
    (comment) => comment.side === 'new' && !actions.outdated.has(comment.id),
  );
  const fileComments = props.comments.filter(
    (comment) => comment.side === 'file' || actions.outdated.has(comment.id),
  );
  const byAnchor = new Map<number, ReviewComment[]>();
  const commented = new Set<number>();
  for (const comment of lineComments) {
    const list = byAnchor.get(comment.end) ?? [];
    list.push(comment);
    byAnchor.set(comment.end, list);
    for (let line = comment.start; line <= comment.end; line++)
      commented.add(line);
  }

  const snippet = (start: number, end: number): SnippetLine[] =>
    texts
      .slice(start - file.first, end - file.first + 1)
      .map((text) => ({ marker: ' ', text }));

  const [dir, name] = splitPath(path);
  const last = Math.max(
    file.first + file.lines.length - 1,
    ...[...changes.removed.values()].map((lines) => lines.at(-1)?.oldNo ?? 0),
  );
  const blocks: number[] = [];
  for (let index = 0; index < file.lines.length; index += blockSize)
    blocks.push(index);

  const rowsIn = (offset: number) => {
    const count = Math.min(blockSize, file.lines.length - offset);
    let rows = count;
    for (let index = 1; index <= count; index++)
      rows += changes.removed.get(file.first + offset + index - 1)?.length ?? 0;
    return rows;
  };

  let body: ReactNode;
  if (isImagePath(path)) {
    body = (
      <div className="viewer-image checker">
        <img src={api.blobUrl(view, path, 'new', 'viewer', sha)} alt={path} />
      </div>
    );
  } else if (file.error) {
    body = <div className="file-notice viewer-notice">{file.error}</div>;
  } else if (file.lines.length === 0 && !removedAtEnd) {
    body = (
      <div className="file-notice viewer-notice">
        {file.done ? 'Empty file.' : 'Loading…'}
      </div>
    );
  } else {
    body = (
      <div
        className={`hunks viewer-lines${staged ? ' read-only' : ''}`}
        style={digitsStyle(last)}
        onClick={(event) => {
          const element = event.target;
          if (staged || !(element instanceof Element)) return;
          const add = element.closest('[data-line-add]');
          const addPoint = add ? lineOf(add) : null;
          if (addPoint) {
            actions.openComment({ path, ...addPoint, origin: 'viewer' });
            return;
          }
          if (drag.takeClick()) return;
          const gutter = element.closest('[data-gutter]');
          const point = gutter ? lineOf(gutter) : null;
          if (point)
            actions.pickLine({ path, ...point, origin: 'viewer' }, 'tap');
        }}
        onPointerDown={staged ? undefined : drag.onPointerDown}
        onMouseDown={staged ? undefined : drag.onMouseDown}
      >
        <div className="hunks-inner">
          {blocks.map((offset) => (
            <div
              key={`${offset}:${changes === noChanges}`}
              className="viewer-block"
              style={{
                containIntrinsicSize: `auto calc(${rowsIn(offset)} * var(--code-size) * var(--code-line))`,
              }}
            >
              {file.lines
                .slice(offset, offset + blockSize)
                .map((segs, index) => {
                  const number = file.first + offset + index;
                  const anchorKey = commentAnchor('new', number);
                  const threads = byAnchor.get(number);
                  const composerHere = composer?.end === number;
                  const text = texts[offset + index] ?? '';
                  const added = changes.added.get(number);
                  const removed = changes.removed.get(number);
                  const marks = find ? find.ranges(text) : [];
                  return (
                    <Fragment key={number}>
                      {removed ? <RemovedLines lines={removed} /> : null}
                      <ViewerLine
                        number={number}
                        segs={added ?? segs}
                        added={added !== undefined}
                        marks={marks.length ? marks : null}
                        current={current?.line === number ? current.start : -1}
                        selected={Boolean(
                          highlight &&
                          highlight.side === 'new' &&
                          number >= highlight.start &&
                          number <= highlight.end,
                        )}
                        commented={commented.has(number)}
                        target={target === number}
                        selectionEnd={Boolean(
                          !drag.span &&
                          !composer &&
                          selection &&
                          selection.end === number,
                        )}
                        canComment={!staged}
                      />
                      {threads || composerHere ? (
                        <div className="ln-thread" key={anchorKey}>
                          <CommentThread
                            origin="viewer"
                            comments={threads ?? []}
                            composer={composerHere ? composer : null}
                            snippet={
                              composer && composerHere
                                ? snippet(composer.start, composer.end)
                                : []
                            }
                          />
                        </div>
                      ) : null}
                    </Fragment>
                  );
                })}
            </div>
          ))}
          {removedAtEnd ? <RemovedLines lines={removedAtEnd} /> : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`viewer${props.isWide ? ' wide' : ''}`}
      role="dialog"
      aria-label={`File ${path}`}
    >
      <header className="viewer-header">
        <div className="viewer-bar">
          <div className="viewer-actions">
            <button type="button" className="button" onClick={onClose}>
              <X size={16} /> Close file
            </button>
            {diffFile ? (
              <button
                type="button"
                className="button"
                onClick={props.onShowChanges}
              >
                <Diff size={16} /> Show changes
              </button>
            ) : null}
            {diffFile ? (
              <ViewedToggle file={diffFile} viewedState={props.viewedState} />
            ) : null}
            {sha && props.hasCurrent ? (
              <button
                type="button"
                className="button"
                onClick={() => props.onOpenVersion(null)}
              >
                <FilePen size={16} /> Current version
              </button>
            ) : null}
          </div>
          <div className="viewer-title" title={path}>
            <span className="viewer-path">
              {diffFile ? <StatusIcon status={diffFile.status} /> : null}
              {dir ? <span className="path-dir">{dir}</span> : null}
              <span className="path-name">{name}</span>
            </span>
            <span className="viewer-subtitle">
              {staged
                ? 'Staged version, read only'
                : sha
                  ? `At commit ${sha.slice(0, 7)}`
                  : diffFile
                    ? `${changeLabels[diffFile.status]} in this diff`
                    : 'Not in this diff'}
              {file.total > 0 ? ` · ${file.total.toLocaleString()} lines` : ''}
            </span>
          </div>
          <div className="viewer-tools">
            {hunks.length > 0 && !isImagePath(path) ? (
              <button
                type="button"
                className={`icon-button${props.plain ? '' : ' on'}`}
                aria-label="Highlight changes"
                title="Highlight changes"
                aria-pressed={!props.plain}
                onClick={() =>
                  keepLine(() => flushSync(() => props.onPlain(!props.plain)))
                }
              >
                <Highlighter size={20} />
              </button>
            ) : null}
            <button
              type="button"
              className="icon-button"
              aria-label="File history"
              title="File history"
              aria-expanded={historyOpen}
              onClick={() => setHistoryOpen((open) => !open)}
            >
              <History size={20} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="All files"
              title="All files"
              onClick={props.onOpenTree}
            >
              <FolderTree size={20} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Find in file"
              onClick={() => openFind(null)}
            >
              <Search size={20} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Copy path"
              onClick={() =>
                void copyText(path).then((ok) =>
                  toast(
                    ok ? 'Path copied' : 'Could not copy',
                    ok ? 'success' : 'error',
                  ),
                )
              }
            >
              <Copy size={20} />
            </button>
            {!props.isWide ? (
              <button
                type="button"
                className="icon-button"
                aria-label="Open files and worktrees"
                onClick={props.onOpenDrawer}
              >
                <MenuIcon size={20} />
              </button>
            ) : null}
          </div>
        </div>
        {historyOpen ? (
          <HistoryPanel
            worktree={view.worktree}
            path={props.rev?.from ?? path}
            current={sha}
            onPick={(commit) => {
              setHistoryOpen(false);
              if ((commit?.sha ?? null) !== sha) props.onOpenVersion(commit);
            }}
            onClose={() => setHistoryOpen(false)}
          />
        ) : null}
        {findOpen ? (
          <FindBar
            query={query}
            onQuery={setQuery}
            index={currentIndex}
            count={matches.length}
            searching={!file.done || query !== deferredQuery}
            changedOnly={null}
            onChangedOnly={() => {}}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            onClose={closeFind}
            inputRef={findInput}
            label="Find in file"
          />
        ) : null}
      </header>
      <div className="viewer-body" ref={bodyRef}>
        {fileComments.length > 0 || fileComposer ? (
          <div className="file-comments">
            <CommentThread
              origin="viewer"
              comments={fileComments}
              composer={fileComposer}
              snippet={[]}
            />
          </div>
        ) : null}
        {body}
        {file.done && file.total > file.lines.length && !file.error ? (
          <div className="file-notice viewer-notice">
            Showing the first {file.lines.length.toLocaleString()} of{' '}
            {file.total.toLocaleString()} lines.
          </div>
        ) : null}
      </div>
    </div>
  );
}

interface FilePreviewProps {
  view: ViewParams;
  path: string;
  line: number | null;
  query: string;
}

const previewBefore = 60;
const previewAfter = 90;

export function FilePreview({ view, path, line, query }: FilePreviewProps) {
  const { mergePalette } = useDiffActions();
  const [state, setState] = useState<FileLines | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const key = `${viewSignature(view)}|${path}|${line ?? ''}`;
  const image = isImagePath(path);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    if (image) return;
    const controller = new AbortController();
    const start = Math.max(1, (line ?? 1) - previewBefore);
    const timer = window.setTimeout(() => {
      api
        .lines(
          viewRef.current,
          path,
          start,
          (line ?? 1) + previewAfter,
          controller.signal,
        )
        .then((response) => {
          mergePalette(response.palette);
          setState({
            key,
            first: response.start,
            lines: response.lines,
            total: response.total,
            done: true,
            error: null,
          });
        })
        .catch((error: unknown) => {
          if (isAbort(error)) return;
          setState({ ...emptyLines(key), done: true, error: errorText(error) });
        });
    }, 40);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key, path, line, image, mergePalette]);

  const shown = state && state.key === key ? state : null;

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (line === null) {
      body?.scrollTo({ top: 0 });
      return;
    }
    const row = body?.querySelector(`.ln[data-line="${line}"]`);
    if (!body || !(row instanceof HTMLElement)) return;
    body.scrollTop = row.offsetTop - body.clientHeight / 3;
  }, [shown, line]);

  const find = useMemo(() => matcher(query), [query]);

  if (image) {
    return (
      <div className="preview">
        <div className="viewer-image checker">
          <img src={api.blobUrl(view, path, 'new', 'viewer')} alt={path} />
        </div>
      </div>
    );
  }
  if (!shown) {
    return (
      <div className="preview" aria-hidden="true">
        <div className="file-notice viewer-notice">Loading…</div>
      </div>
    );
  }
  if (shown.error) {
    return (
      <div className="preview">
        <div className="file-notice viewer-notice">{shown.error}</div>
      </div>
    );
  }
  const last = shown.first + shown.lines.length - 1;
  return (
    <div className="preview" ref={bodyRef}>
      <div className="hunks viewer-lines read-only" style={digitsStyle(last)}>
        <div className="hunks-inner">
          {shown.lines.map((segs, index) => {
            const number = shown.first + index;
            const text = segs.map((segment) => segment[0]).join('');
            const marks = find ? find.ranges(text) : [];
            return (
              <ViewerLine
                key={number}
                number={number}
                segs={segs}
                marks={marks.length ? marks : null}
                current={number === line ? (marks[0]?.[0] ?? -1) : -1}
                selected={false}
                commented={false}
                target={number === line}
                selectionEnd={false}
                canComment={false}
                added={false}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
