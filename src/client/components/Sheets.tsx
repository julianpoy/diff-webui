import {
  Check,
  Copy,
  Monitor,
  Moon,
  Search,
  Share2,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { copyText } from '../clipboard.ts';
import { searchComments, type FoundComment } from '../commentSearch.ts';
import {
  defaultInstructions,
  resolveInstructions,
} from '../reviewInstructions.ts';
import {
  clearReview,
  commentId,
  resetNumbering,
  restoreReview,
  setInstructions,
  setSummary,
  useInstructions,
  type Review,
  type ReviewComment,
} from '../state/review.ts';
import { updateSettings, useSettings } from '../state/settings.ts';
import { Marked } from './SearchPanel.tsx';
import { Sheet } from './Sheet.tsx';
import { toast } from './Toasts.tsx';

function InstructionsSetting() {
  const stored = useInstructions();
  const value = resolveInstructions(stored);
  return (
    <div className="setting setting-block">
      <label className="setting-label" htmlFor="review-instructions">
        Review instructions
        <span className="setting-hint">
          Added to the top of every copied review. Leave it empty to leave the
          instructions out.
        </span>
      </label>
      <textarea
        id="review-instructions"
        className="instructions-field"
        value={value}
        rows={10}
        onChange={(event) =>
          setInstructions(
            event.target.value === defaultInstructions
              ? null
              : event.target.value,
          )
        }
      />
      <div className="setting-actions">
        <button
          type="button"
          className="button"
          disabled={stored === null}
          onClick={() => setInstructions(null)}
        >
          Reset to default
        </button>
      </div>
    </div>
  );
}

export function SettingsSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const settings = useSettings();
  return (
    <Sheet open={open} title="Settings" onClose={onClose}>
      <div className="settings">
        <div className="setting">
          <span className="setting-label">Theme</span>
          <div className="segmented" role="group" aria-label="Theme">
            {(
              [
                ['system', 'System', <Monitor key="m" size={14} />],
                ['light', 'Light', <Sun key="s" size={14} />],
                ['dark', 'Dark', <Moon key="d" size={14} />],
              ] satisfies Array<[typeof settings.theme, string, ReactNode]>
            ).map(([value, label, icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={settings.theme === value}
                onClick={() => updateSettings({ theme: value })}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="setting setting-wide-only">
          <span className="setting-label">
            Diff layout
            <span className="setting-hint">
              Split view needs a wide screen.
            </span>
          </span>
          <div className="segmented" role="group" aria-label="Diff layout">
            {(
              [
                ['unified', 'Unified'],
                ['split', 'Split'],
              ] satisfies Array<[typeof settings.layout, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={settings.layout === value}
                onClick={() => updateSettings({ layout: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="setting switch-row">
          <span className="setting-label">
            Wrap long lines
            <span className="setting-hint">
              When off, each file scrolls sideways.
            </span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={settings.wrap}
            onChange={(event) => updateSettings({ wrap: event.target.checked })}
          />
        </label>
        <div className="setting">
          <span className="setting-label">Code size</span>
          <div className="stepper">
            <button
              type="button"
              aria-label="Smaller code"
              disabled={settings.fontSize <= 10}
              onClick={() =>
                updateSettings({ fontSize: settings.fontSize - 1 })
              }
            >
              A−
            </button>
            <span className="stepper-value">{settings.fontSize}px</span>
            <button
              type="button"
              aria-label="Larger code"
              disabled={settings.fontSize >= 18}
              onClick={() =>
                updateSettings({ fontSize: settings.fontSize + 1 })
              }
            >
              A+
            </button>
          </div>
        </div>
        <div className="setting">
          <span className="setting-label">
            Line numbers
            <span className="setting-hint">
              Auto shows both columns on wider screens.
            </span>
          </span>
          <div className="segmented" role="group" aria-label="Line numbers">
            {(
              [
                ['auto', 'Auto'],
                ['single', 'One'],
                ['both', 'Both'],
              ] satisfies Array<[typeof settings.lineNumbers, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={settings.lineNumbers === value}
                onClick={() => updateSettings({ lineNumbers: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="setting switch-row">
          <span className="setting-label">
            Refresh automatically
            <span className="setting-hint">
              Reload the diff as soon as files change, instead of showing a
              banner.
            </span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={settings.autoRefresh}
            onChange={(event) =>
              updateSettings({ autoRefresh: event.target.checked })
            }
          />
        </label>
        <label className="setting switch-row">
          <span className="setting-label">
            Show only new changes
            <span className="setting-hint">
              When a viewed file changes, show only the changes since you viewed
              it. Each file can still show all of its changes.
            </span>
          </span>
          <input
            type="checkbox"
            className="switch"
            checked={settings.showOnlyNew}
            onChange={(event) =>
              updateSettings({ showOnlyNew: event.target.checked })
            }
          />
        </label>
        <InstructionsSetting />
        <div className="setting shortcuts">
          <span className="setting-label">
            Keyboard shortcuts (Cmd works in place of Ctrl on a Mac)
          </span>
          <dl>
            <dt>
              <kbd>j</kbd> <kbd>k</kbd> or <kbd>Alt</kbd> <kbd>↓</kbd>{' '}
              <kbd>↑</kbd>
            </dt>
            <dd>Next or previous file</dd>
            <dt>
              <kbd>v</kbd>
            </dt>
            <dd>Toggle viewed on the current file, or on the open file</dd>
            <dt>
              <kbd>n</kbd>
            </dt>
            <dd>Next unviewed file</dd>
            <dt>
              <kbd>Ctrl</kbd> <kbd>F</kbd> or <kbd>/</kbd>
            </dt>
            <dd>Find in the diff, or in the open file</dd>
            <dt>
              <kbd>n</kbd> <kbd>N</kbd>, <kbd>F3</kbd> or <kbd>Ctrl</kbd>{' '}
              <kbd>G</kbd>
            </dt>
            <dd>
              Next or previous match while finding (add Shift for previous)
            </dd>
            <dt>
              <kbd>Space</kbd> <kbd>s</kbd> <kbd>g</kbd> or <kbd>Ctrl</kbd>{' '}
              <kbd>Shift</kbd> <kbd>F</kbd>
            </dt>
            <dd>Search text in the repo</dd>
            <dt>
              <kbd>Space</kbd> <kbd>s</kbd> <kbd>f</kbd> or <kbd>Ctrl</kbd>{' '}
              <kbd>P</kbd>
            </dt>
            <dd>Find a file in the repo by name</dd>
            <dt>
              <kbd>Space</kbd> <kbd>t</kbd> or <kbd>Ctrl</kbd> <kbd>Shift</kbd>{' '}
              <kbd>E</kbd>
            </dt>
            <dd>All files tree (j k h l or the arrow keys to move)</dd>
            <dt>
              <kbd>Shift</kbd> click
            </dt>
            <dd>Extend the selected lines</dd>
            <dt>
              <kbd>Esc</kbd>
            </dt>
            <dd>Clear the selected lines, close find or close the open file</dd>
            <dt>
              <kbd>r</kbd>
            </dt>
            <dd>Refresh</dd>
            <dt>
              <kbd>f</kbd>
            </dt>
            <dd>Open the file list</dd>
          </dl>
        </div>
      </div>
    </Sheet>
  );
}

interface ReviewSheetProps {
  open: boolean;
  onClose: () => void;
  review: Review;
  outdated: ReadonlySet<string>;
  scope: string;
  markdown: string;
  presentPaths: Set<string>;
  onJump: (comment: ReviewComment) => void;
}

export function ReviewSheet({
  open,
  onClose,
  review,
  outdated,
  scope,
  markdown,
  presentPaths,
  onJump,
}: ReviewSheetProps) {
  const [preview, setPreview] = useState(false);
  const settings = useSettings();
  const [query, setQuery] = useState('');
  const grouped = useMemo(() => {
    const map = new Map<string, FoundComment[]>();
    for (const found of searchComments(review.comments, query)) {
      const { path } = found.comment;
      const list = map.get(path) ?? [];
      list.push(found);
      map.set(path, list);
    }
    return [...map.entries()];
  }, [review.comments, query]);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);
  const canShare = typeof navigator.share === 'function';
  const empty = review.comments.length === 0 && !review.summary.trim();

  const sent = (message: string) => {
    if (!settings.clearAfterCopy) {
      toast(message, 'success');
      return;
    }
    const kept = review;
    clearReview(scope);
    toast(`${message} Comments cleared.`, 'success', {
      label: 'Undo',
      run: () => restoreReview(scope, kept),
    });
  };

  const copy = async () => {
    const ok = await copyText(markdown);
    if (ok) sent('Review copied to the clipboard.');
    else {
      toast('Could not copy. Use the preview to copy by hand.', 'error');
      setPreview(true);
    }
  };

  const share = async () => {
    try {
      await navigator.share({ text: markdown });
      sent('Review shared.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast('Could not share', 'error');
    }
  };

  return (
    <Sheet
      open={open}
      title="Review"
      onClose={onClose}
      className="review-sheet"
      footer={
        <>
          <label className="clear-after-copy">
            <input
              type="checkbox"
              checked={settings.clearAfterCopy}
              onChange={(event) =>
                updateSettings({ clearAfterCopy: event.target.checked })
              }
            />
            Clear comments after copying
          </label>
          <div className="review-actions">
            <button
              type="button"
              className="button danger-outline"
              disabled={empty}
              onClick={() => {
                if (
                  window.confirm(
                    'Delete all comments and the summary for this worktree?',
                  )
                ) {
                  clearReview(scope);
                  toast('Review cleared');
                }
              }}
            >
              <Trash2 size={16} /> Clear
            </button>
            <span className="spacer" />
            {canShare ? (
              <button
                type="button"
                className="button"
                disabled={empty}
                onClick={() => void share()}
              >
                <Share2 size={16} /> Share
              </button>
            ) : null}
            <button
              type="button"
              className="button primary"
              disabled={empty}
              onClick={() => void copy()}
            >
              <Copy size={16} />{' '}
              {settings.clearAfterCopy ? 'Copy and clear' : 'Copy review'}
            </button>
          </div>
        </>
      }
    >
      <label className="review-summary">
        <span>Summary</span>
        <textarea
          value={review.summary}
          rows={3}
          placeholder="Overall feedback, for example: looks good, but fix the comments below"
          onChange={(event) => setSummary(scope, event.target.value)}
        />
      </label>
      <div className="review-toggle">
        <div
          className="segmented small"
          role="group"
          aria-label="Review display"
        >
          <button
            type="button"
            aria-pressed={!preview}
            onClick={() => setPreview(false)}
          >
            Comments
          </button>
          <button
            type="button"
            aria-pressed={preview}
            onClick={() => setPreview(true)}
          >
            Markdown
          </button>
        </div>
      </div>
      {!preview && review.comments.length > 0 ? (
        <div className="filter-box review-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            placeholder="Search comments, or IDs like C4, C7"
            aria-label="Search comments"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              const first = grouped[0]?.[1][0];
              if (event.key === 'Enter' && first) {
                event.preventDefault();
                onJump(first.comment);
              } else if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
              }
            }}
          />
          {query ? (
            <button
              type="button"
              className="icon-button small"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
      ) : null}
      {preview ? (
        <pre className="review-preview">{markdown}</pre>
      ) : review.comments.length > 0 && grouped.length === 0 ? (
        <p className="muted review-empty">No comments match.</p>
      ) : grouped.length === 0 ? (
        <>
          <p className="muted review-empty">
            No comments yet. Tap a line number in the diff to comment on it.
          </p>
          {review.nextNumber > 1 ? (
            <p className="muted review-numbering">
              The next comment is C{review.nextNumber}.
              <button
                type="button"
                className="text-button"
                onClick={() => resetNumbering(scope)}
              >
                Reset numbering to C1
              </button>
            </p>
          ) : null}
        </>
      ) : (
        <div className="review-groups">
          {grouped.map(([path, comments]) => (
            <section key={path} className="review-group">
              <h3 title={path}>
                <span>
                  <bdi>{path}</bdi>
                </span>
                {presentPaths.has(path) ? null : (
                  <span className="badge">not in this diff</span>
                )}
              </h3>
              <ul>
                {comments.map(({ comment, ranges, code }) => (
                  <li key={comment.id}>
                    <button
                      type="button"
                      className="review-item"
                      onClick={() => onJump(comment)}
                    >
                      <span className="comment-id">{commentId(comment)}</span>
                      <span className="review-line">
                        {comment.side === 'file'
                          ? 'File'
                          : comment.start === comment.end
                            ? `L${comment.start}`
                            : `L${comment.start}-${comment.end}`}
                        {comment.side === 'old' ? ' (old)' : ''}
                        {comment.rev ? ` @${comment.rev.slice(0, 7)}` : ''}
                      </span>
                      {outdated.has(comment.id) ? (
                        <span className="badge outdated-badge">outdated</span>
                      ) : null}
                      <span className="review-text">
                        <span className="review-body">
                          <Marked text={comment.body} ranges={ranges} />
                        </span>
                        {code ? (
                          <span className="review-code">
                            <Marked text={code.text} ranges={code.ranges} />
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}

interface BaseSheetProps {
  open: boolean;
  onClose: () => void;
  branches: string[] | null;
  current: string | null;
  defaultBase: string | null;
  onSelect: (branch: string | null) => void;
}

export function BaseSheet({
  open,
  onClose,
  branches,
  current,
  defaultBase,
  onSelect,
}: BaseSheetProps) {
  const [query, setQuery] = useState('');
  const list = useMemo(() => {
    const all = branches ?? [];
    const needle = query.trim().toLowerCase();
    return needle
      ? all.filter((branch) => branch.toLowerCase().includes(needle))
      : all;
  }, [branches, query]);
  return (
    <Sheet open={open} title="Base branch" onClose={onClose}>
      <div className="filter-box">
        <Search size={14} />
        <input
          type="search"
          value={query}
          placeholder="Find a branch"
          aria-label="Find a branch"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {branches === null ? (
        <p className="muted">Loading branches…</p>
      ) : (
        <ul className="branch-list">
          {list.map((branch) => (
            <li key={branch}>
              <button
                type="button"
                className={`branch-option${branch === current ? ' active' : ''}`}
                onClick={() => {
                  onSelect(branch === defaultBase ? null : branch);
                  onClose();
                }}
              >
                <span className="branch-check">
                  {branch === current ? <Check size={16} /> : null}
                </span>
                <span className="branch-name">{branch}</span>
                {branch === defaultBase ? (
                  <span className="badge">default</span>
                ) : null}
              </button>
            </li>
          ))}
          {list.length === 0 ? (
            <li className="muted">No branches match.</li>
          ) : null}
        </ul>
      )}
    </Sheet>
  );
}
