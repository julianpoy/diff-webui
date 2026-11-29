import { describe, expect, it } from 'vitest';
import {
  nextSelection,
  type LineSelection,
  type LineTarget,
} from '../../src/client/lineSelection.ts';

const at = (line: number, side: 'old' | 'new' = 'new'): LineTarget => ({
  path: 'a.ts',
  side,
  line,
  origin: 'diff',
});

function range(selection: LineSelection | null) {
  return selection ? [selection.start, selection.end] : null;
}

describe('nextSelection', () => {
  it('selects one line on click and clears it on a second click', () => {
    const first = nextSelection(null, at(4), 'single');
    expect(range(first)).toEqual([4, 4]);
    expect(nextSelection(first, at(4), 'single')).toBeNull();
    expect(range(nextSelection(first, at(9), 'single'))).toEqual([9, 9]);
  });

  it('extends from the last clicked line with shift', () => {
    const first = nextSelection(null, at(10), 'single');
    const down = nextSelection(first, at(14), 'extend');
    expect(range(down)).toEqual([10, 14]);
    expect(range(nextSelection(down, at(7), 'extend'))).toEqual([7, 10]);
  });

  it('grows, narrows and clears with taps', () => {
    const first = nextSelection(null, at(10), 'tap');
    const grown = nextSelection(first, at(14), 'tap');
    expect(range(grown)).toEqual([10, 14]);
    const narrowed = nextSelection(grown, at(12), 'tap');
    expect(range(narrowed)).toEqual([12, 12]);
    expect(nextSelection(narrowed, at(12), 'tap')).toBeNull();
  });

  it('starts again on another side or file', () => {
    const first = nextSelection(null, at(10), 'single');
    expect(nextSelection(first, at(12, 'old'), 'extend')).toMatchObject({
      side: 'old',
      start: 12,
      end: 12,
    });
    expect(
      nextSelection(first, { ...at(12), path: 'b.ts' }, 'tap'),
    ).toMatchObject({ path: 'b.ts', start: 12, end: 12 });
  });
});
