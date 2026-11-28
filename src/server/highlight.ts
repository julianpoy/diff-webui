import { basename, extname } from 'node:path';
import {
  bundledLanguagesInfo,
  createHighlighter,
  type BundledLanguage,
  type Highlighter,
  type TokenStyles,
} from 'shiki';
import type { PaletteEntry, Segment } from '../shared/schema.ts';

const lightTheme = 'github-light-default';
const darkTheme = 'github-dark-default';

const extensionMap: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'jsx',
  json: 'json',
  jsonc: 'jsonc',
  json5: 'json5',
  md: 'markdown',
  mdx: 'mdx',
  yml: 'yaml',
  yaml: 'yaml',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  m: 'objective-c',
  mm: 'objective-cpp',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  php: 'php',
  sh: 'shellscript',
  bash: 'shellscript',
  zsh: 'shellscript',
  fish: 'fish',
  ps1: 'powershell',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'sass',
  less: 'less',
  vue: 'vue',
  svelte: 'svelte',
  astro: 'astro',
  sql: 'sql',
  prisma: 'prisma',
  graphql: 'graphql',
  gql: 'graphql',
  toml: 'toml',
  ini: 'ini',
  xml: 'xml',
  svg: 'xml',
  plist: 'xml',
  nix: 'nix',
  lua: 'lua',
  dart: 'dart',
  scala: 'scala',
  ex: 'elixir',
  exs: 'elixir',
  erl: 'erlang',
  hs: 'haskell',
  tf: 'terraform',
  hcl: 'hcl',
  proto: 'proto',
  dockerfile: 'docker',
  gradle: 'groovy',
  groovy: 'groovy',
  r: 'r',
  zig: 'zig',
  diff: 'diff',
  patch: 'diff',
  conf: 'ini',
  env: 'dotenv',
  txt: 'text',
};

const nameMap: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'make',
  gnumakefile: 'make',
  'cmakelists.txt': 'cmake',
  '.gitignore': 'ini',
  '.gitattributes': 'ini',
  '.editorconfig': 'ini',
  '.npmrc': 'ini',
  '.env': 'dotenv',
  gemfile: 'ruby',
  rakefile: 'ruby',
  jenkinsfile: 'groovy',
};

const knownIds = new Map<string, string>();
for (const info of bundledLanguagesInfo) {
  knownIds.set(info.id, info.id);
  for (const alias of info.aliases ?? []) knownIds.set(alias, info.id);
}

function isBundledLanguage(value: string): value is BundledLanguage {
  return bundledLanguagesInfo.some((info) => info.id === value);
}

export function detectLanguage(path: string): string | null {
  const name = basename(path).toLowerCase();
  const byName = nameMap[name];
  if (byName) return byName;
  if (name.startsWith('dockerfile') || name.endsWith('.dockerfile'))
    return 'docker';
  if (name.startsWith('.env')) return 'dotenv';
  const ext = extname(name).slice(1);
  if (!ext) return null;
  const mapped = extensionMap[ext];
  if (mapped) return mapped === 'text' ? null : (knownIds.get(mapped) ?? null);
  return knownIds.get(ext) ?? null;
}

let highlighterPromise: Promise<Highlighter> | null = null;

function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [lightTheme, darkTheme],
      langs: [],
    });
  }
  return highlighterPromise;
}

const loading = new Map<string, Promise<void>>();

async function ensureLanguage(
  highlighter: Highlighter,
  lang: string,
): Promise<BundledLanguage | null> {
  if (!isBundledLanguage(lang)) return null;
  if (highlighter.getLoadedLanguages().includes(lang)) return lang;
  let promise = loading.get(lang);
  if (!promise) {
    promise = highlighter.loadLanguage(lang);
    loading.set(lang, promise);
  }
  try {
    await promise;
    return lang;
  } catch {
    return null;
  }
}

const paletteIndex = new Map<string, number>();
const palette: PaletteEntry[] = [['', '', 0]];
paletteIndex.set('||0', 0);

export function getPalette(): PaletteEntry[] {
  return palette;
}

function styleIndex(
  light: TokenStyles | undefined,
  dark: TokenStyles | undefined,
): number {
  const lightColor = light?.color ?? '';
  const darkColor = dark?.color ?? '';
  const fontStyle = light?.fontStyle ?? 0;
  const key = `${lightColor}|${darkColor}|${fontStyle}`;
  const existing = paletteIndex.get(key);
  if (existing !== undefined) return existing;
  const index = palette.length;
  palette.push([lightColor, darkColor, fontStyle]);
  paletteIndex.set(key, index);
  return index;
}

export type TokenLine = Array<[string, number]>;

const maxHighlightChars = 400_000;
const maxLineLength = 2000;

export async function tokenize(
  text: string,
  lang: string | null,
): Promise<TokenLine[]> {
  const plain = (): TokenLine[] => text.split('\n').map((line) => [[line, 0]]);
  if (!lang || text.length > maxHighlightChars) return plain();
  const highlighter = await getHighlighter();
  const loaded = await ensureLanguage(highlighter, lang);
  if (!loaded) return plain();
  const source = text
    .split('\n')
    .map((line) => (line.length > maxLineLength ? '' : line))
    .join('\n');
  try {
    const tokens = highlighter.codeToTokensWithThemes(source, {
      lang: loaded,
      themes: { light: lightTheme, dark: darkTheme },
    });
    const originalLines = text.split('\n');
    return originalLines.map((original, index) => {
      if (original.length > maxLineLength) return [[original, 0]];
      const line = tokens[index] ?? [];
      return line.map((token): [string, number] => [
        token.content,
        styleIndex(token.variants['light'], token.variants['dark']),
      ]);
    });
  } catch {
    return plain();
  }
}

export function toSegments(
  tokens: TokenLine,
  marks: Array<[number, number]>,
): Segment[] {
  if (marks.length === 0)
    return tokens.map(([text, style]) => [text, style, 0]);
  const segments: Segment[] = [];
  let offset = 0;
  let markIndex = 0;
  for (const [text, style] of tokens) {
    let local = 0;
    while (local < text.length) {
      const position = offset + local;
      while (
        markIndex < marks.length &&
        (marks[markIndex]?.[1] ?? 0) <= position
      ) {
        markIndex++;
      }
      const mark = marks[markIndex];
      let end = text.length;
      let marked = 0;
      if (mark && mark[0] <= position) {
        end = Math.min(text.length, mark[1] - offset);
        marked = 1;
      } else if (mark && mark[0] < offset + text.length) {
        end = mark[0] - offset;
      }
      segments.push([text.slice(local, end), style, marked]);
      local = end;
    }
    offset += text.length;
  }
  return segments;
}
