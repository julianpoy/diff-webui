import { expect, test } from '@playwright/test';
import { urls } from '../../playwright.config.ts';
import { fileSection, moreMenu, openApp } from './helpers.ts';

test.use({ baseURL: urls.staging });

test('stages and unstages a hunk', async ({ page }) => {
  await openApp(page, '?layers=unstaged,untracked');
  const models = fileSection(page, 'app/models.py');
  await expect(models.locator('.hunk-stage')).toHaveCount(2);
  await models.locator('.hunk-stage').first().click();
  await expect(page.locator('.toast')).toContainText('Hunk staged');
  await expect(models.locator('.hunk-stage')).toHaveCount(1);

  await page.goto('./?layers=staged');
  const staged = fileSection(page, 'app/models.py');
  await expect(staged.locator('.hunk-stage')).toHaveCount(1);
  await expect(staged.locator('.hunk-stage')).toHaveText(/Unstage/);
  await staged.locator('.hunk-stage').click();
  await expect(page.locator('.toast')).toContainText('Hunk unstaged');
  await expect(fileSection(page, 'app/models.py')).toHaveCount(0);
});

test('stages and unstages a whole file from the file menu', async ({
  page,
}) => {
  await openApp(page, '?layers=unstaged,untracked');
  await fileSection(page, 'src/new-feature.ts')
    .getByRole('button', { name: /More actions/ })
    .click();
  await page.getByRole('menuitem', { name: 'Stage file' }).click();
  await expect(page.locator('.toast')).toContainText(
    'Staged src/new-feature.ts',
  );
  await expect(fileSection(page, 'src/new-feature.ts')).toHaveCount(0);

  await page.goto('./?layers=staged');
  await fileSection(page, 'src/new-feature.ts')
    .getByRole('button', { name: /More actions/ })
    .click();
  await page.getByRole('menuitem', { name: 'Unstage file' }).click();
  await expect(fileSection(page, 'src/new-feature.ts')).toHaveCount(0);
});

test('hides hunk staging when several layers are shown', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.hunk-stage')).toHaveCount(0);
});

test('keeps hunk staging after expanding hidden lines', async ({ page }) => {
  await openApp(page, '?layers=unstaged,untracked');
  const server = fileSection(page, 'src/server.ts');
  await expect(server.locator('.hunk-stage')).toHaveCount(2);
  await server.getByRole('button', { name: 'Show 8 hidden lines' }).click();
  await expect(server.locator('.ln-expanded')).toHaveCount(8);
  await expect(server.locator('.hunk-stage')).toHaveCount(2);
});

test('stages and unstages every shown file from the menu', async ({ page }) => {
  await openApp(page, '?layers=unstaged,untracked');
  const shown = await page.locator('.file').count();
  expect(shown).toBeGreaterThan(5);
  await moreMenu(page, 'Stage all shown files');
  await expect(page.locator('.toast')).toContainText('Staged');
  await expect(page.locator('.state-card')).toContainText('No changes');

  await page.goto('./?layers=staged');
  await expect(page.locator('.file').first()).toBeVisible();
  await moreMenu(page, 'Unstage all shown files');
  await expect(page.locator('.toast')).toContainText('Unstaged');
  await expect(page.locator('.state-card')).toContainText('No changes');
});
