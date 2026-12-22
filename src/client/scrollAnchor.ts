export interface ScrollAnchor {
  selector: string;
  file: string;
  top: number;
}

export function topOffset(): number {
  const bar = document.querySelector('.topbar');
  const find = bar?.querySelector('.find-bar');
  return Math.max(
    0,
    bar?.getBoundingClientRect().bottom ?? 0,
    find?.getBoundingClientRect().bottom ?? 0,
  );
}

function firstMatch(stack: Element[], selector: string): Element | null {
  for (const element of stack) {
    const match = element.closest(selector);
    if (match) return match;
  }
  return null;
}

export function captureAnchor(): ScrollAnchor | null {
  const content = document.querySelector('.content');
  if (!content || window.scrollY === 0) return null;
  const box = content.getBoundingClientRect();
  const y = Math.min(window.innerHeight - 1, topOffset() + 72);
  const stack = document
    .elementsFromPoint(box.left + box.width / 2, y)
    .filter((element) => content.contains(element));
  const section = firstMatch(stack, '.file');
  const path = section?.getAttribute('data-path');
  if (!section || !path) return null;
  const fileSelector = `.file[data-path="${CSS.escape(path)}"]`;
  const row = firstMatch(stack, '.ln[data-line]');
  const side = row?.getAttribute('data-side');
  const line = row?.getAttribute('data-line');
  if (row && side && line && section.contains(row)) {
    return {
      selector: `${fileSelector} .ln[data-side="${CSS.escape(side)}"][data-line="${CSS.escape(line)}"]`,
      file: fileSelector,
      top: row.getBoundingClientRect().top,
    };
  }
  return {
    selector: fileSelector,
    file: fileSelector,
    top: section.getBoundingClientRect().top,
  };
}

export function restoreAnchor(anchor: ScrollAnchor | null) {
  if (!anchor) return;
  const element = document.querySelector(anchor.selector);
  if (!element) {
    const section = document.querySelector(anchor.file);
    const above = section
      ? topOffset() - section.getBoundingClientRect().top
      : 0;
    if (above > 0)
      window.scrollTo({ top: window.scrollY - above, behavior: 'auto' });
    return;
  }
  const delta = element.getBoundingClientRect().top - anchor.top;
  if (Math.abs(delta) >= 1)
    window.scrollTo({ top: window.scrollY + delta, behavior: 'auto' });
}
