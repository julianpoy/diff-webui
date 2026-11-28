import type { CommitRange, Layer } from './schema.ts';
import { describeLayers, layerLabels, sortLayers } from './layers.ts';

export interface RangeIndexes {
  newest: number;
  oldest: number;
}

export function rangeIndexes(
  shas: string[],
  range: CommitRange | null,
): RangeIndexes | null {
  if (shas.length === 0) return null;
  if (!range) return { newest: 0, oldest: shas.length - 1 };
  const oldest = shas.indexOf(range.from);
  const newest = range.to === null ? 0 : shas.indexOf(range.to);
  if (oldest === -1 || newest === -1 || newest > oldest) return null;
  return { newest, oldest };
}

export function rangeFromIndexes(
  shas: string[],
  newest: number,
  oldest: number,
  complete: boolean,
): CommitRange | null {
  const from = shas[oldest];
  if (!from) return null;
  if (complete && newest === 0 && oldest === shas.length - 1) return null;
  return { from, to: newest === 0 ? null : (shas[newest] ?? null) };
}

export function toggleCommit(
  shas: string[],
  range: CommitRange | null,
  sha: string,
  complete: boolean,
): CommitRange | null {
  const index = shas.indexOf(sha);
  if (index === -1) return range;
  const current = range ? rangeIndexes(shas, range) : null;
  if (!current) return rangeFromIndexes(shas, index, index, complete);
  const { newest, oldest } = current;
  if (index < newest || index > oldest) {
    return rangeFromIndexes(
      shas,
      Math.min(newest, index),
      Math.max(oldest, index),
      complete,
    );
  }
  if (newest === oldest) return null;
  if (index === newest)
    return rangeFromIndexes(shas, newest + 1, oldest, complete);
  if (index === oldest)
    return rangeFromIndexes(shas, newest, oldest - 1, complete);
  return rangeFromIndexes(shas, index, index, complete);
}

export function rangeEndsAtHead(range: CommitRange | null): boolean {
  return !range || range.to === null;
}

function short(sha: string | undefined): string {
  return (sha ?? '').slice(0, 7);
}

export function describeComparison(
  layers: Layer[],
  base: string | null,
  range: CommitRange | null,
  shas: string[],
): string {
  if (!range || !layers.includes('commits'))
    return describeLayers(layers, base);
  const indexes = rangeIndexes(shas, range);
  let prefix = 'Selected commits';
  if (indexes) {
    const count = indexes.oldest - indexes.newest + 1;
    if (indexes.newest === 0)
      prefix = count === 1 ? 'Last commit' : `Last ${count} commits`;
    else if (count === 1) prefix = `Commit ${short(range.from)}`;
    else
      prefix = `Commits ${short(range.from)}..${short(range.to ?? undefined)}`;
  }
  const others = sortLayers(layers).filter((layer) => layer !== 'commits');
  if (others.length === 0) return prefix;
  if (others.join(',') === 'staged,unstaged,untracked')
    return `${prefix} + all uncommitted`;
  return [
    prefix,
    ...others.map((layer) => layerLabels[layer].toLowerCase()),
  ].join(' + ');
}
