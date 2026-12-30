import { expect, test, type Page } from '@playwright/test';
import {
  commentOnSelection,
  expectStickyFilter,
  fileSection,
  headerOffset,
  moreMenu,
  openApp,
  openDrawer,
} from './helpers.ts';

test('collapses and expands every file from the menu', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Collapse all files');
  await expect(page.locator('.file.collapsed')).toHaveCount(17);
  await moreMenu(page, 'Expand all files');
  await expect(page.locator('.file.collapsed')).toHaveCount(0);
});

test('marks every file as viewed and back from the menu', async ({ page }) => {
  await openApp(page);
  await moreMenu(page, 'Mark all as viewed');
  await expect(page.locator('.topbar-viewed')).toHaveText('17 / 17 viewed');
  await expect(page.locator('.file.collapsed')).toHaveCount(17);
  await expect(page.locator('.end-note')).toHaveText('All files viewed.');
  await moreMenu(page, 'Next unviewed file');
  await expect(page.locator('.toast')).toContainText('Every file is marked');
  await moreMenu(page, 'Mark all as unviewed');
  await expect(page.locator('.topbar-viewed')).toHaveText('0 / 17 viewed');
  await expect(page.locator('.file.collapsed')).toHaveCount(0);
});

test('collapses only the viewed files from the menu', async ({ page }) => {
  await openApp(page);
  const viewed = fileSection(page, 'app/models.py');
  const unviewed = fileSection(page, 'src/server.ts');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Collapse all except unviewed' }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await viewed.locator('.viewed-toggle').click();
  await unviewed
    .getByRole('button', { name: 'Collapse src/server.ts' })
    .click();
  await viewed.getByRole('button', { name: 'Expand app/models.py' }).click();
  await expect(page.locator('.file.collapsed')).toHaveCount(1);
  await moreMenu(page, 'Collapse all except unviewed');
  await expect(viewed).toHaveClass(/collapsed/);
  await expect(unviewed).toHaveClass(/collapsed/);
  await expect(page.locator('.file.collapsed')).toHaveCount(2);
});

test('expands only the unviewed files from the menu', async ({ page }) => {
  await openApp(page);
  const viewed = fileSection(page, 'app/models.py');
  await viewed.locator('.viewed-toggle').click();
  await moreMenu(page, 'Collapse all files');
  await expect(page.locator('.file.collapsed')).toHaveCount(17);
  await moreMenu(page, 'Expand all unviewed');
  await expect(page.locator('.file.collapsed')).toHaveCount(1);
  await expect(viewed).toHaveClass(/collapsed/);
  await moreMenu(page, 'Mark all as viewed');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Expand all unviewed' }),
  ).toBeDisabled();
});

test('reaches every menu item on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 320 });
  await openApp(page);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  const box = await page.getByRole('menu').boundingBox();
  if (!box) throw new Error('The menu has no box');
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(320);
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
});

test('marks every file in a folder as viewed and back', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  const drawer = page.locator('.drawer');
  const viewedRows = drawer.locator('.file-row.viewed');
  const checks = drawer.getByRole('img', { name: 'All viewed' });

  await fileMenu(page, 'src/modern', 'Mark all as viewed');
  await expect(viewedRows).toHaveCount(1);
  await expect(checks).toHaveCount(1);
  await fileMenu(page, 'src', 'Mark all as viewed');
  await expect(viewedRows).toHaveCount(8);
  await expect(checks).toHaveCount(2);
  await expect(fileSection(page, 'src/server.ts')).toHaveClass(/collapsed/);
  await expect(fileSection(page, 'README.md')).not.toHaveClass(/collapsed/);

  await drawer
    .getByRole('button', { name: 'More actions for src', exact: true })
    .click();
  await expect(
    page.getByRole('menuitem', { name: 'Mark all as viewed' }),
  ).toBeDisabled();
  await page.getByRole('menuitem', { name: 'Mark all as unviewed' }).click();
  await expect(viewedRows).toHaveCount(0);
  await expect(checks).toHaveCount(0);
});

test('jumps to the next file that is not viewed', async ({ page }) => {
  await openApp(page);
  await fileSection(page, 'app/models.py').locator('.viewed-toggle').click();
  await fileSection(page, 'assets/icon.svg').locator('.viewed-toggle').click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await moreMenu(page, 'Next unviewed file');
  const offset = await headerOffset(page);
  await expect
    .poll(() =>
      fileSection(page, 'assets/logo.png').evaluate((element) =>
        Math.round(element.getBoundingClientRect().top),
      ),
    )
    .toBeLessThanOrEqual(Math.round(offset) + 2);
});

test('collapses a file with its chevron and its menu', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await section.getByRole('button', { name: 'Collapse src/server.ts' }).click();
  await expect(section).toHaveClass(/collapsed/);
  await section.getByRole('button', { name: 'Expand src/server.ts' }).click();
  await expect(section.locator('.hunks')).toBeVisible();
  await section
    .getByRole('button', { name: 'More actions for src/server.ts' })
    .click();
  await page.getByRole('menuitem', { name: 'Collapse file' }).click();
  await expect(section).toHaveClass(/collapsed/);
  await section
    .getByRole('button', { name: 'More actions for src/server.ts' })
    .click();
  await page.getByRole('menuitem', { name: 'Expand file' }).click();
  await expect(section).not.toHaveClass(/collapsed/);
});

test('copies a file path from the file menu', async ({ page }) => {
  await openApp(page);
  await fileSection(page, 'src/server.ts')
    .getByRole('button', { name: 'More actions for src/server.ts' })
    .click();
  await page.getByRole('menuitem', { name: 'Copy path' }).click();
  await expect(page.locator('.toast')).toContainText('Path copied');
});

async function fileMenu(page: Page, path: string, item: string) {
  await page
    .getByRole('button', { name: `More actions for ${path}`, exact: true })
    .click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}

test('opens the current and the previous version from the file menu', async ({
  page,
}) => {
  await openApp(page);
  const viewer = page.locator('.viewer');
  await fileMenu(page, 'src/server.ts', 'View file');
  await expect(viewer).toContainText('retries: 5');
  await expect(viewer).toContainText('import { createServer }');
  await page.getByRole('button', { name: 'Close file' }).click();

  await fileMenu(page, 'src/modern/new-name.ts', 'View previous version');
  await expect(viewer.locator('.viewer-path')).toHaveText(
    'src/legacy/old-name.ts',
  );
  await expect(viewer).toContainText('legacy = true');
  await expect(viewer.locator('.viewer-subtitle')).toContainText('At commit');
  await page.getByRole('button', { name: 'Current version' }).click();
  await expect(viewer).toContainText('legacy = false');
  await page.getByRole('button', { name: 'Close file' }).click();

  await fileMenu(page, 'src/remove-me.js', 'View previous version');
  await expect(viewer).toContainText('removeMe');
  await expect(
    page.getByRole('button', { name: 'Current version' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Close file' }).click();

  await page
    .getByRole('button', { name: 'More actions for src/new-feature.ts' })
    .click();
  await expect(page.getByRole('menuitem', { name: 'View file' })).toBeVisible();
  await expect(
    page.getByRole('menuitem', { name: 'View previous version' }),
  ).toHaveCount(0);
});

test('shows the whole file and goes back to the changes', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  const line = section.locator('.ln[data-side="new"][data-line="225"]');
  await line.evaluate((element) =>
    window.scrollBy({ top: element.getBoundingClientRect().top - 120 }),
  );
  const top = () =>
    line.evaluate((element) => Math.round(element.getBoundingClientRect().top));
  const before = await top();
  await fileMenu(page, 'app/models.py', 'Show whole file');
  await expect(section.locator('.hunk-row')).toHaveCount(0);
  await expect(section.locator('.ln:not(.ln-del)')).toHaveCount(324);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  const numbers = await section
    .locator('.ln[data-side="new"]')
    .evaluateAll((rows) => rows.map((row) => Number(row.dataset['line'])));
  expect(numbers).toEqual(numbers.map((_, index) => index + 1));

  await fileMenu(page, 'app/models.py', 'Show only changes');
  await expect(section.locator('.hunk-row')).toHaveCount(3);
  await expect(section.locator('.ln-expanded')).toHaveCount(0);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test('opens the drawer at a file from its menu', async ({ page }) => {
  await openApp(page);
  await fileMenu(page, 'src/windows.txt', 'Show in file list');
  await expect(page.locator('.drawer.open')).toBeVisible();
  const row = page.locator('.drawer .file-row', { hasText: 'windows.txt' });
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row).toBeFocused();
});

test('opens the staged version without comments', async ({ page }) => {
  await openApp(page, '?layers=unstaged');
  await fileMenu(page, 'src/server.ts', 'View previous version');
  const viewer = page.locator('.viewer');
  await expect(viewer).toContainText('retries: 3');
  await expect(viewer.locator('.viewer-subtitle')).toContainText(
    'Staged version, read only',
  );
  await viewer.locator('.ln[data-line="2"] .gutter').click();
  await expect(viewer.locator('.line-add')).toHaveCount(0);
});

test('comments on a whole file, then edits and deletes it', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'README.md');
  await section
    .getByRole('button', { name: 'More actions for README.md' })
    .click();
  await page.getByRole('menuitem', { name: 'Comment on file' }).click();
  await expect(page.locator('.composer-label')).toContainText('file');
  await page.locator('.composer textarea').fill('Mention the new section.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  const card = section.locator('.comment-card');
  await expect(card).toContainText('Mention the new section.');
  await card.getByRole('button', { name: 'Edit' }).click();
  await page.locator('.composer textarea').fill('Mention testing.');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(card).toContainText('Mention testing.');
  await expect(page.locator('.count-badge')).toHaveText('1');
  await card.getByRole('button', { name: 'Delete' }).click();
  await expect(section.locator('.comment-card')).toHaveCount(0);
  await expect(page.locator('.count-badge')).toHaveCount(0);
});

test('drops a comment draft on cancel', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'src/server.ts');
  await section.locator('.ln-add .gutter').first().tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill('Never mind.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.composer')).toHaveCount(0);
  await expect(section.locator('.comment-card')).toHaveCount(0);
  await expect(page.locator('.float-nav')).toBeVisible();
});

test('writes a summary, jumps to a comment and clears the review', async ({
  page,
}) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  await section.locator('.ln-add .gutter').last().tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill('Check this line.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review' });
  await dialog.getByLabel('Summary').fill('Looks good overall.');
  await dialog.getByRole('button', { name: 'Markdown' }).click();
  await expect(dialog.locator('.review-preview')).toContainText(
    'Looks good overall.',
  );
  await dialog.getByRole('button', { name: 'Copy review' }).click();
  await expect(page.locator('.toast').first()).toContainText('Review copied');
  await dialog.getByRole('button', { name: 'Comments' }).click();
  await dialog.locator('.review-item').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(section.locator('.comment-card')).toBeInViewport();
  await page.getByRole('button', { name: /^Review/ }).click();
  page.once('dialog', (prompt) => void prompt.accept());
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.count-badge')).toHaveCount(0);
  await expect(dialog.getByLabel('Summary')).toHaveValue('');
});

test('clears the comments after copying and can undo it', async ({ page }) => {
  await openApp(page);
  const section = fileSection(page, 'app/models.py');
  await section.locator('.ln-add .gutter').last().tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill('Sent already.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review' });
  await dialog.getByLabel('Summary').fill('First round.');
  await dialog.getByLabel('Clear comments after copying').check();
  await dialog.getByRole('button', { name: 'Copy and clear' }).click();
  const notice = page.locator('.toast', { hasText: 'Comments cleared' });
  await expect(notice).toContainText('Review copied');
  await expect(page.locator('.count-badge')).toHaveCount(0);
  await expect(dialog.getByLabel('Summary')).toHaveValue('');
  await notice.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.count-badge')).toHaveText('1');
  await expect(dialog.getByLabel('Summary')).toHaveValue('First round.');
  await page.reload();
  await page.getByRole('button', { name: /^Review/ }).click();
  await expect(
    page.getByRole('button', { name: 'Copy and clear' }),
  ).toBeVisible();
});

async function commentOnLine(
  page: Page,
  path: string,
  line: number,
  body: string,
) {
  const section = fileSection(page, path);
  await section.locator(`.ln[data-line="${line}"] .gutter`).last().tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill(body);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(
    section.locator('.comment-card', { hasText: body }),
  ).toBeVisible();
}

test('numbers comments and keeps counting after a clear', async ({ page }) => {
  await openApp(page);
  await commentOnLine(page, 'src/server.ts', 12, 'First note.');
  await commentOnLine(page, 'app/models.py', 45, 'Second note.');
  await expect(
    fileSection(page, 'app/models.py').locator('.comment-id'),
  ).toHaveText('C2');
  await page.getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review' });
  await expect(dialog.locator('.comment-id')).toHaveText(['C1', 'C2']);
  await dialog.getByRole('button', { name: 'Markdown' }).click();
  await expect(dialog.locator('.review-preview')).toContainText(
    '**C2: Line 45**',
  );
  await dialog.getByRole('button', { name: 'Comments', exact: true }).click();
  const reset = dialog.getByRole('button', { name: 'Reset numbering to C1' });
  await expect(reset).toHaveCount(0);
  page.once('dialog', (prompt) => void prompt.accept());
  await dialog.getByRole('button', { name: 'Clear' }).click();
  await expect(dialog).toContainText('The next comment is C3.');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await commentOnLine(page, 'src/server.ts', 12, 'Third note.');
  const id = fileSection(page, 'src/server.ts').locator('.comment-id');
  await expect(id).toHaveText('C3');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: /^Review/ }).click();
  await reset.click();
  await expect(reset).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await commentOnLine(page, 'src/server.ts', 12, 'Fresh start.');
  await expect(id).toHaveText('C1');
});

test('searches the comments in the review', async ({ page }) => {
  await openApp(page);
  await commentOnLine(page, 'src/server.ts', 12, 'Drop the status code.');
  await commentOnLine(page, 'app/models.py', 45, 'Why add here?');
  await page.getByRole('button', { name: /^Review/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Review' });
  const search = dialog.getByRole('searchbox', { name: 'Search comments' });
  const ids = dialog.locator('.comment-id');
  await search.fill('status');
  await expect(ids).toHaveText('C1');
  await expect(dialog.locator('.review-body mark')).toHaveText('status');
  await search.fill('helper');
  await expect(ids).toHaveText('C2');
  await expect(dialog.locator('.review-code mark')).toHaveText('helper');
  await search.fill('nothing');
  await expect(dialog).toContainText('No comments match.');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(ids).toHaveCount(2);
  await search.fill('c2');
  await expect(ids).toHaveText('C2');
  await search.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(
    fileSection(page, 'app/models.py').locator('.comment-card'),
  ).toBeInViewport();
  await page.getByRole('button', { name: /^Review/ }).click();
  await expect(search).toHaveValue('');
  await expect(ids).toHaveCount(2);
});

test('steps between files with the floating buttons', async ({ page }) => {
  await openApp(page);
  const offset = Math.round(await headerOffset(page));
  const top = (path: string) =>
    fileSection(page, path).evaluate((element) =>
      Math.round(element.getBoundingClientRect().top),
    );
  await page.getByRole('button', { name: 'Next file' }).click();
  await expect.poll(() => top('app/models.py')).toBeLessThanOrEqual(offset + 2);
  await page.getByRole('button', { name: 'Next file' }).click();
  await expect
    .poll(() => top('assets/icon.svg'))
    .toBeLessThanOrEqual(offset + 2);
  await page.getByRole('button', { name: 'Previous file' }).click();
  await expect.poll(() => top('app/models.py')).toBeLessThanOrEqual(offset + 2);
});

test('picks a different base branch', async ({ page }) => {
  await openApp(page, '?layers=commits');
  await openDrawer(page);
  await page.locator('.base-button').click();
  const dialog = page.getByRole('dialog', { name: 'Base branch' });
  await dialog.getByLabel('Find a branch').fill('fix');
  await expect(dialog.locator('.branch-option')).toHaveCount(1);
  await dialog.getByLabel('Find a branch').fill('');
  await expect(
    dialog.locator('.branch-option', { hasText: 'origin/main' }),
  ).toContainText('default');
  await dialog.locator('.branch-option', { hasText: /^main$/ }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch commits vs main',
  );
  await expect(page).toHaveURL(/base=main/);
  await page.locator('.base-button').click();
  await page
    .getByRole('dialog', { name: 'Base branch' })
    .locator('.branch-option', { hasText: 'origin/main' })
    .click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch commits vs origin/main',
  );
});

test('hides whitespace changes', async ({ page }) => {
  await openApp(page, '?layers=unstaged');
  const section = fileSection(page, 'src/indent.ts');
  await expect(section.locator('.ln-add')).toHaveCount(1);
  await openDrawer(page);
  await page.getByRole('checkbox', { name: 'Hide whitespace changes' }).check();
  await expect(page).toHaveURL(/ws=1/);
  await expect(section).toHaveCount(0);
  await expect(fileSection(page, 'src/server.ts')).toBeVisible();
});

test('filters and switches the file list layout', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  const drawer = page.locator('.drawer');
  await expect(drawer.locator('.folder-row').first()).toBeVisible();
  await drawer.locator('.folder-row', { hasText: /^src$/ }).click();
  await expect(
    drawer.locator('.file-row', { hasText: 'server.ts' }),
  ).toHaveCount(0);
  await drawer.locator('.folder-row', { hasText: /^src$/ }).click();
  await expect(
    drawer.locator('.file-row', { hasText: 'server.ts' }),
  ).toHaveCount(1);
  await drawer.getByRole('button', { name: 'List view' }).click();
  await expect(drawer.locator('.folder-row')).toHaveCount(0);
  await expect(drawer.locator('.file-row')).toHaveCount(17);
  await drawer.getByLabel('Filter files').fill('timers');
  await expect(drawer.locator('.file-row:not(.other)')).toHaveCount(1);
  await expect(drawer.locator('.file-row.other')).toHaveText(['timers.mddocs']);
  await drawer.getByRole('button', { name: 'Clear filter' }).click();
  await expect(drawer.locator('.file-row')).toHaveCount(17);
  await drawer.getByRole('button', { name: 'Tree view' }).click();
  await expect(drawer.locator('.folder-row').first()).toBeVisible();
});

test('keeps the file filter at the top of the drawer', async ({ page }) => {
  await openApp(page);
  await openDrawer(page);
  await expectStickyFilter(page);
});

test('closes the drawer with a swipe to the left', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === 'webkit',
    'WebKit on Linux cannot construct touch events',
  );
  await openApp(page);
  await openDrawer(page);
  await page.locator('.drawer').evaluate((element) => {
    const point = (x: number) =>
      new Touch({ identifier: 1, target: element, clientX: x, clientY: 300 });
    element.dispatchEvent(
      new TouchEvent('touchstart', {
        bubbles: true,
        touches: [point(300)],
        changedTouches: [point(300)],
      }),
    );
    element.dispatchEvent(
      new TouchEvent('touchend', {
        bubbles: true,
        touches: [],
        changedTouches: [point(120)],
      }),
    );
  });
  await expect(page.locator('.drawer.open')).toHaveCount(0);
});

test('shows only the commits that are picked', async ({ page }) => {
  await openApp(page, '?layers=commits');
  await openDrawer(page);
  const rows = page.locator('.commit-row:not(.commit-all)');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('docs: explain timers');
  await rows.filter({ hasText: 'docs: explain timers' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText('Last commit');
  await expect(page.locator('.drawer .file-row')).toHaveCount(1);
  await rows.filter({ hasText: 'feat: add timers module' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText('Last 2 commits');
  await expect(page.locator('.drawer .file-row')).toHaveCount(2);
  await expect(page).toHaveURL(/from=[0-9a-f]{40}/);
  await rows.filter({ hasText: 'docs: explain timers' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    /^Commit [0-9a-f]{7}$/,
  );
  await expect(page.locator('.drawer .file-row')).toHaveCount(1);
  await expect(
    page.locator('.drawer .file-row', { hasText: 'timers.ts' }),
  ).toBeVisible();
  await page.reload();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    /^Commit [0-9a-f]{7}$/,
  );
  await openDrawer(page);
  await page.locator('.commit-all').click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch commits vs origin/main',
  );
  await expect(page.locator('.drawer .file-row')).toHaveCount(3);
});

test('hides uncommitted changes while an older commit is picked', async ({
  page,
}) => {
  await openApp(page, '?layers=commits,staged,unstaged,untracked');
  await openDrawer(page);
  const rows = page.locator('.commit-row:not(.commit-all)');
  await rows.filter({ hasText: 'docs: explain timers' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Last commit + all uncommitted',
  );
  await rows.filter({ hasText: 'feat: add timers module' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Last 2 commits + all uncommitted',
  );
  await rows.filter({ hasText: 'docs: explain timers' }).click();
  await expect(page.locator('.toast')).toContainText(
    'Uncommitted changes are hidden',
  );
  await expect(page.locator('.topbar-comparison')).toHaveText(
    /^Commit [0-9a-f]{7}$/,
  );
  await expect(page.locator('.layer-tile.active')).toHaveCount(1);
  await page.locator('.layer-tile', { hasText: 'Untracked' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Last 2 commits + untracked',
  );
  await rows.filter({ hasText: 'feat: add percent formatter' }).click();
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch + untracked vs origin/main',
  );
  await expect(page.locator('.commit-all')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('falls back to every commit when the picked ones are gone', async ({
  page,
}) => {
  await openApp(page, `?layers=commits&from=${'f'.repeat(40)}`);
  await expect(page.locator('.toast')).toContainText(
    'no longer on this branch',
  );
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch commits vs origin/main',
  );
});

test('brings back uncommitted changes after leaving an older commit', async ({
  page,
}) => {
  await openApp(page, '?layers=commits,staged,unstaged,untracked');
  await openDrawer(page);
  await page
    .locator('.commit-row', { hasText: 'feat: add timers module' })
    .click();
  await expect(page.locator('.layer-tile.active')).toHaveCount(1);
  await page.locator('.commit-all').click();
  await expect(page.locator('.layer-tile.active')).toHaveCount(4);
  await expect(page.locator('.topbar-comparison')).toHaveText(
    'Branch + all uncommitted vs origin/main',
  );
});
