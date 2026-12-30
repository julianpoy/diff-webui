import {
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Eye,
  EyeOff,
  FileText,
  Folder,
  FolderTree,
  List,
  Search,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { DiffFile } from '../../shared/schema.ts';
import { matcher } from '../../shared/search.ts';
import { updateSettings, useSettings } from '../state/settings.ts';
import { FileBadges } from './FileBadges.tsx';
import type { ViewedState } from './FileDiff.tsx';
import { Menu, useMenu, type MenuEntry } from './Menu.tsx';
import { StatusIcon } from './StatusIcon.tsx';

export interface RevealRequest {
  path: string;
  nonce: number;
}

interface FileListProps {
  files: DiffFile[];
  viewed: Map<string, ViewedState>;
  commentCounts: Map<string, number>;
  currentPath: string | null;
  reveal: RevealRequest | null;
  onSelect: (path: string) => void;
  onMark: (files: DiffFile[], viewed: boolean) => void;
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
        data-path={file.path}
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
        <FileBadges file={file} viewed={state} comments={comments} />
      </button>
    </li>
  );
}

function filesIn(folder: TreeFolder): DiffFile[] {
  return folder.children.flatMap((child) =>
    child.type === 'file' ? [child.file] : filesIn(child),
  );
}

function FolderActions({
  folder,
  props,
}: {
  folder: TreeFolder;
  props: FileListProps;
}) {
  const menu = useMenu();
  const files = filesIn(folder);
  const viewed = files.filter(
    (file) => props.viewed.get(file.path) === 'viewed',
  ).length;
  const all = viewed === files.length;
  const items: MenuEntry[] = [
    {
      key: 'mark-folder',
      label: 'Mark all as viewed',
      icon: <Eye size={16} />,
      disabled: all,
      onSelect: () => props.onMark(files, true),
    },
    {
      key: 'unmark-folder',
      label: 'Mark all as unviewed',
      icon: <EyeOff size={16} />,
      disabled: viewed === 0,
      onSelect: () => props.onMark(files, false),
    },
  ];
  return (
    <>
      <button
        type="button"
        className="icon-button small folder-menu-button"
        aria-label={`More actions for ${folder.path}`}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        onClick={(event) => menu.toggle(event.currentTarget)}
      >
        <Ellipsis size={16} />
      </button>
      <span
        className="file-row-viewed"
        role={all ? 'img' : undefined}
        aria-label={all ? 'All viewed' : undefined}
      >
        {all ? <Check size={14} /> : null}
      </span>
      <Menu
        anchor={menu.anchor}
        open={menu.open}
        items={items}
        onClose={menu.close}
        label="Folder actions"
      />
    </>
  );
}

function TreeView({
  nodes,
  depth,
  closed,
  onToggle,
  props,
}: {
  nodes: TreeNode[];
  depth: number;
  closed: ReadonlySet<string>;
  onToggle: (path: string) => void;
  props: FileListProps;
}) {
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
            <div className="folder-line">
              <button
                type="button"
                className="folder-row"
                style={{ paddingLeft: `${8 + depth * 14}px` }}
                aria-expanded={!isClosed}
                onClick={() => onToggle(node.path)}
              >
                {isClosed ? (
                  <ChevronRight size={14} />
                ) : (
                  <ChevronDown size={14} />
                )}
                <Folder size={14} className="folder-icon" />
                <span className="folder-name">{node.name}</span>
              </button>
              <FolderActions folder={node} props={props} />
            </div>
            {isClosed ? null : (
              <TreeView
                nodes={node.children}
                depth={depth + 1}
                closed={closed}
                onToggle={onToggle}
                props={props}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function showRow(row: HTMLElement, list: HTMLElement) {
  const scroller = row.closest('.drawer-scroll');
  if (!scroller) return;
  const box = row.getBoundingClientRect();
  const filter = list.querySelector('.filter-bar');
  const top = filter?.getBoundingClientRect().bottom ?? 0;
  const bottom = scroller.getBoundingClientRect().bottom;
  if (box.top < top) scroller.scrollTop += box.top - top - box.height;
  else if (box.bottom > bottom)
    scroller.scrollTop += box.bottom - bottom + box.height;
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
  const showTree = settings.fileList === 'tree' && !query;

  const { files, currentPath, reveal } = props;
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const pending = useRef<{ path: string; focus: boolean } | null>(null);

  const toggleFolder = (path: string) =>
    setClosed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });

  const openTo = useCallback((path: string, focus: boolean) => {
    pending.current = { path, focus };
    setClosed((previous) => {
      const next = [...previous].filter(
        (folder) => !path.startsWith(`${folder}/`),
      );
      return next.length === previous.size ? previous : new Set(next);
    });
  }, []);

  const listed =
    currentPath !== null && files.some((file) => file.path === currentPath);
  useLayoutEffect(() => {
    if (listed && currentPath !== null) openTo(currentPath, false);
  }, [listed, currentPath, openTo]);

  useLayoutEffect(() => {
    if (!reveal) return;
    setFilter('');
    openTo(reveal.path, true);
  }, [reveal, openTo]);

  useLayoutEffect(() => {
    const target = pending.current;
    const list = listRef.current;
    if (!target || !list) return;
    const row = list.querySelector<HTMLElement>(
      `.file-row[data-path="${CSS.escape(target.path)}"]`,
    );
    if (!row) return;
    pending.current = null;
    showRow(row, list);
    if (target.focus) row.focus({ preventScroll: true });
  });

  return (
    <div className="file-list" ref={listRef}>
      <div className="section-header">
        <h3>
          Files <span className="count">{props.files.length}</span>
        </h3>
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
        <TreeView
          nodes={tree}
          depth={0}
          closed={closed}
          onToggle={toggleFolder}
          props={props}
        />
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
