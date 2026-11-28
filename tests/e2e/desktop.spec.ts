import { expect, test } from '@playwright/test';
import { fileSection, openApp } from './helpers.ts';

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
