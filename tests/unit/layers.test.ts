import { describe, expect, it } from 'vitest';
import {
  describeLayers,
  diffEnds,
  fillTrackedGaps,
  hunkStagingMode,
  parseLayers,
  serializeLayers,
  toggleLayer,
} from '../../src/shared/layers.ts';

describe('layers', () => {
  it('fills the gap between commits and unstaged with staged', () => {
    expect(fillTrackedGaps(['commits', 'unstaged'])).toEqual([
      'commits',
      'staged',
      'unstaged',
    ]);
    expect(fillTrackedGaps(['untracked', 'commits'])).toEqual([
      'commits',
      'untracked',
    ]);
  });

  it('keeps staged when it sits between two other layers', () => {
    const layers = toggleLayer(['commits', 'staged', 'unstaged'], 'staged');
    expect(layers).toEqual(['commits', 'staged', 'unstaged']);
    expect(toggleLayer(['commits', 'staged', 'unstaged'], 'commits')).toEqual([
      'staged',
      'unstaged',
    ]);
    expect(toggleLayer(['staged'], 'commits')).toEqual(['commits', 'staged']);
  });

  it('maps layers to diff ends', () => {
    expect(diffEnds(['unstaged', 'untracked'])).toEqual({
      from: 'index',
      to: 'worktree',
    });
    expect(diffEnds(['staged'])).toEqual({ from: 'head', to: 'index' });
    expect(diffEnds(['staged', 'unstaged'])).toEqual({
      from: 'head',
      to: 'worktree',
    });
    expect(diffEnds(['commits'])).toEqual({ from: 'base', to: 'head' });
    expect(diffEnds(['commits', 'staged'])).toEqual({
      from: 'base',
      to: 'index',
    });
    expect(diffEnds(['untracked'])).toBeNull();
  });

  it('round trips through the URL format', () => {
    expect(parseLayers(serializeLayers(['unstaged', 'staged']))).toEqual([
      'staged',
      'unstaged',
    ]);
    expect(parseLayers('none')).toEqual([]);
    expect(parseLayers('commits,unstaged,bogus')).toEqual([
      'commits',
      'staged',
      'unstaged',
    ]);
    expect(parseLayers(null)).toBeNull();
  });

  it('describes common selections', () => {
    expect(describeLayers(['staged', 'unstaged', 'untracked'], null)).toBe(
      'All uncommitted changes',
    );
    expect(describeLayers(['commits'], 'origin/main')).toBe(
      'Branch commits vs origin/main',
    );
    expect(describeLayers(['staged', 'untracked'], null)).toBe(
      'Staged + untracked vs HEAD',
    );
  });

  it('allows hunk staging only for a single tracked layer', () => {
    expect(hunkStagingMode(['unstaged', 'untracked'], false)).toBe('stage');
    expect(hunkStagingMode(['staged'], false)).toBe('unstage');
    expect(hunkStagingMode(['staged', 'unstaged'], false)).toBeNull();
    expect(hunkStagingMode(['unstaged'], true)).toBeNull();
  });
});
