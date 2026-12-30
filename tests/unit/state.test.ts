import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  applyOp,
  emptyState,
  opsFromState,
  reviewStateSchema,
  type NewComment,
  type ReviewState,
} from '../../src/shared/reviewState.ts';
import { StateStore, stateFileFor } from '../../src/server/state.ts';
import { makeRepo } from '../fixtures/makeRepo.ts';

function comment(id: string, body = 'Looks off'): NewComment {
  return {
    id,
    path: 'src/app.ts',
    side: 'new',
    start: 3,
    end: 4,
    body,
    snippet: [{ marker: '+', text: 'const answer = 42;' }],
    createdAt: 1,
    rev: null,
    number: null,
  };
}

function numbers(state: ReviewState, scope: string) {
  return state.reviews[scope]?.comments.map(
    (entry) => `${entry.id}:${entry.number}`,
  );
}

function tempFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'diff-webui-state-')), 'state.json');
}

describe('applyOp', () => {
  it('adds, edits and deletes comments', () => {
    let state = applyOp(emptyState, {
      type: 'addComment',
      scope: 'repo|/a',
      comment: comment('one'),
    });
    expect(
      applyOp(state, {
        type: 'addComment',
        scope: 'repo|/a',
        comment: comment('one', 'again'),
      }),
    ).toBe(state);
    state = applyOp(state, {
      type: 'updateComment',
      scope: 'repo|/a',
      id: 'one',
      body: 'Edited',
    });
    expect(state.reviews['repo|/a']?.comments[0]?.body).toBe('Edited');
    state = applyOp(state, {
      type: 'deleteComment',
      scope: 'repo|/a',
      id: 'one',
    });
    expect(state.reviews).toEqual({
      'repo|/a': { comments: [], summary: '', nextNumber: 2 },
    });
  });

  it('never gives a comment number out twice', () => {
    const scope = 's';
    const add = (state: ReviewState, entry: NewComment) =>
      applyOp(state, { type: 'addComment', scope, comment: entry });
    let state = ['one', 'two', 'three'].reduce(
      (current, id) => add(current, comment(id)),
      emptyState,
    );
    expect(numbers(state, scope)).toEqual(['one:1', 'two:2', 'three:3']);
    state = applyOp(state, { type: 'deleteComment', scope, id: 'three' });
    state = add(state, comment('four'));
    expect(numbers(state, scope)).toEqual(['one:1', 'two:2', 'four:4']);

    const kept = state.reviews[scope]?.comments ?? [];
    state = applyOp(state, { type: 'clearReview', scope });
    state = add(state, comment('five'));
    expect(numbers(state, scope)).toEqual(['five:5']);
    state = kept.reduce(add, state);
    expect(numbers(state, scope)).toEqual([
      'five:5',
      'one:1',
      'two:2',
      'four:4',
    ]);
    expect(state.reviews[scope]?.nextNumber).toBe(6);
  });

  it('starts numbering again only when no comment is left', () => {
    const scope = 's';
    const reset = (state: ReviewState) =>
      applyOp(state, { type: 'setNextNumber', scope, next: 1 });
    let state = ['one', 'two'].reduce(
      (current, id) =>
        applyOp(current, { type: 'addComment', scope, comment: comment(id) }),
      emptyState,
    );
    expect(reset(state)).toBe(state);
    state = applyOp(state, { type: 'clearReview', scope });
    expect(state.reviews[scope]?.nextNumber).toBe(3);
    expect(reset(state).reviews).toEqual({});
  });

  it('numbers comments saved before they had numbers', () => {
    const old = ['one', 'two'].map((id) => {
      const { number, ...rest } = comment(id);
      expect(number).toBeNull();
      return rest;
    });
    const state = reviewStateSchema.parse({
      reviews: { s: { comments: old, summary: '' } },
      viewed: {},
      instructions: null,
    });
    expect(numbers(state, 's')).toEqual(['one:1', 'two:2']);
    expect(state.reviews['s']?.nextNumber).toBe(3);
    expect(reviewStateSchema.parse(state)).toEqual(state);
  });

  it('keeps scopes apart and leaves untouched scopes as they were', () => {
    const first = applyOp(emptyState, {
      type: 'addComment',
      scope: 'repo|/a',
      comment: comment('one'),
    });
    const second = applyOp(first, {
      type: 'setSummary',
      scope: 'repo|/b',
      summary: 'Ship it',
    });
    expect(second.reviews['repo|/a']).toBe(first.reviews['repo|/a']);
    expect(second.reviews['repo|/b']?.summary).toBe('Ship it');
    const cleared = applyOp(second, { type: 'clearReview', scope: 'repo|/b' });
    expect(Object.keys(cleared.reviews)).toEqual(['repo|/a']);
  });

  it('sets and clears viewed marks', () => {
    const one = { hash: 'h1', blob: null };
    const two = { hash: 'h2', blob: null };
    let state = applyOp(emptyState, {
      type: 'setViewed',
      scope: 'view',
      entries: [
        ['a.ts', one],
        ['b.ts', two],
      ],
    });
    expect(state.viewed['view']).toEqual({ 'a.ts': one, 'b.ts': two });
    expect(
      applyOp(state, {
        type: 'setViewed',
        scope: 'view',
        entries: [['a.ts', { hash: 'h1', blob: null }]],
      }),
    ).toBe(state);
    state = applyOp(state, {
      type: 'setViewed',
      scope: 'view',
      entries: [
        ['a.ts', null],
        ['b.ts', null],
      ],
    });
    expect(state.viewed).toEqual({});
  });

  it('saves a viewed version only while the mark is unchanged', () => {
    const state = applyOp(emptyState, {
      type: 'setViewed',
      scope: 'view',
      entries: [['a.ts', { hash: 'h1', blob: null }]],
    });
    const saved = applyOp(state, {
      type: 'saveViewedBlobs',
      scope: 'view',
      entries: [
        ['a.ts', 'h1', 'b1'],
        ['b.ts', 'h2', 'b2'],
      ],
    });
    expect(saved.viewed['view']).toEqual({
      'a.ts': { hash: 'h1', blob: 'b1' },
    });
    expect(
      applyOp(state, {
        type: 'saveViewedBlobs',
        scope: 'view',
        entries: [['a.ts', 'old', 'b1']],
      }),
    ).toBe(state);
  });

  it('reads comments saved before they could point at a commit', () => {
    const { rev, ...old } = comment('one');
    expect(rev).toBeNull();
    const state = reviewStateSchema.parse({
      reviews: { scope: { comments: [old], summary: '' } },
      viewed: {},
      instructions: null,
    });
    expect(state.reviews['scope']?.comments[0]?.rev).toBeNull();
  });

  it('reads viewed marks saved before versions were kept', () => {
    const state = reviewStateSchema.parse({
      reviews: {},
      viewed: { view: { 'a.ts': 'h1' } },
      instructions: null,
    });
    expect(state.viewed['view']).toEqual({
      'a.ts': { hash: 'h1', blob: null },
    });
  });

  it('rebuilds a state from its own ops', () => {
    const state = applyOp(
      applyOp(emptyState, {
        type: 'addComment',
        scope: 'repo|/a',
        comment: comment('one'),
      }),
      {
        type: 'setViewed',
        scope: 'view',
        entries: [['a.ts', { hash: 'h1', blob: 'b1' }]],
      },
    );
    expect(opsFromState(state).reduce(applyOp, emptyState)).toEqual(state);
    const cleared = applyOp(state, { type: 'clearReview', scope: 'repo|/a' });
    expect(opsFromState(cleared).reduce(applyOp, emptyState)).toEqual(cleared);
  });
});

describe('StateStore', () => {
  it('saves changes to disk and reads them back in a new process', async () => {
    const path = tempFile();
    const store = new StateStore(path);
    expect(await store.read()).toEqual({ version: 0, state: emptyState });
    const saved = await store.apply([
      { type: 'addComment', scope: 'repo|/a', comment: comment('one') },
    ]);
    expect(saved.version).toBe(1);
    const again = await new StateStore(path).read();
    expect(again).toEqual(saved);
  });

  it('does not write when nothing changes', async () => {
    const path = tempFile();
    const store = new StateStore(path);
    await store.apply([{ type: 'deleteComment', scope: 'x', id: 'none' }]);
    expect(existsSync(path)).toBe(false);
  });

  it('applies changes from two writers in order', async () => {
    const path = tempFile();
    const first = new StateStore(path);
    const second = new StateStore(path);
    await first.apply([
      { type: 'addComment', scope: 's', comment: comment('one') },
    ]);
    await second.apply([
      { type: 'addComment', scope: 's', comment: comment('two') },
    ]);
    const result = await first.apply([
      { type: 'addComment', scope: 's', comment: comment('three') },
    ]);
    expect(result.version).toBe(3);
    expect(
      result.state.reviews['s']?.comments.map((entry) => entry.id),
    ).toEqual(['one', 'two', 'three']);
  });

  it('keeps a broken file aside and starts again', async () => {
    const path = tempFile();
    writeFileSync(path, '{ not json');
    const store = new StateStore(path);
    expect((await store.read()).state).toEqual(emptyState);
    const folder = join(path, '..');
    expect(
      readdirSync(folder).some((name) => name.startsWith('state.json.bad-')),
    ).toBe(true);
    await store.apply([
      { type: 'setSummary', scope: 's', summary: 'Fresh start' },
    ]);
    expect(
      (await new StateStore(path).read()).state.reviews['s']?.summary,
    ).toBe('Fresh start');
  });
});

describe('stateFileFor', () => {
  let paths: { repo: string; worktree: string } = { repo: '', worktree: '' };

  beforeAll(() => {
    paths = makeRepo(resolve('.tmp/unit-state'));
  });

  it('uses the shared git folder for every worktree', async () => {
    const main = await stateFileFor(paths.repo);
    expect(main).toBe(join(paths.repo, '.git', 'diff-webui', 'state.json'));
    expect(await stateFileFor(paths.worktree)).toBe(main);
  });
});

describe('review instructions', () => {
  it('stores custom instructions and goes back to the default', () => {
    const custom = applyOp(emptyState, {
      type: 'setInstructions',
      instructions: 'Be brief.',
    });
    expect(custom.instructions).toBe('Be brief.');
    expect(
      applyOp(custom, { type: 'setInstructions', instructions: 'Be brief.' }),
    ).toBe(custom);
    expect(
      applyOp(custom, { type: 'setInstructions', instructions: null })
        .instructions,
    ).toBeNull();
    expect(opsFromState(custom).reduce(applyOp, emptyState)).toEqual(custom);
  });

  it('reads older state files without instructions', async () => {
    const path = tempFile();
    writeFileSync(
      path,
      JSON.stringify({ version: 3, state: { reviews: {}, viewed: {} } }),
    );
    expect(await new StateStore(path).read()).toEqual({
      version: 3,
      state: emptyState,
    });
  });
});
