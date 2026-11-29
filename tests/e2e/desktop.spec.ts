import { expect, test, type Locator, type Page } from '@playwright/test';
import { closeSheet, fileSection, openApp, openSettings } from './helpers.ts';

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
  await changed.locator('.ln-del .gutter').click();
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
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
  );
  await expect(page.locator('.composer-hint:visible')).toHaveText(
    'Drag over line numbers or click another one to select a range.',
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
  await expect(page.locator('.composer-label')).toHaveText(
    new RegExp(`^Comment on removed line ${line}`),
  );
  await expect(section.locator('.ln-selected')).toHaveCount(1);
});

test('still selects a range with two clicks', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await newLine(section, 12).last().click();
  await newLine(section, 14).last().click();
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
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
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(before + 600);
  await page.mouse.up();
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
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(before - 600);
  await page.mouse.up();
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
  await expect(page.locator('.composer-label')).toContainText(
    'Comment on lines 12 to 14',
  );
});
