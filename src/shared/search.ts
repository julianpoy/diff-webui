export type Range = [start: number, end: number];

export function caseSensitive(query: string): boolean {
  return /[A-Z]/.test(query);
}

function foldAscii(text: string): string {
  return text.replace(/[A-Z]+/g, (part) => part.toLowerCase());
}

export interface Matcher {
  query: string;
  ranges: (text: string) => Range[];
  test: (text: string) => boolean;
}

export function matcher(query: string): Matcher | null {
  if (!query) return null;
  const sensitive = caseSensitive(query);
  const needle = sensitive ? query : foldAscii(query);
  const prepare = sensitive ? (text: string) => text : foldAscii;
  return {
    query,
    ranges: (text) => {
      const haystack = prepare(text);
      const found: Range[] = [];
      let from = haystack.indexOf(needle);
      while (from !== -1) {
        found.push([from, from + needle.length]);
        from = haystack.indexOf(needle, from + needle.length);
      }
      return found;
    },
    test: (text) => prepare(text).includes(needle),
  };
}
