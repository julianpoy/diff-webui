import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  FileText,
  Folder,
  FolderOpen,
  X,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { FileBadges, type PathInfo } from './FileBadges.tsx';
import { StatusIcon } from './StatusIcon.tsx';

interface FolderNode {
  type: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
  changed: number;
}

interface FileNode {
  type: 'file';
  name: string;
  path: string;
}

type TreeNode = FolderNode | FileNode;

interface Row {
  node: TreeNode;
  depth: number;
  parent: string | null;
}

function compareNodes(a: TreeNode, b: TreeNode): number {
  if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
  return a.name.localeCompare(b.name, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

export function buildRepoTree(
  paths: string[],
  changed: Set<string>,
): FolderNode {
  const root: FolderNode = {
    type: 'folder',
    name: '',
    path: '',
    children: [],
    changed: 0,
  };
  const folders = new Map<string, FolderNode>([['', root]]);
  for (const path of new Set([...paths, ...changed])) {
    const parts = path.split('/');
    let parent = root;
    for (let index = 0; index < parts.length - 1; index++) {
      const folderPath = parts.slice(0, index + 1).join('/');
      let folder = folders.get(folderPath);
      if (!folder) {
        folder = {
          type: 'folder',
          name: parts[index] ?? '',
          path: folderPath,
          children: [],
          changed: 0,
        };
        folders.set(folderPath, folder);
        parent.children.push(folder);
      }
      if (changed.has(path)) folder.changed++;
      parent = folder;
    }
    parent.children.push({
      type: 'file',
      name: parts[parts.length - 1] ?? path,
      path,
    });
  }
  for (const folder of folders.values()) folder.children.sort(compareNodes);
  return root;
}

export function ancestors(path: string): string[] {
  const parts = path.split('/');
  return parts
    .slice(0, -1)
    .map((_, index) => parts.slice(0, index + 1).join('/'));
}

function flatten(root: FolderNode, open: Set<string>): Row[] {
  const rows: Row[] = [];
  const walk = (folder: FolderNode, depth: number) => {
    for (const node of folder.children) {
      rows.push({ node, depth, parent: folder.path || null });
      if (node.type === 'folder' && open.has(node.path)) walk(node, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

interface RepoTreeProps {
  paths: string[] | null;
  changed: Set<string>;
  current: string | null;
  isWide: boolean;
  info: (path: string) => PathInfo;
  onOpen: (path: string) => void;
  onClose: () => void;
}

export function RepoTree(props: RepoTreeProps) {
  const { paths, changed, current, onOpen, onClose } = props;
  const tree = useMemo(
    () => (paths ? buildRepoTree(paths, changed) : null),
    [paths, changed],
  );
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(current ? ancestors(current) : []),
  );
  const [focused, setFocused] = useState<string | null>(current);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => (tree ? flatten(tree, open) : []), [tree, open]);
  const index = Math.max(
    0,
    rows.findIndex((row) => row.node.path === focused),
  );
  const active = rows[index] ?? null;

  useLayoutEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(
      '.tree-row[data-focused="true"]',
    );
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  }, [active?.node.path, rows.length]);

  useEffect(() => {
    if (!tree || focused) return;
    setFocused(rows[0]?.node.path ?? null);
  }, [tree, focused, rows]);

  const toggle = (path: string, value?: boolean) =>
    setOpen((previous) => {
      const next = new Set(previous);
      const shouldOpen = value ?? !next.has(path);
      if (shouldOpen) next.add(path);
      else next.delete(path);
      return next;
    });

  const activate = (row: Row) => {
    if (row.node.type === 'folder') toggle(row.node.path);
    else onOpen(row.node.path);
  };

  const move = (delta: number) => {
    const next = rows[Math.max(0, Math.min(rows.length - 1, index + delta))];
    if (next) setFocused(next.node.path);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key;
    if (!active) {
      if (key === 'Escape' || key === 'q') onClose();
      return;
    }
    const node = active.node;
    if (key === 'ArrowDown' || key === 'j') move(1);
    else if (key === 'ArrowUp' || key === 'k') move(-1);
    else if (key === 'PageDown') move(15);
    else if (key === 'PageUp') move(-15);
    else if (key === 'Home' || key === 'g') move(-rows.length);
    else if (key === 'End' || key === 'G') move(rows.length);
    else if (key === 'ArrowRight' || key === 'l') {
      if (node.type === 'file') onOpen(node.path);
      else if (!open.has(node.path)) toggle(node.path, true);
      else move(1);
    } else if (key === 'ArrowLeft' || key === 'h') {
      if (node.type === 'folder' && open.has(node.path))
        toggle(node.path, false);
      else if (active.parent) setFocused(active.parent);
    } else if (key === 'Enter' || key === 'o') activate(active);
    else if (key === 'Escape' || key === 'q') onClose();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div
      className={`tree-overlay${props.isWide ? ' wide' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="tree-panel" role="dialog" aria-label="All files">
        <div className="tree-header">
          <span className="tree-title">All files</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Collapse all folders"
            title="Collapse all folders"
            onClick={() => {
              setOpen(new Set());
              if (active) setFocused(active.node.path.split('/')[0] ?? null);
            }}
          >
            <ChevronsDownUp size={18} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Close file tree"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="tree-list"
          ref={listRef}
          role="tree"
          aria-label="All files"
          onKeyDown={onKeyDown}
        >
          {!tree ? <p className="muted empty-list">Loading…</p> : null}
          {rows.map((row) => {
            const node = row.node;
            const isFocused = node.path === active?.node.path;
            const details = node.type === 'file' ? props.info(node.path) : null;
            const isOpen = node.type === 'folder' && open.has(node.path);
            return (
              <button
                key={node.path}
                type="button"
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={node.type === 'folder' ? isOpen : undefined}
                aria-current={node.path === current ? 'true' : undefined}
                tabIndex={isFocused ? 0 : -1}
                data-focused={isFocused}
                className={`tree-row${isFocused ? ' focused' : ''}${node.path === current ? ' current' : ''}${details?.viewed === 'viewed' ? ' viewed' : ''}`}
                style={{ paddingLeft: `${10 + row.depth * 14}px` }}
                title={node.path}
                onClick={() => {
                  setFocused(node.path);
                  activate(row);
                }}
              >
                {node.type === 'folder' ? (
                  <>
                    {isOpen ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}
                    {isOpen ? (
                      <FolderOpen size={15} className="folder-icon" />
                    ) : (
                      <Folder size={15} className="folder-icon" />
                    )}
                    <span className="tree-name">{node.name}</span>
                    {node.changed > 0 ? (
                      <span
                        className="tree-changed"
                        aria-label={`${node.changed} changed files`}
                      >
                        {node.changed}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <>
                    <span className="tree-spacer" />
                    {details?.file ? (
                      <StatusIcon status={details.file.status} size={15} />
                    ) : (
                      <FileText size={15} className="other-icon" />
                    )}
                    <span className="tree-name">{node.name}</span>
                    {details ? (
                      <FileBadges
                        file={details.file}
                        viewed={details.viewed}
                        comments={details.comments}
                      />
                    ) : null}
                  </>
                )}
              </button>
            );
          })}
        </div>
        {props.isWide ? (
          <div className="search-status">
            <span className="muted">
              ↑↓ or j/k to move · → or l to open · ← or h to go up · Esc to
              close
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
