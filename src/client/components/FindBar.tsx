import {
  ChevronDown,
  ChevronUp,
  Diff,
  Search,
  TextSearch,
  X,
} from 'lucide-react';
import type { Ref } from 'react';

interface FindBarProps {
  query: string;
  onQuery: (query: string) => void;
  index: number;
  count: number;
  searching: boolean;
  changedOnly: boolean | null;
  onChangedOnly: (value: boolean) => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  inputRef: Ref<HTMLInputElement>;
  label: string;
  onSearchRepo?: () => void;
}

export function FindBar(props: FindBarProps) {
  const status = !props.query
    ? ''
    : props.count === 0
      ? props.searching
        ? 'Searching…'
        : 'No results'
      : `${props.index + 1} of ${props.count.toLocaleString()}${props.searching ? '…' : ''}`;
  return (
    <div className="find-bar" role="search">
      <Search size={15} className="find-icon" aria-hidden="true" />
      <input
        ref={props.inputRef}
        type="search"
        value={props.query}
        placeholder={props.label}
        aria-label={props.label}
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => props.onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            if (event.shiftKey) props.onPrev();
            else props.onNext();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
          }
        }}
      />
      <span className="find-count" aria-live="polite">
        {status}
      </span>
      {props.changedOnly !== null ? (
        <button
          type="button"
          className="icon-button small"
          aria-label="Changed lines only"
          aria-pressed={props.changedOnly}
          title="Changed lines only"
          onClick={() => props.onChangedOnly(!props.changedOnly)}
        >
          <Diff size={16} />
        </button>
      ) : null}
      {props.onSearchRepo ? (
        <button
          type="button"
          className="icon-button small"
          aria-label="Search the repo for this text"
          title="Search the repo for this text"
          onClick={props.onSearchRepo}
        >
          <TextSearch size={16} />
        </button>
      ) : null}
      <button
        type="button"
        className="icon-button small"
        aria-label="Previous match"
        disabled={props.count === 0}
        onClick={props.onPrev}
      >
        <ChevronUp size={18} />
      </button>
      <button
        type="button"
        className="icon-button small"
        aria-label="Next match"
        disabled={props.count === 0}
        onClick={props.onNext}
      >
        <ChevronDown size={18} />
      </button>
      <button
        type="button"
        className="icon-button small"
        aria-label="Close find"
        onClick={props.onClose}
      >
        <X size={18} />
      </button>
    </div>
  );
}
