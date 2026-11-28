import { Check, ChevronDown, GitBranch, Lock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Worktree } from '../../shared/schema.ts';

function branchLabel(worktree: Worktree): string {
  if (worktree.branch) return worktree.branch;
  return worktree.head
    ? `detached at ${worktree.head.slice(0, 7)}`
    : 'detached';
}

function changesLabel(worktree: Worktree): string | null {
  if (worktree.missing) return 'missing';
  if (worktree.changes === null) return null;
  if (worktree.changes === 0) return 'clean';
  return `${worktree.changes} changed`;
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
}

export function WorktreePicker({
  worktrees,
  current,
  onSelect,
}: WorktreePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = worktrees.find((worktree) => worktree.path === current);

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
        onClick={() => setOpen((value) => !value)}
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
            {selected && changesLabel(selected) ? (
              <span className="worktree-meta-changes">
                · {changesLabel(selected)}
              </span>
            ) : null}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={`worktree-chevron${open ? ' open' : ''}`}
        />
      </button>
      {open ? (
        <ul className="worktree-list" role="listbox" aria-label="Worktrees">
          {worktrees.map((worktree) => {
            const active = worktree.path === current;
            const changes = changesLabel(worktree);
            return (
              <li key={worktree.path}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  disabled={worktree.missing}
                  className={`worktree-option${active ? ' active' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    if (!active) onSelect(worktree.path);
                  }}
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
                    <span className="worktree-path tail" title={worktree.path}>
                      <bdi>{displayPath(worktree.path, worktrees)}</bdi>
                    </span>
                  </span>
                  {changes ? (
                    <span
                      className={`worktree-badge${worktree.changes ? ' dirty' : ''}`}
                    >
                      {changes}
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
