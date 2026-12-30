import {
  ArrowDown,
  ArrowUp,
  CheckCheck,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  Eye,
  EyeOff,
  FileSearch,
  ListChevronsDownUp,
  ListChevronsUpDown,
  Minus,
  Plus,
  RefreshCw,
  Settings as SettingsIcon,
  TextSearch,
  X,
} from 'lucide-react';
import {
  useCallback,
  useDeferredValue,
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
  Anchors,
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
import { matcher } from '../shared/search.ts';
import { api, ApiError, type ViewParams } from './api.ts';
import { CompareControls } from './components/CompareControls.tsx';
import { FileDiff, type ViewedState } from './components/FileDiff.tsx';
import { FileFinder } from './components/FileFinder.tsx';
import { FileList, type RevealRequest } from './components/FileList.tsx';
import {
  FileViewer,
  type ViewerFindRequest,
  type ViewerRev,
} from './components/FileViewer.tsx';
import { FindBar } from './components/FindBar.tsx';
import type { PathInfo } from './components/FileBadges.tsx';
import { RepoSearch } from './components/RepoSearch.tsx';
import { RepoTree } from './components/RepoTree.tsx';
import { SelectionBar, selectedText } from './components/SelectionBar.tsx';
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
import {
  diffMatches,
  FindContext,
  sameMatch,
  type FindMatch,
  type FindState,
  type RemoteHits,
} from './find.ts';
import { resolveInstructions } from './reviewInstructions.ts';
import { reviewToMarkdown } from './reviewMarkdown.ts';
import {
  nextSelection,
  selectionCovers,
  type LineSelection,
  type LineTarget,
  type PickMode,
} from './lineSelection.ts';
import {
  enterEntry,
  historyLayer,
  pushEntry,
  replaceEntry,
} from './navigation.ts';
import { lockScroll } from './scrollLock.ts';
import {
  anchorTop,
  captureAnchor,
  restoreAnchor,
  topOffset,
  type LinePosition,
  type ScrollAnchor,
} from './scrollAnchor.ts';
import {
  addComment,
  noticeStateVersion,
  saveViewedBlobs,
  setViewed,
  startSync,
  useInstructions,
  updateComment,
  useReview,
  useViewed,
  type ReviewComment,
  type SnippetLine,
} from './state/review.ts';
import { useIsWide, useResolvedTheme, useSettings } from './state/settings.ts';
import { persistentStore, readStorage, writeStorage } from './state/store.ts';
import { isTyping } from './typing.ts';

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

interface SinceView {
  forHash: string;
  blob: string;
  file: DiffFile | null;
}

interface SinceChoice {
  forHash: string;
  show: boolean;
}

interface SinceTarget {
  path: string;
  hash: string;
  blob: string;
}

interface ViewerState {
  path: string;
  line: number | null;
  rev: ViewerRev | null;
  plain: boolean;
}

function viewerFromUrl(): ViewerState | null {
  const params = new URLSearchParams(window.location.search);
  const path = params.get('file');
  if (!path) return null;
  const line = Number(params.get('line'));
  const sha = params.get('rev');
  return {
    path,
    line: Number.isInteger(line) && line > 0 ? line : null,
    rev: sha ? { sha, from: params.get('revfrom') ?? path } : null,
    plain: params.get('plain') === '1',
  };
}

function buildUrl(view: ViewParams, viewer: ViewerState | null): string {
  const params = new URLSearchParams();
  params.set('wt', view.worktree);
  params.set('layers', serializeLayers(view.layers));
  if (view.base) params.set('base', view.base);
  if (view.range) {
    params.set('from', view.range.from);
    if (view.range.to) params.set('to', view.range.to);
  }
  if (view.ignoreWhitespace) params.set('ws', '1');
  if (viewer) {
    params.set('file', viewer.path);
    if (viewer.line) params.set('line', String(viewer.line));
    if (viewer.plain) params.set('plain', '1');
    if (viewer.rev) {
      params.set('rev', viewer.rev.sha);
      if (viewer.rev.from !== viewer.path)
        params.set('revfrom', viewer.rev.from);
    }
  }
  return `${window.location.pathname}?${params.toString()}`;
}

let tabbed = false;
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Tab') tabbed = true;
  },
  true,
);
window.addEventListener(
  'pointerdown',
  () => {
    tabbed = false;
  },
  true,
);

function pressesButton(target: EventTarget | null): boolean {
  if (!tabbed || !(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'button, a, label, summary, [role="button"], input[type="checkbox"]',
    ),
  );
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

function hasTextDiff(file: DiffFile): boolean {
  return !file.binary && !file.image && !file.submodule;
}

function absoluteTop(element: Element): number {
  return element.getBoundingClientRect().top + window.scrollY;
}

function isAtFile(section: HTMLElement | undefined): boolean {
  if (!section) return false;
  const end = document.documentElement.scrollHeight - window.innerHeight;
  const top = Math.min(end, absoluteTop(section) - topOffset());
  return Math.abs(window.scrollY - top) < 4;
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
  const [sinceViews, setSinceViews] = useState<Map<string, SinceView>>(
    () => new Map(),
  );
  const [sinceChoices, setSinceChoices] = useState<Map<string, SinceChoice>>(
    () => new Map(),
  );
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
  const [selection, setSelection] = useState<LineSelection | null>(null);
  const composerRef = useRef(composer);
  composerRef.current = composer;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [currentPath, setCurrentPath] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  const [findCurrent, setFindCurrent] = useState<FindMatch | null>(null);
  const [findOpened, setFindOpened] = useState<string | null>(null);
  const [remote, setRemote] = useState<{
    key: string;
    hits: Map<string, RemoteHits>;
  } | null>(null);
  const [viewer, setViewer] = useState<ViewerState | null>(viewerFromUrl);
  const [viewerFind, setViewerFind] = useState<ViewerFindRequest | null>(null);
  const [viewerPosition, setViewerPosition] = useState<LinePosition | null>(
    null,
  );
  const viewerRef = useRef(viewer);
  viewerRef.current = viewer;
  const [searchOpen, setSearchOpen] = useState<{ query: string } | null>(null);
  const [treeOpen, setTreeOpen] = useState(false);
  const [finderOpen, setFinderOpen] = useState(false);
  const panelOpen = Boolean(searchOpen) || treeOpen || finderOpen;
  const [repoPaths, setRepoPaths] = useState<{
    key: string;
    paths: string[];
  } | null>(null);
  const [extraLangs, setExtraLangs] = useState<Map<string, string | null>>(
    () => new Map(),
  );
  const findInput = useRef<HTMLInputElement>(null);
  const findOpenedSeen = useRef(false);
  const findOpenedRef = useRef<string | null>(null);
  findOpenedRef.current = findOpened;
  const chain = useRef<{ keys: string; timer: number } | null>(null);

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

  const persist = meta?.persist ?? null;
  useEffect(() => {
    if (persist === null) return;
    void startSync(persist, (message) => toast(message, 'error'));
  }, [persist]);

  useEffect(() => {
    if ('scrollRestoration' in window.history)
      window.history.scrollRestoration = 'manual';
  }, []);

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
    const url = buildUrl(view, viewer);
    if (url !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, '', url);
  }, [view, viewer]);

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
          current &&
          (current.origin === 'viewer' ||
            next.files.some((file) => file.path === current.path))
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
    setSelection(null);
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
        if (cancelled) return;
        void noticeStateVersion(result.stateVersion);
        if (result.fingerprint === fingerprint) return;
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
  }, [
    settings.fontSize,
    settings.wrap,
    settings.lineNumbers,
    settings.layout,
    settings.showOnlyNew,
  ]);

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

  const sinceTargets = useMemo(() => {
    const map = new Map<string, SinceTarget>();
    for (const file of diff?.files ?? []) {
      const { path, hash } = file;
      const mark = viewedHashes[path];
      if (!mark?.blob || mark.hash === hash || !hasTextDiff(file)) continue;
      const choice = sinceChoices.get(path);
      const hidden =
        file.deferred === 'generated' && overrides.get(path)?.hash !== hash;
      const show =
        choice?.forHash === hash
          ? choice.show
          : settings.showOnlyNew && !hidden;
      if (show) map.set(path, { path, hash, blob: mark.blob });
    }
    return map;
  }, [diff, overrides, sinceChoices, viewedHashes, settings.showOnlyNew]);

  const sincePending = useMemo(() => {
    const map = new Map<string, SinceTarget>();
    for (const target of sinceTargets.values()) {
      const since = sinceViews.get(target.path);
      if (since?.blob !== target.blob || since.forHash !== target.hash)
        map.set(target.path, target);
    }
    return map;
  }, [sinceTargets, sinceViews]);

  const files = useMemo(() => {
    if (!diff) return [];
    return diff.files.map((file) => {
      const target = sinceTargets.get(file.path);
      const saved = sinceViews.get(file.path);
      const since = target && saved?.blob === target.blob ? saved.file : null;
      if (target && (since || sincePending.has(file.path)))
        return {
          ...file,
          hunks: since?.hunks ?? [],
          tooLarge: since?.tooLarge ?? false,
          deferred: null,
          newTotalLines: since?.newTotalLines ?? null,
          viewedBlob: target.blob,
        };
      const override = overrides.get(file.path);
      return override && override.hash === file.hash ? override : file;
    });
  }, [diff, overrides, sinceViews, sinceTargets, sincePending]);

  const sinceBatch = [...sincePending.values()].slice(0, maxSinceLoads);
  const sinceBatchRef = useRef(sinceBatch);
  sinceBatchRef.current = sinceBatch;
  const sinceBatchKey = sinceBatch
    .map(({ path, hash, blob }) => `${path}|${hash}|${blob}`)
    .join('\n');

  useEffect(() => {
    if (!sinceBatchKey) return;
    const controller = new AbortController();
    const load = async ({
      path,
      hash,
      blob,
    }: SinceTarget): Promise<[string, SinceView]> => {
      try {
        const response = await api.sinceViewed(
          shownView,
          path,
          blob,
          controller.signal,
        );
        mergePalette(response.palette);
        return [path, { forHash: hash, blob, file: response.file }];
      } catch {
        return [path, { forHash: hash, blob, file: null }];
      }
    };
    void Promise.all(sinceBatchRef.current.map(load)).then((loaded) => {
      if (controller.signal.aborted) return;
      const anchor = captureAnchor();
      flushSync(() =>
        setSinceViews((current) => new Map([...current, ...loaded])),
      );
      restoreAnchor(anchor);
    });
    return () => controller.abort();
  }, [sinceBatchKey, shownView, mergePalette]);

  const viewedStates = useMemo(() => {
    const map = new Map<string, ViewedState>();
    for (const file of files) {
      const stored = viewedHashes[file.path];
      map.set(
        file.path,
        stored?.hash === file.hash ? 'viewed' : stored ? 'changed' : 'none',
      );
    }
    return map;
  }, [files, viewedHashes]);

  const anchorRequest = useMemo(
    () =>
      review.comments.flatMap((comment) => {
        if (comment.side === 'file' || comment.rev !== null) return [];
        const skip = comment.side === 'new' ? '-' : '+';
        const lines = comment.snippet
          .filter((line) => line.marker !== skip)
          .map((line) => line.text);
        if (lines.length !== comment.end - comment.start + 1) return [];
        return [
          {
            id: comment.id,
            path: comment.path,
            side: comment.side,
            start: comment.start,
            lines,
          },
        ];
      }),
    [review.comments],
  );

  const [placement, setPlacement] = useState<{
    key: string;
    anchors: Anchors;
  }>({ key: '', anchors: {} });

  useEffect(() => {
    if (!fingerprint || !diffIsCurrent || !diffView) return;
    if (anchorRequest.length === 0) return;
    const controller = new AbortController();
    const key = viewKey(diffView);
    api
      .anchors(diffView, anchorRequest, controller.signal)
      .then(({ anchors }) => setPlacement({ key, anchors }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [fingerprint, diffIsCurrent, diffView, anchorRequest]);

  const anchors =
    diffView && placement.key === viewKey(diffView)
      ? placement.anchors
      : emptyAnchors;

  const outdated = useMemo(
    () =>
      new Set(
        review.comments
          .filter((comment) => anchors[comment.id] === null)
          .map((comment) => comment.id),
      ),
    [review.comments, anchors],
  );

  const placedReview = useMemo(
    () => ({
      ...review,
      comments: review.comments.map((comment) => {
        const anchor = anchors[comment.id];
        return anchor &&
          (anchor.start !== comment.start || anchor.end !== comment.end)
          ? { ...comment, start: anchor.start, end: anchor.end }
          : comment;
      }),
    }),
    [review, anchors],
  );

  const commentsByPath = useMemo(() => {
    const map = new Map<string, ReviewComment[]>();
    for (const comment of placedReview.comments) {
      if (comment.rev !== null) continue;
      const list = map.get(comment.path) ?? [];
      list.push(comment);
      map.set(comment.path, list);
    }
    return map;
  }, [placedReview.comments]);

  const commentCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const comment of review.comments)
      map.set(comment.path, (map.get(comment.path) ?? 0) + 1);
    return map;
  }, [review.comments]);

  const naturallyCollapsed = useCallback(
    (file: DiffFile) =>
      collapsedOverrides.get(file.path) ??
      viewedStates.get(file.path) === 'viewed',
    [collapsedOverrides, viewedStates],
  );

  const isCollapsed = useCallback(
    (file: DiffFile) => file.path !== findOpened && naturallyCollapsed(file),
    [findOpened, naturallyCollapsed],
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

  const scrollJob = useRef(0);

  const jumpingTo = useRef<string | null>(null);

  const scrollToTarget = useCallback(
    (find: () => number | null, path: string | null = null) => {
      const job = ++scrollJob.current;
      jumpingTo.current = path;
      let landed: number | null = null;
      const go = (attempt: number) => {
        if (job !== scrollJob.current) return;
        const moved = landed !== null && Math.abs(window.scrollY - landed) > 1;
        const target = moved ? null : find();
        if (target !== null) {
          window.scrollTo({ top: Math.max(0, target), behavior: 'auto' });
          landed = window.scrollY;
        }
        if (target !== null && attempt < 3)
          window.setTimeout(() => go(attempt + 1), 80);
        else jumpingTo.current = null;
      };
      go(0);
    },
    [],
  );

  const scrollToPath = useCallback(
    (path: string, line?: { side: string; line: number }) => {
      ensureRendered(path);
      scrollToTarget(() => {
        const section = sections.current.get(path);
        if (!section) return null;
        const offset = topOffset();
        const row = line
          ? section.querySelector(
              `.ln[data-side="${line.side}"][data-line="${line.line}"]`,
            )
          : null;
        return row
          ? absoluteTop(row) - offset - 96
          : absoluteTop(section) - offset;
      }, path);
    },
    [ensureRendered, scrollToTarget],
  );

  const scrollToPathSoon = useCallback(
    (path: string, line?: { side: string; line: number }) => {
      const job = ++scrollJob.current;
      jumpingTo.current = path;
      window.requestAnimationFrame(() => {
        if (job === scrollJob.current) scrollToPath(path, line);
      });
    },
    [scrollToPath],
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
      const opened = findOpenedRef.current;
      const openedSection = opened ? sections.current.get(opened) : null;
      if (opened) {
        const box = openedSection?.getBoundingClientRect();
        const visible = Boolean(
          box && box.bottom > topOffset() && box.top < window.innerHeight,
        );
        if (visible) findOpenedSeen.current = true;
        else if (findOpenedSeen.current || !openedSection) {
          const anchor = captureAnchor();
          findOpenedSeen.current = false;
          flushSync(() => setFindOpened(null));
          restoreAnchor(anchor);
        }
      }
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

  const saveViewedVersions = useCallback(
    (targets: DiffFile[]) => {
      if (targets.length === 0) return;
      const scope = viewedScope;
      api
        .snapshot(
          shownView,
          targets.map((file) => ({
            path: file.path,
            oldPath: file.oldPath,
            hash: file.hash,
          })),
        )
        .then(({ blobs }) => {
          const entries: Array<[string, string, string]> = [];
          for (const file of targets) {
            const blob = blobs[file.path];
            if (blob) entries.push([file.path, file.hash, blob]);
          }
          saveViewedBlobs(scope, entries);
        })
        .catch(() => undefined);
    },
    [viewedScope, shownView],
  );

  const toggleViewed = useCallback(
    (file: DiffFile) => {
      const viewed = viewedStates.get(file.path) === 'viewed';
      keepHeaderInPlace(file.path, () => {
        setViewed(viewedScope, [
          [file.path, viewed ? null : { hash: file.hash, blob: null }],
        ]);
        if (!viewed) saveViewedVersions([file]);
        setFindOpened((current) => (current === file.path ? null : current));
        if (!viewed) {
          setComposer((current) =>
            current?.path === file.path && current.origin === 'diff'
              ? null
              : current,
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
    [viewedStates, viewedScope, keepHeaderInPlace, saveViewedVersions],
  );

  const markFiles = (targets: DiffFile[], viewed: boolean) => {
    const paths = new Set(targets.map((file) => file.path));
    const unviewed = targets.filter(
      (file) => viewedStates.get(file.path) !== 'viewed',
    );
    const anchor = captureAnchor();
    flushSync(() => {
      setViewed(
        viewedScope,
        viewed
          ? unviewed.map((file) => [file.path, { hash: file.hash, blob: null }])
          : targets.map((file) => [file.path, null]),
      );
      if (viewed) {
        setComposer((current) =>
          current?.origin === 'diff' && paths.has(current.path)
            ? null
            : current,
        );
        setFindOpened((current) =>
          current && paths.has(current) ? null : current,
        );
      }
      setCollapsedOverrides(
        (current) => new Map([...current].filter(([path]) => !paths.has(path))),
      );
    });
    restoreAnchor(anchor);
    if (viewed) saveViewedVersions(unviewed);
  };

  const viewedRef = useRef(viewedHashes);
  viewedRef.current = viewedHashes;

  const chooseSince = useCallback(
    (file: DiffFile, show: boolean) =>
      setSinceChoices((current) =>
        new Map(current).set(file.path, { forHash: file.hash, show }),
      ),
    [],
  );

  const showSinceViewed = useCallback(
    async (file: DiffFile, show: boolean) => {
      if (!show) {
        keepHeaderInPlace(file.path, () => chooseSince(file, false));
        return;
      }
      const blob = viewedRef.current[file.path]?.blob;
      if (!blob) return;
      try {
        const response = await api.sinceViewed(shownView, file.path, blob);
        mergePalette(response.palette);
        const loaded = response.file;
        if (!loaded) return;
        keepHeaderInPlace(file.path, () => {
          setSinceViews((current) =>
            new Map(current).set(file.path, {
              forHash: file.hash,
              blob,
              file: loaded,
            }),
          );
          chooseSince(file, true);
        });
      } catch (error) {
        toast(errorMessage(error), 'error');
      }
    },
    [shownView, mergePalette, keepHeaderInPlace, chooseSince],
  );

  const toggleCollapsed = useCallback(
    (file: DiffFile) => {
      const collapsed = isCollapsed(file);
      keepHeaderInPlace(file.path, () => {
        setCollapsedOverrides((current) =>
          new Map(current).set(file.path, !collapsed),
        );
        setFindOpened((current) => (current === file.path ? null : current));
        if (!collapsed) {
          setComposer((current) =>
            current?.path === file.path && current.origin === 'diff'
              ? null
              : current,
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
          rev: composer.rev,
        });
      }
      setComposer(null);
      setSelection(null);
    },
    [composer, reviewScope],
  );

  const applySelection = useCallback((next: LineSelection | null) => {
    setSelection(next);
    const open = composerRef.current;
    if (
      next &&
      open &&
      !open.editingId &&
      open.origin === next.origin &&
      open.path === next.path &&
      open.side === next.side
    )
      setComposer({ ...open, start: next.start, end: next.end });
  }, []);

  const pickLine = useCallback(
    (target: LineTarget, mode: PickMode) =>
      applySelection(nextSelection(selectionRef.current, target, mode)),
    [applySelection],
  );

  const openComment = useCallback((target: LineTarget) => {
    const current = selectionRef.current;
    const range = selectionCovers(current, target)
      ? current
      : {
          path: target.path,
          side: target.side,
          start: target.line,
          end: target.line,
          anchor: target.line,
          origin: target.origin,
        };
    setSelection(range);
    setComposer({
      path: range.path,
      side: range.side,
      start: range.start,
      end: range.end,
      editingId: null,
      initialBody: '',
      origin: range.origin,
      rev:
        range.origin === 'viewer'
          ? (viewerRef.current?.rev?.sha ?? null)
          : null,
    });
  }, []);

  const clearSelection = useCallback(() => setSelection(null), []);

  const updateComposer = useCallback((next: ComposerState | null) => {
    setComposer(next);
    if (!next) setSelection(null);
  }, []);

  const registerSection = useCallback(
    (path: string, element: HTMLElement | null) => {
      if (element) sections.current.set(path, element);
      else sections.current.delete(path);
    },
    [],
  );

  const openViewer = useCallback(
    (
      path: string,
      line: number | null,
      mode: 'push' | 'replace',
      rev: ViewerRev | null = null,
      plain = false,
    ) => {
      const next = { path, line, rev, plain };
      const url = buildUrl(viewRef.current, next);
      if (mode === 'push') pushEntry('viewer', url);
      else replaceEntry('viewer', url);
      setViewer(next);
      setViewerPosition(null);
      setViewerFind(null);
      setSearchOpen(null);
      setTreeOpen(false);
      setFinderOpen(false);
      if (!isWide) setDrawerOpen(false);
    },
    [isWide],
  );

  const viewFile = useCallback(
    (path: string) => openViewer(path, null, 'push', null, true),
    [openViewer],
  );

  const [reveal, setReveal] = useState<RevealRequest | null>(null);
  const showInList = useCallback((path: string) => {
    setDrawerOpen(true);
    setReveal({ path, nonce: Date.now() });
  }, []);

  const oldRev = diff?.oldRev ?? null;
  const viewPrevious = useCallback(
    (file: DiffFile) => {
      if (oldRev)
        openViewer(file.oldPath ?? file.path, null, 'push', {
          sha: oldRev,
          from: file.path,
        });
    },
    [openViewer, oldRev],
  );

  const actions: DiffActions = useMemo(
    () => ({
      view: diffView ?? view,
      reviewScope,
      outdated,
      allowStaging: meta?.allowStaging ?? false,
      hunkStaging,
      composer,
      setComposer: updateComposer,
      saveComposer,
      selection,
      pickLine,
      selectRange: applySelection,
      openComment,
      clearSelection,
      mergePalette,
      loadFile,
      toggleViewed,
      oldRev,
      viewFile,
      viewPrevious,
      showInList,
      showSinceViewed,
      toggleCollapsed,
      stageFile,
      stageHunk,
      registerSection,
    }),
    [
      diffView,
      view,
      reviewScope,
      outdated,
      meta?.allowStaging,
      hunkStaging,
      composer,
      updateComposer,
      saveComposer,
      selection,
      pickLine,
      applySelection,
      openComment,
      clearSelection,
      mergePalette,
      loadFile,
      toggleViewed,
      oldRev,
      viewFile,
      viewPrevious,
      showInList,
      showSinceViewed,
      toggleCollapsed,
      stageFile,
      stageHunk,
      registerSection,
    ],
  );

  const selectFile = useCallback(
    (path: string) => {
      if (jumpingTo.current !== path && !isAtFile(sections.current.get(path)))
        pushEntry('diff', buildUrl(viewRef.current, null));
      if (!isWide) setDrawerOpen(false);
      const file = files.find((entry) => entry.path === path);
      if (file && isCollapsed(file) && viewedStates.get(path) !== 'viewed') {
        flushSync(() =>
          setCollapsedOverrides((current) => new Map(current).set(path, false)),
        );
      }
      scrollToPathSoon(path);
    },
    [files, isWide, isCollapsed, viewedStates, scrollToPathSoon],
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

  const deferredFind = useDeferredValue(findQuery);
  const activeQuery = findOpen ? deferredFind : '';
  const deferredFiles = useMemo(
    () => files.filter((file) => file.deferred),
    [files],
  );
  const remoteKey =
    activeQuery && deferredFiles.length > 0
      ? `${diffKey}|${activeQuery}|${deferredFiles.map((file) => file.hash).join(',')}`
      : '';

  useEffect(() => {
    if (!remoteKey) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const paths = deferredFiles.flatMap((file) =>
        file.oldPath ? [file.path, file.oldPath] : [file.path],
      );
      api
        .diffSearch(
          diffView ?? viewRef.current,
          activeQuery,
          paths,
          controller.signal,
        )
        .then((response) =>
          setRemote({
            key: remoteKey,
            hits: new Map(
              response.files.map((file) => [
                file.path,
                { hash: file.hash, hits: file.hits },
              ]),
            ),
          }),
        )
        .catch((error) => {
          if (!isAbort(error)) toast(errorMessage(error), 'error');
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [remoteKey, deferredFiles, activeQuery, diffView]);

  const remoteHits =
    remote && remote.key === remoteKey ? remote.hits : emptyRemote;
  const remotePending = Boolean(remoteKey) && remote?.key !== remoteKey;
  const matches = useMemo(
    () =>
      activeQuery
        ? diffMatches(files, activeQuery, changedOnly, remoteHits)
        : emptyMatches,
    [files, activeQuery, changedOnly, remoteHits],
  );
  const currentMatchIndex = findCurrent
    ? matches.findIndex((match) => sameMatch(match, findCurrent))
    : -1;
  const findMatcher = useMemo(
    () => (activeQuery ? matcher(activeQuery) : null),
    [activeQuery],
  );
  const findState = useMemo<FindState>(
    () => ({
      matcher: findMatcher,
      changedOnly,
      current: findMatcher ? findCurrent : null,
    }),
    [findMatcher, changedOnly, findCurrent],
  );

  const findBarShown = findOpen && !viewer;
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains('finding') === findBarShown) return;
    const content = document.querySelector('.content');
    const scrolled = window.scrollY > 0;
    const before = content?.getBoundingClientRect().top ?? 0;
    root.classList.toggle('finding', findBarShown);
    const after = content?.getBoundingClientRect().top ?? 0;
    if (scrolled && after !== before)
      window.scrollBy({ top: after - before, behavior: 'instant' });
  }, [findBarShown]);

  const findJob = useRef(0);
  const findAnchor = useRef<FindMatch | null>(null);

  const revealMatch = useCallback(
    (path: string, job: number, attempt: number) => {
      if (job !== findJob.current) return;
      const mark = sections.current
        .get(path)
        ?.querySelector('mark.find-current');
      if (!mark) {
        if (attempt < 12)
          window.setTimeout(() => revealMatch(path, job, attempt + 1), 50);
        return;
      }
      const box = mark.getBoundingClientRect();
      const top = topOffset() + 12;
      const bottom = window.innerHeight - 72;
      if (box.top < top || box.bottom > bottom)
        window.scrollTo({
          top: Math.max(0, window.scrollY + box.top - top - (bottom - top) / 3),
          behavior: 'auto',
        });
      const lines = mark.closest('.hunks');
      const gutter = mark.closest('.ln')?.querySelector('.gutter');
      if (lines instanceof HTMLElement) {
        const frame = lines.getBoundingClientRect();
        const left =
          Math.max(frame.left, gutter?.getBoundingClientRect().right ?? 0) + 24;
        const right = frame.right - 24;
        if (box.left < left || box.right > right)
          lines.scrollLeft += box.left - (left + (right - left) / 3);
      }
    },
    [],
  );

  const goToMatch = useCallback(
    async (match: FindMatch) => {
      const job = ++findJob.current;
      scrollJob.current++;
      findAnchor.current = match;
      setFindCurrent(match);
      const file = filesRef.current.find((entry) => entry.path === match.path);
      if (!file) return;
      if (file.deferred) await loadFile(file);
      if (job !== findJob.current) return;
      const open = naturallyCollapsed(file) ? file.path : null;
      if (open !== findOpenedRef.current) {
        findOpenedSeen.current = false;
        flushSync(() => setFindOpened(open));
      }
      ensureRendered(match.path);
      window.requestAnimationFrame(() => revealMatch(match.path, job, 0));
    },
    [loadFile, naturallyCollapsed, ensureRendered, revealMatch],
  );

  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;

  useEffect(() => {
    if (!activeQuery) {
      setFindCurrent(null);
      findAnchor.current = null;
      return;
    }
    if (findCurrent && matches.some((match) => sameMatch(match, findCurrent)))
      return;
    if (matches.length === 0) {
      setFindCurrent(null);
      return;
    }
    const order = new Map(
      filesRef.current.map((file, index) => [file.path, index]),
    );
    const anchor = findAnchor.current;
    const anchorFile = anchor
      ? (order.get(anchor.path) ?? 0)
      : currentPathRef.current
        ? (order.get(currentPathRef.current) ?? 0)
        : 0;
    const after = (match: FindMatch) => {
      const file = order.get(match.path) ?? 0;
      if (file !== anchorFile) return file > anchorFile;
      if (!anchor) return true;
      if (match.line !== anchor.line) return match.line > anchor.line;
      return match.side !== anchor.side || match.start >= anchor.start;
    };
    const pick = matches.find(after) ?? matches[0];
    if (pick) void goToMatch(pick);
  }, [matches, activeQuery, findCurrent, goToMatch]);

  const stepMatch = useCallback(
    (direction: 1 | -1) => {
      if (matches.length === 0) return;
      const index =
        currentMatchIndex === -1
          ? direction === 1
            ? 0
            : matches.length - 1
          : (currentMatchIndex + direction + matches.length) % matches.length;
      const match = matches[index];
      if (match) void goToMatch(match);
    },
    [matches, currentMatchIndex, goToMatch],
  );

  const openFind = useCallback(
    (text: string | null) => {
      flushSync(() => {
        if (!isWide) setDrawerOpen(false);
        setFindOpen(true);
        if (text !== null) setFindQuery(text);
      });
      findInput.current?.focus();
      findInput.current?.select();
    },
    [isWide],
  );

  const closeFind = useCallback(() => {
    setFindOpen(false);
    setFindCurrent(null);
    findAnchor.current = null;
  }, []);

  const closeViewer = useCallback(() => {
    if (historyLayer() === 'viewer') {
      window.history.back();
      return;
    }
    setViewer(null);
    replaceEntry('diff', buildUrl(viewRef.current, null));
  }, []);

  const showInDiff = useCallback(
    async (path: string, line: number | null) => {
      const file = filesRef.current.find((entry) => entry.path === path);
      const layer = historyLayer();
      const url = buildUrl(viewRef.current, null);
      if (layer === 'diff' || layer === 'viewer') pushEntry('diff', url);
      else replaceEntry('diff', url);
      flushSync(() => {
        setViewer(null);
        setViewerFind(null);
        setSearchOpen(null);
        setFinderOpen(false);
        if (!isWide) setDrawerOpen(false);
      });
      if (!file) return;
      if (file.deferred) await loadFile(file);
      const open = naturallyCollapsed(file) ? path : null;
      if (open !== findOpenedRef.current) {
        findOpenedSeen.current = false;
        flushSync(() => setFindOpened(open));
      }
      scrollToPathSoon(path, line ? { side: 'new', line } : undefined);
    },
    [isWide, loadFile, naturallyCollapsed, scrollToPathSoon],
  );

  const closeRepoSearch = useCallback(() => {
    if (historyLayer() === 'search') window.history.back();
    else setSearchOpen(null);
  }, []);

  const closeTree = useCallback(() => {
    if (historyLayer() === 'tree') window.history.back();
    else setTreeOpen(false);
  }, []);

  useEffect(() => {
    const onPop = () => {
      const position = enterEntry();
      const layer = historyLayer();
      flushSync(() => {
        setViewer(viewerFromUrl());
        setViewerPosition(position?.viewer ?? null);
        setViewerFind(null);
        setSearchOpen((current) =>
          layer === 'search' ? (current ?? { query: '' }) : null,
        );
        setTreeOpen(layer === 'tree');
        setFinderOpen(layer === 'finder');
      });
      if (!position) return;
      const { anchor, top } = position;
      scrollToTarget(() => (anchor ? anchorTop(anchor) : top));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [scrollToTarget]);

  const overlayOpen = Boolean(viewer) || panelOpen;
  useEffect(() => {
    if (!overlayOpen) return;
    return lockScroll();
  }, [overlayOpen]);

  const viewerPath = viewer?.path ?? null;
  const viewerSha = viewer?.rev?.sha ?? null;
  useEffect(() => {
    setComposer((current) =>
      current?.origin === 'viewer' &&
      (current.path !== viewerPath || current.rev !== viewerSha)
        ? null
        : current,
    );
    setSelection((current) => (current?.origin === 'viewer' ? null : current));
  }, [viewerPath, viewerSha]);

  const rememberLang = useCallback((path: string, lang: string | null) => {
    setExtraLangs((current) =>
      current.get(path) === lang ? current : new Map(current).set(path, lang),
    );
  }, []);

  const pathsKey = `${diffKey}|${fingerprint ?? ''}`;
  const loadPaths = useCallback(() => {
    const keyNow = pathsKey;
    api
      .paths(diffView ?? viewRef.current)
      .then((response) => setRepoPaths({ key: keyNow, paths: response.paths }))
      .catch((error) => toast(errorMessage(error), 'error'));
  }, [pathsKey, diffView]);

  const pathsLoaded = repoPaths?.key === pathsKey;
  const openTree = useCallback(() => {
    if (!pathsLoaded) loadPaths();
    if (historyLayer() !== 'tree') pushEntry('tree', window.location.href);
    flushSync(() => {
      if (!isWide) setDrawerOpen(false);
      setSearchOpen(null);
      setTreeOpen(true);
    });
  }, [loadPaths, pathsLoaded, isWide]);

  const openRepoSearch = useCallback(
    (query: string) => {
      if (!pathsLoaded) loadPaths();
      if (historyLayer() !== 'search')
        pushEntry('search', window.location.href);
      flushSync(() => {
        if (!isWide) setDrawerOpen(false);
        setSearchOpen({ query });
      });
    },
    [isWide, loadPaths, pathsLoaded],
  );

  const openFinder = useCallback(() => {
    if (!pathsLoaded) loadPaths();
    if (historyLayer() !== 'finder') pushEntry('finder', window.location.href);
    flushSync(() => {
      if (!isWide) setDrawerOpen(false);
      setFinderOpen(true);
    });
  }, [loadPaths, pathsLoaded, isWide]);

  const closeFinder = useCallback(() => {
    if (historyLayer() === 'finder') window.history.back();
    else setFinderOpen(false);
  }, []);

  const selectFromList = (path: string) => {
    if (viewer) void showInDiff(path, null);
    else selectFile(path);
  };

  useEffect(() => {
    const clearChain = () => {
      if (!chain.current) return;
      window.clearTimeout(chain.current.timer);
      chain.current = null;
    };
    const pageScroll = () => {
      const body = viewer ? document.querySelector('.viewer-body') : null;
      if (body) body.scrollBy({ top: body.clientHeight * 0.85 });
      else window.scrollBy({ top: (window.innerHeight - topOffset()) * 0.85 });
    };
    const startChain = (keys: string) => {
      clearChain();
      const timer = window.setTimeout(() => {
        const pending = chain.current;
        chain.current = null;
        if (pending?.keys.startsWith(' ')) pageScroll();
      }, 1000);
      chain.current = { keys, timer };
    };
    const onKey = (event: KeyboardEvent) => {
      const command = (event.metaKey || event.ctrlKey) && !event.altKey;
      const letter = event.key.toLowerCase();
      if (command && !panelOpen && !sheet) {
        if (!event.shiftKey && letter === 'f') {
          if (viewer) return;
          event.preventDefault();
          openFind(selectedText());
          return;
        }
        if (!event.shiftKey && letter === 'g') {
          if (viewer) return;
          event.preventDefault();
          if (findOpen && findQuery) stepMatch(1);
          else openFind(selectedText());
          return;
        }
        if (event.shiftKey && letter === 'g') {
          if (viewer) return;
          event.preventDefault();
          if (findOpen && findQuery) stepMatch(-1);
          return;
        }
        if (event.shiftKey && letter === 'f') {
          event.preventDefault();
          openRepoSearch(selectedText() ?? '');
          return;
        }
        if (event.shiftKey && letter === 'e') {
          event.preventDefault();
          openTree();
          return;
        }
        if (!event.shiftKey && letter === 'p') {
          event.preventDefault();
          openFinder();
          return;
        }
      }
      if (
        event.key === 'F3' &&
        !viewer &&
        !panelOpen &&
        findOpen &&
        findQuery
      ) {
        event.preventDefault();
        stepMatch(event.shiftKey ? -1 : 1);
        return;
      }
      if (
        event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
        !viewer &&
        !panelOpen &&
        !sheet &&
        !isTyping(event.target)
      ) {
        event.preventDefault();
        stepFile(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isTyping(event.target)
      ) {
        clearChain();
        return;
      }
      if (panelOpen || sheet) return;
      if (event.key === 'Escape' && drawerOpen && !isWide) {
        event.preventDefault();
        setDrawerOpen(false);
        return;
      }
      const pending = chain.current;
      if (pending) {
        if (
          pending.keys.endsWith('s') &&
          (event.key === 'g' || event.key === 'f')
        ) {
          clearChain();
          event.preventDefault();
          if (event.key === 'g') openRepoSearch(selectedText() ?? '');
          else openFinder();
          return;
        }
        if (pending.keys === ' ' && event.key === 's') {
          event.preventDefault();
          startChain(' s');
          return;
        }
        if (pending.keys === ' ' && event.key === 't') {
          clearChain();
          event.preventDefault();
          openTree();
          return;
        }
        clearChain();
        if (pending.keys.startsWith(' ')) pageScroll();
      }
      if (
        event.key === ' ' &&
        !event.shiftKey &&
        !pressesButton(event.target)
      ) {
        event.preventDefault();
        startChain(' ');
        return;
      }
      if (event.key === 's') {
        event.preventDefault();
        startChain('s');
        return;
      }
      if (viewer) return;
      if (event.key === '/') openFind(selectedText());
      else if (
        (event.key === 'n' || event.key === 'N') &&
        findOpen &&
        findQuery
      )
        stepMatch(event.key === 'n' ? 1 : -1);
      else if (event.key === 'Escape' && selection) setSelection(null);
      else if (event.key === 'Escape' && findOpen) closeFind();
      else if (event.key === 'j') stepFile(1);
      else if (event.key === 'k') stepFile(-1);
      else if (event.key === 'n') nextUnviewed();
      else if (event.key === 'r') refresh();
      else if (event.key === 'f') setDrawerOpen(true);
      else if (event.key === 'v') {
        const file = files.find((entry) => entry.path === currentPath);
        if (file) toggleViewed(file);
      } else return;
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
    viewer,
    panelOpen,
    findOpen,
    findQuery,
    openFind,
    closeFind,
    stepMatch,
    openRepoSearch,
    openFinder,
    selection,
    openTree,
  ]);

  useEffect(
    () => () => {
      if (chain.current) window.clearTimeout(chain.current.timer);
    },
    [],
  );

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

  const storedInstructions = useInstructions();
  const markdown = useMemo(
    () =>
      reviewToMarkdown(placedReview, {
        instructions: resolveInstructions(storedInstructions),
        outdated,
        branch: worktree?.branch ?? null,
        worktreeName: worktree?.name ?? '',
        comparison,
        languages: new Map([
          ...extraLangs,
          ...files.map((file): [string, string | null] => [
            file.path,
            file.lang,
          ]),
        ]),
      }),
    [
      placedReview,
      outdated,
      worktree,
      comparison,
      files,
      extraLangs,
      storedInstructions,
    ],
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
      key: 'find-file',
      label: 'Find file',
      icon: <FileSearch size={16} />,
      onSelect: openFinder,
    },
    {
      key: 'search-repo',
      label: 'Search repo',
      icon: <TextSearch size={16} />,
      onSelect: () => openRepoSearch(''),
    },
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
        setFindOpened(null);
        setCollapsedOverrides(new Map(files.map((file) => [file.path, true])));
      },
    },
    {
      key: 'collapse-viewed',
      label: 'Collapse all except unviewed',
      icon: <ListChevronsDownUp size={16} />,
      disabled: viewedCount === 0,
      onSelect: () => {
        setComposer((current) =>
          current?.origin === 'diff' &&
          viewedStates.get(current.path) === 'viewed'
            ? null
            : current,
        );
        setFindOpened((current) =>
          current && viewedStates.get(current) === 'viewed' ? null : current,
        );
        setCollapsedOverrides(
          (current) =>
            new Map(
              [...current].filter(
                ([path]) => viewedStates.get(path) !== 'viewed',
              ),
            ),
        );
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
      key: 'expand-unviewed',
      label: 'Expand all unviewed',
      icon: <ListChevronsUpDown size={16} />,
      disabled: viewedCount === files.length,
      onSelect: () =>
        setCollapsedOverrides(
          (current) =>
            new Map(
              [...current].filter(
                ([path]) => viewedStates.get(path) === 'viewed',
              ),
            ),
        ),
    },
    {
      key: 'mark-all',
      label: 'Mark all as viewed',
      icon: <Eye size={16} />,
      disabled: files.length === 0 || viewedCount === files.length,
      onSelect: () => markFiles(files, true),
    },
    {
      key: 'unmark-all',
      label: 'Mark all as unviewed',
      icon: <EyeOff size={16} />,
      disabled: viewedCount === 0,
      onSelect: () => markFiles(files, false),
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
    if (comment.rev !== null) {
      openViewer(
        comment.path,
        comment.side === 'file' ? null : comment.end,
        'push',
        { sha: comment.rev, from: comment.path },
      );
      return;
    }
    if (!file) {
      openViewer(
        comment.path,
        comment.side === 'file' ? null : comment.end,
        'push',
      );
      return;
    }
    const hidden =
      file.viewedBlob !== null &&
      comment.side !== 'file' &&
      !outdated.has(comment.id) &&
      (comment.side === 'old' ||
        !file.hunks.some((hunk) =>
          hunk.lines.some((line) => line.newNo === comment.end),
        ));
    pushEntry('diff', buildUrl(viewRef.current, null));
    flushSync(() => {
      if (hidden) chooseSince(file, false);
      setCollapsedOverrides((current) =>
        new Map(current).set(file.path, false),
      );
    });
    scrollToPathSoon(
      file.path,
      comment.side === 'file'
        ? undefined
        : { side: comment.side, line: comment.end },
    );
  };

  const viewerComments = useMemo(
    () =>
      viewer
        ? placedReview.comments.filter(
            (comment) =>
              comment.path === viewer.path &&
              comment.rev === (viewer.rev?.sha ?? null),
          )
        : emptyComments,
    [viewer, placedReview.comments],
  );

  const presentPaths = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const filesByPath = useMemo(
    () => new Map(files.map((file) => [file.path, file])),
    [files],
  );
  const viewerDiff = useMemo(
    () => diff?.files.find((file) => file.path === viewer?.path),
    [diff, viewer?.path],
  );
  const pathInfo = useCallback(
    (path: string): PathInfo => ({
      file: filesByPath.get(path) ?? null,
      viewed: viewedStates.get(path) ?? 'none',
      comments: commentCounts.get(path) ?? 0,
    }),
    [filesByPath, viewedStates, commentCounts],
  );
  const openFound = (path: string) => {
    if (presentPaths.has(path)) {
      setTreeOpen(false);
      setFinderOpen(false);
      void showInDiff(path, null);
    } else openViewer(path, null, 'replace');
  };
  const showDrawer = isWide || drawerOpen;
  const findNav = findOpen && matches.length > 0;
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
        </div>
        {review.comments.length === 0 ? (
          <p className="comment-tip">
            Tip: tap or click a line number to select it, then the + button to
            comment.
          </p>
        ) : null}
        <div className={`files${diffIsCurrent ? '' : ' dimmed'}`}>
          {files.map((file, index) => (
            <FileDiff
              key={file.path}
              file={file}
              deferBody={index >= renderCount}
              viewedState={viewedStates.get(file.path) ?? 'none'}
              canShowNew={
                Boolean(viewedHashes[file.path]?.blob) && hasTextDiff(file)
              }
              loadingNew={sincePending.has(file.path)}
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
      <FindContext.Provider value={findState}>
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
            viewed={viewedCount}
            total={files.length}
            onFind={() => openFind(selectedText())}
            onSearchRepo={() => openRepoSearch(selectedText() ?? '')}
            onOpenTree={openTree}
            findBar={
              findBarShown ? (
                <FindBar
                  query={findQuery}
                  onQuery={setFindQuery}
                  index={currentMatchIndex}
                  count={matches.length}
                  searching={remotePending}
                  changedOnly={changedOnly}
                  onChangedOnly={setChangedOnly}
                  onPrev={() => stepMatch(-1)}
                  onNext={() => stepMatch(1)}
                  onClose={closeFind}
                  inputRef={findInput}
                  label="Find in diff"
                  onSearchRepo={() => openRepoSearch(findQuery)}
                />
              ) : null
            }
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
              <span className="drawer-repo">
                {meta?.repoName ?? 'Loading…'}
              </span>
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
                  autoFocus={isWide}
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
                  currentPath={
                    viewer ? (viewer.rev?.from ?? viewer.path) : currentPath
                  }
                  reveal={reveal}
                  onSelect={selectFromList}
                  onMark={markFiles}
                  repoPaths={
                    repoPaths?.key === pathsKey ? repoPaths.paths : null
                  }
                  onNeedPaths={loadPaths}
                  onOpenPath={(path) => openViewer(path, null, 'push')}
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
          {(files.length > 1 || findNav) && !composer && !viewer ? (
            <div
              className={`float-nav${findNav ? ' find-nav' : ''}`}
              role="group"
              aria-label={findNav ? 'Match navigation' : 'File navigation'}
            >
              <button
                type="button"
                aria-label={findNav ? 'Go to previous match' : 'Previous file'}
                onClick={() => (findNav ? stepMatch(-1) : stepFile(-1))}
              >
                <ArrowUp size={18} />
              </button>
              <button
                type="button"
                aria-label={findNav ? 'Go to next match' : 'Next file'}
                onClick={() => (findNav ? stepMatch(1) : stepFile(1))}
              >
                <ArrowDown size={18} />
              </button>
            </div>
          ) : null}
          {viewer ? (
            <FileViewer
              key={`${viewer.path}@${viewer.rev?.sha ?? ''}`}
              path={viewer.path}
              line={viewer.line}
              position={viewerPosition}
              hasCurrent={
                filesByPath.get(viewer.rev?.from ?? viewer.path)?.status !==
                'deleted'
              }
              rev={viewer.rev}
              onOpenVersion={(rev) =>
                openViewer(
                  rev?.path ?? viewer.rev?.from ?? viewer.path,
                  null,
                  'replace',
                  rev
                    ? { sha: rev.sha, from: viewer.rev?.from ?? viewer.path }
                    : null,
                )
              }
              view={diffView ?? view}
              diffFile={
                viewer.rev ? null : (filesByPath.get(viewer.path) ?? null)
              }
              fullDiff={viewer.rev ? null : (viewerDiff ?? null)}
              plain={viewer.plain}
              onPlain={(plain) => setViewer({ ...viewer, plain })}
              viewedState={viewedStates.get(viewer.path) ?? 'none'}
              isWide={isWide}
              active={!panelOpen && !sheet && !(drawerOpen && !isWide)}
              comments={viewerComments}
              findRequest={viewerFind}
              onClose={() => closeViewer()}
              onShowChanges={() => void showInDiff(viewer.path, viewer.line)}
              onOpenDrawer={() => setDrawerOpen(true)}
              onOpenTree={openTree}
              onLang={rememberLang}
            />
          ) : null}
          {treeOpen ? (
            <RepoTree
              paths={repoPaths?.key === pathsKey ? repoPaths.paths : null}
              changed={presentPaths}
              current={viewer?.path ?? currentPath}
              isWide={isWide}
              info={pathInfo}
              onOpen={openFound}
              onClose={closeTree}
            />
          ) : null}
          {finderOpen ? (
            <FileFinder
              view={diffView ?? view}
              paths={pathsLoaded ? repoPaths.paths : null}
              changed={presentPaths}
              isWide={isWide}
              info={pathInfo}
              onOpen={openFound}
              onClose={closeFinder}
            />
          ) : null}
          {searchOpen ? (
            <RepoSearch
              view={diffView ?? view}
              paths={pathsLoaded ? repoPaths.paths : null}
              changed={presentPaths}
              initialQuery={searchOpen.query}
              isWide={isWide}
              info={pathInfo}
              onOpen={(path, line) =>
                openViewer(
                  path,
                  line,
                  historyLayer() === 'search' ? 'replace' : 'push',
                )
              }
              onClose={closeRepoSearch}
            />
          ) : panelOpen ? null : (
            <SelectionBar
              findLabel={viewer ? 'Find in file' : 'Find in diff'}
              onFind={(text) => {
                if (viewer) setViewerFind({ query: text, nonce: Date.now() });
                else openFind(text);
              }}
              onSearchRepo={openRepoSearch}
            />
          )}
          <Toasts />
          <SettingsSheet open={sheet === 'settings'} onClose={closeSheet} />
          <ReviewSheet
            open={sheet === 'review'}
            onClose={closeSheet}
            review={placedReview}
            outdated={outdated}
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
      </FindContext.Provider>
    </DiffActionsContext.Provider>
  );
}

const maxSinceLoads = 4;
const emptyComments: ReviewComment[] = [];
const emptyAnchors: Anchors = {};
const emptyRemote = new Map<string, RemoteHits>();
const emptyMatches: FindMatch[] = [];
const emptyCommits: Commit[] = [];
