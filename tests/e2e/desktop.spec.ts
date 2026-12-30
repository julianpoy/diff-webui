import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  closeSheet,
  commentOnSelection,
  expectStickyFilter,
  fileSection,
  openApp,
  openSettings,
} from './helpers.ts';

test('keeps the sidebar open on wide screens', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.drawer.persistent')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Open files and worktrees' }),
  ).toBeHidden();
  await expect(
    fileSection(page, 'src/server.ts').locator('.two-gutters'),
  ).toHaveCount(1);
  await expect(
    fileSection(page, 'src/server.ts').locator('.viewed-label'),
  ).toBeVisible();
});

test('keeps the file filter at the top of the sidebar', async ({ page }) => {
  await openApp(page);
  await expectStickyFilter(page);
});

test('supports keyboard navigation', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('j');
  await expect(page.locator('.drawer .file-row.active')).toContainText(
    'models.py',
  );
  await page.keyboard.press('v');
  await expect(fileSection(page, 'app/models.py')).toHaveClass(/collapsed/);
  await page.keyboard.press('j');
  await expect(page.locator('.drawer .file-row.active')).toContainText(
    'icon.svg',
  );
});

test('shows a split view side by side', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Split' }).click();
  await page.keyboard.press('Escape');
  const server = fileSection(page, 'src/server.ts');
  const changed = server.locator('.split-row', { hasText: 'retries' });
  await expect(changed.locator('.ln-del')).toContainText('retries: 3');
  await expect(changed.locator('.ln-add')).toContainText('retries: 5');
  await expect(server.locator('.split-row .ln-empty').first()).toBeVisible();
  const gutter = changed.locator('.ln-del .gutter');
  await gutter.click();
  const add = page.getByRole('button', { name: 'Comment on selected lines' });
  const gutterBox = await gutter.boundingBox();
  const addBox = await add.boundingBox();
  if (!gutterBox || !addBox) throw new Error('Missing box');
  expect(Math.abs(addBox.y - gutterBox.y)).toBeLessThan(2);
  expect(addBox.x).toBeGreaterThan(gutterBox.x);
  expect(addBox.x).toBeLessThan(gutterBox.x + gutterBox.width + 4);
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on removed line 28',
  );
});

async function center(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function drag(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const start = await center(from);
  const end = await center(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
}

function newLine(section: Locator, line: number) {
  return section.locator(`.ln[data-side="new"][data-line="${line}"] .gutter`);
}

test('selects a range by dragging down the line numbers', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await drag(page, newLine(section, 12).last(), newLine(section, 14).last());
  await expect(section.locator('.ln-selected')).toHaveCount(3);
  await expect(page.locator('.composer')).toHaveCount(0);
  await page.mouse.up();
  await expect(section.locator('.ln-selected')).toHaveCount(3);
  await expect(page.locator('.composer')).toHaveCount(0);
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
  );
  await expect(page.locator('.composer-hint:visible')).toHaveText(
    'Shift+click or drag line numbers to change the range.',
  );
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
  await page.locator('.composer textarea').fill('Check these lines.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(section.locator('.comment-card')).toContainText(
    'Check these lines.',
  );
  await expect(section.locator('.gutter.has-comment')).toHaveCount(3);
});

test('selects a range by dragging up into the code', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await newLine(section, 14).last().scrollIntoViewIfNeeded();
  const start = await center(newLine(section, 14).last());
  const end = await center(
    section.locator('.ln[data-side="new"][data-line="12"] .code'),
  );
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x + 200, end.y, { steps: 8 });
  await page.mouse.up();
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
  );
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
});

test('keeps a drag on the side where it started', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  const removed = section.locator('.ln-del').first();
  const line = await removed.getAttribute('data-line');
  await drag(
    page,
    removed.locator('.gutter').first(),
    newLine(section, 14).last(),
  );
  await page.mouse.up();
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toHaveText(
    new RegExp(`^Comment on removed line ${line}`),
  );
  await expect(section.locator('.ln-selected')).toHaveCount(1);
});

test('selects lines with click and shift click', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await newLine(section, 12).last().click();
  await expect(section.locator('.ln-selected')).toHaveCount(1);
  await expect(page.locator('.composer')).toHaveCount(0);
  await newLine(section, 14)
    .last()
    .click({ modifiers: ['Shift'] });
  await expect(section.locator('.ln-selected')).toHaveCount(3);
  await newLine(section, 13).last().click();
  await expect(section.locator('.ln-selected')).toHaveCount(1);
  await newLine(section, 12)
    .last()
    .click({ modifiers: ['Shift'] });
  await expect(section.locator('.ln-selected')).toHaveCount(2);
  expect(await page.evaluate(() => getSelection()?.toString() ?? '')).toBe('');
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 13',
  );
  await newLine(section, 14)
    .last()
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 13 to 14',
  );
});

test('clears a selection with escape or a second click', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await newLine(section, 12).last().click();
  await expect(section.locator('.ln-selected')).toHaveCount(1);
  await newLine(section, 12).last().click();
  await expect(section.locator('.ln-selected')).toHaveCount(0);
  await newLine(section, 12).last().click();
  await page.keyboard.press('Escape');
  await expect(section.locator('.ln-selected')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Comment on selected lines' }),
  ).toHaveCount(0);
});

test('comments on one line from the hover button', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  const row = section.locator('.ln[data-side="new"][data-line="13"]');
  await row.scrollIntoViewIfNeeded();
  await row.hover();
  await row.getByRole('button', { name: 'Comment on this line' }).click();
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on line 13',
  );
});

test('cancels a drag with Escape', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await drag(page, newLine(section, 12).last(), newLine(section, 14).last());
  await expect(section.locator('.ln-selected')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(section.locator('.ln-selected')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.composer')).toHaveCount(0);
});

test('scrolls while a drag is held at the bottom edge', async ({ page }) => {
  await openApp(page);
  const big = fileSection(page, 'data/big.txt');
  await big.getByRole('button', { name: 'Load diff' }).click();
  const first = big
    .locator('.ln[data-side="new"][data-line="1"] .gutter')
    .last();
  await first.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  const start = await center(first);
  const height = page.viewportSize()?.height ?? 900;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, height - 4, { steps: 8 });
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 15000 })
    .toBeGreaterThan(before + 600);
  await page.mouse.up();
  await commentOnSelection(page);
  const label = (await page.locator('.composer-label').textContent()) ?? '';
  const match = /lines 1 to (\d+)/.exec(label);
  expect(Number(match?.[1] ?? 0)).toBeGreaterThan(40);
});

test('scrolls up while a drag is held under the file header', async ({
  page,
}) => {
  await openApp(page);
  const big = fileSection(page, 'data/big.txt');
  await big.getByRole('button', { name: 'Load diff' }).click();
  const middle = big
    .locator('.ln[data-side="new"][data-line="300"] .gutter')
    .last();
  await middle.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => window.scrollY);
  const start = await center(middle);
  const header = await big.locator('.file-header').boundingBox();
  if (!header) throw new Error('File header has no box');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, header.y + header.height + 4, { steps: 8 });
  await expect
    .poll(() => page.evaluate(() => window.scrollY), { timeout: 15000 })
    .toBeLessThan(before - 600);
  await page.mouse.up();
  await commentOnSelection(page);
  const label = (await page.locator('.composer-label').textContent()) ?? '';
  const match = /lines (\d+) to 300/.exec(label);
  expect(Number(match?.[1] ?? 300)).toBeLessThan(260);
});

test('drags in the split view', async ({ page }) => {
  await openApp(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Split' }).click();
  await closeSheet(page);
  const section = fileSection(page, 'src/server.ts');
  await drag(page, newLine(section, 12), newLine(section, 14).last());
  await page.mouse.up();
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
  );
});

async function focusPage(page: Page) {
  await page.locator('.summary-strip').click();
}

test('finds in the diff with the keyboard', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('ControlOrMeta+f');
  const input = page.getByRole('searchbox', { name: 'Find in diff' });
  await expect(input).toBeFocused();
  await input.fill('retries');
  const count = page.locator('.find-bar .find-count');
  await expect(count).toHaveText('1 of 2');
  await input.press('Enter');
  await expect(count).toHaveText('2 of 2');
  await input.press('Shift+Enter');
  await expect(count).toHaveText('1 of 2');
  await focusPage(page);
  await page.keyboard.press('n');
  await expect(count).toHaveText('2 of 2');
  await page.keyboard.press('Shift+N');
  await expect(count).toHaveText('1 of 2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.find-bar')).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('retries');
});

test('opens repo search with space s g and the file finder with space s f', async ({
  page,
}) => {
  await openApp(page);
  await focusPage(page);
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press(' ');
  await page.keyboard.press('s');
  await page.keyboard.press('g');
  const input = page.getByRole('searchbox', {
    name: 'Search text in the repo',
  });
  await expect(input).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await input.fill('timeout');
  await expect(page.locator('.result-row')).toHaveCount(3);
  await expect(page.locator('.preview-title')).toHaveText('src/server.ts:30');
  await expect(page.locator('.preview .ln-target')).toContainText('timeoutMs');
  await input.press('ArrowDown');
  await input.press('Control+n');
  await expect(page.locator('.preview-title')).toHaveText('src/timers.ts:3');
  await input.press('Control+p');
  await expect(page.locator('.preview-title')).toHaveText('src/timers.ts:2');
  await input.press('Enter');
  await expect(page.locator('.viewer .ln-target')).toHaveAttribute(
    'data-line',
    '2',
  );
  await expect(page.locator('.viewer-subtitle')).toContainText(
    'Changed in this diff',
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.viewer')).toHaveCount(0);
  await focusPage(page);
  await page.keyboard.press(' ');
  await page.keyboard.press('s');
  await page.keyboard.press('f');
  await expect(
    page.getByRole('searchbox', { name: 'Find a file by name' }),
  ).toBeFocused();
});

test('shows no comment button in the search preview', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Control+Shift+F');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill('timeout');
  const line = page.locator('.preview .ln-target');
  await line.hover();
  await expect(line).toContainText('timeoutMs');
  await expect(page.locator('.preview .line-add')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.locator('.viewer .ln-target').hover();
  await expect(page.locator('.viewer .line-add')).toHaveCount(1);
});

test('scrolls the page when space is pressed on its own', async ({ page }) => {
  await openApp(page);
  await focusPage(page);
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press(' ');
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before + 300);
});

test('shows changes for a viewer file that is in the diff', async ({
  page,
}) => {
  await openApp(page);
  await focusPage(page);
  await page.keyboard.press('s');
  await page.keyboard.press('g');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill('clearTimeout');
  await page.locator('.result-row').first().click();
  await expect(page.locator('.viewer')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(
    page.getByRole('searchbox', { name: 'Find in file' }),
  ).toBeFocused();
  await expect(page.locator('.find-bar')).toHaveCount(1);
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(
    fileSection(page, 'src/timers.ts').locator(
      '.ln[data-side="new"][data-line="3"]',
    ),
  ).toBeInViewport();
});

test('shows changes after opening one file from another', async ({ page }) => {
  await openApp(page);
  await page.getByLabel('Filter files').fill('format');
  await page.locator('.other-files .file-row').first().click();
  await expect(page.locator('.viewer-subtitle')).toContainText(
    'Not in this diff',
  );
  await page.keyboard.press(' ');
  await page.keyboard.press('s');
  await page.keyboard.press('g');
  const input = page.getByRole('searchbox', {
    name: 'Search text in the repo',
  });
  await input.fill('clearTimeout');
  await expect(page.locator('.result-row')).toHaveCount(1);
  await input.press('Enter');
  await expect(page.locator('.viewer-subtitle')).toContainText(
    'Changed in this diff',
  );
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(page).not.toHaveURL(/file=/);
  await expect(
    fileSection(page, 'src/timers.ts').locator(
      '.ln[data-side="new"][data-line="3"]',
    ),
  ).toBeInViewport();
  await page.goBack();
  await expect(page.locator('.viewer-path')).toHaveText('src/timers.ts');
  await page.goBack();
  await expect(page.locator('.viewer-subtitle')).toContainText(
    'Not in this diff',
  );
});

test('drags line numbers in the file viewer', async ({ page }) => {
  await openApp(page);
  await page.getByLabel('Filter files').fill('format');
  await page.locator('.other-files .file-row').first().click();
  const viewer = page.locator('.viewer');
  await drag(
    page,
    viewer.locator('.ln[data-line="1"] .gutter'),
    viewer.locator('.ln[data-line="3"] .gutter'),
  );
  await page.mouse.up();
  await commentOnSelection(page);
  await expect(viewer.locator('.composer-label')).toContainText(
    'Comment on lines 1 to 3',
  );
});

test('moves through the file tree with vim keys and arrow keys', async ({
  page,
}) => {
  await openApp(page);
  await page.locator('.drawer .file-row', { hasText: 'timers.ts' }).click();
  await expect(page.locator('.drawer .file-row.active')).toContainText(
    'timers.ts',
  );
  await page.keyboard.press(' ');
  await page.keyboard.press('t');
  const tree = page.getByRole('tree', { name: 'All files' });
  const focused = tree.locator('.tree-row.focused');
  await expect(focused).toBeFocused();
  const start = (await focused.textContent()) ?? '';
  await page.keyboard.press('j');
  await expect(focused).not.toHaveText(start);
  await page.keyboard.press('ArrowUp');
  await expect(focused).toHaveText(start);
  await page.keyboard.press('h');
  await expect(focused).toContainText('src');
  await page.keyboard.press('ArrowLeft');
  await expect(focused).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('l');
  await expect(focused).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(focused).toContainText('modern');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(focused).toContainText('new-name.ts');
  await page.keyboard.press('Enter');
  await expect(tree).toHaveCount(0);
  await expect(
    fileSection(page, 'src/modern/new-name.ts').locator('.file-header'),
  ).toBeInViewport();
  await page.keyboard.press('ControlOrMeta+Shift+E');
  await expect(tree).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tree).toHaveCount(0);
});

test('offers regular shortcuts next to the vim ones', async ({ page }) => {
  await openApp(page);
  await focusPage(page);
  await page.keyboard.press('ControlOrMeta+Shift+F');
  await expect(
    page.getByRole('searchbox', { name: 'Search text in the repo' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+p');
  await expect(
    page.getByRole('searchbox', { name: 'Find a file by name' }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await focusPage(page);
  const active = page.locator('.drawer .file-row.active');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(active).toContainText('models.py');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(active).toContainText('icon.svg');
  await page.keyboard.press('Alt+ArrowUp');
  await expect(active).toContainText('models.py');
  await page.keyboard.press('ControlOrMeta+f');
  await page.getByRole('searchbox', { name: 'Find in diff' }).fill('retries');
  const count = page.locator('.find-bar .find-count');
  await expect(count).toHaveText('1 of 2');
  await focusPage(page);
  await page.keyboard.press('F3');
  await expect(count).toHaveText('2 of 2');
  await page.keyboard.press('Shift+F3');
  await expect(count).toHaveText('1 of 2');
  await page.keyboard.press('ControlOrMeta+g');
  await expect(count).toHaveText('2 of 2');
  await page.keyboard.press('ControlOrMeta+Shift+G');
  await expect(count).toHaveText('1 of 2');
});

test('moves through file history with vim keys and arrow keys', async ({
  page,
}) => {
  await openApp(page);
  const url = new URL(page.url());
  url.searchParams.set('file', 'src/utils/format.ts');
  await page.goto(url.toString());
  await page.getByRole('button', { name: 'File history' }).click();
  const panel = page.getByRole('dialog', { name: 'File history' });
  const rows = panel.locator('.commit-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('j');
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(2)).toBeFocused();
  await page.keyboard.press('k');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.viewer-subtitle')).toContainText('At commit');
  await page.getByRole('button', { name: 'File history' }).click();
  await expect(panel.locator('.commit-row.selected')).toContainText(
    'feat: add percent formatter',
  );
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.locator('.viewer')).toBeVisible();
});

function lineTop(page: Page, selector: string) {
  return page
    .locator(selector)
    .evaluate((element) => Math.round(element.getBoundingClientRect().top));
}

async function searchAndOpen(page: Page, query: string) {
  await page.keyboard.press('Control+Shift+F');
  await page
    .getByRole('searchbox', { name: 'Search text in the repo' })
    .fill(query);
  await expect(page.locator('.search-spinner')).toHaveCount(0);
  await page.locator('.result-row').first().click();
  await expect(page.locator('.search-overlay')).toHaveCount(0);
}

test('goes back to the same place in the diff and in open files', async ({
  page,
}) => {
  await openApp(page);
  const diffLine =
    '.file[data-path="app/models.py"] .ln[data-side="new"][data-line="225"]';
  await page
    .locator(diffLine)
    .evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const diffTop = await lineTop(page, diffLine);

  await searchAndOpen(page, 'function_70');
  const viewerLine = '.viewer .ln[data-line="150"]';
  await expect(page.locator('.viewer .ln-target')).toBeInViewport();
  await page
    .locator(viewerLine)
    .evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const viewerTop = await lineTop(page, viewerLine);

  await searchAndOpen(page, 'retries: 5');
  await expect(page.locator('.viewer-path')).toHaveText('src/server.ts');
  await page.getByRole('button', { name: 'Show changes' }).click();
  await expect(
    page.locator('.file[data-path="src/server.ts"] .ln[data-line="29"]').last(),
  ).toBeInViewport();

  await page.goBack();
  await expect(page.locator('.viewer-path')).toHaveText('src/server.ts');
  await page.goBack();
  await expect(page.locator('.viewer-path')).toHaveText('app/models.py');
  await expect.poll(() => lineTop(page, viewerLine)).toBe(viewerTop);
  await page.goBack();
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect.poll(() => lineTop(page, diffLine)).toBe(diffTop);
  await page.goForward();
  await expect(page.locator('.viewer-path')).toHaveText('app/models.py');
  await expect.poll(() => lineTop(page, viewerLine)).toBe(viewerTop);
});

test('goes back after a jump from the file list', async ({ page }) => {
  await openApp(page);
  const line =
    '.file[data-path="app/models.py"] .ln[data-side="new"][data-line="225"]';
  await page
    .locator(line)
    .evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const top = await lineTop(page, line);
  const jump = page.locator('.drawer .file-row', { hasText: 'timers.ts' });
  const header = fileSection(page, 'src/timers.ts').locator('.file-header');
  await jump.click();
  await expect(header).toBeInViewport();
  await expect(page.locator('.file-row.active')).toContainText('timers.ts');
  await jump.click();
  await page.goBack();
  await expect.poll(() => lineTop(page, line)).toBe(top);
  await page.goForward();
  await expect(header).toBeInViewport();
});

test('marks a file as viewed from the file viewer', async ({ page }) => {
  await openApp(page);
  await searchAndOpen(page, 'retries: 5');
  const viewer = page.locator('.viewer');
  const viewed = viewer.getByLabel('Mark src/server.ts as viewed');
  const row = page.locator('.drawer .file-row', { hasText: 'server.ts' });
  await expect(viewed).not.toBeChecked();
  await viewer.locator('.viewed-toggle').click();
  await expect(viewed).toBeChecked();
  await expect(row).toHaveClass(/viewed/);
  await page.keyboard.press('v');
  await expect(viewed).not.toBeChecked();
  await page.keyboard.press('v');
  await page.getByRole('button', { name: 'Close file' }).click();
  await expect(fileSection(page, 'src/server.ts')).toHaveClass(/collapsed/);

  await page.locator('#file-filter').fill('format');
  await page.locator('.other-files .file-row').first().click();
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.viewed-toggle')).toHaveCount(0);
});

test('shows added and removed lines in the file viewer', async ({ page }) => {
  await openApp(page);
  await searchAndOpen(page, 'retries: 5');
  const viewer = page.locator('.viewer');
  await expect(viewer.locator('.viewer-subtitle')).toContainText(
    'Changed in this diff',
  );
  await expect(viewer.getByRole('img', { name: 'Modified' })).toBeVisible();
  const line = viewer.locator('.ln[data-line="29"]');
  await expect(line).toHaveClass(/ln-add/);
  const removed = line.locator('xpath=preceding-sibling::*[1]');
  await expect(removed).toHaveClass(/ln-del/);
  await expect(removed).toContainText('retries: 3');
  await expect(removed.locator('.gutter')).toHaveText('28');
  await expect(viewer.locator('.ln-del')).toHaveCount(2);

  const toggle = viewer.getByRole('button', { name: 'Highlight changes' });
  await toggle.click();
  await expect(viewer.locator('.ln-add, .ln-del')).toHaveCount(0);
  await expect(page).toHaveURL(/plain=1/);
  await toggle.click();
  await expect(line).toHaveClass(/ln-add/);
  await page.getByRole('button', { name: 'Close file' }).click();

  await page
    .getByRole('button', { name: 'More actions for src/new-feature.ts' })
    .click();
  await page.getByRole('menuitem', { name: 'View file' }).click();
  await expect(viewer.locator('.viewer-subtitle')).toContainText(
    'New in this diff',
  );
  await expect(viewer.locator('.ln-add')).toHaveCount(0);
  await toggle.click();
  await expect(viewer.locator('.ln-add')).toHaveCount(8);
});

test('keeps the same line on screen when changes are hidden in a file', async ({
  page,
}) => {
  await openApp(page);
  await searchAndOpen(page, 'function_70');
  const target = page.locator('.viewer .ln-target');
  await expect(target).toBeInViewport();
  await expect(page.locator('.viewer .ln-del')).toHaveCount(2);
  const top = await lineTop(page, '.viewer .ln-target');
  await page.getByRole('button', { name: 'Highlight changes' }).click();
  await expect(page.locator('.viewer .ln-del')).toHaveCount(0);
  const after = await lineTop(page, '.viewer .ln-target');
  expect(Math.abs(after - top)).toBeLessThanOrEqual(1);
});

test('shows changed lines of a file whose diff is not loaded', async ({
  page,
}) => {
  await openApp(page);
  await searchAndOpen(page, 'pkg-100@');
  const target = page.locator('.viewer .ln-target');
  await expect(target).toContainText('pkg-100@');
  await expect(target).toHaveClass(/ln-add/);
  await expect(target).toBeInViewport();
  await expect(fileSection(page, 'pnpm-lock.yaml')).toContainText(
    'Generated file',
  );
});

test('reveals the current file in the file list', async ({ page }) => {
  await openApp(page);
  const list = page.locator('.drawer');
  const active = list.locator('.file-row.active');
  const folder = list.getByRole('button', { name: 'src', exact: true });
  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight }),
  );
  await expect(active).toContainText('timers.ts');
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(folder).toHaveAttribute('aria-expanded', 'true');

  await folder.click();
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await expect(active).toHaveCount(0);

  await searchAndOpen(page, 'function_70');
  await expect(active).toContainText('models.py');
  await expect(active).toBeInViewport({ ratio: 1 });
  await searchAndOpen(page, 'toFixed');
  await expect(active).toHaveCount(0);
});

test('shows a file in the file list from its menu', async ({ page }) => {
  await openApp(page);
  const row = page.locator('.drawer .file-row', { hasText: 'windows.txt' });
  await expect(row).not.toBeInViewport();
  await page.locator('#file-filter').fill('README');
  await page
    .getByRole('button', { name: 'More actions for src/windows.txt' })
    .click();
  await page.getByRole('menuitem', { name: 'Show in file list' }).click();
  await expect(page.locator('#file-filter')).toHaveValue('');
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row).toBeFocused();
});

test('finds files by name with a preview', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Control+p');
  const input = page.getByRole('searchbox', { name: 'Find a file by name' });
  const rows = page.locator('.file-result');
  await expect(rows.first()).toContainText('models.py');
  await expect(rows.first().locator('.stat-add')).toHaveText('+4');
  await expect(page.locator('.preview .ln').first()).toContainText(
    'def helper',
  );
  await expect(page.locator('.preview .ln-target')).toHaveCount(0);
  await expect(rows.filter({ hasText: '.gitignore' })).toHaveCount(1);

  await input.fill('utfmt');
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('mark')).toHaveText(['f', 'm', 't', 'ut']);
  await expect(page.locator('.preview-title')).toHaveText(
    'src/utils/format.ts',
  );
  await input.press('Enter');
  await expect(page.locator('.search-overlay')).toHaveCount(0);
  await expect(page.locator('.viewer-path')).toHaveText('src/utils/format.ts');

  await page.keyboard.press('Control+p');
  await input.fill('timers');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('.search-spinner')).toHaveCount(0);
  await input.press('ArrowDown');
  await input.press('ArrowUp');
  await input.press('Enter');
  await expect(page.locator('.viewer')).toHaveCount(0);
  await expect(
    fileSection(page, 'src/timers.ts').locator('.file-header'),
  ).toBeInViewport();
  await page.goBack();
  await expect(page.locator('.viewer-path')).toHaveText('src/utils/format.ts');
  await page.goBack();
  await expect(page.locator('.viewer')).toHaveCount(0);
});
