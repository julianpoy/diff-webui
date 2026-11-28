import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { flushSync } from 'react-dom';
import { z } from 'zod';
import { describeComparison, rangeEndsAtHead } from '../shared/commits.ts';
import {
  defaultLayers,
  parseLayers,
  serializeLayers,
} from '../shared/layers.ts';
import type {
  BranchesResponse,
  Commit,
  CommitRange,
  DiffFile,
  DiffResponse,
  Layer,
  MetaResponse,
  PaletteEntry,
} from '../shared/schema.ts';
import { layerSchema } from '../shared/schema.ts';
import { api, ApiError, type ViewParams } from './api.ts';
import { CompareControls } from './components/CompareControls.tsx';
import { FileDiff, type ViewedState } from './components/FileDiff.tsx';
import { FileList } from './components/FileList.tsx';
import type { MenuEntry } from './components/Menu.tsx';
import { BaseSheet, ReviewSheet, SettingsSheet } from './components/Sheets.tsx';
import { Toasts, toast } from './components/Toasts.tsx';
import { TopBar } from './components/TopBar.tsx';
import { WorktreePicker } from './components/WorktreePicker.tsx';
import {
  DiffActionsContext,
  type ComposerState,
  type DiffActions,
} from './diffContext.ts';
import { reviewToMarkdown } from './reviewMarkdown.ts';
import { lockScroll } from './scrollLock.ts';
import {
  captureAnchor,
  restoreAnchor,
  type ScrollAnchor,
} from './scrollAnchor.ts';
import {
  addComment,
  setViewed,
  updateComment,
  useReview,
  useViewed,
  type ReviewComment,
  type SnippetLine,
} from './state/review.ts';
import { useIsWide, useResolvedTheme, useSettings } from './state/settings.ts';
import { persistentStore, readStorage, writeStorage } from './state/store.ts';

const layersStore = persistentStore(
  'diff-webui:layers',
  z.array(layerSchema),
  defaultLayers,
);

const themeColors = { light: '#ffffff', dark: '#0d1117' };

function initialView(): ViewParams {
  const params = new URLSearchParams(window.location.search);
  const layers: Layer[] =
    parseLayers(params.get('layers')) ?? layersStore.get();
  const from = params.get('from');
  const range: CommitRange | null =
    from && layers.includes('commits')
      ? { from, to: params.get('to') || null }
      : null;
  return {
    worktree: params.get('wt') ?? '',
    layers: rangeEndsAtHead(range) ? layers : ['commits'],
    base: params.get('base') || null,
    range,
    ignoreWhitespace: params.get('ws') === '1',
  };
}

function rangeKey(range: CommitRange | null): string {
  return range ? `${range.from}..${range.to ?? 'HEAD'}` : '';
}

function viewKey(view: ViewParams): string {
  return [
    view.worktree,
    serializeLayers(view.layers),
    view.base ?? '',
    rangeKey(view.range),
    view.ignoreWhitespace ? '1' : '0',
  ].join('|');
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) return error.message;
  return 'Something went wrong';
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function paletteCss(palette: PaletteEntry[]): string {
  const valid = /^#[0-9a-fA-F]{3,8}$/;
  const rules: string[] = [];
  palette.forEach(([light, dark, fontStyle], index) => {
    if (index === 0) return;
    const decorations: string[] = [];
    if (fontStyle & 1) decorations.push('font-style:italic');
    if (fontStyle & 2) decorations.push('font-weight:600');
    if (fontStyle & 4) decorations.push('text-decoration:underline');
    if (valid.test(light))
      rules.push(`.t${index}{color:${light};${decorations.join(';')}}`);
    if (valid.test(dark))
      rules.push(`:root[data-theme=dark] .t${index}{color:${dark}}`);
  });
  return rules.join('\n');
}

function renderWeight(file: DiffFile): number {
  return file.hunks.reduce((sum, hunk) => sum + hunk.lines.length + 1, 4);
}

function extendRenderCount(
  files: DiffFile[],
  from: number,
  budget: number,
): number {
  let index = from;
  let used = 0;
  while (index < files.length && (used < budget || index === from)) {
    const file = files[index];
    if (file) used += renderWeight(file);
    index++;
  }
  return index;
}

function topOffset(): number {
  const bar = document.querySelector('.topbar');
  return bar ? bar.getBoundingClientRect().height : 0;
}

function absoluteTop(element: Element): number {
  return element.getBoundingClientRect().top + window.scrollY;
}

export function App() {
  const settings = useSettings();
  const theme = useResolvedTheme();
  const isWide = useIsWide();

  const [view, setView] = useState<ViewParams>(initialView);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [diff, setDiff] = useState<DiffResponse | null>(null);
  const [diffKey, setDiffKey] = useState('');
  const [diffView, setDiffView] = useState<ViewParams | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [palette, setPalette] = useState<PaletteEntry[]>([]);
  const [overrides, setOverrides] = useState<Map<string, DiffFile>>(
    () => new Map(),
  );
  const [collapsedOverrides, setCollapsedOverrides] = useState<
    Map<string, boolean>
  >(() => new Map());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sheet, setSheet] = useState<'review' | 'settings' | 'base' | null>(
    null,
  );
  const [branches, setBranches] = useState<BranchesResponse | null>(null);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [currentPath, setCurrentPath] = useState<string | null>(null);

  const sections = useRef(new Map<string, HTMLElement>());
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const closeSheet = useCallback(() => setSheet(null), []);
  const diffAbort = useRef<AbortController | null>(null);
  const loadingRef = useRef(false);
  const autoAttempted = useRef<string | null>(null);
  const loadedKey = useRef('');
  const hiddenLayers = useRef<Layer[] | null>(null);
  const key = viewKey(view);
  const repoName = meta?.repoName ?? '';

  const loadMeta = useCallback(async () => {
    try {
      const next = await api.meta();
      setMeta(next);
      setMetaError(null);
      return next;
    } catch (error) {
      setMetaError(errorMessage(error));
      return null;
    }
  }, []);

  const start = useCallback(async () => {
    const next = await loadMeta();
    if (!next) return;
    setView((current) => {
      const usable = next.worktrees.find(
        (worktree) => worktree.path === current.worktree && !worktree.missing,
      );
      if (current.worktree && !usable)
        toast(
          'That worktree is not available. Showing the default one.',
          'error',
        );
      const worktree = usable ? current.worktree : next.defaultWorktree;
      const storedBase = readStorage(`diff-webui:base:${next.repoName}`);
      const base =
        current.base ?? (typeof storedBase === 'string' ? storedBase : null);
      return { ...current, worktree, base };
    });
  }, [loadMeta]);

  useEffect(() => {
    void start();
  }, [start]);

  const applyRange = (
    current: ViewParams,
    range: CommitRange | null,
  ): ViewParams => {
    if (!rangeEndsAtHead(range)) {
      if (!current.layers.some((layer) => layer !== 'commits'))
        return { ...current, range };
      hiddenLayers.current = current.layers;
      toast('Uncommitted changes are hidden while older commits are selected.');
      return { ...current, range, layers: ['commits'] };
    }
    const restored = hiddenLayers.current;
    hiddenLayers.current = null;
    if (!restored) return { ...current, range };
    const layers = current.layers.includes('commits')
      ? restored
      : restored.filter((layer) => layer !== 'commits');
    return { ...current, range, layers };
  };

  useEffect(() => {
    if (!view.worktree) return;
    const params = new URLSearchParams();
    params.set('wt', view.worktree);
    params.set('layers', serializeLayers(view.layers));
    if (view.base) params.set('base', view.base);
    if (view.range) {
      params.set('from', view.range.from);
      if (view.range.to) params.set('to', view.range.to);
    }
    if (view.ignoreWhitespace) params.set('ws', '1');
    const url = `${window.location.pathname}?${params.toString()}`;
    if (url !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(null, '', url);
  }, [view]);

  const mergePalette = useCallback((next: PaletteEntry[]) => {
    setPalette((current) => (next.length > current.length ? next : current));
  }, []);

  const loadDiff = useCallback(
    async (target: ViewParams, silent: boolean) => {
      diffAbort.current?.abort();
      const controller = new AbortController();
      diffAbort.current = controller;
      loadingRef.current = true;
      setLoading(true);
      try {
        const next = await api.diff(target, controller.signal);
        mergePalette(next.palette);
        if (loadedKey.current !== viewKey(target))
          setCollapsedOverrides(new Map());
        loadedKey.current = viewKey(target);
        setDiff(next);
        setDiffKey(viewKey(target));
        setDiffView(target);
        setDiffError(null);
        setStale(false);
        setComposer((current) =>
          current && next.files.some((file) => file.path === current.path)
            ? current
            : null,
        );
        setOverrides((current) => {
          const kept = new Map<string, DiffFile>();
          for (const file of next.files) {
            const override = current.get(file.path);
            if (override && override.hash === file.hash)
              kept.set(file.path, override);
          }
          return kept;
        });
      } catch (error) {
        if (isAbort(error)) return;
        if (error instanceof ApiError && error.status === 409 && target.range) {
          toast(
            'The selected commits are no longer on this branch. Showing all commits.',
            'error',
          );
          if (viewKey(viewRef.current) === viewKey(target))
            setView(applyRange(viewRef.current, null));
          return;
        }
        if (silent) toast(errorMessage(error), 'error');
        else setDiffError(errorMessage(error));
      } finally {
        if (diffAbort.current === controller) {
          loadingRef.current = false;
          setLoading(false);
        }
      }
    },
    [mergePalette],
  );

  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    if (!viewRef.current.worktree) return;
    setComposer(null);
    setDiffError(null);
    void loadDiff(viewRef.current, false);
  }, [key, loadDiff]);

  const refresh = useCallback(() => {
    void loadDiff(viewRef.current, true);
    void loadMeta();
  }, [loadDiff, loadMeta]);

  const fingerprint = diff?.fingerprint ?? null;
  const diffIsCurrent = diffKey === key;

  useEffect(() => {
    if (!fingerprint || !diffIsCurrent) return;
    let cancelled = false;
    const check = async () => {
      if (
        cancelled ||
        loadingRef.current ||
        document.visibilityState !== 'visible'
      )
        return;
      try {
        const result = await api.fingerprint(viewRef.current);
        if (cancelled || result.fingerprint === fingerprint) return;
        if (
          settings.autoRefresh &&
          autoAttempted.current !== result.fingerprint
        ) {
          autoAttempted.current = result.fingerprint;
          void loadDiff(viewRef.current, true);
        } else setStale(true);
      } catch (error) {
        if (!cancelled && error instanceof ApiError && error.status === 409)
          setStale(true);
      }
    };
    const interval = window.setInterval(() => void check(), 4000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [fingerprint, diffIsCurrent, settings.autoRefresh, loadDiff]);

  useEffect(() => {
    if (!view.worktree || !view.layers.includes('commits')) return;
    if (branches) return;
    const controller = new AbortController();
    api
      .branches(view.worktree, controller.signal)
      .then(setBranches)
      .catch((error) => {
        if (!isAbort(error)) toast(errorMessage(error), 'error');
      });
    return () => controller.abort();
  }, [view.worktree, view.layers, branches]);

  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute('content', themeColors[theme]);
    }
  }, [theme]);

  const scrollAnchor = useRef<ScrollAnchor | null>(null);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty(
      '--code-size',
      `${settings.fontSize}px`,
    );
    document.documentElement.classList.toggle('wrap-lines', settings.wrap);
    restoreAnchor(scrollAnchor.current);
  }, [settings.fontSize, settings.wrap, settings.lineNumbers, settings.layout]);

  const files = useMemo(() => {
    if (!diff) return [];
    return diff.files.map((file) => {
      const override = overrides.get(file.path);
      return override && override.hash === file.hash ? override : file;
    });
  }, [diff, overrides]);

  const worktree =
    meta?.worktrees.find((entry) => entry.path === view.worktree) ?? null;
  const shownView = diffView ?? view;
  const scopedBase = shownView.layers.includes('commits')
    ? `${shownView.base ?? ''}${shownView.range ? `@${rangeKey(shownView.range)}` : ''}`
    : '';
  const viewedScope = `${repoName}|${shownView.worktree}|${serializeLayers(shownView.layers)}|${scopedBase}|${shownView.ignoreWhitespace ? 1 : 0}`;
  const reviewScope = `${repoName}|${view.worktree}`;
  const viewedHashes = useViewed(viewedScope);
  const review = useReview(reviewScope);

  const viewedStates = useMemo(() => {
    const map = new Map<string, ViewedState>();
    for (const file of files) {
      const stored = viewedHashes[file.path];
      map.set(
        file.path,
        stored === file.hash ? 'viewed' : stored ? 'changed' : 'none',
      );
    }
    return map;
  }, [files, viewedHashes]);

  const commentsByPath = useMemo(() => {
    const map = new Map<string, ReviewComment[]>();
    for (const comment of review.comments) {
      const list = map.get(comment.path) ?? [];
      list.push(comment);
      map.set(comment.path, list);
    }
    return map;
  }, [review.comments]);

  const commentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [path, list] of commentsByPath) map.set(path, list.length);
    return map;
  }, [commentsByPath]);

  const isCollapsed = useCallback(
    (file: DiffFile) =>
      collapsedOverrides.get(file.path) ??
      viewedStates.get(file.path) === 'viewed',
    [collapsedOverrides, viewedStates],
  );

  const keepHeaderInPlace = useCallback((path: string, change: () => void) => {
    const section = sections.current.get(path);
    const offset = topOffset();
    const stuck = section
      ? section.getBoundingClientRect().top < offset
      : false;
    const target = section ? absoluteTop(section) - offset : 0;
    flushSync(change);
    if (stuck) window.scrollTo({ top: target, behavior: 'auto' });
  }, []);

  const filesRef = useRef<DiffFile[]>([]);
  filesRef.current = files;
  const [renderState, setRenderState] = useState({ key: '', count: 0 });
  const renderCount =
    renderState.key === diffKey
      ? renderState.count
      : extendRenderCount(files, 0, 1200);

  useEffect(() => {
    if (renderState.key !== diffKey)
      setRenderState({
        key: diffKey,
        count: extendRenderCount(files, 0, 1200),
      });
  }, [diffKey, files, renderState.key]);

  useEffect(() => {
    if (renderState.key !== diffKey || renderState.count >= files.length)
      return;
    const timer = window.setTimeout(() => {
      setRenderState((current) =>
        current.key === diffKey
          ? {
              key: diffKey,
              count: extendRenderCount(files, current.count, 1500),
            }
          : current,
      );
    }, 40);
    return () => window.clearTimeout(timer);
  }, [renderState, diffKey, files]);

  const ensureRendered = useCallback(
    (path: string) => {
      const index = filesRef.current.findIndex((file) => file.path === path);
      if (index === -1) return;
      flushSync(() =>
        setRenderState((current) => ({
          key: diffKey,
          count: Math.max(
            current.key === diffKey ? current.count : 0,
            Math.min(filesRef.current.length, index + 2),
          ),
        })),
      );
    },
    [diffKey],
  );

  const scrollToPath = useCallback(
    (path: string, line?: { side: string; line: number }) => {
      ensureRendered(path);
      const go = (attempt: number) => {
        const section = sections.current.get(path);
        if (!section) return;
        const offset = topOffset();
        let target = absoluteTop(section) - offset;
        if (line) {
          const row = section.querySelector(
            `.ln[data-side="${line.side}"][data-line="${line.line}"]`,
          );
          if (row) target = absoluteTop(row) - offset - 96;
        }
        window.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
        if (attempt < 3) window.setTimeout(() => go(attempt + 1), 80);
      };
      go(0);
    },
    [ensureRendered],
  );

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const offset = topOffset() + 8;
      let current: string | null = null;
      for (const file of files) {
        const section = sections.current.get(file.path);
        if (!section) continue;
        if (section.getBoundingClientRect().top <= offset) current = file.path;
        else break;
      }
      setCurrentPath(current);
      scrollAnchor.current = captureAnchor();
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [files]);

  useEffect(() => {
    if (!drawerOpen || isWide) return;
    return lockScroll();
  }, [drawerOpen, isWide]);

  const toggleViewed = useCallback(
    (file: DiffFile) => {
      const viewed = viewedStates.get(file.path) === 'viewed';
      keepHeaderInPlace(file.path, () => {
        setViewed(viewedScope, [[file.path, viewed ? null : file.hash]]);
        if (!viewed) {
          setComposer((current) =>
            current?.path === file.path ? null : current,
          );
        }
        setCollapsedOverrides((current) => {
          if (!current.has(file.path)) return current;
          const next = new Map(current);
          next.delete(file.path);
          return next;
        });
      });
    },
    [viewedStates, viewedScope, keepHeaderInPlace],
  );

  const toggleCollapsed = useCallback(
    (file: DiffFile) => {
      const collapsed = isCollapsed(file);
      keepHeaderInPlace(file.path, () => {
        setCollapsedOverrides((current) =>
          new Map(current).set(file.path, !collapsed),
        );
        if (!collapsed) {
          setComposer((current) =>
            current?.path === file.path ? null : current,
          );
        }
      });
    },
    [isCollapsed, keepHeaderInPlace],
  );

  const loadFile = useCallback(
    async (file: DiffFile) => {
      try {
        const response = await api.file(
          diffView ?? viewRef.current,
          file.path,
          file.oldPath,
        );
        mergePalette(response.palette);
        const loaded = response.file;
        if (!loaded) {
          toast(
            'This file is no longer in the diff. Refresh to update.',
            'error',
          );
          return;
        }
        setOverrides((current) =>
          new Map(current).set(file.path, { ...loaded, hash: file.hash }),
        );
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [mergePalette, diffView],
  );

  const stageFile = useCallback(
    async (file: DiffFile, action: 'stage' | 'unstage') => {
      const paths = file.oldPath ? [file.path, file.oldPath] : [file.path];
      try {
        await api.stage({ worktree: viewRef.current.worktree, action, paths });
        toast(
          action === 'stage' ? `Staged ${file.path}` : `Unstaged ${file.path}`,
          'success',
        );
        refresh();
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [refresh],
  );

  const stagePaths = useCallback(
    async (paths: string[], action: 'stage' | 'unstage') => {
      if (paths.length === 0) return;
      try {
        await api.stage({ worktree: viewRef.current.worktree, action, paths });
        toast(
          `${action === 'stage' ? 'Staged' : 'Unstaged'} ${paths.length} ${paths.length === 1 ? 'path' : 'paths'}`,
          'success',
        );
        refresh();
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [refresh],
  );

  const hunkStaging = diff?.hunkStaging ?? null;

  const stageHunk = useCallback(
    async (file: DiffFile, hunkIndex: number) => {
      if (!hunkStaging) return;
      try {
        await api.stageHunk({
          worktree: viewRef.current.worktree,
          action: hunkStaging,
          path: file.path,
          fileHash: file.hash,
          hunkIndex,
        });
        toast(
          hunkStaging === 'stage' ? 'Hunk staged' : 'Hunk unstaged',
          'success',
        );
        refresh();
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [hunkStaging, refresh],
  );

  const saveComposer = useCallback(
    (body: string, snippet: SnippetLine[]) => {
      if (!composer) return;
      if (composer.editingId)
        updateComment(reviewScope, composer.editingId, body.trim());
      else {
        addComment(reviewScope, {
          path: composer.path,
          side: composer.side,
          start: composer.start,
          end: composer.end,
          body: body.trim(),
          snippet,
        });
      }
      setComposer(null);
    },
    [composer, reviewScope],
  );

  const registerSection = useCallback(
    (path: string, element: HTMLElement | null) => {
      if (element) sections.current.set(path, element);
      else sections.current.delete(path);
    },
    [],
  );

  const actions: DiffActions = useMemo(
    () => ({
      view: diffView ?? view,
      reviewScope,
      allowStaging: meta?.allowStaging ?? false,
      hunkStaging,
      composer,
      setComposer,
      saveComposer,
      mergePalette,
      loadFile,
      toggleViewed,
      toggleCollapsed,
      stageFile,
      stageHunk,
      registerSection,
    }),
    [
      diffView,
      view,
      reviewScope,
      meta?.allowStaging,
      hunkStaging,
      composer,
      saveComposer,
      mergePalette,
      loadFile,
      toggleViewed,
      toggleCollapsed,
      stageFile,
      stageHunk,
      registerSection,
    ],
  );

  const selectFile = useCallback(
    (path: string) => {
      if (!isWide) setDrawerOpen(false);
      const file = files.find((entry) => entry.path === path);
      if (file && isCollapsed(file) && viewedStates.get(path) !== 'viewed') {
        flushSync(() =>
          setCollapsedOverrides((current) => new Map(current).set(path, false)),
        );
      }
      window.requestAnimationFrame(() => scrollToPath(path));
    },
    [files, isWide, isCollapsed, viewedStates, scrollToPath],
  );

  const stepFile = useCallback(
    (direction: 1 | -1) => {
      if (files.length === 0) return;
      const index = currentPath
        ? files.findIndex((file) => file.path === currentPath)
        : -1;
      let nextIndex = index + direction;
      if (direction === -1 && currentPath) {
        const section = sections.current.get(currentPath);
        if (section && section.getBoundingClientRect().top < topOffset() - 4)
          nextIndex = index;
      }
      if (nextIndex < 0) {
        window.scrollTo({ top: 0 });
        return;
      }
      const target = files[Math.min(files.length - 1, nextIndex)];
      if (target) scrollToPath(target.path);
    },
    [files, currentPath, scrollToPath],
  );

  const nextUnviewed = useCallback(() => {
    const index = currentPath
      ? files.findIndex((file) => file.path === currentPath)
      : -1;
    const ordered = [...files.slice(index + 1), ...files.slice(0, index + 1)];
    const target = ordered.find(
      (file) => viewedStates.get(file.path) !== 'viewed',
    );
    if (target) scrollToPath(target.path);
    else toast('Every file is marked as viewed', 'success');
  }, [files, currentPath, viewedStates, scrollToPath]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return;
      }
      if (sheet) return;
      if (event.key === 'j') stepFile(1);
      else if (event.key === 'k') stepFile(-1);
      else if (event.key === 'n') nextUnviewed();
      else if (event.key === 'r') refresh();
      else if (event.key === 'f') setDrawerOpen(true);
      else if (event.key === 'v') {
        const file = files.find((entry) => entry.path === currentPath);
        if (file) toggleViewed(file);
      } else if (event.key === 'Escape' && drawerOpen && !isWide)
        setDrawerOpen(false);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    stepFile,
    nextUnviewed,
    refresh,
    files,
    currentPath,
    toggleViewed,
    sheet,
    drawerOpen,
    isWide,
  ]);

  const setLayers = (layers: Layer[]) => {
    layersStore.set(layers);
    hiddenLayers.current = null;
    setView((current) => {
      if (!layers.includes('commits'))
        return { ...current, layers, range: null };
      const uncommitted = layers.some((layer) => layer !== 'commits');
      const range =
        uncommitted && current.range && current.range.to !== null
          ? { from: current.range.from, to: null }
          : current.range;
      return { ...current, layers, range };
    });
    window.scrollTo({ top: 0 });
  };

  const setRange = (range: CommitRange | null) => {
    setView(applyRange(viewRef.current, range));
    window.scrollTo({ top: 0 });
  };

  const selectWorktree = (path: string) => {
    setBranches(null);
    setDiff(null);
    setView({ ...applyRange(viewRef.current, null), worktree: path });
    window.scrollTo({ top: 0 });
    if (!isWide) setDrawerOpen(false);
  };

  const selectBase = (base: string | null) => {
    if (repoName) {
      if (base) writeStorage(`diff-webui:base:${repoName}`, base);
      else writeStorage(`diff-webui:base:${repoName}`, null);
    }
    setView({ ...applyRange(viewRef.current, null), base });
  };

  const baseName =
    diff?.base?.name ?? view.base ?? branches?.defaultBase ?? null;
  const branchCommits = diff?.base?.commits ?? emptyCommits;
  const commitShas = useMemo(
    () => branchCommits.map((commit) => commit.sha),
    [branchCommits],
  );
  const comparison = describeComparison(
    view.layers,
    baseName,
    view.range,
    commitShas,
  );
  const branchTitle =
    worktree?.branch ??
    (worktree?.head
      ? `detached ${worktree.head.slice(0, 7)}`
      : (meta?.repoName ?? 'Diff'));
  const viewedCount = files.filter(
    (file) => viewedStates.get(file.path) === 'viewed',
  ).length;
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);

  useEffect(() => {
    document.title = meta ? `${branchTitle} · ${meta.repoName}` : 'Diff';
  }, [branchTitle, meta]);

  const markdown = useMemo(
    () =>
      reviewToMarkdown(review, {
        branch: worktree?.branch ?? null,
        worktreeName: worktree?.name ?? '',
        comparison,
        languages: new Map(files.map((file) => [file.path, file.lang])),
      }),
    [review, worktree, comparison, files],
  );

  const allowStaging = meta?.allowStaging ?? false;
  const stageable = files
    .filter((file) => file.canStage)
    .flatMap((file) =>
      file.oldPath ? [file.path, file.oldPath] : [file.path],
    );
  const unstageable = files
    .filter((file) => file.canUnstage)
    .flatMap((file) =>
      file.oldPath ? [file.path, file.oldPath] : [file.path],
    );

  const menuItems: MenuEntry[] = [
    {
      key: 'next-unviewed',
      label: 'Next unviewed file',
      icon: <ArrowDown size={16} />,
      disabled: files.length === 0,
      onSelect: nextUnviewed,
    },
    'separator',
    {
      key: 'collapse-all',
      label: 'Collapse all files',
      icon: <ChevronsDownUp size={16} />,
      disabled: files.length === 0,
      onSelect: () => {
        setComposer(null);
        setCollapsedOverrides(new Map(files.map((file) => [file.path, true])));
      },
    },
    {
      key: 'expand-all',
      label: 'Expand all files',
      icon: <ChevronsUpDown size={16} />,
      disabled: files.length === 0,
      onSelect: () =>
        setCollapsedOverrides(new Map(files.map((file) => [file.path, false]))),
    },
    {
      key: 'mark-all',
      label: 'Mark all as viewed',
      icon: <Eye size={16} />,
      disabled: files.length === 0 || viewedCount === files.length,
      onSelect: () => {
        setViewed(
          viewedScope,
          files.map((file) => [file.path, file.hash]),
        );
        setComposer(null);
        setCollapsedOverrides(new Map());
      },
    },
    {
      key: 'unmark-all',
      label: 'Mark all as not viewed',
      icon: <EyeOff size={16} />,
      disabled: viewedCount === 0,
      onSelect: () => {
        setViewed(
          viewedScope,
          files.map((file) => [file.path, null]),
        );
        setCollapsedOverrides(new Map());
      },
    },
  ];
  if (allowStaging) {
    menuItems.push('separator');
    menuItems.push({
      key: 'stage-all',
      label: 'Stage all shown files',
      icon: <Plus size={16} />,
      disabled: stageable.length === 0,
      onSelect: () => void stagePaths(stageable, 'stage'),
    });
    menuItems.push({
      key: 'unstage-all',
      label: 'Unstage all shown files',
      icon: <Minus size={16} />,
      disabled: unstageable.length === 0,
      onSelect: () => void stagePaths(unstageable, 'unstage'),
    });
  }
  menuItems.push('separator');
  menuItems.push({
    key: 'settings',
    label: 'Settings',
    icon: <SettingsIcon size={16} />,
    onSelect: () => setSheet('settings'),
  });

  const jumpToComment = (comment: ReviewComment) => {
    setSheet(null);
    const file = files.find((entry) => entry.path === comment.path);
    if (!file) {
      toast('That file is not in the current diff', 'error');
      return;
    }
    flushSync(() =>
      setCollapsedOverrides((current) =>
        new Map(current).set(file.path, false),
      ),
    );
    window.requestAnimationFrame(() =>
      scrollToPath(
        file.path,
        comment.side === 'file'
          ? undefined
          : { side: comment.side, line: comment.end },
      ),
    );
  };

  const presentPaths = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const showDrawer = isWide || drawerOpen;
  const drawerInert = !isWide && !drawerOpen;

  let content: ReactNode;
  if (metaError && !meta) {
    content = (
      <div className="state-card">
        <CircleAlert size={28} />
        <h2>Could not connect</h2>
        <p>{metaError}</p>
        <button
          type="button"
          className="button primary"
          onClick={() => void start()}
        >
          Try again
        </button>
      </div>
    );
  } else if (diffError) {
    content = (
      <div className="state-card">
        <CircleAlert size={28} />
        <h2>Could not load the diff</h2>
        <p>{diffError}</p>
        <div className="state-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => void loadDiff(viewRef.current, false)}
          >
            Try again
          </button>
          {view.base ? (
            <button
              type="button"
              className="button"
              onClick={() => selectBase(null)}
            >
              Use default base
            </button>
          ) : null}
        </div>
      </div>
    );
  } else if (!diff || !meta) {
    content = (
      <div className="skeleton-list" aria-label="Loading">
        {[0, 1, 2].map((index) => (
          <div key={index} className="skeleton-file">
            <div className="skeleton-header" />
            <div className="skeleton-line" />
            <div className="skeleton-line short" />
            <div className="skeleton-line" />
          </div>
        ))}
      </div>
    );
  } else if (view.layers.length === 0) {
    content = (
      <div className="state-card">
        <h2>Nothing selected</h2>
        <p>Pick at least one kind of change to compare.</p>
        <button
          type="button"
          className="button primary"
          onClick={() => setDrawerOpen(true)}
        >
          Choose changes
        </button>
      </div>
    );
  } else if (files.length === 0) {
    content = (
      <div className="state-card">
        <CheckCheck size={28} />
        <h2>No changes</h2>
        <p>Nothing differs for: {comparison}.</p>
        {!isWide ? (
          <button
            type="button"
            className="button"
            onClick={() => setDrawerOpen(true)}
          >
            Change comparison
          </button>
        ) : null}
      </div>
    );
  } else {
    content = (
      <>
        <div className="summary-strip">
          <span>
            <strong>{files.length}</strong>{' '}
            {files.length === 1 ? 'file' : 'files'}
          </span>
          <span className="stat-add">+{additions.toLocaleString()}</span>
          <span className="stat-del">−{deletions.toLocaleString()}</span>
          <span className="spacer" />
          <span className="muted">
            {viewedCount} of {files.length} viewed
          </span>
        </div>
        {review.comments.length === 0 ? (
          <p className="comment-tip">
            Tip: tap or click a line number to leave a comment for Claude.
          </p>
        ) : null}
        <div className={`files${diffIsCurrent ? '' : ' dimmed'}`}>
          {files.map((file, index) => (
            <FileDiff
              key={file.path}
              file={file}
              deferBody={index >= renderCount}
              viewedState={viewedStates.get(file.path) ?? 'none'}
              collapsed={isCollapsed(file)}
              comments={commentsByPath.get(file.path) ?? emptyComments}
            />
          ))}
        </div>
        <div className="end-note muted">
          {viewedCount === files.length
            ? 'All files viewed.'
            : `${files.length - viewedCount} files left to review.`}
        </div>
      </>
    );
  }

  return (
    <DiffActionsContext.Provider value={actions}>
      <style>{paletteCss(palette)}</style>
      <div className={`app${isWide ? ' wide' : ''}`}>
        <TopBar
          title={branchTitle}
          subtitle={comparison}
          onOpenDrawer={() => setDrawerOpen(true)}
          onRefresh={refresh}
          refreshing={loading}
          stale={stale}
          commentCount={review.comments.length}
          onOpenReview={() => setSheet('review')}
          menuItems={menuItems}
          progress={files.length ? viewedCount / files.length : 0}
        />
        {!isWide && drawerOpen ? (
          <div
            className="drawer-backdrop"
            onClick={() => setDrawerOpen(false)}
          />
        ) : null}
        <aside
          className={`drawer${showDrawer ? ' open' : ''}${isWide ? ' persistent' : ''}`}
          aria-label="Worktrees and files"
          aria-hidden={drawerInert}
          inert={drawerInert}
          onTouchStart={(event) => {
            const touch = event.touches[0];
            if (touch) swipe.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(event) => {
            const touch = event.changedTouches[0];
            const start = swipe.current;
            swipe.current = null;
            if (!touch || !start || isWide) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (dx < -70 && Math.abs(dy) < 50) setDrawerOpen(false);
          }}
        >
          <div className="drawer-header">
            <span className="drawer-repo">{meta?.repoName ?? 'Loading…'}</span>
            {!isWide ? (
              <button
                type="button"
                className="icon-button"
                aria-label="Close"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={20} />
              </button>
            ) : null}
          </div>
          <div className="drawer-scroll">
            {meta ? (
              <WorktreePicker
                worktrees={meta.worktrees}
                current={view.worktree}
                onSelect={selectWorktree}
              />
            ) : null}
            <div className="drawer-section">
              <div className="section-header">
                <h3>Compare</h3>
              </div>
              <CompareControls
                layers={view.layers}
                onLayers={setLayers}
                baseName={baseName}
                baseInfo={diff?.base ?? null}
                range={view.range}
                onRange={setRange}
                onPickBase={() => setSheet('base')}
                ignoreWhitespace={view.ignoreWhitespace}
                onWhitespace={(value) =>
                  setView((current) => ({
                    ...current,
                    ignoreWhitespace: value,
                  }))
                }
              />
            </div>
            <div className="drawer-section">
              <FileList
                files={files}
                viewed={viewedStates}
                commentCounts={commentCounts}
                currentPath={currentPath}
                onSelect={selectFile}
              />
            </div>
          </div>
        </aside>
        <main className="content">
          {stale ? (
            <button type="button" className="stale-pill" onClick={refresh}>
              <RefreshCw size={14} /> New changes. Tap to refresh.
            </button>
          ) : null}
          {content}
        </main>
        {files.length > 1 && !composer ? (
          <div className="float-nav" role="group" aria-label="File navigation">
            <button
              type="button"
              aria-label="Previous file"
              onClick={() => stepFile(-1)}
            >
              <ArrowUp size={18} />
            </button>
            <button
              type="button"
              aria-label="Next file"
              onClick={() => stepFile(1)}
            >
              <ArrowDown size={18} />
            </button>
          </div>
        ) : null}
        <Toasts />
        <SettingsSheet open={sheet === 'settings'} onClose={closeSheet} />
        <ReviewSheet
          open={sheet === 'review'}
          onClose={closeSheet}
          review={review}
          scope={reviewScope}
          markdown={markdown}
          presentPaths={presentPaths}
          onJump={jumpToComment}
        />
        <BaseSheet
          open={sheet === 'base'}
          onClose={closeSheet}
          branches={branches?.branches ?? null}
          current={baseName}
          defaultBase={branches?.defaultBase ?? null}
          onSelect={selectBase}
        />
      </div>
    </DiffActionsContext.Provider>
  );
}

const emptyComments: ReviewComment[] = [];
const emptyCommits: Commit[] = [];
