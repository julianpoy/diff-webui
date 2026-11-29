import { Search, X } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { GrepMatch } from '../../shared/schema.ts';
import { matcher, type Matcher } from '../../shared/search.ts';
import { api, ApiError, type ViewParams } from '../api.ts';
import { FileBadges, type PathInfo } from './FileBadges.tsx';
import { FilePreview } from './FileViewer.tsx';
import { StatusIcon } from './StatusIcon.tsx';

interface RepoSearchProps {
  view: ViewParams;
  initialQuery: string;
  isWide: boolean;
  info: (path: string) => PathInfo;
  onOpen: (path: string, line: number) => void;
  onClose: () => void;
}

interface Result {
  query: string;
  matches: GrepMatch[];
  truncated: boolean;
}

function marked(text: string, find: Matcher | null): ReactNode {
  const ranges = find ? find.ranges(text) : [];
  if (ranges.length === 0) return text;
  const out: ReactNode[] = [];
  let position = 0;
  for (const [start, end] of ranges) {
    if (start > position) out.push(text.slice(position, start));
    out.push(
      <mark key={start} className="find-hit">
        {text.slice(start, end)}
      </mark>,
    );
    position = end;
  }
  if (position < text.length) out.push(text.slice(position));
  return out;
}

function splitPath(path: string): [string, string] {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? ['', path]
    : [path.slice(0, slash + 1), path.slice(slash + 1)];
}

function ResultHeader({
  path,
  info,
}: {
  path: string;
  info: (path: string) => PathInfo;
}) {
  const [dir, name] = splitPath(path);
  const details = info(path);
  return (
    <div className="result-file" title={path}>
      {details.file ? (
        <StatusIcon status={details.file.status} size={14} />
      ) : null}
      <span className="result-path">
        {dir ? <span className="path-dir">{dir}</span> : null}
        <span className="path-name">{name}</span>
      </span>
      <FileBadges
        file={details.file}
        viewed={details.viewed}
        comments={details.comments}
      />
    </div>
  );
}

export function RepoSearch(props: RepoSearchProps) {
  const { view, onOpen, onClose } = props;
  const [query, setQuery] = useState(props.initialQuery);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    if (!query) {
      setResult(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .grep(viewRef.current, query, controller.signal)
        .then((response) => {
          setResult({ query, ...response });
          setError(null);
          setSelected(0);
        })
        .catch((reason: unknown) => {
          if (reason instanceof DOMException && reason.name === 'AbortError')
            return;
          setError(
            reason instanceof ApiError ? reason.message : 'Search failed',
          );
        });
    }, 70);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const shown = result && query ? result : null;
  const matches = useMemo(() => shown?.matches ?? [], [shown]);
  const find = useMemo(() => (shown ? matcher(shown.query) : null), [shown]);
  const fileCount = useMemo(
    () => new Set(matches.map((match) => match.path)).size,
    [matches],
  );
  const active = matches[Math.min(selected, matches.length - 1)] ?? null;
  const pending = Boolean(query) && result?.query !== query;

  useEffect(() => {
    const row = listRef.current?.querySelector('.result-row.selected');
    row?.scrollIntoView({ block: 'nearest' });
  }, [selected, matches]);

  const move = (delta: number) => {
    if (matches.length === 0) return;
    setSelected((current) =>
      Math.max(0, Math.min(matches.length - 1, current + delta)),
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const key = event.key.toLowerCase();
    const ctrl = event.ctrlKey && !event.metaKey && !event.altKey;
    if (event.key === 'ArrowDown' || (ctrl && (key === 'n' || key === 'j')))
      move(1);
    else if (event.key === 'ArrowUp' || (ctrl && (key === 'p' || key === 'k')))
      move(-1);
    else if (event.key === 'PageDown') move(10);
    else if (event.key === 'PageUp') move(-10);
    else if (event.key === 'Enter') {
      if (active) onOpen(active.path, active.line);
    } else if (event.key === 'Escape') onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  let status: string;
  if (!query) status = 'Type to search every file in the repo.';
  else if (error) status = error;
  else if (!shown) status = 'Searching…';
  else if (matches.length === 0) status = 'No results';
  else
    status = `${matches.length.toLocaleString()}${shown.truncated ? '+' : ''} ${matches.length === 1 ? 'result' : 'results'} in ${fileCount.toLocaleString()} ${fileCount === 1 ? 'file' : 'files'}${shown.truncated ? ` (showing the first ${matches.length.toLocaleString()})` : ''}`;

  let previous = '';
  return (
    <div
      className={`search-overlay${props.isWide ? ' wide' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="search-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Search repo"
      >
        <div className="search-input">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            placeholder="Search text in the repo"
            aria-label="Search text in the repo"
            enterKeyHint="search"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {pending ? (
            <span className="search-spinner" aria-hidden="true" />
          ) : null}
          <button
            type="button"
            className="icon-button"
            aria-label="Close search"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div className="search-main">
          <div className="search-results" ref={listRef} role="listbox">
            {matches.map((match, index) => {
              const header = match.path !== previous;
              previous = match.path;
              return (
                <Fragment key={`${match.path}:${match.line}:${index}`}>
                  {header ? (
                    <ResultHeader path={match.path} info={props.info} />
                  ) : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === selected}
                    className={`result-row${index === selected ? ' selected' : ''}`}
                    onClick={() => onOpen(match.path, match.line)}
                    onMouseMove={() => {
                      if (props.isWide && index !== selected)
                        setSelected(index);
                    }}
                  >
                    <span className="result-line">{match.line}</span>
                    <span className="result-text">
                      {match.clippedStart ? '…' : ''}
                      {marked(match.text, find)}
                      {match.clippedEnd ? '…' : ''}
                    </span>
                  </button>
                </Fragment>
              );
            })}
          </div>
          {props.isWide ? (
            <div className="search-preview">
              {active && shown ? (
                <>
                  <div className="preview-title" title={active.path}>
                    {active.path}:{active.line}
                  </div>
                  <FilePreview
                    view={view}
                    path={active.path}
                    line={active.line}
                    query={shown.query}
                  />
                </>
              ) : (
                <div className="preview-empty muted">
                  The selected result shows here.
                </div>
              )}
            </div>
          ) : null}
        </div>
        <div className="search-status">
          <span>{status}</span>
          {props.isWide ? (
            <span className="search-keys muted">
              ↑↓ or Ctrl+N/P to move · Enter to open · Esc to close
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
