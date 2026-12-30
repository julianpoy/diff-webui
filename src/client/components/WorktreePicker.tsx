import { Check, ChevronDown, GitBranch, Lock, Search } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as InputKeyboardEvent,
} from 'react';
import type { Worktree } from '../../shared/schema.ts';
import { matcher } from '../../shared/search.ts';
import { sortWorktrees } from '../worktrees.ts';

function branchLabel(worktree: Worktree): string {
  if (worktree.branch) return worktree.branch;
  return worktree.head
    ? `detached at ${worktree.head.slice(0, 7)}`
    : 'detached';
}

function changesLabel(worktree: Worktree): string | null {
  if (worktree.missing) return 'missing';
  if (worktree.changes === null) return null;
  if (worktree.changes === 0) return worktree.unmerged ? null : 'clean';
  return `${worktree.changes} changed`;
}

function unmergedLabel(worktree: Worktree): string | null {
  if (worktree.missing || !worktree.unmerged) return null;
  return `${worktree.unmerged} unmerged`;
}

function unmergedTitle(worktree: Worktree): string {
  return `${worktree.unmerged} ${worktree.unmerged === 1 ? 'commit is' : 'commits are'} not in the default branch`;
}

function displayPath(path: string, worktrees: Worktree[]): string {
  const main = worktrees.find((worktree) => worktree.isMain)?.path;
  if (!main) return path;
  const parent = main.slice(0, main.lastIndexOf('/') + 1);
  return parent && path.startsWith(parent) ? path.slice(parent.length) : path;
}

interface WorktreePickerProps {
  worktrees: Worktree[];
  current: string;
  onSelect: (path: string) => void;
  autoFocus: boolean;
}

export function WorktreePicker({
  worktrees,
  current,
  onSelect,
  autoFocus,
}: WorktreePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [position, setPosition] = useState(0);
  const selected = worktrees.find((worktree) => worktree.path === current);
  const shown = useMemo(() => {
    const find = matcher(query.trim());
    const sorted = sortWorktrees(worktrees);
    return find
      ? sorted.filter(
          (worktree) =>
            find.test(branchLabel(worktree)) ||
            find.test(displayPath(worktree.path, worktrees)),
        )
      : sorted;
  }, [worktrees, query]);
  const target = shown[Math.min(position, shown.length - 1)] ?? null;

  const toggle = () => {
    setQuery('');
    setPosition(0);
    setOpen((value) => !value);
  };

  const pick = (worktree: Worktree) => {
    if (worktree.missing) return;
    setOpen(false);
    if (worktree.path !== current) onSelect(worktree.path);
  };

  const onFilterKey = (event: InputKeyboardEvent<HTMLInputElement>) => {
    const last = shown.length - 1;
    if (event.key === 'ArrowDown') setPosition(Math.min(last, position + 1));
    else if (event.key === 'ArrowUp') setPosition(Math.max(0, position - 1));
    else if (event.key === 'Enter') {
      if (target) pick(target);
    } else return;
    event.preventDefault();
  };

  useEffect(() => {
    listRef.current
      ?.querySelector('.worktree-option.target')
      ?.scrollIntoView({ block: 'nearest' });
  }, [target?.path]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && rootRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <div className="worktree-picker" ref={rootRef}>
      <button
        type="button"
        className="worktree-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select worktree"
        onClick={toggle}
      >
        <GitBranch size={18} className="worktree-icon" />
        <span className="worktree-text">
          <span className="worktree-branch">
            <span className="worktree-branch-name">
              {selected ? branchLabel(selected) : 'Select a worktree'}
            </span>
          </span>
          <span className="worktree-meta">
            <span className="worktree-path tail">
              <bdi>
                {selected ? displayPath(selected.path, worktrees) : null}
              </bdi>
            </span>
            {selected
              ? [changesLabel(selected), unmergedLabel(selected)].map(
                  (label) =>
                    label ? (
                      <span key={label} className="worktree-meta-changes">
                        · {label}
                      </span>
                    ) : null,
                )
              : null}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={`worktree-chevron${open ? ' open' : ''}`}
        />
      </button>
      {open ? (
        <div className="worktree-list">
          <div className="worktree-filter">
            <div className="filter-box">
              <Search size={14} />
              <input
                type="search"
                value={query}
                placeholder="Filter worktrees"
                aria-label="Filter worktrees"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                autoFocus={autoFocus}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPosition(0);
                }}
                onKeyDown={onFilterKey}
              />
            </div>
          </div>
          {shown.length === 0 ? (
            <p className="muted empty-list">No worktrees match.</p>
          ) : null}
          <ul role="listbox" aria-label="Worktrees" ref={listRef}>
            {shown.map((worktree) => {
              const active = worktree.path === current;
              const changes = changesLabel(worktree);
              const unmerged = unmergedLabel(worktree);
              return (
                <li key={worktree.path}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={worktree.missing}
                    className={`worktree-option${active ? ' active' : ''}${worktree === target ? ' target' : ''}`}
                    onClick={() => pick(worktree)}
                  >
                    <span className="worktree-check">
                      {active ? <Check size={16} /> : null}
                    </span>
                    <span className="worktree-text">
                      <span className="worktree-branch">
                        <span className="worktree-branch-name">
                          {branchLabel(worktree)}
                        </span>
                        {worktree.locked ? (
                          <Lock
                            size={12}
                            className="worktree-lock"
                            aria-label="Locked"
                          />
                        ) : null}
                      </span>
                      <span
                        className="worktree-path tail"
                        title={worktree.path}
                      >
                        <bdi>{displayPath(worktree.path, worktrees)}</bdi>
                      </span>
                    </span>
                    <span className="worktree-badges">
                      {changes ? (
                        <span
                          className={`worktree-badge${worktree.changes ? ' dirty' : ''}`}
                        >
                          {changes}
                        </span>
                      ) : null}
                      {unmerged ? (
                        <span
                          className="worktree-badge unmerged"
                          title={unmergedTitle(worktree)}
                        >
                          {unmerged}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
