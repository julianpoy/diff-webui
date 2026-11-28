import { describe, expect, it } from 'vitest';
import { parseDiff, unquotePath } from '../../src/server/parse.ts';

describe('unquotePath', () => {
  it('returns plain paths unchanged', () => {
    expect(unquotePath('src/a b.ts')).toBe('src/a b.ts');
  });

  it('decodes escapes and octal bytes', () => {
    expect(unquotePath('"a\\tb\\"c\\\\d"')).toBe('a\tb"c\\d');
    expect(unquotePath('"caf\\303\\251.txt"')).toBe('café.txt');
  });
});

describe('parseDiff', () => {
  it('parses a modified file with line numbers and missing newline markers', () => {
    const text = [
      'diff --git a/src/a.ts b/src/a.ts',
      'index 1111111..2222222 100644',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,3 +1,3 @@ function top()',
      ' one',
      '-two',
      '+TWO',
      ' three',
      '\\ No newline at end of file',
      '',
    ].join('\n');
    const [file] = parseDiff(text);
    expect(file?.status).toBe('modified');
    expect(file?.oldPath).toBe('src/a.ts');
    expect(file?.newPath).toBe('src/a.ts');
    expect(file?.additions).toBe(1);
    expect(file?.deletions).toBe(1);
    const hunk = file?.hunks[0];
    expect(hunk?.section).toBe('function top()');
    expect(
      hunk?.lines.map((line) => [line.kind, line.oldNo, line.newNo]),
    ).toEqual([
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['ctx', 3, 3],
    ]);
    expect(hunk?.lines[3]?.noEol).toBe(true);
  });

  it('uses hunk counts so content that looks like a header stays content', () => {
    const text = [
      'diff --git a/x.md b/x.md',
      'index 1111111..2222222 100644',
      '--- a/x.md',
      '+++ b/x.md',
      '@@ -1,2 +1,1 @@',
      '--- a/fake',
      ' keep',
      'diff --git a/y.md b/y.md',
      'new file mode 100644',
      'index 0000000..3333333',
      '--- /dev/null',
      '+++ b/y.md',
      '@@ -0,0 +1 @@',
      '+hello',
      '',
    ].join('\n');
    const files = parseDiff(text);
    expect(files).toHaveLength(2);
    expect(files[0]?.hunks[0]?.lines[0]).toMatchObject({
      kind: 'del',
      text: '-- a/fake',
    });
    expect(files[1]?.status).toBe('added');
    expect(files[1]?.oldPath).toBeNull();
    expect(files[1]?.newPath).toBe('y.md');
  });

  it('parses renames, mode changes, deletions and binary files', () => {
    const text = [
      'diff --git a/old name.ts b/new name.ts',
      'similarity index 90%',
      'rename from old name.ts',
      'rename to new name.ts',
      'index 1111111..2222222 100644',
      '--- a/old name.ts',
      '+++ b/new name.ts',
      '@@ -1 +1 @@',
      '-a',
      '+b',
      'diff --git a/run.sh b/run.sh',
      'old mode 100644',
      'new mode 100755',
      'diff --git a/gone.txt b/gone.txt',
      'deleted file mode 100644',
      'index 1111111..0000000',
      '--- a/gone.txt',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-bye',
      'diff --git a/img.png b/img.png',
      'index 1111111..2222222 100644',
      'Binary files a/img.png and b/img.png differ',
      '',
    ].join('\n');
    const [renamed, mode, deleted, binary] = parseDiff(text);
    expect(renamed).toMatchObject({
      status: 'renamed',
      oldPath: 'old name.ts',
      newPath: 'new name.ts',
      similarity: 90,
    });
    expect(mode).toMatchObject({
      status: 'modified',
      oldMode: '100644',
      newMode: '100755',
      newPath: 'run.sh',
    });
    expect(deleted).toMatchObject({
      status: 'deleted',
      oldPath: 'gone.txt',
      newPath: null,
      deletions: 1,
    });
    expect(binary).toMatchObject({
      binary: true,
      newPath: 'img.png',
      hunks: [],
    });
  });

  it('keeps raw hunk text for patch application', () => {
    const text = [
      'diff --git a/a b/a',
      'index 1111111..2222222 100644',
      '--- a/a',
      '+++ b/a',
      '@@ -1,2 +1,2 @@',
      '-x',
      '+y',
      ' z',
      '@@ -10 +10 @@',
      '-p',
      '+q',
      '',
    ].join('\n');
    const [file] = parseDiff(text);
    expect(file?.hunks).toHaveLength(2);
    expect(file?.hunks[1]?.raw).toBe('@@ -10 +10 @@\n-p\n+q\n');
    expect(file?.header).toBe(
      'diff --git a/a b/a\nindex 1111111..2222222 100644\n--- a/a\n+++ b/a\n',
    );
  });

  it('merges a file to symlink change into one entry', () => {
    const text = [
      'diff --git a/link b/link',
      'deleted file mode 100644',
      'index 1111111..0000000',
      '--- a/link',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-text',
      'diff --git a/link b/link',
      'new file mode 120000',
      'index 0000000..2222222',
      '--- /dev/null',
      '+++ b/link',
      '@@ -0,0 +1 @@',
      '+target',
      '\\ No newline at end of file',
      '',
    ].join('\n');
    const files = parseDiff(text);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      status: 'modified',
      oldPath: 'link',
      newPath: 'link',
      oldMode: '100644',
      newMode: '120000',
      additions: 1,
      deletions: 1,
      typeChange: true,
    });
    expect(files[0]?.hunks).toHaveLength(2);
  });
});
