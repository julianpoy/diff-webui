import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  closeSheet,
  commentOnSelection,
  fileSection,
  headerOffset,
  moreMenu,
  openApp,
  openSettings,
} from './helpers.ts';

const fixture = resolve('.tmp/e2e-readonly/demo-app');
const notes = 'docs/notes with spaces.md';
const originals = new Map<string, string>();

function append(path: string, text: string) {
  const full = resolve(fixture, path);
  const before = readFileSync(full, 'utf8');
  if (!originals.has(full)) originals.set(full, before);
  writeFileSync(full, before + text);
}

async function setOnlyNew(page: Page, on: boolean) {
  await openSettings(page);
  await page
    .getByRole('checkbox', { name: /Show only new changes/ })
    .setChecked(on);
  await closeSheet(page);
}

async function markViewed(page: Page, path: string) {
  const saved = page.waitForResponse((response) =>
    response.url().includes('/api/snapshot'),
  );
  await fileSection(page, path).locator('.viewed-toggle').click();
  await saved;
}

async function refresh(page: Page) {
  const loaded = page.waitForResponse((response) =>
    response.url().includes('/api/diff?'),
  );
  await page.getByRole('button', { name: /^Refresh/ }).click();
  await loaded;
}

test.afterEach(() => {
  for (const [path, content] of originals) writeFileSync(path, content);
  originals.clear();
});

test('shows only new changes by default when the setting is on', async ({
  page,
}) => {
  await openApp(page);
  await setOnlyNew(page, true);
  await markViewed(page, notes);
  append(notes, 'A third line.\n');
  await refresh(page);
  const section = fileSection(page, notes);
  const banner = section.locator('.file-banner');
  await expect(banner).toContainText('Showing only the changes since');
  await expect(section.locator('.ln-del')).toHaveCount(0);
  await expect(section.locator('.ln-add')).toHaveText([/A third line\./]);

  await section.getByRole('button', { name: 'Show all changes' }).click();
  await expect(banner).toContainText('Changed since you marked it as viewed');
  await expect(section.locator('.ln-del')).toHaveCount(1);
  await expect(section.locator('.ln-add')).toHaveCount(2);

  append(notes, 'A fourth line.\n');
  await refresh(page);
  await expect(banner).toContainText('Showing only the changes since');
  await expect(section.locator('.ln-add')).toHaveCount(2);
  await expect(section.locator('.ln-add').last()).toContainText(
    'A fourth line.',
  );

  await page.reload();
  await expect(banner).toContainText('Showing only the changes since');
  await expect(section.locator('.ln-del')).toHaveCount(0);
  await expect(section.locator('.ln-add')).toHaveCount(2);
});

test('switches the open files when the setting changes', async ({ page }) => {
  await openApp(page);
  await markViewed(page, notes);
  append(notes, 'A third line.\n');
  await refresh(page);
  const section = fileSection(page, notes);
  await expect(section.locator('.ln-add')).toHaveCount(2);
  await setOnlyNew(page, true);
  await expect(section.locator('.ln-add')).toHaveText([/A third line\./]);
  await setOnlyNew(page, false);
  await expect(section.locator('.ln-del')).toHaveCount(1);
  await expect(section.locator('.ln-add')).toHaveCount(2);
});

test('shows the full diff when the new changes cannot load', async ({
  page,
}) => {
  await openApp(page);
  await setOnlyNew(page, true);
  await markViewed(page, notes);
  let requests = 0;
  await page.route('**/api/since-viewed?*', async (route) => {
    requests++;
    await route.fulfill({ status: 404, json: { error: 'Not saved' } });
  });
  append(notes, 'A third line.\n');
  await refresh(page);
  const section = fileSection(page, notes);
  await expect(section.locator('.ln-del')).toHaveCount(1);
  await expect(section.locator('.ln-add')).toHaveCount(2);
  await expect(page.locator('.toast')).toHaveCount(0);
  expect(requests).toBe(1);
  await section.getByRole('button', { name: 'Show only new changes' }).click();
  await expect(page.locator('.toast')).toContainText('Not saved');
  await page.unroute('**/api/since-viewed?*');
  await section.getByRole('button', { name: 'Show only new changes' }).click();
  await expect(section.locator('.ln-add')).toHaveText([/A third line\./]);
});

test('keeps generated files hidden and shows large ones', async ({ page }) => {
  await openApp(page);
  await setOnlyNew(page, true);
  await markViewed(page, 'data/big.txt');
  await markViewed(page, 'pnpm-lock.yaml');
  append('data/big.txt', 'one more line\n');
  append('pnpm-lock.yaml', '\n  extra@1.0.0: {}\n');
  await refresh(page);
  await expect(fileSection(page, 'data/big.txt').locator('.ln-add')).toHaveText(
    /one more line/,
  );
  const lockfile = fileSection(page, 'pnpm-lock.yaml');
  await expect(lockfile.locator('.file-notice')).toContainText(
    'Generated file. The diff is not shown by default.',
  );
  await lockfile.getByRole('button', { name: 'Load diff' }).click();
  await expect(lockfile.locator('.file-banner')).toContainText(
    'Showing only the changes since',
  );
  await expect(lockfile.locator('.ln-add').last()).toContainText('extra@1.0.0');
  await expect(lockfile.locator('.ln-del')).toHaveCount(0);
});

test('loads the new changes of many files a few at a time', async ({
  page,
}) => {
  const paths = [
    'README.md',
    'app/models.py',
    notes,
    'src/indent.ts',
    'src/server.ts',
    'src/timers.ts',
    'src/new-feature.ts',
  ];
  await openApp(page);
  await setOnlyNew(page, true);
  const saved = page.waitForResponse((response) =>
    response.url().includes('/api/snapshot'),
  );
  await moreMenu(page, 'Mark all as viewed');
  await saved;
  for (const path of paths) append(path, 'one more line\n');
  let active = 0;
  let most = 0;
  let requests = 0;
  await page.route('**/api/since-viewed?*', async (route) => {
    requests++;
    active++;
    most = Math.max(most, active);
    await new Promise((done) => setTimeout(done, 100));
    active--;
    await route.continue();
  });
  await refresh(page);
  for (const path of paths) {
    const section = fileSection(page, path);
    await expect(section).not.toHaveClass(/collapsed/);
    await expect(section.locator('.ln-add')).toHaveText([/one more line/]);
  }
  expect(requests).toBe(paths.length);
  expect(most).toBe(4);
});

test('keeps the same line on screen while new changes load', async ({
  page,
}) => {
  await openApp(page);
  await markViewed(page, 'app/models.py');
  append('app/models.py', 'one more line\n'.repeat(30));
  await refresh(page);
  const models = fileSection(page, 'app/models.py');
  await expect(models.locator('.ln-add').nth(29)).toBeAttached();
  const row = fileSection(page, 'src/server.ts').locator(
    '.ln[data-side="new"][data-line="12"]',
  );
  const top = () =>
    row.evaluate((element) => element.getBoundingClientRect().top);
  await row.evaluate(
    (element, offset) => {
      const target = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, target - offset - 66);
    },
    await headerOffset(page),
  );
  await page.waitForTimeout(150);
  const before = await top();
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/api/since-viewed?*', async (route) => {
    await held;
    await route.continue();
  });
  await setOnlyNew(page, true);
  await expect(models.locator('.file-notice')).toHaveText(
    'Loading new changes…',
  );
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(4);
  release();
  await expect(models.locator('.ln-add')).toHaveCount(30);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(4);
});

test('keeps the changed file on screen when the line you read is hidden', async ({
  page,
}) => {
  append('app/models.py', 'seen line\n'.repeat(60));
  await openApp(page);
  await markViewed(page, 'app/models.py');
  append('app/models.py', 'one more line\n');
  await refresh(page);
  const models = fileSection(page, 'app/models.py');
  const row = models.locator('.ln', { hasText: 'seen line' }).nth(40);
  await row.evaluate(
    (element, offset) => {
      const target = element.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, target - offset - 66);
    },
    await headerOffset(page),
  );
  await page.waitForTimeout(150);
  await setOnlyNew(page, true);
  await expect(models.locator('.ln-add')).toHaveText([/one more line/]);
  await expect(models.locator('.ln-add')).toBeInViewport();
});

test('shows all changes to jump to a comment on a hidden line', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await section.locator('.ln[data-line="12"][data-side="new"] .gutter').tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill('Drop this line.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await setOnlyNew(page, true);
  await markViewed(page, 'src/server.ts');
  append('src/server.ts', 'export const extra = true;\n');
  await refresh(page);
  await expect(section.locator('.ln-add')).toHaveText([/extra = true/]);
  await expect(section.locator('.comment-card')).toHaveCount(0);
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.locator('.review-item').click();
  await expect(section.locator('.comment-card')).toBeInViewport();
  await expect(
    section.getByRole('button', { name: 'Show only new changes' }),
  ).toBeVisible();
});
