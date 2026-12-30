import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';
import {
  commentOnSelection,
  fileSection,
  headerOffset,
  longPath,
  openApp,
  openDrawer,
} from './helpers.ts';

const fixture = resolve('.tmp/e2e-readonly/demo-app');

function rowBefore(separator: Locator) {
  return separator.locator('xpath=preceding-sibling::*[1]');
}

function rowAfter(separator: Locator) {
  return separator.locator('xpath=following-sibling::*[1]');
}

test('shows every changed file with its status', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.topbar-branch')).toHaveText('feat/timers');
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'All uncommitted changes',
  );
  await expect(page.locator('.file')).toHaveCount(17);
  await expect(
    fileSection(page, 'src/remove-me.js').locator('.status-deleted'),
  ).toBeVisible();
  await expect(
    fileSection(page, 'src/new-feature.ts').locator('.status-untracked'),
  ).toBeVisible();
  await expect(
    fileSection(page, 'src/modern/new-name.ts').locator('.status-renamed'),
  ).toBeVisible();
  await expect(
    fileSection(page, 'src/server.ts').locator('.ln-add').first(),
  ).toContainText('statusCode');
});

test('scrolls long file paths to the end by default', async ({ page }) => {
  await openApp(page);
  const scroller = fileSection(page, longPath).locator('.path-scroll');
  await scroller.scrollIntoViewIfNeeded();
  const metrics = await scroller.evaluate((element) => ({
    left: element.scrollLeft,
    max: element.scrollWidth - element.clientWidth,
  }));
  expect(metrics.max).toBeGreaterThan(0);
  expect(Math.abs(metrics.left - metrics.max)).toBeLessThanOrEqual(1);
  await expect(scroller).toHaveClass(/fade-left/);
});

test('collapses a file when it is marked as viewed and remembers it', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  await expect(section.locator('.hunks')).toBeVisible();
  await section.locator('.viewed-toggle').click();
  await expect(section).toHaveClass(/collapsed/);
  await expect(section.locator('.hunks')).toHaveCount(0);
  await expect(page.locator('.topbar-viewed')).toHaveText('1 / 17 viewed');
  await page.reload();
  await expect(fileSection(page, 'app/models.py')).toHaveClass(/collapsed/);
  await fileSection(page, 'app/models.py').locator('.viewed-toggle').click();
  await expect(
    fileSection(page, 'app/models.py').locator('.hunks'),
  ).toBeVisible();
});

test('keeps the next file in view when a stuck header is checked', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  await page.evaluate(() => window.scrollTo(0, 500));
  const offset = await headerOffset(page);
  await section.locator('.viewed-toggle').click();
  await expect(section).toHaveClass(/collapsed/);
  const top = await section.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  expect(Math.abs(top - offset)).toBeLessThanOrEqual(2);
});

test('switches the comparison from the drawer', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  await page.locator('.layer-tile', { hasText: 'Unstaged' }).click();
  await page.locator('.layer-tile', { hasText: 'Untracked' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText('Staged changes');
  await expect(page.locator('.file')).toHaveCount(2);
  await page.locator('.layer-tile', { hasText: 'Commits' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch + staged vs origin/main',
  );
  await expect(page.locator('.commit-all')).toContainText(
    '3 ahead of origin/main',
  );
  await expect(page).toHaveURL(/layers=commits%2Cstaged/);
  await page.locator('.layer-tile', { hasText: 'Unstaged' }).click();
  await page.locator('.layer-tile', { hasText: /^Staged/ }).click();
  await expect(page.locator('.toast')).toContainText('must stay included');
});

test('lists files in the drawer and jumps to them', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  await expect(page.locator('.drawer .file-row')).toHaveCount(17);
  await expect(
    page
      .locator('.drawer .file-row', { hasText: 'remove-me.js' })
      .locator('.status-deleted'),
  ).toBeVisible();
  await page
    .locator('.drawer .file-row', { hasText: 'notes with spaces.md' })
    .click();
  await expect(page.locator('.drawer.open')).toHaveCount(0);
  const offset = await headerOffset(page);
  await expect
    .poll(async () =>
      fileSection(page, 'docs/notes with spaces.md').evaluate((element) =>
        Math.round(element.getBoundingClientRect().top),
      ),
    )
    .toBeLessThanOrEqual(Math.round(offset) + 2);
});

test('switches worktrees from the dropdown', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  await page.getByRole('button', { name: 'Select worktree' }).click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await page.getByRole('option', { name: /fix\/typo/ }).click();
  await expect(page.locator('.topbar-branch')).toHaveText('fix/typo');
  await expect(page.locator('.file')).toHaveCount(2);
  await expect(page).toHaveURL(/demo-app-feature/);
});

test('filters worktrees and opens the first match with enter', async ({
  page,
}) => {
  await openApp(page);
  await openDrawer(page);
  const picker = page.getByRole('button', { name: 'Select worktree' });
  await picker.click();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(2);
  const feature = options.filter({ hasText: 'feat/timers' });
  await expect(feature).toContainText('17 changed');
  await expect(feature).toContainText('3 unmerged');
  await expect(options.filter({ hasText: 'fix/typo' })).not.toContainText(
    'unmerged',
  );
  const filter = page.getByRole('searchbox', { name: 'Filter worktrees' });
  await filter.fill('nope');
  await expect(options).toHaveCount(0);
  await expect(page.locator('.worktree-list')).toContainText(
    'No worktrees match.',
  );
  await filter.fill('typo');
  await expect(options).toHaveCount(1);
  await filter.press('Enter');
  await expect(page.locator('.topbar-branch')).toHaveText('fix/typo');
});

test('selects lines with taps before commenting', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  const line = (number: number) =>
    section.locator(`.ln[data-line="${number}"][data-side="new"] .gutter`);
  await line(12).tap();
  await expect(section.locator('.ln-selected')).toHaveCount(1);
  await expect(page.locator('.composer')).toHaveCount(0);
  await line(14).tap();
  await expect(section.locator('.ln-selected')).toHaveCount(3);
  await line(13).tap();
  await expect(section.locator('.ln-selected')).toHaveCount(1);
  await line(13).tap();
  await expect(section.locator('.ln-selected')).toHaveCount(0);
  await line(12).tap();
  await commentOnSelection(page);
  await line(14).tap();
  await expect(page.locator('.composer-label')).toContainText('lines 12 to 14');
  await expect(page.locator('.composer-hint:visible')).toHaveText(
    'Tap another line number to change the range.',
  );
});

test('adds a comment on a range and exports the review', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await section.locator('.ln-add .gutter').first().tap();
  await section.locator('.ln[data-line="14"][data-side="new"] .gutter').tap();
  await commentOnSelection(page);
  await expect(page.locator('.composer-label')).toContainText('lines 12 to 14');
  await page
    .locator('.composer textarea')
    .fill('Drop the explicit status code.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(section.locator('.comment-card')).toContainText(
    'Drop the explicit status code.',
  );
  await expect(page.locator('.count-badge')).toHaveText('1');
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('button', { name: 'Markdown' }).click();
  const markdown = page.locator('.review-preview');
  await expect(markdown).toContainText('### `src/server.ts`');
  await expect(markdown).toContainText('**C1: Lines 12-14**');
  await expect(markdown).toContainText('+      response.statusCode = 200;');
  await expect(markdown).toContainText('Drop the explicit status code.');
});

test('suggests a change to the selected lines', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await section.locator('.ln[data-line="12"][data-side="new"] .gutter').tap();
  await commentOnSelection(page);
  await page.getByRole('button', { name: 'Suggest change' }).click();
  const area = page.locator('.composer textarea');
  await expect(area).toHaveValue(
    '```suggestion\n      response.statusCode = 200;\n```\n',
  );
  await area.fill(
    'Simpler:\n```suggestion\n      response.statusCode = 201;\n```',
  );
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const card = section.locator('.comment-card');
  await expect(card.locator('.comment-body')).toHaveText('Simpler:');
  await expect(card.locator('.suggestion-line.del')).toHaveText(
    '-      response.statusCode = 200;',
  );
  await expect(card.locator('.suggestion-line.add')).toHaveText(
    '+      response.statusCode = 201;',
  );
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('button', { name: 'Markdown' }).click();
  await expect(page.locator('.review-preview')).toContainText(
    'Suggested change: replace the lines shown above with exactly this:',
  );
});

test('reveals hidden context lines', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await expect(
    section.locator('.ln[data-line="1"][data-side="new"]'),
  ).toHaveCount(0);
  await section.getByRole('button', { name: 'Show 8 hidden lines' }).click();
  await expect(
    section.locator('.ln[data-line="1"][data-side="new"]'),
  ).toContainText('createServer');
  await expect(section.locator('.ln-expanded')).toHaveCount(8);
  await expect(section.locator('.hunk-row')).toHaveCount(1);
});

test('shows expanded lines on the side of the arrow that was used', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  const separator = section.locator('.hunk-row', { hasText: 'function_54' });
  await separator
    .getByRole('button', { name: 'Show more lines above this change' })
    .click();
  await expect(section.locator('.ln-expanded')).toHaveCount(20);
  await expect(separator).toContainText('@@ -202,27 +203,28 @@');
  await expect(rowAfter(separator)).toHaveAttribute('data-line', '203');
  await expect(rowBefore(separator)).toHaveAttribute('data-line', '49');

  await separator
    .getByRole('button', { name: 'Show more lines below the previous change' })
    .click();
  await expect(section.locator('.ln-expanded')).toHaveCount(40);
  await expect(rowAfter(separator)).toHaveAttribute('data-line', '203');
  await expect(rowBefore(separator)).toHaveAttribute('data-line', '69');
});

test('hides the separator once every line between two changes is shown', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  const separator = section.locator('.hunk-row', { hasText: 'function_54' });
  const up = separator.getByRole('button', {
    name: 'Show more lines above this change',
  });
  for (const first of ['203', '183', '163', '143', '123', '103', '83', '63']) {
    await up.click();
    await expect(rowAfter(separator)).toHaveAttribute('data-line', first);
  }
  await separator.getByRole('button', { name: 'Show 13 hidden lines' }).click();
  await expect(separator).toHaveCount(0);
  await expect(section.locator('.ln-expanded')).toHaveCount(173);
});

test('says so when hidden lines are no longer in the file', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  const separator = section.locator('.hunk-row', { hasText: 'function_54' });
  const path = `${fixture}/app/models.py`;
  const original = readFileSync(path, 'utf8');
  try {
    writeFileSync(path, 'def helper(value):\n');
    await separator
      .getByRole('button', { name: 'Show more lines above this change' })
      .click();
    await expect(page.locator('.toast')).toContainText('Refresh to show');
    await expect(section.locator('.ln-expanded')).toHaveCount(0);
  } finally {
    writeFileSync(path, original);
  }
});

test('loads large and generated files on demand', async ({ page }) => {
  await openApp(page);
  const big = fileSection(page, 'data/big.txt');
  await expect(big).toContainText('Large diff');
  await big.getByRole('button', { name: 'Load diff' }).click();
  await expect(big.locator('.ln-del').first()).toContainText('line 1: value');
  await expect(fileSection(page, 'pnpm-lock.yaml')).toContainText(
    'Generated file',
  );
});

test('shows before and after images', async ({ page }) => {
  await openApp(page);
  const images = fileSection(page, 'assets/logo.png').locator('img');
  await expect(images).toHaveCount(2);
  await images.first().scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      images
        .first()
        .evaluate((image) =>
          image instanceof HTMLImageElement ? image.naturalWidth : 0,
        ),
    )
    .toBe(32);
});

test('offers no staging actions when staging is disabled', async ({ page }) => {
  await openApp(page, '?layers=unstaged');
  await expect(page.locator('.hunk-stage')).toHaveCount(0);
  await fileSection(page, 'src/server.ts')
    .getByRole('button', { name: /More actions/ })
    .click();
  await expect(page.getByRole('menuitem', { name: 'Stage file' })).toHaveCount(
    0,
  );
  const response = await page.request.post('./api/stage', {
    data: { worktree: fixture, action: 'stage', paths: ['src/server.ts'] },
  });
  expect(response.status()).toBe(400);
});

test('notices new changes on disk', async ({ page }) => {
  const live = resolve(fixture, 'src/live.ts');
  try {
    await openApp(page);
    writeFileSync(live, 'export const live = 1;\n');
    await expect(page.locator('.stale-pill')).toBeVisible({ timeout: 12000 });
    await page.locator('.stale-pill').click();
    await expect(fileSection(page, 'src/live.ts')).toBeVisible();
    await expect(page.locator('.stale-pill')).toHaveCount(0);
  } finally {
    rmSync(live, { force: true });
  }
});

test('reopens a viewed file when it changes again', async ({ page }) => {
  const notes = resolve(fixture, 'docs/notes with spaces.md');
  const original = readFileSync(notes, 'utf8');
  try {
    await openApp(page);
    const section = fileSection(page, 'docs/notes with spaces.md');
    await section.locator('.viewed-toggle').click();
    await expect(section).toHaveClass(/collapsed/);
    writeFileSync(notes, `${original}A third line.\n`);
    await page.getByRole('button', { name: /^Refresh/ }).click();
    await expect(section.locator('.file-banner')).toContainText(
      'Changed since you marked it as viewed',
    );
    await expect(section).not.toHaveClass(/collapsed/);
    await expect(section.locator('.ln-add').last()).toContainText(
      'A third line.',
    );
  } finally {
    writeFileSync(notes, original);
  }
});

test('shows only the changes made after a file was viewed', async ({
  page,
}) => {
  const notes = resolve(fixture, 'docs/notes with spaces.md');
  const original = readFileSync(notes, 'utf8');
  try {
    await openApp(page);
    const section = fileSection(page, 'docs/notes with spaces.md');
    const saved = page.waitForResponse((response) =>
      response.url().includes('/api/snapshot'),
    );
    await section.locator('.viewed-toggle').click();
    await saved;
    writeFileSync(notes, `${original}A third line.\n`);
    await page.getByRole('button', { name: /^Refresh/ }).click();
    await section
      .getByRole('button', { name: 'Show only new changes' })
      .click();
    await expect(section.locator('.file-banner')).toContainText(
      'Showing only the changes since you marked it as viewed',
    );
    await expect(section.locator('.ln-del')).toHaveCount(0);
    await expect(section.locator('.ln-add')).toHaveCount(1);
    await expect(section.locator('.ln-add')).toContainText('A third line.');
    await section.getByRole('button', { name: 'Show all changes' }).click();
    await expect(section.locator('.ln-del')).toHaveCount(1);
    await expect(section.locator('.ln-add')).toHaveCount(2);
    await section.locator('.viewed-toggle').click();
    await expect(section).toHaveClass(/collapsed/);
  } finally {
    writeFileSync(notes, original);
  }
});

test('keeps comments on their code when it moves or changes', async ({
  page,
}) => {
  const notes = resolve(fixture, 'docs/notes with spaces.md');
  const original = readFileSync(notes, 'utf8');
  try {
    await openApp(page);
    const section = fileSection(page, 'docs/notes with spaces.md');
    await section.locator('.ln[data-line="2"][data-side="new"] .gutter').tap();
    await commentOnSelection(page);
    await page.locator('.composer textarea').fill('Say more here.');
    await page.getByRole('button', { name: 'Comment', exact: true }).click();
    await expect(section.locator('.comment-card')).toBeVisible();
    writeFileSync(notes, `Intro.\n${original}`);
    await page.getByRole('button', { name: /^Refresh/ }).click();
    await expect(section.locator('.ln[data-line="3"]')).toContainText(
      'More notes, edited.',
    );
    await page.getByRole('button', { name: /^Review/ }).click();
    await expect(page.locator('.review-line')).toHaveText('L3');
    await page.keyboard.press('Escape');
    await expect(section.locator('.gutter.has-comment')).toHaveCount(1);
    writeFileSync(notes, 'Intro.\nSome notes.\nMore notes, rewritten.\n');
    await page.getByRole('button', { name: /^Refresh/ }).click();
    const card = section.locator('.comment-card.outdated');
    await expect(card).toContainText('Outdated');
    await expect(card).toContainText('More notes, edited.');
    await expect(section.locator('.gutter.has-comment')).toHaveCount(0);
    await card.getByRole('button', { name: 'Edit' }).click();
    await expect(section.locator('.composer textarea')).toHaveValue(
      'Say more here.',
    );
    await section.locator('.composer textarea').fill('Say even more here.');
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(card).toContainText('Say even more here.');
    await page.getByRole('button', { name: /^Review/ }).click();
    await expect(page.locator('.review-item .outdated-badge')).toBeVisible();
    await page.getByRole('button', { name: 'Markdown' }).click();
    await expect(page.locator('.review-preview')).toContainText(
      'Line 2, outdated',
    );
  } finally {
    writeFileSync(notes, original);
  }
});

test('switches between light and dark themes', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
