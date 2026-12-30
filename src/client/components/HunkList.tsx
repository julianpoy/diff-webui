import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronsUpDown,
  Minus,
  Plus,
} from 'lucide-react';
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import type { DiffFile, Hunk, LineKind, Segment } from '../../shared/schema.ts';
import type { Range } from '../../shared/search.ts';
import { api } from '../api.ts';
import { lineMarks, useFind } from '../find.ts';
import { computeGaps, headerFrom, type Gap } from '../gaps.ts';
import { atFileLevel, useDiffActions } from '../diffContext.ts';
import { lineOf, useLineDrag } from '../lineDrag.ts';
import { selectionFor } from '../lineSelection.ts';
import { captureAnchor, restoreAnchor } from '../scrollAnchor.ts';
import {
  commentAnchor,
  type CommentSide,
  type ReviewComment,
  type SnippetLine,
} from '../state/review.ts';
import { AddButton, hoverHandlers } from './AddButton.tsx';
import { Code } from './Code.tsx';
import { CommentThread } from './Comments.tsx';
import { toast } from './Toasts.tsx';

const expandStep = 20;
const wholeStep = 4000;
const wholeLimit = 20000;
const changedMessage =
  'This file changed since the diff was loaded. Refresh to show more lines.';

interface LineRow {
  type: 'line';
  key: string;
  kind: LineKind;
  oldNo: number | null;
  newNo: number | null;
  segs: Segment[];
  noEol: boolean;
  expanded: boolean;
}

interface HunkRow {
  type: 'hunk';
  key: string;
  hunkIndex: number | null;
  gapIndex: number;
  header: string;
  section: string;
  remaining: number | null;
  first: boolean;
  last: boolean;
}

type Row = LineRow | HunkRow;

interface Expansion {
  top: number;
  bottom: number;
}

function rowSide(
  row: LineRow,
  newOnly: boolean,
): { side: CommentSide; line: number } | null {
  if (row.kind === 'del')
    return row.oldNo === null || newOnly
      ? null
      : { side: 'old', line: row.oldNo };
  return row.newNo === null ? null : { side: 'new', line: row.newNo };
}

function rowText(row: LineRow): string {
  return row.segs.map((segment) => segment[0]).join('');
}

const marker: Record<LineKind, '+' | '-' | ' '> = {
  add: '+',
  del: '-',
  ctx: ' ',
};

interface LineViewProps {
  row: LineRow;
  showBoth: boolean;
  selected: boolean;
  commented: boolean;
  numberSide: 'old' | 'new' | 'auto';
  marks: Range[] | null;
  current: number;
  selectionEnd: boolean;
  newOnly: boolean;
}

const LineView = memo(function LineView({
  row,
  showBoth,
  selected,
  commented,
  numberSide,
  marks,
  current,
  selectionEnd,
  newOnly,
}: LineViewProps) {
  const anchor = rowSide(row, newOnly);
  const [hover, setHover] = useState(false);
  const add =
    anchor && (selectionEnd || hover) ? (
      <AddButton selection={selectionEnd} />
    ) : null;
  const kindClass =
    row.kind === 'add' ? 'ln-add' : row.kind === 'del' ? 'ln-del' : 'ln-ctx';
  return (
    <div
      className={`ln ${kindClass}${row.expanded ? ' ln-expanded' : ''}${selected ? ' ln-selected' : ''}`}
      data-side={anchor?.side}
      data-line={anchor?.line}
      {...hoverHandlers(setHover)}
    >
      {showBoth ? (
        <>
          <span
            className={`gutter${commented ? ' has-comment' : ''}`}
            data-gutter=""
          >
            {row.oldNo ?? ''}
          </span>
          <span className="gutter" data-gutter="">
            {row.newNo ?? ''}
            {add}
          </span>
        </>
      ) : (
        <span
          className={`gutter${commented ? ' has-comment' : ''}`}
          data-gutter=""
        >
          {numberSide === 'old' || (numberSide === 'auto' && row.kind === 'del')
            ? row.oldNo
            : row.newNo}
          {add}
        </span>
      )}
      <span className="marker" aria-hidden="true">
        {marker[row.kind]}
      </span>
      <span className="code">
        <Code segs={row.segs} marks={marks} current={current} />
        {row.noEol ? (
          <span
            className="no-eol"
            title="No newline at end of file"
            aria-label="No newline at end of file"
          >
            ⊘
          </span>
        ) : null}
      </span>
    </div>
  );
});

interface HunkHeaderProps {
  row: HunkRow;
  busy: boolean;
  onExpand: (gapIndex: number, direction: 'up' | 'down' | 'all') => void;
  stageLabel: string | null;
  onStage: (hunkIndex: number) => void;
}

function HunkHeader({
  row,
  busy,
  onExpand,
  stageLabel,
  onStage,
}: HunkHeaderProps) {
  const remaining = row.remaining;
  const canExpand = remaining === null || remaining > 0;
  const small = remaining !== null && remaining <= expandStep;
  return (
    <div className={`hunk-row${row.hunkIndex === null ? ' hunk-end' : ''}`}>
      <div className="hunk-expand">
        {canExpand && small ? (
          <button
            type="button"
            className="expand-button"
            disabled={busy}
            aria-label={`Show ${remaining} hidden lines`}
            onClick={() => onExpand(row.gapIndex, 'all')}
          >
            <ChevronsUpDown size={16} />
          </button>
        ) : null}
        {canExpand && !small && !row.first ? (
          <button
            type="button"
            className="expand-button"
            disabled={busy}
            aria-label="Show more lines below the previous change"
            onClick={() => onExpand(row.gapIndex, 'down')}
          >
            <ArrowDownToLine size={16} />
          </button>
        ) : null}
        {canExpand && !small && !row.last ? (
          <button
            type="button"
            className="expand-button"
            disabled={busy}
            aria-label="Show more lines above this change"
            onClick={() => onExpand(row.gapIndex, 'up')}
          >
            <ArrowUpToLine size={16} />
          </button>
        ) : null}
      </div>
      <div className="hunk-text">
        {row.hunkIndex === null ? (
          canExpand ? (
            <span className="hunk-more">
              {remaining === null
                ? 'Show more lines'
                : `${remaining} more lines`}
            </span>
          ) : null
        ) : (
          <>
            <span className="hunk-range">
              {row.header.replace(/ @@.*$/, ' @@')}
            </span>
            {row.section ? (
              <span className="hunk-section"> {row.section}</span>
            ) : null}
          </>
        )}
      </div>
      {stageLabel && row.hunkIndex !== null ? (
        <button
          type="button"
          className="hunk-stage"
          disabled={busy}
          onClick={() => {
            if (row.hunkIndex !== null) onStage(row.hunkIndex);
          }}
        >
          {stageLabel === 'Stage' ? <Plus size={14} /> : <Minus size={14} />}
          {stageLabel}
        </button>
      ) : null}
    </div>
  );
}

interface HunkListProps {
  file: DiffFile;
  comments: ReviewComment[];
  showBoth: boolean;
  split: boolean;
  whole: boolean;
  onWhole: (whole: boolean) => void;
}

type DisplayItem =
  | HunkRow
  | { type: 'single'; key: string; row: LineRow }
  | {
      type: 'pair';
      key: string;
      left: LineRow | null;
      right: LineRow | null;
    };

function single(row: Row): DisplayItem {
  return row.type === 'hunk' ? row : { type: 'single', key: row.key, row };
}

function pairRows(rows: Row[]): DisplayItem[] {
  const items: DisplayItem[] = [];
  let index = 0;
  while (index < rows.length) {
    const row = rows[index];
    if (!row) break;
    if (row.type === 'hunk') {
      items.push(row);
      index++;
      continue;
    }
    if (row.kind === 'ctx') {
      items.push({ type: 'pair', key: row.key, left: row, right: row });
      index++;
      continue;
    }
    const dels: LineRow[] = [];
    const adds: LineRow[] = [];
    while (index < rows.length) {
      const next = rows[index];
      if (next?.type !== 'line' || next.kind !== 'del') break;
      dels.push(next);
      index++;
    }
    while (index < rows.length) {
      const next = rows[index];
      if (next?.type !== 'line' || next.kind !== 'add') break;
      adds.push(next);
      index++;
    }
    const count = Math.max(dels.length, adds.length);
    for (let i = 0; i < count; i++) {
      const left = dels[i] ?? null;
      const right = adds[i] ?? null;
      items.push({
        type: 'pair',
        key: `${left?.key ?? ''}|${right?.key ?? ''}`,
        left,
        right,
      });
    }
  }
  return items;
}

export function HunkList({
  file,
  comments,
  showBoth,
  split,
  whole,
  onWhole,
}: HunkListProps) {
  const actions = useDiffActions();
  const [expansions, setExpansions] = useState<Record<number, Expansion>>({});
  const [wholeExpansions, setWholeExpansions] = useState<Record<
    number,
    Expansion
  > | null>(null);
  const shown = whole && wholeExpansions ? wholeExpansions : expansions;
  const [revealed, setRevealed] = useState<Map<number, Segment[]>>(
    () => new Map(),
  );
  const [total, setTotal] = useState<number | null>(file.newTotalLines);
  const [busy, setBusy] = useState(false);

  const gaps = useMemo(
    () => computeGaps(file.hunks, total),
    [file.hunks, total],
  );

  const newOnly = file.viewedBlob !== null;
  const stageLabel =
    actions.allowStaging &&
    actions.hunkStaging &&
    file.status === 'modified' &&
    !newOnly
      ? actions.hunkStaging === 'stage'
        ? 'Stage'
        : 'Unstage'
      : null;

  const rows = useMemo(() => {
    const result: Row[] = [];
    const pushRevealed = (gap: Gap, from: number, to: number) => {
      for (let newNo = from; newNo <= to; newNo++) {
        const segs = revealed.get(newNo);
        if (!segs) continue;
        result.push({
          type: 'line',
          key: `x${newNo}`,
          kind: 'ctx',
          oldNo: newNo + gap.delta,
          newNo,
          segs,
          noEol: false,
          expanded: true,
        });
      }
    };
    gaps.forEach((gap, gapIndex) => {
      const expansion = shown[gapIndex] ?? { top: 0, bottom: 0 };
      const size =
        gap.end === null ? null : Math.max(0, gap.end - gap.start + 1);
      const remaining =
        size === null
          ? null
          : Math.max(0, size - expansion.top - expansion.bottom);
      const hunk = file.hunks[gapIndex];
      const isEnd = gapIndex === file.hunks.length;
      if (isEnd && file.hunks.length === 0) return;
      pushRevealed(gap, gap.start, gap.start + expansion.top - 1);
      if (isEnd) {
        if (remaining === null || remaining > 0) {
          result.push({
            type: 'hunk',
            key: 'end',
            hunkIndex: null,
            gapIndex,
            header: '',
            section: '',
            remaining,
            first: false,
            last: true,
          });
        }
        return;
      }
      const showHeader =
        remaining === null ||
        remaining > 0 ||
        (size === 0 && gapIndex === 0) ||
        stageLabel !== null;
      const pushBottom = () => {
        if (gap.end !== null)
          pushRevealed(gap, gap.end - expansion.bottom + 1, gap.end);
      };
      if (remaining === 0) pushBottom();
      if (hunk && showHeader) {
        result.push({
          type: 'hunk',
          key: `h${gapIndex}`,
          hunkIndex: gapIndex,
          gapIndex,
          header:
            remaining === 0 ? hunk.header : headerFrom(hunk, expansion.bottom),
          section: hunk.section,
          remaining: size === 0 ? 0 : remaining,
          first: gapIndex === 0,
          last: false,
        });
      }
      if (remaining !== 0) pushBottom();
      hunk?.lines.forEach((line, lineIndex) => {
        result.push({
          type: 'line',
          key: `${gapIndex}:${lineIndex}`,
          kind: line.kind,
          oldNo: line.oldNo,
          newNo: line.newNo,
          segs: line.segs,
          noEol: line.noEol,
          expanded: false,
        });
      });
    });
    return result;
  }, [gaps, shown, revealed, file.hunks, stageLabel]);

  const expand = useCallback(
    async (gapIndex: number, direction: 'up' | 'down' | 'all') => {
      const gap = gaps[gapIndex];
      if (!gap) return;
      const expansion = expansions[gapIndex] ?? { top: 0, bottom: 0 };
      const topEdge = gap.start + expansion.top;
      const bottomEdge = gap.end === null ? null : gap.end - expansion.bottom;
      let from: number;
      let to: number;
      if (direction === 'all' && bottomEdge !== null) {
        from = topEdge;
        to = bottomEdge;
      } else if (direction === 'up' && bottomEdge !== null) {
        to = bottomEdge;
        from = Math.max(topEdge, bottomEdge - expandStep + 1);
      } else {
        from = topEdge;
        to =
          bottomEdge === null
            ? topEdge + expandStep - 1
            : Math.min(bottomEdge, topEdge + expandStep - 1);
      }
      if (to < from) return;
      setBusy(true);
      try {
        const response = await api.lines(actions.view, file.path, from, to);
        actions.mergePalette(response.palette);
        const count = response.lines.length;
        if (gap.end !== null && count < to - from + 1) {
          toast(changedMessage, 'error');
          return;
        }
        setRevealed((previous) => {
          const next = new Map(previous);
          response.lines.forEach((segs, index) =>
            next.set(response.start + index, segs),
          );
          return next;
        });
        if (gap.end === null) setTotal(response.total);
        setExpansions((previous) => {
          const current = previous[gapIndex] ?? { top: 0, bottom: 0 };
          const next =
            direction === 'up'
              ? { ...current, bottom: current.bottom + count }
              : { ...current, top: current.top + count };
          return { ...previous, [gapIndex]: next };
        });
      } catch (error) {
        toast(
          error instanceof Error ? error.message : 'Could not load lines',
          'error',
        );
      } finally {
        setBusy(false);
      }
    },
    [gaps, expansions, actions, file.path],
  );

  const loadWhole = async (signal: AbortSignal) => {
    if ((total ?? 0) > wholeLimit)
      throw new Error('This file is too long to show in the diff.');
    const loaded = new Map(revealed);
    const next: Record<number, Expansion> = {};
    let lastLine = total;
    for (const [gapIndex, gap] of gaps.entries()) {
      const { top, bottom } = expansions[gapIndex] ?? { top: 0, bottom: 0 };
      const end = gap.end === null ? null : gap.end - bottom;
      let from = gap.start + top;
      while (end === null || from <= end) {
        const step = from + wholeStep - 1;
        const to = end === null ? step : Math.min(end, step);
        const response = await api.lines(
          actions.view,
          file.path,
          from,
          to,
          signal,
        );
        actions.mergePalette(response.palette);
        response.lines.forEach((segs, index) =>
          loaded.set(response.start + index, segs),
        );
        const count = response.lines.length;
        from += count;
        if (count === to - (from - count) + 1) continue;
        if (end !== null) throw new Error(changedMessage);
        lastLine = response.total;
        break;
      }
      next[gapIndex] = { top: from - gap.start, bottom };
    }
    return { loaded, next, lastLine };
  };
  const loadWholeRef = useRef(loadWhole);
  loadWholeRef.current = loadWhole;

  const needsWhole = whole && !wholeExpansions;
  useEffect(() => {
    if (!needsWhole) return;
    const controller = new AbortController();
    setBusy(true);
    loadWholeRef
      .current(controller.signal)
      .then(({ loaded, next, lastLine }) => {
        if (controller.signal.aborted) return;
        const anchor = captureAnchor();
        flushSync(() => {
          setRevealed(loaded);
          setTotal(lastLine);
          setWholeExpansions(next);
        });
        restoreAnchor(anchor);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        toast(
          error instanceof Error ? error.message : 'Could not load lines',
          'error',
        );
        onWhole(false);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => {
      controller.abort();
      setBusy(false);
    };
  }, [needsWhole, onWhole]);

  const composer =
    actions.composer?.path === file.path &&
    !atFileLevel(actions.composer, actions.outdated) &&
    actions.composer.origin === 'diff'
      ? actions.composer
      : null;

  const find = useFind();
  const findMatcher = find.matcher;
  const findChangedOnly = find.changedOnly;
  const marksByRow = useMemo(() => {
    const map = new Map<string, Range[]>();
    if (!findMatcher) return map;
    for (const row of rows) {
      if (row.type !== 'line' || row.expanded) continue;
      const marks = lineMarks(
        findMatcher,
        findChangedOnly,
        row.kind,
        rowText(row),
      );
      if (marks) map.set(row.key, marks);
    }
    return map;
  }, [rows, findMatcher, findChangedOnly]);
  const currentHit = find.current?.path === file.path ? find.current : null;

  const lineComments = useMemo(
    () =>
      comments.filter(
        (comment) =>
          comment.side !== 'file' &&
          !actions.outdated.has(comment.id) &&
          !(newOnly && comment.side === 'old'),
      ),
    [comments, newOnly, actions.outdated],
  );

  const commentsByAnchor = useMemo(() => {
    const map = new Map<string, ReviewComment[]>();
    for (const comment of lineComments) {
      const key = commentAnchor(comment.side, comment.end);
      const list = map.get(key) ?? [];
      list.push(comment);
      map.set(key, list);
    }
    return map;
  }, [lineComments]);

  const commentedLines = useMemo(() => {
    const set = new Set<string>();
    for (const comment of lineComments) {
      for (let line = comment.start; line <= comment.end; line++)
        set.add(commentAnchor(comment.side, line));
    }
    return set;
  }, [lineComments]);

  const snippetFor = (
    side: CommentSide,
    start: number,
    end: number,
  ): SnippetLine[] => {
    let firstIndex = -1;
    let lastIndex = -1;
    rows.forEach((row, index) => {
      if (row.type !== 'line') return;
      const anchor = rowSide(row, newOnly);
      if (
        !anchor ||
        anchor.side !== side ||
        anchor.line < start ||
        anchor.line > end
      )
        return;
      if (firstIndex === -1) firstIndex = index;
      lastIndex = index;
    });
    if (firstIndex === -1) return [];
    const snippet: SnippetLine[] = [];
    for (let index = firstIndex; index <= lastIndex; index++) {
      const row = rows[index];
      if (row?.type === 'line')
        snippet.push({ marker: marker[row.kind], text: rowText(row) });
    }
    return snippet;
  };

  const drag = useLineDrag((side, start, end, dragged, detail) => {
    if (dragged) {
      actions.selectRange({
        path: file.path,
        side,
        start,
        end,
        anchor: detail.anchor,
        origin: 'diff',
      });
      return;
    }
    actions.pickLine(
      { path: file.path, side, line: start, origin: 'diff' },
      detail.shift ? 'extend' : 'single',
    );
  });

  const onBodyClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const add = target.closest('[data-line-add]');
    const addPoint = add ? lineOf(add) : null;
    if (addPoint) {
      actions.openComment({ path: file.path, ...addPoint, origin: 'diff' });
      return;
    }
    if (drag.takeClick()) return;
    const gutter = target.closest('[data-gutter]');
    const point = gutter ? lineOf(gutter) : null;
    if (point)
      actions.pickLine({ path: file.path, ...point, origin: 'diff' }, 'tap');
  };

  const selection = selectionFor(actions.selection, file.path, 'diff');
  const highlight = drag.span ?? composer ?? selection;

  const maxLine = Math.max(
    1,
    total ?? 0,
    ...file.hunks.map((hunk) =>
      Math.max(hunk.oldStart + hunk.oldLines, hunk.newStart + hunk.newLines),
    ),
  );
  const digits = String(maxLine).length;

  const onStage = async (hunkIndex: number) => {
    setBusy(true);
    try {
      await actions.stageHunk(file, hunkIndex);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`hunks${split ? ' split' : showBoth ? ' two-gutters' : ''}`}
      style={{ '--gutter-digits': String(digits) }}
      onClick={onBodyClick}
      onPointerDown={drag.onPointerDown}
      onMouseDown={drag.onMouseDown}
    >
      <div className="hunks-inner">
        {(split ? pairRows(rows) : rows.map(single)).map((item) => {
          if (item.type === 'hunk') {
            return (
              <HunkHeader
                key={item.key}
                row={item}
                busy={busy}
                onExpand={expand}
                stageLabel={stageLabel}
                onStage={onStage}
              />
            );
          }
          const halves =
            item.type === 'single' ? [item.row] : [item.left, item.right];
          const anchors: string[] = [];
          for (const half of halves) {
            const anchor = half ? rowSide(half, newOnly) : null;
            if (!anchor) continue;
            const key = commentAnchor(anchor.side, anchor.line);
            if (!anchors.includes(key)) anchors.push(key);
          }
          const view = (
            half: LineRow | null,
            position: 'single' | 'left' | 'right',
          ) => {
            if (!half) return <div key={position} className="ln ln-empty" />;
            const anchor = rowSide(half, newOnly);
            const anchorKey = anchor
              ? commentAnchor(anchor.side, anchor.line)
              : null;
            const selected = Boolean(
              highlight &&
              anchor &&
              anchor.side === highlight.side &&
              anchor.line >= highlight.start &&
              anchor.line <= highlight.end,
            );
            return (
              <LineView
                key={position}
                row={half}
                showBoth={showBoth && !split}
                selected={selected}
                commented={anchorKey ? commentedLines.has(anchorKey) : false}
                marks={marksByRow.get(half.key) ?? null}
                current={
                  currentHit &&
                  anchor &&
                  currentHit.side === anchor.side &&
                  currentHit.line === anchor.line
                    ? currentHit.start
                    : -1
                }
                selectionEnd={Boolean(
                  !drag.span &&
                  !composer &&
                  selection &&
                  anchor &&
                  (position !== 'left' || anchor.side === 'old') &&
                  anchor.side === selection.side &&
                  anchor.line === selection.end,
                )}
                newOnly={newOnly}
                numberSide={
                  position === 'left'
                    ? 'old'
                    : position === 'right'
                      ? 'new'
                      : 'auto'
                }
              />
            );
          };
          return (
            <Fragment key={item.key}>
              {item.type === 'single' ? (
                view(item.row, 'single')
              ) : (
                <div className="split-row">
                  {view(item.left, 'left')}
                  {view(item.right, 'right')}
                </div>
              )}
              {anchors.map((anchorKey) => {
                const threadComments = commentsByAnchor.get(anchorKey);
                const composerHere = Boolean(
                  composer &&
                  commentAnchor(composer.side, composer.end) === anchorKey,
                );
                if (!threadComments && !composerHere) return null;
                return (
                  <div className="ln-thread" key={anchorKey}>
                    <CommentThread
                      origin="diff"
                      comments={threadComments ?? []}
                      composer={composerHere ? composer : null}
                      snippet={
                        composer && composerHere
                          ? snippetFor(
                              composer.side,
                              composer.start,
                              composer.end,
                            )
                          : []
                      }
                    />
                  </div>
                );
              })}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
