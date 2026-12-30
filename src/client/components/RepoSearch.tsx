import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { GrepMatch } from '../../shared/schema.ts';
import { matcher } from '../../shared/search.ts';
import { api, ApiError, type ViewParams } from '../api.ts';
import { matchPaths } from '../fuzzy.ts';
import { FileBadges, type PathInfo } from './FileBadges.tsx';
import { FileResult } from './FileFinder.tsx';
import { FilePreview } from './FileViewer.tsx';
import { Marked, SearchPanel, splitPath } from './SearchPanel.tsx';
import { StatusIcon } from './StatusIcon.tsx';

interface RepoSearchProps {
  view: ViewParams;
  paths: string[] | null;
  changed: ReadonlySet<string>;
  initialQuery: string;
  isWide: boolean;
  info: (path: string) => PathInfo;
  onOpen: (path: string, line: number | null) => void;
  onClose: () => void;
}

const fileLimit = 8;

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
  const { view, paths, changed, onOpen, onClose } = props;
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
  const named = useMemo(
    () => (shown ? matchPaths(paths ?? [], changed, shown.query) : []),
    [shown, paths, changed],
  );
  const files = named.slice(0, fileLimit);
  const count = files.length + matches.length;
  const index = Math.min(selected, count - 1);
  const match = matches[index - files.length];
  const active = files[index]
    ? { path: files[index].path, line: null }
    : match
      ? { path: match.path, line: match.line }
      : null;
  const pending = Boolean(query) && result?.query !== query;

  let status: string;
  if (!query) status = 'Type to search text and file names in the repo.';
  else if (error) status = error;
  else if (!shown) status = 'Searching…';
  else if (count === 0) status = 'No results';
  else {
    const parts: string[] = [];
    if (named.length > 0)
      parts.push(
        `${named.length.toLocaleString()} file ${named.length === 1 ? 'name' : 'names'}`,
      );
    if (matches.length > 0)
      parts.push(
        `${matches.length.toLocaleString()}${shown.truncated ? '+' : ''} ${matches.length === 1 ? 'result' : 'results'} in ${fileCount.toLocaleString()} ${fileCount === 1 ? 'file' : 'files'}${shown.truncated ? ` (showing the first ${matches.length.toLocaleString()})` : ''}`,
      );
    status = parts.join(' · ');
  }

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
      count={count}
      selected={index}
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
              {active.path}
              {active.line === null ? '' : `:${active.line}`}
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
      {files.length > 0 ? (
        <div className="result-file result-group">
          File names
          {named.length > files.length ? (
            <span className="muted">
              First {files.length} of {named.length.toLocaleString()}
            </span>
          ) : null}
        </div>
      ) : null}
      {files.map((found, fileIndex) => (
        <FileResult
          key={found.path}
          found={found}
          selected={fileIndex === index}
          info={props.info}
          onOpen={() => onOpen(found.path, null)}
          onHover={() => {
            if (props.isWide && fileIndex !== index) setSelected(fileIndex);
          }}
        />
      ))}
      {matches.map((match, matchIndex) => {
        const row = files.length + matchIndex;
        const header = match.path !== previous;
        previous = match.path;
        return (
          <Fragment key={`${match.path}:${match.line}:${matchIndex}`}>
            {header ? (
              <ResultHeader path={match.path} info={props.info} />
            ) : null}
            <button
              type="button"
              role="option"
              aria-selected={row === index}
              className={`result-row${row === index ? ' selected' : ''}`}
              onClick={() => onOpen(match.path, match.line)}
              onMouseMove={() => {
                if (props.isWide && row !== index) setSelected(row);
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
