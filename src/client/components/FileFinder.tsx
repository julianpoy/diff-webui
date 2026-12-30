import { FileText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import type { ViewParams } from '../api.ts';
import { findFiles, type FoundFile } from '../fuzzy.ts';
import { FileBadges, type PathInfo } from './FileBadges.tsx';
import { FilePreview } from './FileViewer.tsx';
import { Marked, SearchPanel, splitPath } from './SearchPanel.tsx';
import { StatusIcon } from './StatusIcon.tsx';

const shownLimit = 200;

export function FileResult({
  found,
  selected,
  info,
  onOpen,
  onHover,
}: {
  found: FoundFile;
  selected: boolean;
  info: (path: string) => PathInfo;
  onOpen: () => void;
  onHover: () => void;
}) {
  const [dir, name] = splitPath(found.path);
  const details = info(found.path);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`result-row file-result${selected ? ' selected' : ''}`}
      title={found.path}
      onClick={onOpen}
      onMouseMove={onHover}
    >
      {details.file ? (
        <StatusIcon status={details.file.status} />
      ) : (
        <FileText size={16} className="other-icon" />
      )}
      <span className="file-result-path">
        <span className="path-name">
          <Marked text={name} ranges={found.ranges} offset={dir.length} />
        </span>
        {dir ? (
          <span className="path-dir">
            <Marked text={dir} ranges={found.ranges} />
          </span>
        ) : null}
      </span>
      <FileBadges
        file={details.file}
        viewed={details.viewed}
        comments={details.comments}
      />
    </button>
  );
}

interface FileFinderProps {
  view: ViewParams;
  paths: string[] | null;
  changed: ReadonlySet<string>;
  isWide: boolean;
  info: (path: string) => PathInfo;
  onOpen: (path: string) => void;
  onClose: () => void;
}

export function FileFinder(props: FileFinderProps) {
  const { paths, changed, isWide, onOpen } = props;
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const deferred = useDeferredValue(query);
  const found = useMemo(
    () => findFiles(paths ?? [], changed, deferred),
    [paths, changed, deferred],
  );
  const shown = found.slice(0, shownLimit);
  const active = shown[selected] ?? null;

  let status: string;
  if (found.length === 0) status = paths ? 'No files match' : 'Loading…';
  else {
    status = `${found.length.toLocaleString()} ${found.length === 1 ? 'file' : 'files'}`;
    if (found.length > shown.length)
      status += ` (showing the first ${shown.length})`;
  }

  return (
    <SearchPanel
      label="Find file"
      placeholder="Find a file by name"
      query={query}
      onQuery={(next) => {
        setQuery(next);
        setSelected(0);
      }}
      pending={!paths || deferred !== query}
      status={status}
      results={deferred}
      count={shown.length}
      selected={selected}
      onSelected={setSelected}
      onEnter={() => {
        const target =
          deferred === query
            ? active
            : findFiles(paths ?? [], changed, query)[0];
        if (target) onOpen(target.path);
      }}
      onClose={props.onClose}
      isWide={isWide}
      preview={
        active ? (
          <>
            <div className="preview-title" title={active.path}>
              {active.path}
            </div>
            <FilePreview
              view={props.view}
              path={active.path}
              line={null}
              query=""
            />
          </>
        ) : null
      }
    >
      {shown.map((item, index) => (
        <FileResult
          key={item.path}
          found={item}
          selected={index === selected}
          info={props.info}
          onOpen={() => onOpen(item.path)}
          onHover={() => {
            if (isWide && index !== selected) setSelected(index);
          }}
        />
      ))}
    </SearchPanel>
  );
}
