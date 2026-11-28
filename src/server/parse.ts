import type { FileStatus, LineKind } from '../shared/schema.ts';

export interface RawLine {
  kind: LineKind;
  text: string;
  oldNo: number | null;
  newNo: number | null;
  noEol: boolean;
}

export interface RawHunk {
  header: string;
  section: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: RawLine[];
  raw: string;
}

export interface ParsedFile {
  oldPath: string | null;
  newPath: string | null;
  status: FileStatus;
  binary: boolean;
  submodule: boolean;
  oldMode: string | null;
  newMode: string | null;
  similarity: number | null;
  header: string;
  hunks: RawHunk[];
  raw: string;
  additions: number;
  deletions: number;
  oversized: boolean;
  typeChange?: boolean;
}

const escapes: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  '\\': 92,
};

export function unquotePath(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"') || value.length < 2) {
    return value;
  }
  const inner = value.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const char = inner.charAt(i);
    if (char !== '\\') {
      bytes.push(...Buffer.from(char, 'utf8'));
      continue;
    }
    const next = inner.charAt(i + 1);
    const octal = inner.slice(i + 1, i + 4);
    if (/^[0-7]{3}$/.test(octal)) {
      bytes.push(parseInt(octal, 8));
      i += 3;
      continue;
    }
    const code = escapes[next];
    if (code !== undefined) {
      bytes.push(code);
      i += 1;
      continue;
    }
    bytes.push(...Buffer.from(char, 'utf8'));
  }
  return Buffer.from(bytes).toString('utf8');
}

function readToken(value: string): [string, string] {
  if (value.startsWith('"')) {
    let i = 1;
    while (i < value.length) {
      const char = value.charAt(i);
      if (char === '\\') {
        i += 2;
        continue;
      }
      if (char === '"') break;
      i++;
    }
    return [value.slice(0, i + 1), value.slice(i + 1).replace(/^ /, '')];
  }
  const space = value.indexOf(' ');
  if (space === -1) return [value, ''];
  return [value.slice(0, space), value.slice(space + 1)];
}

function stripPrefix(path: string, prefix: string): string {
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

function parseGitHeader(line: string): { a: string; b: string } | null {
  const rest = line.slice('diff --git '.length);
  if (rest.startsWith('"') || rest.includes(' "')) {
    const [first, remaining] = readToken(rest);
    const [second] = readToken(remaining);
    return {
      a: stripPrefix(unquotePath(first), 'a/'),
      b: stripPrefix(unquotePath(second), 'b/'),
    };
  }
  if (rest.startsWith('a/') && (rest.length - 5) % 2 === 0) {
    const half = (rest.length - 5) / 2;
    const a = rest.slice(2, 2 + half);
    const b = rest.slice(2 + half + 3);
    if (rest.slice(2 + half, 2 + half + 3) === ' b/' && a === b) {
      return { a, b };
    }
  }
  const match = /^a\/(.*) b\/(.*)$/.exec(rest);
  if (match && match[1] !== undefined && match[2] !== undefined) {
    return { a: match[1], b: match[2] };
  }
  return null;
}

function parseFilePath(value: string, prefix: string): string | null {
  const trimmed = value.replace(/\t$/, '');
  if (trimmed === '/dev/null') return null;
  return stripPrefix(unquotePath(trimmed), prefix);
}

const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/;

export function parseDiff(text: string): ParsedFile[] {
  const lines = text.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const files: ParsedFile[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line === undefined || !line.startsWith('diff --git ')) {
      i++;
      continue;
    }
    const start = i;
    const fromHeader = parseGitHeader(line);
    let oldPath: string | null = fromHeader?.a ?? null;
    let newPath: string | null = fromHeader?.b ?? null;
    let status: FileStatus = 'modified';
    let binary = false;
    let submodule = false;
    let oldMode: string | null = null;
    let newMode: string | null = null;
    let similarity: number | null = null;
    i++;

    while (i < lines.length) {
      const meta = lines[i];
      if (meta === undefined) break;
      if (meta.startsWith('diff --git ') || meta.startsWith('@@ ')) break;
      if (meta.startsWith('old mode ')) oldMode = meta.slice(9);
      else if (meta.startsWith('new mode ')) newMode = meta.slice(9);
      else if (meta.startsWith('deleted file mode ')) {
        status = 'deleted';
        oldMode = meta.slice(18);
      } else if (meta.startsWith('new file mode ')) {
        status = 'added';
        newMode = meta.slice(14);
      } else if (meta.startsWith('similarity index ')) {
        similarity = parseInt(meta.slice(17), 10);
      } else if (meta.startsWith('rename from ')) {
        status = 'renamed';
        oldPath = unquotePath(meta.slice(12));
      } else if (meta.startsWith('rename to ')) {
        status = 'renamed';
        newPath = unquotePath(meta.slice(10));
      } else if (meta.startsWith('copy from ')) {
        status = 'copied';
        oldPath = unquotePath(meta.slice(10));
      } else if (meta.startsWith('copy to ')) {
        status = 'copied';
        newPath = unquotePath(meta.slice(8));
      } else if (meta.startsWith('index ')) {
        const mode = meta.split(' ')[2];
        if (mode === '160000') submodule = true;
        if (mode && !oldMode && !newMode) {
          oldMode = mode;
          newMode = mode;
        }
      } else if (
        meta.startsWith('Binary files ') ||
        meta === 'GIT binary patch'
      ) {
        binary = true;
      } else if (meta.startsWith('--- ')) {
        const parsed = parseFilePath(meta.slice(4), 'a/');
        if (status !== 'renamed' && status !== 'copied') oldPath = parsed;
      } else if (meta.startsWith('+++ ')) {
        const parsed = parseFilePath(meta.slice(4), 'b/');
        if (status !== 'renamed' && status !== 'copied') newPath = parsed;
      }
      i++;
    }

    if (status === 'added') oldPath = null;
    if (status === 'deleted') newPath = null;
    if (oldMode === newMode && status !== 'added' && status !== 'deleted') {
      oldMode = null;
      newMode = null;
    }
    if (newMode === '160000' || oldMode === '160000') submodule = true;
    const headerEnd = i;
    const hunks: RawHunk[] = [];
    let additions = 0;
    let deletions = 0;

    while (i < lines.length) {
      const hunkLine = lines[i];
      if (hunkLine === undefined || !hunkLine.startsWith('@@ ')) break;
      const match = hunkHeader.exec(hunkLine);
      if (!match) break;
      const oldStart = parseInt(match[1] ?? '0', 10);
      const oldLines = match[2] === undefined ? 1 : parseInt(match[2], 10);
      const newStart = parseInt(match[3] ?? '0', 10);
      const newLines = match[4] === undefined ? 1 : parseInt(match[4], 10);
      const hunkStart = i;
      i++;
      let oldLeft = oldLines;
      let newLeft = newLines;
      let oldNo = oldStart;
      let newNo = newStart;
      const hunkLines: RawLine[] = [];
      while (
        i < lines.length &&
        (oldLeft > 0 || newLeft > 0 || lines[i]?.startsWith('\\'))
      ) {
        const body = lines[i] ?? '';
        const marker = body.charAt(0);
        const content = body.slice(1);
        if (marker === '\\') {
          const last = hunkLines[hunkLines.length - 1];
          if (last) last.noEol = true;
        } else if (marker === '+') {
          hunkLines.push({
            kind: 'add',
            text: content,
            oldNo: null,
            newNo,
            noEol: false,
          });
          newNo++;
          newLeft--;
          additions++;
        } else if (marker === '-') {
          hunkLines.push({
            kind: 'del',
            text: content,
            oldNo,
            newNo: null,
            noEol: false,
          });
          oldNo++;
          oldLeft--;
          deletions++;
        } else {
          hunkLines.push({
            kind: 'ctx',
            text: content,
            oldNo,
            newNo,
            noEol: false,
          });
          oldNo++;
          newNo++;
          oldLeft--;
          newLeft--;
        }
        i++;
      }
      hunks.push({
        header: hunkLine,
        section: match[5] ?? '',
        oldStart,
        oldLines,
        newStart,
        newLines,
        lines: hunkLines,
        raw: lines.slice(hunkStart, i).join('\n') + '\n',
      });
    }

    files.push({
      oldPath,
      newPath,
      status,
      binary,
      submodule,
      oldMode,
      newMode,
      similarity,
      header: lines.slice(start, headerEnd).join('\n') + '\n',
      hunks,
      raw: lines.slice(start, i).join('\n') + '\n',
      additions,
      deletions,
      oversized: false,
    });
  }

  return mergeTypeChanges(files);
}

function mergeTypeChanges(files: ParsedFile[]): ParsedFile[] {
  const result: ParsedFile[] = [];
  for (let i = 0; i < files.length; i++) {
    const current = files[i];
    const next = files[i + 1];
    if (
      current &&
      next &&
      current.status === 'deleted' &&
      next.status === 'added' &&
      current.oldPath !== null &&
      current.oldPath === next.newPath
    ) {
      result.push({
        ...next,
        oldPath: current.oldPath,
        status: 'modified',
        binary: current.binary || next.binary,
        submodule: current.submodule || next.submodule,
        oldMode: current.oldMode,
        newMode: next.newMode,
        header: current.header + next.header,
        hunks: [...current.hunks, ...next.hunks],
        raw: current.raw + next.raw,
        additions: current.additions + next.additions,
        deletions: current.deletions + next.deletions,
        typeChange: true,
      });
      i++;
      continue;
    }
    if (current) result.push(current);
  }
  return result;
}
