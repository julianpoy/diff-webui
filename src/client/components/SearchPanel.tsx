import { Search, X } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import type { Range } from '../../shared/search.ts';

export function Marked({
  text,
  ranges,
  offset = 0,
}: {
  text: string;
  ranges: Range[];
  offset?: number;
}) {
  const out: ReactNode[] = [];
  let position = 0;
  for (const [from, to] of ranges) {
    const start = Math.max(0, from - offset);
    const end = Math.min(text.length, to - offset);
    if (end <= start) continue;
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

export function splitPath(path: string): [string, string] {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? ['', path]
    : [path.slice(0, slash + 1), path.slice(slash + 1)];
}

interface SearchPanelProps {
  label: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  pending: boolean;
  status: string;
  results: string;
  count: number;
  selected: number;
  onSelected: (index: number) => void;
  onEnter: () => void;
  onClose: () => void;
  isWide: boolean;
  preview: ReactNode;
  children: ReactNode;
}

export function SearchPanel(props: SearchPanelProps) {
  const { results, count, selected, onSelected, onClose } = props;
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    const row = listRef.current?.querySelector('.result-row.selected');
    row?.scrollIntoView({ block: 'nearest' });
  }, [selected, count, results]);

  const move = (delta: number) => {
    if (count > 0)
      onSelected(Math.max(0, Math.min(count - 1, selected + delta)));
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
    else if (event.key === 'Enter') props.onEnter();
    else if (event.key === 'Escape') onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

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
        aria-label={props.label}
      >
        <div className="search-input">
          <Search size={17} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={props.query}
            placeholder={props.placeholder}
            aria-label={props.placeholder}
            enterKeyHint="search"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => props.onQuery(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {props.pending ? (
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
            {props.children}
          </div>
          {props.isWide ? (
            <div className="search-preview">
              {props.preview ?? (
                <div className="preview-empty muted">
                  The selected result shows here.
                </div>
              )}
            </div>
          ) : null}
        </div>
        <div className="search-status">
          <span>{props.status}</span>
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
