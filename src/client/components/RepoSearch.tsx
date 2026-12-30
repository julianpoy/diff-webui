import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { GrepMatch } from '../../shared/schema.ts';
import { matcher } from '../../shared/search.ts';
import { api, ApiError, type ViewParams } from '../api.ts';
import { FileBadges, type PathInfo } from './FileBadges.tsx';
import { FilePreview } from './FileViewer.tsx';
import { Marked, SearchPanel, splitPath } from './SearchPanel.tsx';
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
  const viewRef = useRef(view);
  viewRef.current = view;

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

  let status: string;
  if (!query) status = 'Type to search every file in the repo.';
  else if (error) status = error;
  else if (!shown) status = 'Searching…';
  else if (matches.length === 0) status = 'No results';
  else
    status = `${matches.length.toLocaleString()}${shown.truncated ? '+' : ''} ${matches.length === 1 ? 'result' : 'results'} in ${fileCount.toLocaleString()} ${fileCount === 1 ? 'file' : 'files'}${shown.truncated ? ` (showing the first ${matches.length.toLocaleString()})` : ''}`;

  let previous = '';
  return (
    <SearchPanel
      label="Search repo"
      placeholder="Search text in the repo"
      query={query}
      onQuery={setQuery}
      pending={pending}
      status={status}
      results={shown?.query ?? ''}
      count={matches.length}
      selected={Math.min(selected, matches.length - 1)}
      onSelected={setSelected}
      onEnter={() => {
        if (active) onOpen(active.path, active.line);
      }}
      onClose={onClose}
      isWide={props.isWide}
      preview={
        active && shown ? (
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
        ) : null
      }
    >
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
                if (props.isWide && index !== selected) setSelected(index);
              }}
            >
              <span className="result-line">{match.line}</span>
              <span className="result-text">
                {match.clippedStart ? '…' : ''}
                <Marked
                  text={match.text}
                  ranges={find?.ranges(match.text) ?? []}
                />
                {match.clippedEnd ? '…' : ''}
              </span>
            </button>
          </Fragment>
        );
      })}
    </SearchPanel>
  );
}
