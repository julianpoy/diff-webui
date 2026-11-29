import { FilePen, GitCommitHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { HistoryCommit, HistoryResponse } from '../../shared/schema.ts';
import { api, ApiError } from '../api.ts';
import { relativeTime } from './CommitPicker.tsx';

interface HistoryPanelProps {
  worktree: string;
  path: string;
  current: string | null;
  onPick: (commit: HistoryCommit | null) => void;
  onClose: () => void;
}

export function HistoryPanel({
  worktree,
  path,
  current,
  onPick,
  onClose,
}: HistoryPanelProps) {
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .history(worktree, path, controller.signal)
      .then(setHistory)
      .catch((reason) => {
        if (reason instanceof DOMException && reason.name === 'AbortError')
          return;
        setError(
          reason instanceof ApiError
            ? reason.message
            : 'Could not load history',
        );
      });
    return () => controller.abort();
  }, [worktree, path]);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const first = list.querySelector<HTMLElement>('button');
    const focused = document.activeElement;
    if (focused instanceof Node && list.contains(focused) && focused !== first)
      return;
    const selected =
      list.querySelector<HTMLElement>('[aria-current="true"]') ?? first;
    selected?.focus({ preventScroll: true });
    selected?.scrollIntoView({ block: 'nearest' });
  }, [history]);

  const move = (from: HTMLElement, delta: number) => {
    const buttons = [
      ...(listRef.current?.querySelectorAll<HTMLElement>('button') ?? []),
    ];
    const index = buttons.indexOf(from);
    const next =
      buttons[Math.max(0, Math.min(buttons.length - 1, index + delta))];
    next?.focus();
    next?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div
      className="history-panel"
      role="dialog"
      aria-label="File history"
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        if (event.key === 'Escape' || event.key === 'q') onClose();
        else if (event.key === 'ArrowDown' || event.key === 'j')
          move(target, 1);
        else if (event.key === 'ArrowUp' || event.key === 'k') move(target, -1);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="history-header">
        <span className="history-title">History</span>
        <button
          type="button"
          className="icon-button"
          aria-label="Close history"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <ol className="commit-rows history-rows" ref={listRef}>
        <li>
          <button
            type="button"
            className={`commit-row${current === null ? ' selected' : ''}`}
            aria-current={current === null ? 'true' : undefined}
            onClick={() => onPick(null)}
          >
            <span className="commit-rail" aria-hidden="true">
              <FilePen size={14} />
            </span>
            <span className="commit-text">
              <span className="commit-subject">Current version</span>
              <span className="commit-meta">As compared in the diff</span>
            </span>
          </button>
        </li>
        {(history?.commits ?? []).map((commit) => {
          const selected = commit.sha === current;
          return (
            <li key={commit.sha}>
              <button
                type="button"
                className={`commit-row${selected ? ' selected' : ''}`}
                aria-current={selected ? 'true' : undefined}
                title={commit.subject}
                onClick={() => onPick(commit)}
              >
                <span className="commit-rail" aria-hidden="true">
                  <GitCommitHorizontal size={14} />
                </span>
                <span className="commit-text">
                  <span className="commit-subject">{commit.subject}</span>
                  <span className="commit-meta">
                    <code>{commit.sha.slice(0, 7)}</code>
                    <span>{commit.author}</span>
                    <span>{relativeTime(commit.date)}</span>
                    {commit.path !== path ? (
                      <span>
                        as <bdi>{commit.path}</bdi>
                      </span>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {!history && !error ? (
        <p className="history-note muted">Loading…</p>
      ) : null}
      {error ? <p className="history-note muted">{error}</p> : null}
      {history && history.commits.length === 0 ? (
        <p className="history-note muted">No commits include this file yet.</p>
      ) : null}
      {history?.truncated ? (
        <p className="history-note muted">Showing the latest 200 commits.</p>
      ) : null}
    </div>
  );
}
