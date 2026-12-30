import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  Ellipsis,
  FileClock,
  FileMinus,
  FilePlus,
  FileText,
  FoldVertical,
  ListTree,
  MessageSquarePlus,
  Minus,
  Plus,
  UnfoldVertical,
} from 'lucide-react';
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { DiffFile } from '../../shared/schema.ts';
import { api } from '../api.ts';
import { copyText } from '../clipboard.ts';
import { atFileLevel, useDiffActions } from '../diffContext.ts';
import { captureAnchor, restoreAnchor } from '../scrollAnchor.ts';
import type { ReviewComment } from '../state/review.ts';
import { useShowBothNumbers, useSplitView } from '../state/settings.ts';
import { HunkList } from './HunkList.tsx';
import { Menu, useMenu, type MenuEntry } from './Menu.tsx';
import { StatusIcon, statusLabel } from './StatusIcon.tsx';
import { toast } from './Toasts.tsx';
import { CommentThread } from './Comments.tsx';
import { ViewedToggle } from './ViewedToggle.tsx';

export type ViewedState = 'viewed' | 'changed' | 'none';

interface FileDiffProps {
  file: DiffFile;
  viewedState: ViewedState;
  canShowNew: boolean;
  loadingNew: boolean;
  collapsed: boolean;
  comments: ReviewComment[];
  deferBody: boolean;
}

function splitPath(path: string): [string, string] {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? ['', path]
    : [path.slice(0, slash + 1), path.slice(slash + 1)];
}

function DiffStat({
  additions,
  deletions,
}: {
  additions: number;
  deletions: number;
}) {
  const total = additions + deletions;
  if (total === 0) return null;
  const added = Math.round((additions / total) * 5);
  return (
    <span className="diffstat" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((index) => (
        <span
          key={index}
          className={`diffstat-block ${index < added ? 'add' : 'del'}`}
        />
      ))}
    </span>
  );
}

function PathText({ path }: { path: string }) {
  const [dir, name] = splitPath(path);
  return (
    <>
      {dir ? <span className="path-dir">{dir}</span> : null}
      <span className="path-name">{name}</span>
    </>
  );
}

function PathScroller({
  file,
  onActivate,
}: {
  file: DiffFile;
  onActivate: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const max = element.scrollWidth - element.clientWidth;
      setFade({
        left: element.scrollLeft > 1,
        right: element.scrollLeft < max - 1,
      });
    };
    const toEnd = () => {
      element.scrollLeft = element.scrollWidth;
      update();
    };
    toEnd();
    const observer = new ResizeObserver(toEnd);
    observer.observe(element);
    element.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', update);
    };
  }, [file.path, file.oldPath]);

  return (
    <div
      ref={ref}
      className={`path-scroll${fade.left ? ' fade-left' : ''}${fade.right ? ' fade-right' : ''}`}
      onClick={onActivate}
      title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
    >
      <span className="path-text">
        {file.oldPath ? (
          <>
            <span className="path-old">
              <PathText path={file.oldPath} />
            </span>
            <span className="path-arrow"> → </span>
          </>
        ) : null}
        <PathText path={file.path} />
      </span>
    </div>
  );
}

function ImageDiff({ file }: { file: DiffFile }) {
  const { view } = useDiffActions();
  const showOld = file.status !== 'added' && file.status !== 'untracked';
  const showNew = file.status !== 'deleted';
  const oldPath = file.oldPath ?? file.path;
  return (
    <div className="image-diff">
      {showOld ? (
        <figure className="image-side image-old">
          <div className="checker">
            <img
              src={api.blobUrl(view, oldPath, 'old', file.hash)}
              alt={`Before: ${oldPath}`}
              loading="lazy"
            />
          </div>
          <figcaption>
            <FileMinus size={14} /> Before
          </figcaption>
        </figure>
      ) : null}
      {showNew ? (
        <figure className="image-side image-new">
          <div className="checker">
            <img
              src={api.blobUrl(view, file.path, 'new', file.hash)}
              alt={`After: ${file.path}`}
              loading="lazy"
            />
          </div>
          <figcaption>
            <FilePlus size={14} /> After
          </figcaption>
        </figure>
      ) : null}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <div className="file-notice">{children}</div>;
}

function DeferredNotice({ file }: { file: DiffFile }) {
  const actions = useDiffActions();
  const [loading, setLoading] = useState(false);
  const lines = file.additions + file.deletions;
  const reason =
    file.deferred === 'generated'
      ? 'Generated file. The diff is not shown by default.'
      : `Large diff with ${lines.toLocaleString()} changed lines. It is not shown by default.`;
  return (
    <Notice>
      <p>{reason}</p>
      <button
        type="button"
        className="button"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          try {
            await actions.loadFile(file);
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? 'Loading…' : 'Load diff'}
      </button>
    </Notice>
  );
}

function emptyMessage(file: DiffFile): string {
  if (file.submodule) return 'Submodule changed.';
  if (file.status === 'renamed') return 'File renamed without changes.';
  if (file.status === 'copied') return 'File copied without changes.';
  if (file.oldMode !== file.newMode && file.oldMode && file.newMode)
    return 'File mode changed. No content changes.';
  if (file.status === 'added' || file.status === 'untracked')
    return 'Empty file.';
  if (file.status === 'deleted') return 'Empty file deleted.';
  return 'No content changes.';
}

function ChangedBanner({
  file,
  canShowNew,
}: {
  file: DiffFile;
  canShowNew: boolean;
}) {
  const actions = useDiffActions();
  const [loading, setLoading] = useState(false);
  const onlyNew = file.viewedBlob !== null;
  return (
    <div className="file-banner">
      <span>
        {onlyNew
          ? 'Showing only the changes since you marked it as viewed.'
          : 'Changed since you marked it as viewed.'}
      </span>
      {onlyNew || canShowNew ? (
        <button
          type="button"
          className="banner-button"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            try {
              await actions.showSinceViewed(file, !onlyNew);
            } finally {
              setLoading(false);
            }
          }}
        >
          {onlyNew
            ? 'Show all changes'
            : loading
              ? 'Loading…'
              : 'Show only new changes'}
        </button>
      ) : null}
    </div>
  );
}

type FileBodyProps = Omit<FileDiffProps, 'collapsed' | 'deferBody'> & {
  whole: boolean;
  onWhole: (whole: boolean) => void;
};

function FileBody({
  file,
  viewedState,
  canShowNew,
  loadingNew,
  comments,
  whole,
  onWhole,
}: FileBodyProps) {
  const actions = useDiffActions();
  const showBoth = useShowBothNumbers();
  const split = useSplitView();
  const fileComments = comments.filter(
    (comment) => comment.side === 'file' || actions.outdated.has(comment.id),
  );
  const composer =
    actions.composer?.path === file.path && actions.composer.origin === 'diff'
      ? actions.composer
      : null;
  const fileComposer =
    composer && atFileLevel(composer, actions.outdated) ? composer : null;
  const badges: string[] = [];
  if (file.oldPath && file.similarity !== null) {
    badges.push(
      `${file.status === 'copied' ? 'Copied' : 'Renamed'} from ${file.oldPath} (${file.similarity}% similar)`,
    );
  }
  if (
    file.oldMode &&
    file.newMode &&
    file.oldMode !== file.newMode &&
    file.status !== 'added' &&
    file.status !== 'deleted'
  ) {
    badges.push(`Mode ${file.oldMode} → ${file.newMode}`);
  }

  let content: ReactNode;
  if (file.tooLarge) {
    const lines = file.additions + file.deletions;
    content = (
      <Notice>
        {lines > 0
          ? `This diff is too large to show (${lines.toLocaleString()} lines).`
          : 'This file is too large to show.'}
      </Notice>
    );
  } else if (file.deferred) {
    content = <DeferredNotice file={file} />;
  } else if (file.image) {
    content = (
      <>
        <ImageDiff file={file} />
        {file.hunks.length > 0 ? (
          <HunkList
            key={`${file.hash}:${file.viewedBlob ?? ''}`}
            file={file}
            comments={comments}
            showBoth={showBoth}
            split={split}
            whole={whole}
            onWhole={onWhole}
          />
        ) : null}
      </>
    );
  } else if (file.binary) {
    content = <Notice>Binary file not shown.</Notice>;
  } else if (file.hunks.length === 0) {
    content = (
      <Notice>
        {loadingNew
          ? 'Loading new changes…'
          : file.viewedBlob
            ? 'No content changes since you marked it as viewed.'
            : emptyMessage(file)}
      </Notice>
    );
  } else {
    content = (
      <HunkList
        key={`${file.hash}:${file.viewedBlob ?? ''}:${loadingNew}`}
        file={file}
        comments={comments}
        showBoth={showBoth}
        split={split}
        whole={whole}
        onWhole={onWhole}
      />
    );
  }

  return (
    <div className="file-body">
      {viewedState === 'changed' ? (
        <ChangedBanner file={file} canShowNew={canShowNew} />
      ) : null}
      {badges.length > 0 ? (
        <div className="file-badges">
          {badges.map((badge) => (
            <span key={badge} className="badge">
              {badge}
            </span>
          ))}
        </div>
      ) : null}
      {fileComments.length > 0 || fileComposer ? (
        <div className="file-comments">
          <CommentThread
            origin="diff"
            comments={fileComments}
            composer={fileComposer}
            snippet={[]}
          />
        </div>
      ) : null}
      {content}
    </div>
  );
}

function placeholderHeight(file: DiffFile): string {
  const rows = file.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
  const headers = file.hunks.length;
  if (rows === 0) return '72px';
  return `calc(${rows} * var(--code-size) * var(--code-line) + ${headers * 32}px)`;
}

export const FileDiff = memo(function FileDiff({
  file,
  viewedState,
  canShowNew,
  loadingNew,
  collapsed,
  comments,
  deferBody,
}: FileDiffProps) {
  const actions = useDiffActions();
  const menu = useMenu();
  const [whole, setWhole] = useState(false);
  const commentCount = comments.length;

  const items: MenuEntry[] = [];
  if (file.status !== 'deleted' && !file.submodule) {
    items.push({
      key: 'view-file',
      label: 'View file',
      icon: <FileText size={16} />,
      onSelect: () => actions.viewFile(file.path),
    });
  }
  if (
    file.status !== 'added' &&
    file.status !== 'untracked' &&
    !file.submodule &&
    actions.oldRev
  ) {
    items.push({
      key: 'view-previous',
      label: 'View previous version',
      icon: <FileClock size={16} />,
      onSelect: () => actions.viewPrevious(file),
    });
  }
  if (
    file.hunks.length > 0 &&
    ['modified', 'renamed', 'copied'].includes(file.status)
  ) {
    items.push({
      key: 'whole-file',
      label: whole && !collapsed ? 'Show only changes' : 'Show whole file',
      icon:
        whole && !collapsed ? (
          <FoldVertical size={16} />
        ) : (
          <UnfoldVertical size={16} />
        ),
      onSelect: () => {
        if (collapsed) {
          actions.toggleCollapsed(file);
          setWhole(true);
          return;
        }
        const anchor = captureAnchor();
        flushSync(() => setWhole(!whole));
        restoreAnchor(anchor);
      },
    });
  }
  items.push(
    {
      key: 'show-in-list',
      label: 'Show in file list',
      icon: <ListTree size={16} />,
      onSelect: () => actions.showInList(file.path),
    },
    {
      key: 'copy-path',
      label: 'Copy path',
      icon: <Copy size={16} />,
      onSelect: () => {
        void copyText(file.path).then((ok) =>
          toast(
            ok ? 'Path copied' : 'Could not copy',
            ok ? 'success' : 'error',
          ),
        );
      },
    },
    {
      key: 'comment',
      label: 'Comment on file',
      icon: <MessageSquarePlus size={16} />,
      onSelect: () => {
        if (collapsed) actions.toggleCollapsed(file);
        actions.setComposer({
          path: file.path,
          side: 'file',
          start: 0,
          end: 0,
          editingId: null,
          initialBody: '',
          origin: 'diff',
          rev: null,
        });
      },
    },
    {
      key: 'collapse',
      label: collapsed ? 'Expand file' : 'Collapse file',
      icon: <ChevronsDownUp size={16} />,
      onSelect: () => actions.toggleCollapsed(file),
    },
  );
  if (actions.allowStaging && (file.canStage || file.canUnstage)) {
    items.push('separator');
    if (file.canStage) {
      items.push({
        key: 'stage',
        label: 'Stage file',
        icon: <Plus size={16} />,
        onSelect: () => void actions.stageFile(file, 'stage'),
      });
    }
    if (file.canUnstage) {
      items.push({
        key: 'unstage',
        label: 'Unstage file',
        icon: <Minus size={16} />,
        onSelect: () => void actions.stageFile(file, 'unstage'),
      });
    }
  }

  return (
    <section
      className={`file${collapsed ? ' collapsed' : ''}${viewedState === 'viewed' ? ' viewed' : ''}`}
      data-path={file.path}
      ref={(element) => actions.registerSection(file.path, element)}
    >
      <div className="file-header">
        <button
          type="button"
          className="file-toggle"
          aria-expanded={!collapsed}
          aria-label={
            collapsed ? `Expand ${file.path}` : `Collapse ${file.path}`
          }
          onClick={() => actions.toggleCollapsed(file)}
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronDown size={18} />}
        </button>
        <span className="file-status" title={statusLabel(file.status)}>
          <StatusIcon status={file.status} />
        </span>
        <PathScroller
          file={file}
          onActivate={() => actions.toggleCollapsed(file)}
        />
        <span
          className="file-stats"
          aria-label={`${file.additions} additions, ${file.deletions} deletions`}
        >
          {commentCount > 0 ? (
            <span className="file-comment-count">{commentCount}</span>
          ) : null}
          {file.additions > 0 ? (
            <span className="stat-add">+{file.additions.toLocaleString()}</span>
          ) : null}
          {file.deletions > 0 ? (
            <span className="stat-del">−{file.deletions.toLocaleString()}</span>
          ) : null}
          <DiffStat additions={file.additions} deletions={file.deletions} />
        </span>
        <button
          type="button"
          className="icon-button file-menu-button"
          aria-label={`More actions for ${file.path}`}
          aria-haspopup="menu"
          aria-expanded={menu.open}
          onClick={(event) => menu.toggle(event.currentTarget)}
        >
          <Ellipsis size={18} />
        </button>
        <ViewedToggle file={file} viewedState={viewedState} />
      </div>
      <Menu
        anchor={menu.anchor}
        open={menu.open}
        items={items}
        onClose={menu.close}
        label="File actions"
      />
      {collapsed ? null : deferBody ? (
        <div
          className="file-body-placeholder"
          style={{ height: placeholderHeight(file) }}
        />
      ) : (
        <FileBody
          file={file}
          viewedState={viewedState}
          canShowNew={canShowNew}
          loadingNew={loadingNew}
          comments={comments}
          whole={whole}
          onWhole={setWhole}
        />
      )}
    </section>
  );
});
