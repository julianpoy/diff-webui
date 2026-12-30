import { createContext, useContext } from 'react';
import type { DiffFile, PaletteEntry } from '../shared/schema.ts';
import type { ViewParams } from './api.ts';
import type { LineSelection, LineTarget, PickMode } from './lineSelection.ts';
import type { CommentSide, SnippetLine } from './state/review.ts';

export interface ComposerState {
  path: string;
  side: CommentSide;
  start: number;
  end: number;
  editingId: string | null;
  initialBody: string;
  origin: 'diff' | 'viewer';
  rev: string | null;
}

export function atFileLevel(
  composer: ComposerState,
  outdated: ReadonlySet<string>,
): boolean {
  return (
    composer.side === 'file' ||
    (composer.editingId !== null && outdated.has(composer.editingId))
  );
}

export interface DiffActions {
  view: ViewParams;
  reviewScope: string;
  outdated: ReadonlySet<string>;
  allowStaging: boolean;
  hunkStaging: 'stage' | 'unstage' | null;
  composer: ComposerState | null;
  setComposer: (next: ComposerState | null) => void;
  selection: LineSelection | null;
  pickLine: (target: LineTarget, mode: PickMode) => void;
  selectRange: (range: LineSelection) => void;
  openComment: (target: LineTarget) => void;
  clearSelection: () => void;
  saveComposer: (body: string, snippet: SnippetLine[]) => void;
  mergePalette: (palette: PaletteEntry[]) => void;
  loadFile: (file: DiffFile) => Promise<void>;
  toggleViewed: (file: DiffFile) => void;
  oldRev: string | null;
  viewFile: (path: string) => void;
  viewPrevious: (file: DiffFile) => void;
  showInList: (path: string) => void;
  showSinceViewed: (file: DiffFile, show: boolean) => Promise<void>;
  toggleCollapsed: (file: DiffFile) => void;
  stageFile: (file: DiffFile, action: 'stage' | 'unstage') => Promise<void>;
  stageHunk: (file: DiffFile, hunkIndex: number) => Promise<void>;
  registerSection: (path: string, element: HTMLElement | null) => void;
}

export const DiffActionsContext = createContext<DiffActions | null>(null);

export function useDiffActions(): DiffActions {
  const value = useContext(DiffActionsContext);
  if (!value) throw new Error('DiffActionsContext is missing');
  return value;
}
