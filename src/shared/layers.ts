import type { Layer } from './schema.ts';

export const trackedLayers: Layer[] = ['commits', 'staged', 'unstaged'];
export const allLayers: Layer[] = [
  'commits',
  'staged',
  'unstaged',
  'untracked',
];

export const layerLabels: Record<Layer, string> = {
  commits: 'Commits',
  staged: 'Staged',
  unstaged: 'Unstaged',
  untracked: 'Untracked',
};

export const defaultLayers: Layer[] = ['staged', 'unstaged', 'untracked'];

export type DiffEnd = 'base' | 'head' | 'index' | 'worktree';

export function sortLayers(layers: Iterable<Layer>): Layer[] {
  const set = new Set(layers);
  return allLayers.filter((layer) => set.has(layer));
}

export function fillTrackedGaps(layers: Iterable<Layer>): Layer[] {
  const set = new Set(layers);
  const indexes = trackedLayers
    .map((layer, index) => (set.has(layer) ? index : -1))
    .filter((index) => index >= 0);
  if (indexes.length > 0) {
    const first = Math.min(...indexes);
    const last = Math.max(...indexes);
    for (let i = first; i <= last; i++) {
      const layer = trackedLayers[i];
      if (layer) set.add(layer);
    }
  }
  return sortLayers(set);
}

export function isImpliedLayer(layers: Layer[], layer: Layer): boolean {
  if (layer !== 'staged') return false;
  return layers.includes('commits') && layers.includes('unstaged');
}

export function toggleLayer(layers: Layer[], layer: Layer): Layer[] {
  if (layers.includes(layer)) {
    if (isImpliedLayer(layers, layer)) return layers;
    return sortLayers(layers.filter((item) => item !== layer));
  }
  return fillTrackedGaps([...layers, layer]);
}

export function diffEnds(
  layers: Layer[],
): { from: DiffEnd; to: DiffEnd } | null {
  const has = (layer: Layer) => layers.includes(layer);
  const from: DiffEnd | null = has('commits')
    ? 'base'
    : has('staged')
      ? 'head'
      : has('unstaged')
        ? 'index'
        : null;
  const to: DiffEnd | null = has('unstaged')
    ? 'worktree'
    : has('staged')
      ? 'index'
      : has('commits')
        ? 'head'
        : null;
  if (!from || !to) return null;
  return { from, to };
}

export const stagedRev = 'index';

export function parseLayers(value: string | null | undefined): Layer[] | null {
  if (value === null || value === undefined) return null;
  if (value === '' || value === 'none') return [];
  const result: Layer[] = [];
  for (const part of value.split(',')) {
    const layer = allLayers.find((item) => item === part);
    if (layer) result.push(layer);
  }
  return fillTrackedGaps(result);
}

export function serializeLayers(layers: Layer[]): string {
  return layers.length === 0 ? 'none' : sortLayers(layers).join(',');
}

export function describeLayers(layers: Layer[], base: string | null): string {
  const key = serializeLayers(layers);
  const baseName = base ?? 'base';
  const named: Record<string, string> = {
    none: 'Nothing selected',
    'staged,unstaged,untracked': 'All uncommitted changes',
    'staged,unstaged': 'Staged + unstaged changes',
    'unstaged,untracked': 'Unstaged + untracked changes',
    unstaged: 'Unstaged changes',
    staged: 'Staged changes',
    untracked: 'Untracked files',
    commits: `Branch commits vs ${baseName}`,
    'commits,staged,unstaged,untracked': `Branch + all uncommitted vs ${baseName}`,
    'commits,staged,unstaged': `Branch + staged + unstaged vs ${baseName}`,
    'commits,staged': `Branch + staged vs ${baseName}`,
  };
  const known = named[key];
  if (known) return known;
  const names = sortLayers(layers).map((layer) =>
    layer === 'commits' ? 'branch' : layerLabels[layer].toLowerCase(),
  );
  const joined = names.join(' + ');
  const sentence = joined.charAt(0).toUpperCase() + joined.slice(1);
  if (layers.includes('commits')) return `${sentence} vs ${baseName}`;
  if (layers.includes('staged')) return `${sentence} vs HEAD`;
  if (layers.includes('unstaged')) return `${sentence} vs index`;
  return sentence;
}

export function hunkStagingMode(
  layers: Layer[],
  ignoreWhitespace: boolean,
): 'stage' | 'unstage' | null {
  if (ignoreWhitespace) return null;
  const tracked = layers.filter((layer) => layer !== 'untracked');
  if (tracked.length !== 1) return null;
  if (tracked[0] === 'unstaged') return 'stage';
  if (tracked[0] === 'staged') return 'unstage';
  return null;
}
