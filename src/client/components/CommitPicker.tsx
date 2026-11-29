import { GitCommitHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { rangeIndexes, toggleCommit } from '../../shared/commits.ts';
import type { BaseInfo, CommitRange } from '../../shared/schema.ts';

interface CommitPickerProps {
  info: BaseInfo;
  range: CommitRange | null;
  onRange: (range: CommitRange | null) => void;
  uncommitted: boolean;
  onCommitsOnly: () => void;
}

const collapsedCount = 5;

const relativeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

export function relativeTime(date: string): string {
  const time = Date.parse(date);
  if (Number.isNaN(time)) return '';
  const seconds = (time - Date.now()) / 1000;
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size)
      return relativeFormat.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

export function CommitPicker({
  info,
  range,
  onRange,
  uncommitted,
  onCommitsOnly,
}: CommitPickerProps) {
  const [expanded, setExpanded] = useState(false);
  const shas = useMemo(
    () => info.commits.map((commit) => commit.sha),
    [info.commits],
  );
  const indexes = range ? rangeIndexes(shas, range) : null;
  const complete = !info.truncated;
  const minimum = indexes ? indexes.oldest + 1 : 0;
  const visible = expanded
    ? info.commits
    : info.commits.slice(0, Math.max(collapsedCount, minimum));
  const hidden = info.commits.length - visible.length;
  const count = info.commits.length;

  if (count === 0) {
    return (
      <p className="commit-empty muted">
        No commits on this branch since {info.name}.
      </p>
    );
  }

  return (
    <div className="commit-picker">
      <ol className="commit-rows" aria-label="Commits">
        <li>
          <button
            type="button"
            className={`commit-row commit-all${range ? '' : ' selected'}`}
            aria-pressed={!range}
            onClick={() => onRange(null)}
          >
            <span className="commit-rail" aria-hidden="true" />
            <span className="commit-text">
              <span className="commit-subject">All commits</span>
              <span className="commit-meta">
                {info.ahead} ahead of {info.name}
                {info.behind > 0 ? `, ${info.behind} behind` : ''}
              </span>
            </span>
          </button>
        </li>
        {visible.map((commit, index) => {
          const inRange = indexes
            ? index >= indexes.newest && index <= indexes.oldest
            : false;
          const first = inRange && index === indexes?.newest;
          const last = inRange && index === indexes?.oldest;
          return (
            <li key={commit.sha}>
              <button
                type="button"
                className={`commit-row${inRange ? ' selected' : ''}${first ? ' range-first' : ''}${last ? ' range-last' : ''}`}
                aria-pressed={inRange}
                title={commit.subject}
                onClick={() =>
                  onRange(toggleCommit(shas, range, commit.sha, complete))
                }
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
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {hidden > 0 ? (
        <button
          type="button"
          className="text-button commit-more"
          onClick={() => setExpanded(true)}
        >
          Show {hidden} more {hidden === 1 ? 'commit' : 'commits'}
        </button>
      ) : null}
      {info.truncated ? (
        <p className="commit-hint">
          Only the latest {count} commits are listed.
        </p>
      ) : null}
      {range && uncommitted ? (
        <button
          type="button"
          className="button commit-only"
          onClick={onCommitsOnly}
        >
          Hide uncommitted changes
        </button>
      ) : (
        <p className="commit-hint">
          Tap a commit to show only that commit. Tap another to show every
          commit between them.
        </p>
      )}
    </div>
  );
}
