import {
  Check,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderTree,
  List,
  MessageSquare,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { DiffFile } from '../../shared/schema.ts';
import { matcher } from '../../shared/search.ts';
import { updateSettings, useSettings } from '../state/settings.ts';
import type { ViewedState } from './FileDiff.tsx';
import { StatusIcon } from './StatusIcon.tsx';

interface FileListProps {
  files: DiffFile[];
  viewed: Map<string, ViewedState>;
  commentCounts: Map<string, number>;
  currentPath: string | null;
  onSelect: (path: string) => void;
  repoPaths: string[] | null;
  onNeedPaths: () => void;
  onOpenPath: (path: string) => void;
}

const otherStep = 50;

function splitDir(path: string): [string | null, string] {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? [null, path]
    : [path.slice(0, slash), path.slice(slash + 1)];
}

function OtherFiles({
  paths,
  query,
  onOpen,
}: {
  paths: string[] | null;
  query: string;
  onOpen: (path: string) => void;
}) {
  const [shown, setShown] = useState({ query, count: otherStep });
  const count = shown.query === query ? shown.count : otherStep;
  return (
    <div className="other-files">
      <div className="list-divider" role="separator">
        <span>Files not in this diff</span>
      </div>
      {paths === null ? (
        <p className="muted empty-list">Loading…</p>
      ) : paths.length === 0 ? (
        <p className="muted empty-list">No other files match.</p>
      ) : (
        <>
          <ul className="file-tree flat">
            {paths.slice(0, count).map((path) => {
              const [dir, name] = splitDir(path);
              return (
                <li key={path}>
                  <button
                    type="button"
                    className="file-row other"
                    style={{ paddingLeft: '12px' }}
                    onClick={() => onOpen(path)}
                    title={path}
                  >
                    <FileText size={16} className="other-icon" />
                    <span className="file-row-text">
                      <span className="file-row-name">{name}</span>
                      {dir ? (
                        <span className="file-row-dir">
                          <bdi>{dir}</bdi>
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {paths.length > count ? (
            <button
              type="button"
              className="text-button show-more"
              onClick={() => setShown({ query, count: count + otherStep })}
            >
              Show more ({(paths.length - count).toLocaleString()} left)
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

interface TreeFolder {
  type: 'folder';
  name: string;
  path: string;
  children: TreeNode[];
}

interface TreeFile {
  type: 'file';
  name: string;
  file: DiffFile;
}

type TreeNode = TreeFolder | TreeFile;

function buildTree(files: DiffFile[]): TreeNode[] {
  const root: TreeFolder = { type: 'folder', name: '', path: '', children: [] };
  for (const file of files) {
    const parts = file.path.split('/');
    let folder = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i] ?? '';
      const path = parts.slice(0, i + 1).join('/');
      let next = folder.children.find(
        (child): child is TreeFolder =>
          child.type === 'folder' && child.name === name,
      );
      if (!next) {
        next = { type: 'folder', name, path, children: [] };
        folder.children.push(next);
      }
      folder = next;
    }
    folder.children.push({
      type: 'file',
      name: parts[parts.length - 1] ?? file.path,
      file,
    });
  }
  const compact = (node: TreeFolder): TreeFolder => {
    let current = node;
    while (current.children.length === 1) {
      const only = current.children[0];
      if (!only || only.type !== 'folder') break;
      current = { ...only, name: `${current.name}/${only.name}` };
    }
    return {
      ...current,
      children: current.children.map((child) =>
        child.type === 'folder' ? compact(child) : child,
      ),
    };
  };
  return root.children.map((child) =>
    child.type === 'folder' ? compact(child) : child,
  );
}

function FileRow({
  file,
  label,
  dir,
  depth,
  props,
}: {
  file: DiffFile;
  label: string;
  dir: string | null;
  depth: number;
  props: FileListProps;
}) {
  const state = props.viewed.get(file.path) ?? 'none';
  const comments = props.commentCounts.get(file.path) ?? 0;
  const active = props.currentPath === file.path;
  return (
    <li>
      <button
        type="button"
        className={`file-row${active ? ' active' : ''}${state === 'viewed' ? ' viewed' : ''}`}
        style={{ paddingLeft: `${12 + depth * 14}px` }}
        onClick={() => props.onSelect(file.path)}
        aria-current={active ? 'true' : undefined}
        title={file.path}
      >
        <StatusIcon status={file.status} />
        <span className="file-row-text">
          <span className="file-row-name">{label}</span>
          {dir ? (
            <span className="file-row-dir">
              <bdi>{dir}</bdi>
            </span>
          ) : null}
        </span>
        {comments > 0 ? (
          <span
            className="file-row-comments"
            aria-label={`${comments} comments`}
          >
            <MessageSquare size={12} />
            {comments}
          </span>
        ) : null}
        <span className="file-row-stats">
          {file.additions > 0 ? (
            <span className="stat-add">+{file.additions.toLocaleString()}</span>
          ) : null}
          {file.deletions > 0 ? (
            <span className="stat-del">−{file.deletions.toLocaleString()}</span>
          ) : null}
        </span>
        <span
          className={`file-row-viewed ${state}`}
          aria-label={state === 'viewed' ? 'Viewed' : undefined}
        >
          {state === 'viewed' ? <Check size={14} /> : null}
        </span>
      </button>
    </li>
  );
}

function TreeView({
  nodes,
  depth,
  props,
}: {
  nodes: TreeNode[];
  depth: number;
  props: FileListProps;
}) {
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  return (
    <ul className="file-tree" role={depth === 0 ? 'tree' : 'group'}>
      {nodes.map((node) => {
        if (node.type === 'file') {
          return (
            <FileRow
              key={node.file.path}
              file={node.file}
              label={node.name}
              dir={null}
              depth={depth}
              props={props}
            />
          );
        }
        const isClosed = closed.has(node.path);
        return (
          <li key={node.path}>
            <button
              type="button"
              className="folder-row"
              style={{ paddingLeft: `${8 + depth * 14}px` }}
              aria-expanded={!isClosed}
              onClick={() =>
                setClosed((previous) => {
                  const next = new Set(previous);
                  if (next.has(node.path)) next.delete(node.path);
                  else next.add(node.path);
                  return next;
                })
              }
            >
              {isClosed ? (
                <ChevronRight size={14} />
              ) : (
                <ChevronDown size={14} />
              )}
              <Folder size={14} className="folder-icon" />
              <span className="folder-name">{node.name}</span>
            </button>
            {isClosed ? null : (
              <TreeView nodes={node.children} depth={depth + 1} props={props} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function FileList(props: FileListProps) {
  const settings = useSettings();
  const [filter, setFilter] = useState('');
  const query = filter.trim();
  const find = useMemo(() => matcher(query), [query]);
  const filtered = useMemo(
    () =>
      find ? props.files.filter((file) => find.test(file.path)) : props.files,
    [props.files, find],
  );
  const { repoPaths, onNeedPaths } = props;
  useEffect(() => {
    if (query && !repoPaths) onNeedPaths();
  }, [query, repoPaths, onNeedPaths]);
  const others = useMemo(() => {
    if (!find || !repoPaths) return null;
    const inDiff = new Set(props.files.map((file) => file.path));
    return repoPaths.filter((path) => !inDiff.has(path) && find.test(path));
  }, [find, repoPaths, props.files]);
  const tree = useMemo(() => buildTree(filtered), [filtered]);
  const viewedCount = props.files.filter(
    (file) => props.viewed.get(file.path) === 'viewed',
  ).length;
  const showTree = settings.fileList === 'tree' && !query;

  return (
    <div className="file-list">
      <div className="section-header">
        <h3>
          Files <span className="count">{props.files.length}</span>
        </h3>
        <span className="muted small">
          {viewedCount}/{props.files.length} viewed
        </span>
        <div
          className="segmented small"
          role="group"
          aria-label="File list layout"
        >
          <button
            type="button"
            aria-pressed={settings.fileList === 'tree'}
            aria-label="Tree view"
            onClick={() => updateSettings({ fileList: 'tree' })}
          >
            <FolderTree size={14} />
          </button>
          <button
            type="button"
            aria-pressed={settings.fileList === 'flat'}
            aria-label="List view"
            onClick={() => updateSettings({ fileList: 'flat' })}
          >
            <List size={14} />
          </button>
        </div>
      </div>
      <div className="filter-bar">
        <div className="filter-box">
          <Search size={14} />
          <input
            id="file-filter"
            type="search"
            value={filter}
            placeholder="Filter files"
            aria-label="Filter files"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && filter) {
                event.stopPropagation();
                setFilter('');
              }
            }}
          />
          {filter ? (
            <button
              type="button"
              className="icon-button small"
              aria-label="Clear filter"
              onClick={() => setFilter('')}
            >
              <X size={14} />
            </button>
          ) : null}
        </div>
      </div>
      {filtered.length === 0 ? (
        <p className="muted empty-list">
          {props.files.length === 0
            ? 'No changed files.'
            : 'No changed files match.'}
        </p>
      ) : showTree ? (
        <TreeView nodes={tree} depth={0} props={props} />
      ) : (
        <ul className="file-tree flat">
          {filtered.map((file) => {
            const slash = file.path.lastIndexOf('/');
            return (
              <FileRow
                key={file.path}
                file={file}
                label={slash === -1 ? file.path : file.path.slice(slash + 1)}
                dir={slash === -1 ? null : file.path.slice(0, slash)}
                depth={0}
                props={props}
              />
            );
          })}
        </ul>
      )}
      {query ? (
        <OtherFiles paths={others} query={query} onOpen={props.onOpenPath} />
      ) : null}
    </div>
  );
}
