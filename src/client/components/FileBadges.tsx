import { Check, MessageSquare } from 'lucide-react';
import type { DiffFile } from '../../shared/schema.ts';
import type { ViewedState } from './FileDiff.tsx';

export function FileBadges({
  file,
  viewed,
  comments,
}: {
  file: DiffFile | null;
  viewed: ViewedState;
  comments: number;
}) {
  return (
    <>
      {comments > 0 ? (
        <span className="file-row-comments" aria-label={`${comments} comments`}>
          <MessageSquare size={12} />
          {comments}
        </span>
      ) : null}
      {file ? (
        <span className="file-row-stats">
          {file.additions > 0 ? (
            <span className="stat-add">+{file.additions.toLocaleString()}</span>
          ) : null}
          {file.deletions > 0 ? (
            <span className="stat-del">−{file.deletions.toLocaleString()}</span>
          ) : null}
        </span>
      ) : null}
      {file ? (
        <span
          className={`file-row-viewed ${viewed}`}
          aria-label={viewed === 'viewed' ? 'Viewed' : undefined}
        >
          {viewed === 'viewed' ? <Check size={14} /> : null}
        </span>
      ) : null}
    </>
  );
}

export interface PathInfo {
  file: DiffFile | null;
  viewed: ViewedState;
  comments: number;
}
