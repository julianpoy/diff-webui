import { expect, test, type Page } from '@playwright/test';
import {
  commentOnSelection,
  fileSection,
  moreMenu,
  openApp,
  openDrawer,
} from './helpers.ts';

async function openFind(page: Page, query: string) {
  await page.getByRole('button', { name: 'Find in diff' }).click();
  const input = page.getByRole('searchbox', { name: 'Find in diff' });
  await expect(input).toBeFocused();
  await input.fill(query);
  return input;
}

function findCount(page: Page) {
  return page.locator('.find-bar .find-count');
}

async function openOtherFile(page: Page, filter: string, name: string) {
  await openDrawer(page);
  await page.getByLabel('Filter files').fill(filter);
  await page
    .locator('.other-files .file-row', { hasText: name })
    .first()
    .click();
  await expect(page.locator('.viewer')).toBeVisible();
}

async function selectText(page: Page, path: string, text: string) {
  await page.evaluate(
    ({ path, text }) => {
      const section = document.querySelector(`.file[data-path="${path}"]`);
      const spans = section ? [...section.querySelectorAll('.code span')] : [];
      const span = spans.find((element) => element.textContent === text);
      if (!span) throw new Error(`No span with ${text}`);
      const range = document.createRange();
      range.selectNodeContents(span);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    },
    { path, text },
  );
}

test('finds text in the diff and steps between matches', async ({ page }) => {
  await openApp(page);
  await openFind(page, 'retries');
  await expect(findCount(page)).toHaveText('1 of 2');
  const server = fileSection(page, 'src/server.ts');
  await expect(server.locator('mark.find-hit')).toHaveCount(2);
  await expect(server.locator('mark.find-current')).toHaveCount(1);
  await expect(server.locator('mark.find-current')).toBeInViewport();
  await expect(
    server.locator('.ln-del mark.find-current', { hasText: 'retries' }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Go to next match' }).click();
  await expect(findCount(page)).toHaveText('2 of 2');
  await expect(
    server.locator('.ln-add mark.find-current', { hasText: 'retries' }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Go to next match' }).click();
  await expect(findCount(page)).toHaveText('1 of 2');
  await page.getByRole('button', { name: 'Close find' }).click();
  await expect(page.locator('mark.find-hit')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Next file' })).toBeVisible();
});

test('matches exact text with smart case', async ({ page }) => {
  await openApp(page);
  const input = await openFind(page, 'cleartimeout');
  await expect(findCount(page)).toHaveText('1 of 1');
  await input.fill('ClearTimeout');
  await expect(findCount(page)).toHaveText('No results');
  await input.fill('clearTimeot');
  await expect(findCount(page)).toHaveText('No results');
});

test('limits matches to changed lines', async ({ page }) => {
  await openApp(page);
  await openFind(page, 'timeoutMs');
  await expect(findCount(page)).toHaveText('1 of 1');
  await page.getByRole('button', { name: 'Changed lines only' }).click();
  await expect(findCount(page)).toHaveText('No results');
  await page.getByRole('button', { name: 'Changed lines only' }).click();
  await expect(findCount(page)).toHaveText('1 of 1');
});

test('opens a viewed file for a match and collapses it again after', async ({
  page,
}) => {
  await openApp(page);
  const server = fileSection(page, 'src/server.ts');
  await server.locator('.viewed-toggle').click();
  await expect(server).toHaveClass(/collapsed/);
  const input = await openFind(page, 'retries');
  await expect(findCount(page)).toHaveText('1 of 2');
  await expect(server).not.toHaveClass(/collapsed/);
  await expect(server.locator('mark.find-current')).toBeInViewport();
  await input.fill('clearTimeout');
  await expect(findCount(page)).toHaveText('1 of 1');
  await expect(server).toHaveClass(/collapsed/);
  await expect(
    fileSection(page, 'src/timers.ts').locator('mark.find-current'),
  ).toBeInViewport();
  await expect(server.getByLabel('Mark src/server.ts as viewed')).toBeChecked();
});

test('collapses a file opened by find once you scroll away', async ({
  page,
}) => {
  await openApp(page);
  const server = fileSection(page, 'src/server.ts');
  await server.locator('.viewed-toggle').click();
  await openFind(page, 'retries');
  await expect(server).not.toHaveClass(/collapsed/);
  await page.getByRole('button', { name: 'Close find' }).click();
  await expect(server).not.toHaveClass(/collapsed/);
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight }),
  );
  await expect(server).toHaveClass(/collapsed/);
});

test('collapses a file opened by find from the menu', async ({ page }) => {
  await openApp(page);
  const server = fileSection(page, 'src/server.ts');
  await server.locator('.viewed-toggle').click();
  for (const item of ['Collapse all files', 'Collapse all except unviewed']) {
    await openFind(page, 'retries');
    await expect(server).not.toHaveClass(/collapsed/);
    await page.getByRole('button', { name: 'Close find' }).click();
    await expect(server).not.toHaveClass(/collapsed/);
    await moreMenu(page, item);
    await expect(server).toHaveClass(/collapsed/);
  }
});

test('searches large and generated files that are not loaded', async ({
  page,
}) => {
  await openApp(page);
  const big = fileSection(page, 'data/big.txt');
  await expect(big.getByRole('button', { name: 'Load diff' })).toBeVisible();
  const input = await openFind(page, 'line 2399:');
  await expect(findCount(page)).toHaveText('1 of 2');
  await expect(big.getByRole('button', { name: 'Load diff' })).toHaveCount(0);
  await expect(big.locator('mark.find-current')).toBeInViewport();
  await input.fill('pkg-305@');
  await expect(findCount(page)).toHaveText('1 of 1');
  const lock = fileSection(page, 'pnpm-lock.yaml');
  await expect(lock.locator('mark.find-current')).toBeInViewport();
});

test('lists files outside the diff in the filter', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  await page.getByLabel('Filter files').fill('format');
  await expect(page.locator('.drawer .file-row:not(.other)')).toHaveCount(0);
  await expect(page.locator('.list-divider')).toHaveText(
    'Files not in this diff',
  );
  await expect(page.locator('.other-files .file-row')).toHaveText([
    'format.tssrc/utils',
  ]);
  await page.getByLabel('Filter files').fill('server');
  await expect(page.locator('.drawer .file-row:not(.other)')).toHaveCount(1);
  await expect(page.locator('.other-files')).toContainText(
    'No other files match.',
  );
});

test('opens a file outside the diff and closes it with back', async ({
  page,
}) => {
  await openApp(page);
  await openOtherFile(page, 'format', 'format.ts');
  const viewer = page.locator('.viewer');
  await expect(viewer.locator('.viewer-subtitle')).toHaveText(
    'Not in this diff · 7 lines',
  );
  await expect(viewer.locator('.ln[data-line="5"]')).toContainText(
    'export function percent',
  );
  await expect(page).toHaveURL(/file=src%2Futils%2Fformat\.ts/);
  await expect(page.getByRole('button', { name: 'Close file' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show changes' })).toHaveCount(
    0,
  );
  await page.goBack();
  await expect(viewer).toHaveCount(0);
  await expect(page).not.toHaveURL(/file=/);
  await expect(page.locator('.file').first()).toBeVisible();
});

test('opens the viewer straight from a link', async ({ page }) => {
  await openApp(page);
  const url = new URL(page.url());
  url.searchParams.set('file', 'src/utils/format.ts');
  url.searchParams.set('line', '6');
  await page.goto(url.toString());
  await expect(page.locator('.viewer .ln-target')).toHaveAttribute(
    'data-line',
    '6',
  );
  await page.getByRole('button', { name: 'Close file' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(page).not.toHaveURL(/file=/);
});

test('searches the repo and opens a result at its line', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Search repo');
  const input = page.getByRole('searchbox', {
    name: 'Search text in the repo',
  });
  await expect(input).toBeFocused();
  await input.fill('toFixed');
  await expect(page.locator('.search-status')).toContainText(
    '1 result in 1 file',
  );
  await expect(page.locator('.result-file')).toContainText(
    'src/utils/format.ts',
  );
  await page.locator('.result-row').first().click();
  await expect(page.locator('.search-overlay')).toHaveCount(0);
  await expect(page.locator('.viewer .ln-target')).toHaveAttribute(
    'data-line',
    '2',
  );
  await expect(page.locator('.viewer .ln-target')).toBeInViewport();
  await page.goBack();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(page.locator('.search-overlay')).toHaveCount(0);
});

test('marks files in the diff in repo search results', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Search repo');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill('Timeout');
  await expect(page.locator('.result-row')).toHaveCount(2);
  const header = page.locator('.result-file');
  await expect(header).toHaveCount(1);
  await expect(header).toContainText('src/timers.ts');
  await expect(header.locator('.stat-add')).toHaveText('+2');
  await expect(header.locator('.stat-del')).toHaveText('−1');
  await expect(header.locator('.file-row-viewed')).toHaveCount(1);
  await page.getByRole('button', { name: 'Close search' }).click();
  await expect(page.locator('.search-overlay')).toHaveCount(0);
});

test('comments on a file outside the diff', async ({ page }) => {
  await openApp(page);
  await openOtherFile(page, 'format', 'format.ts');
  const viewer = page.locator('.viewer');
  await viewer.locator('.ln[data-line="2"] .gutter').tap();
  await viewer.locator('.ln[data-line="3"] .gutter').tap();
  await commentOnSelection(page);
  await expect(viewer.locator('.composer-label')).toContainText(
    'Comment on lines 2 to 3',
  );
  await viewer.locator('.composer textarea').fill('Round here instead.');
  await viewer.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(viewer.locator('.comment-card')).toContainText(
    'Round here instead.',
  );
  await expect(viewer.locator('.gutter.has-comment')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close file' }).click();
  await expect(page.locator('.count-badge')).toHaveText('1');
  await page.getByRole('button', { name: /^Review/ }).click();
  await expect(page.locator('.review-group')).toContainText('not in this diff');
  await page.getByRole('button', { name: 'Markdown' }).click();
  const markdown = page.locator('.review-preview');
  await expect(markdown).toContainText('### `src/utils/format.ts`');
  await expect(markdown).toContainText('**C1: Lines 2-3**');
  await expect(markdown).toContainText('```diff ts');
  await expect(markdown).toContainText('return value.toFixed(digits);');
  await page.getByRole('button', { name: 'Comments', exact: true }).click();
  await page.locator('.review-item').first().click();
  await expect(page.locator('.viewer .ln-target')).toHaveAttribute(
    'data-line',
    '3',
  );
});

test('finds text inside the file viewer', async ({ page }) => {
  await openApp(page);
  await openOtherFile(page, 'format', 'format.ts');
  await page.getByRole('button', { name: 'Find in file' }).click();
  const input = page.getByRole('searchbox', { name: 'Find in file' });
  await input.fill('value');
  await expect(page.locator('.viewer .find-count')).toHaveText('1 of 4');
  await input.press('Enter');
  await expect(page.locator('.viewer .find-count')).toHaveText('2 of 4');
  await expect(page.locator('.viewer mark.find-hit')).toHaveCount(4);
  await input.press('Escape');
  await expect(page.locator('.viewer mark.find-hit')).toHaveCount(0);
  await expect(page.locator('.viewer')).toBeVisible();
});

test('offers search for selected text', async ({ page }) => {
  await openApp(page);
  await selectText(page, 'src/timers.ts', 'clearTimeout');
  const bar = page.getByRole('toolbar', { name: 'Selected text' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: 'Find in diff' }).click();
  await expect(bar).toHaveCount(0);
  await expect(
    page.getByRole('searchbox', { name: 'Find in diff' }),
  ).toHaveValue('clearTimeout');
  await expect(findCount(page)).toHaveText('1 of 1');
  await page.getByRole('button', { name: 'Close find' }).click();
  await selectText(page, 'src/timers.ts', 'clearTimeout');
  await bar.getByRole('button', { name: 'Search repo' }).click();
  await expect(
    page.getByRole('searchbox', { name: 'Search text in the repo' }),
  ).toHaveValue('clearTimeout');
  await expect(page.locator('.result-row')).toHaveCount(1);
});

async function openSearchResult(page: Page, query: string) {
  await moreMenu(page, 'Search repo');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill(query);
  await expect(page.locator('.result-row')).toHaveCount(1);
  await page.locator('.result-row').click();
  await expect(page.locator('.viewer')).toBeVisible();
}

test('shows the changes of a viewed file from the viewer', async ({ page }) => {
  await openApp(page);
  const server = fileSection(page, 'src/server.ts');
  await server.locator('.viewed-toggle').click();
  await expect(server).toHaveClass(/collapsed/);
  await openSearchResult(page, 'retries: 5');
  await expect(page.locator('.viewer .ln-target')).toHaveAttribute(
    'data-line',
    '29',
  );
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(server).not.toHaveClass(/collapsed/);
  await expect(
    server.locator('.ln[data-side="new"][data-line="29"]'),
  ).toBeInViewport();
  await expect(server.getByLabel('Mark src/server.ts as viewed')).toBeChecked();
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight }),
  );
  await expect(server).toHaveClass(/collapsed/);
});

test('stays where you scroll to right after showing changes', async ({
  page,
}) => {
  await openApp(page);
  await openSearchResult(page, 'retries: 5');
  const jumpedTo = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        window.addEventListener(
          'scroll',
          () => {
            resolve(window.scrollY);
            window.scrollTo({ top: 0 });
          },
          { once: true },
        );
      }),
  );
  await page.getByRole('button', { name: 'Show changes' }).click();
  expect(await jumpedTo).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('loads a large file to show its changes from the viewer', async ({
  page,
}) => {
  await openApp(page);
  await openSearchResult(page, 'line 2399:');
  await page.getByRole('button', { name: 'Show changes' }).click();
  const big = fileSection(page, 'data/big.txt');
  await expect(big.getByRole('button', { name: 'Load diff' })).toHaveCount(0);
  await expect(
    big.locator('.ln[data-side="new"][data-line="2399"]'),
  ).toBeInViewport();
});

test('opens a changed file from the drawer while the viewer is open', async ({
  page,
}) => {
  await openApp(page);
  await openSearchResult(page, 'toFixed');
  await page
    .getByRole('button', { name: 'Open files and worktrees' })
    .last()
    .click();
  await page.locator('.drawer .file-row', { hasText: 'timers.ts' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(
    fileSection(page, 'src/timers.ts').locator('.file-header'),
  ).toBeInViewport();
});

test('opens and closes find without moving the page', async ({ page }) => {
  await openApp(page);
  const readme = fileSection(page, 'README.md');
  await readme.locator('.file-header').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  const top = () =>
    readme.evaluate((element) =>
      Math.round(element.getBoundingClientRect().top),
    );
  const before = await top();
  await page.getByRole('button', { name: 'Find in diff' }).click();
  await expect(page.locator('.find-bar')).toBeVisible();
  expect(await top()).toBe(before);
  await page.getByRole('button', { name: 'Close find' }).click();
  await expect(page.locator('.find-bar')).toHaveCount(0);
  expect(await top()).toBe(before);
});

test('does not scroll to a match that is already on screen', async ({
  page,
}) => {
  await openApp(page);
  await openFind(page, 'retries');
  await expect(findCount(page)).toHaveText('1 of 2');
  await page.waitForTimeout(200);
  const before = await page.evaluate(() => window.scrollY);
  await page.getByRole('button', { name: 'Go to next match' }).click();
  await expect(findCount(page)).toHaveText('2 of 2');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

test('settles on the last match when stepping quickly', async ({ page }) => {
  await openApp(page);
  const input = await openFind(page, 'return');
  await expect(findCount(page)).toHaveText(/ of 15$/);
  for (let step = 0; step < 6; step++) await input.press('Enter');
  const current = page.locator('mark.find-current');
  await expect(current).toBeInViewport();
  const settled = await page.evaluate(() => window.scrollY);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(settled);
  await expect(current).toBeInViewport();
});

test('opens the file tree at the current file', async ({ page }) => {
  await openApp(page);
  await fileSection(page, 'README.md').locator('.viewed-toggle').click();
  await fileSection(page, 'src/timers.ts')
    .locator('.file-header')
    .scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'All files' }).click();
  const tree = page.getByRole('tree', { name: 'All files' });
  await expect(tree).toBeVisible();
  const current = tree.locator('.tree-row[aria-current="true"]');
  await expect(current).toContainText('timers.ts');
  await expect(current).toBeFocused();
  await expect(current.locator('.stat-add')).toHaveText('+2');
  await expect(
    tree.getByRole('treeitem', { name: /^src/ }).first(),
  ).toHaveAttribute('aria-expanded', 'true');
  await expect(
    tree
      .getByRole('treeitem', { name: /^src/ })
      .first()
      .locator('.tree-changed'),
  ).toHaveText('8');
  await expect(
    tree
      .locator('.tree-row', { hasText: 'README.md' })
      .locator('.file-row-viewed'),
  ).toHaveClass(/viewed/);
  await expect(
    tree.locator('.tree-row', { hasText: '.gitignore' }).locator('.stat-add'),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Close file tree' }).click();
  await expect(tree).toHaveCount(0);
});

test('opens files from the tree', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'All files' }).click();
  const tree = page.getByRole('tree', { name: 'All files' });
  const src = tree.getByRole('treeitem', { name: /^src/ }).first();
  if ((await src.getAttribute('aria-expanded')) === 'false') await src.click();
  await tree.getByRole('treeitem', { name: /^utils/ }).click();
  await tree.getByRole('treeitem', { name: /^format\.ts/ }).click();
  await expect(tree).toHaveCount(0);
  await expect(page.locator('.viewer-subtitle')).toContainText(
    'Not in this diff',
  );
  await page.goBack();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(tree).toHaveCount(0);
  await page.getByRole('button', { name: 'All files' }).click();
  if ((await src.getAttribute('aria-expanded')) === 'false') await src.click();
  await tree.getByRole('treeitem', { name: /server\.ts/ }).click();
  await expect(tree).toHaveCount(0);
  await expect(
    fileSection(page, 'src/server.ts').locator('.file-header'),
  ).toBeInViewport();
});

test('closes the file tree with back', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'All files' }).click();
  await expect(page.getByRole('tree', { name: 'All files' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('tree', { name: 'All files' })).toHaveCount(0);
  await expect(page.locator('.file').first()).toBeVisible();
});

test('opens a file at an older commit and comments on it', async ({ page }) => {
  await openApp(page);
  const url = new URL(page.url());
  url.searchParams.set('file', 'src/utils/format.ts');
  await page.goto(url.toString());
  const viewer = page.locator('.viewer');
  await expect(viewer.locator('.ln[data-line="5"]')).toContainText(
    'export function percent',
  );
  await page.getByRole('button', { name: 'File history' }).click();
  const panel = page.getByRole('dialog', { name: 'File history' });
  await expect(panel.locator('.commit-subject')).toHaveText([
    'Current version',
    'feat: add percent formatter',
    'initial commit',
  ]);
  await panel.getByRole('button', { name: /initial commit/ }).click();
  await expect(panel).toHaveCount(0);
  await expect(viewer.locator('.viewer-subtitle')).toContainText('At commit');
  await expect(page).toHaveURL(/rev=[0-9a-f]{40}/);
  await expect(viewer.locator('.ln[data-line="5"]')).toHaveCount(0);
  await viewer.locator('.ln[data-line="1"] .gutter').tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill('This was wrong back then.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(viewer.locator('.comment-card')).toContainText(
    'This was wrong back then.',
  );
  await page.getByRole('button', { name: 'Current version' }).click();
  await expect(viewer.locator('.ln[data-line="5"]')).toContainText(
    'export function percent',
  );
  await expect(viewer.locator('.comment-card')).toHaveCount(0);
  await expect(page).not.toHaveURL(/rev=/);
  await page.getByRole('button', { name: 'Close file' }).click();
  await page.getByRole('button', { name: /^Review/ }).click();
  await expect(page.locator('.review-line')).toHaveText(/^L1 @[0-9a-f]{7}$/);
  await page.getByRole('button', { name: 'Markdown' }).click();
  await expect(page.locator('.review-preview')).toContainText(
    'in the file as it was at commit',
  );
  await page.getByRole('button', { name: 'Comments', exact: true }).click();
  await page.locator('.review-item').click();
  await expect(viewer.locator('.comment-card')).toContainText(
    'This was wrong back then.',
  );
  await expect(page).toHaveURL(/rev=[0-9a-f]{40}/);
});

test('finds a file by name from the menu', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Find file');
  const input = page.getByRole('searchbox', { name: 'Find a file by name' });
  await expect(input).toBeFocused();
  await input.fill('nothing-like-this');
  await expect(page.locator('.search-status')).toContainText('No files match');
  await input.fill('format');
  await page.locator('.file-result').first().tap();
  await expect(page.locator('.viewer-path')).toHaveText('src/utils/format.ts');
  await page.goBack();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(page.locator('.search-overlay')).toHaveCount(0);
});

test('shows matching file names in repo search', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Search repo');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill('timers');
  const status = page.locator('.search-status');
  await expect(status).toContainText('2 file names · 1 result in 1 file');
  const names = page.locator('.file-result');
  await expect(names).toHaveCount(2);
  await expect(names.first()).toContainText('timers.ts');
  await expect(names.first().locator('mark')).toHaveText('timers');
  await expect(page.locator('.result-row')).toHaveCount(3);
  await names.filter({ hasText: 'timers.md' }).tap();
  await expect(page.locator('.viewer-path')).toHaveText('docs/timers.md');
  await expect(page.locator('.viewer .ln-target')).toHaveCount(0);
});
