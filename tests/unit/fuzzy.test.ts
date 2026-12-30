import { describe, expect, it } from 'vitest';
import { findFiles, fuzzyMatch, matchPaths } from '../../src/client/fuzzy.ts';

const paths = [
  'src/client/components/FileList.tsx',
  'src/client/components/FileViewer.tsx',
  'src/client/components/RepoSearch.tsx',
  'src/client/find.ts',
  'src/server/search.ts',
  'tests/unit/search.test.ts',
];

function names(query: string, changed: string[] = []): string[] {
  return findFiles(paths, new Set(changed), query).map((file) => file.path);
}

describe('fuzzyMatch', () => {
  it('needs every letter in order', () => {
    expect(fuzzyMatch('src/find.ts', 'sfts')).not.toBeNull();
    expect(fuzzyMatch('src/find.ts', 'dnif')).toBeNull();
  });

  it('marks the letters that matched', () => {
    expect(fuzzyMatch('src/FileList.tsx', 'flist')?.ranges).toEqual([
      [4, 5],
      [8, 12],
    ]);
    expect(fuzzyMatch('src/client/find.ts', 'find')?.ranges).toEqual([
      [11, 15],
    ]);
  });

  it('ignores case until the query has a capital letter', () => {
    expect(fuzzyMatch('src/FileList.tsx', 'filelist')).not.toBeNull();
    expect(fuzzyMatch('src/FileList.tsx', 'FL')).not.toBeNull();
    expect(fuzzyMatch('src/filelist.tsx', 'FL')).toBeNull();
  });
});

describe('matchPaths', () => {
  it('matches exact text and puts name matches before folder matches', () => {
    const found = matchPaths(paths, new Set(), 'client').map(
      (file) => file.path,
    );
    expect(found).toHaveLength(4);
    expect(matchPaths(paths, new Set(), 'fv')).toEqual([]);
    expect(
      matchPaths(['search/a.ts', 'src/search.ts'], new Set(), 'search').map(
        (file) => file.path,
      ),
    ).toEqual(['src/search.ts', 'search/a.ts']);
  });
});

describe('findFiles', () => {
  it('puts the best match first', () => {
    expect(names('fv')[0]).toBe('src/client/components/FileViewer.tsx');
    expect(names('search')[0]).toBe('src/server/search.ts');
    expect(names('reposearch')).toEqual([
      'src/client/components/RepoSearch.tsx',
    ]);
  });

  it('matches several words in any order', () => {
    expect(names('search unit')).toEqual(['tests/unit/search.test.ts']);
  });

  it('puts changed files first when the matches are as good', () => {
    expect(names('')).toEqual(paths);
    expect(names('', ['src/server/search.ts'])[0]).toBe('src/server/search.ts');
    expect(names('search', ['tests/unit/search.test.ts'])[0]).toBe(
      'tests/unit/search.test.ts',
    );
  });
});
