import { z } from 'zod';
import {
  captureAnchor,
  captureLine,
  type LinePosition,
  type ScrollAnchor,
} from './scrollAnchor.ts';

const entrySchema = z.object({
  layer: z.enum(['diff', 'viewer', 'search', 'finder', 'tree']),
  id: z.string(),
});
type Entry = z.infer<typeof entrySchema>;
export type HistoryLayer = Entry['layer'];

export interface EntryPosition {
  anchor: ScrollAnchor | null;
  top: number;
  viewer: LinePosition | null;
}

const positions = new Map<string, EntryPosition>();
let created = 0;

function newEntry(layer: HistoryLayer): Entry {
  return { layer, id: `${Date.now().toString(36)}-${created++}` };
}

function currentEntry(): Entry {
  const parsed = entrySchema.safeParse(window.history.state);
  if (parsed.success) return parsed.data;
  const entry = newEntry('diff');
  window.history.replaceState(entry, '', window.location.href);
  return entry;
}

let shown = currentEntry().id;

function rememberPosition() {
  positions.set(shown, {
    anchor: captureAnchor(),
    top: window.scrollY,
    viewer: captureLine(),
  });
}

export function historyLayer(): HistoryLayer {
  return currentEntry().layer;
}

export function pushEntry(layer: HistoryLayer, url: string) {
  rememberPosition();
  const entry = newEntry(layer);
  window.history.pushState(entry, '', url);
  shown = entry.id;
}

export function replaceEntry(layer: HistoryLayer, url: string) {
  const entry = newEntry(layer);
  window.history.replaceState(entry, '', url);
  shown = entry.id;
}

export function enterEntry(): EntryPosition | null {
  rememberPosition();
  shown = currentEntry().id;
  return positions.get(shown) ?? null;
}
