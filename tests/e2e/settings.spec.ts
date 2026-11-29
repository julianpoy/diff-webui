import { rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  closeSheet,
  fileSection,
  headerOffset,
  openApp,
  openSettings,
} from './helpers.ts';

function codeStyle(page: Page, path: string) {
  return fileSection(page, path)
    .locator('.ln .code')
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return { size: style.fontSize, whiteSpace: style.whiteSpace };
    });
}

test('hides the split layout option on a phone', async ({ page }) => {
  await openApp(page);
  await openSettings(page);
  await expect(page.getByRole('group', { name: 'Theme' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Diff layout' })).toBeHidden();
});

test('turns line wrapping off and on', async ({ page }) => {
  await openApp(page);
  const path = 'app/models.py';
  expect((await codeStyle(page, path)).whiteSpace).toBe('pre-wrap');
  await openSettings(page);
  await page.getByRole('checkbox', { name: /Wrap long lines/ }).uncheck();
  await closeSheet(page);
  expect((await codeStyle(page, path)).whiteSpace).toBe('pre');
  const scroll = await fileSection(page, 'src/new-feature.ts')
    .locator('.hunks')
    .evaluate((element) => element.scrollWidth > element.clientWidth);
  expect(scroll).toBe(true);
  await page.reload();
  await expect(page.locator('.file').first()).toBeVisible();
  expect((await codeStyle(page, path)).whiteSpace).toBe('pre');
  await openSettings(page);
  await page.getByRole('checkbox', { name: /Wrap long lines/ }).check();
  await closeSheet(page);
  expect((await codeStyle(page, path)).whiteSpace).toBe('pre-wrap');
});

test('changes the code size within its limits', async ({ page }) => {
  await openApp(page);
  const path = 'src/server.ts';
  expect((await codeStyle(page, path)).size).toBe('12px');
  await openSettings(page);
  const larger = page.getByRole('button', { name: 'Larger code' });
  const smaller = page.getByRole('button', { name: 'Smaller code' });
  for (let step = 0; step < 6; step++) await larger.click();
  await expect(larger).toBeDisabled();
  await expect(page.locator('.stepper-value')).toHaveText('18px');
  expect((await codeStyle(page, path)).size).toBe('18px');
  for (let step = 0; step < 8; step++) await smaller.click();
  await expect(smaller).toBeDisabled();
  await expect(page.locator('.stepper-value')).toHaveText('10px');
  expect((await codeStyle(page, path)).size).toBe('10px');
});

test('keeps the same line on screen when the code size changes', async ({
  page,
}) => {
  await openApp(page);
  const row = fileSection(page, 'src/server.ts').locator(
    '.ln[data-side="new"][data-line="12"]',
  );
  const offset = await headerOffset(page);
  await row.evaluate((element, top) => {
    const target = element.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, target - top - 66);
  }, offset);
  await page.waitForTimeout(150);
  const before = await row.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  await openSettings(page);
  for (let step = 0; step < 4; step++)
    await page.getByRole('button', { name: 'Larger code' }).click();
  await page.getByRole('checkbox', { name: /Wrap long lines/ }).uncheck();
  await closeSheet(page);
  const after = await row.evaluate(
    (element) => element.getBoundingClientRect().top,
  );
  expect(Math.abs(after - before)).toBeLessThanOrEqual(4);
});

test('shows one or two line number columns', async ({ page }) => {
  await openApp(page);
  const gutters = fileSection(page, 'src/server.ts')
    .locator('.ln')
    .first()
    .locator('.gutter');
  await expect(gutters).toHaveCount(1);
  await openSettings(page);
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect(gutters).toHaveCount(2);
  await page.getByRole('button', { name: 'One', exact: true }).click();
  await expect(gutters).toHaveCount(1);
  await page.getByRole('button', { name: 'Auto', exact: true }).click();
  await expect(gutters).toHaveCount(1);
});

test('reloads changes on its own when automatic refresh is on', async ({
  page,
}) => {
  await openApp(page);
  await openSettings(page);
  await page.getByRole('checkbox', { name: /Refresh automatically/ }).check();
  await closeSheet(page);
  const live = resolve('.tmp/e2e-readonly/demo-app/src/auto.ts');
  try {
    writeFileSync(live, 'export const auto = true;\n');
    await expect(fileSection(page, 'src/auto.ts')).toBeVisible({
      timeout: 12000,
    });
    await expect(page.locator('.stale-pill')).toHaveCount(0);
  } finally {
    rmSync(live, { force: true });
  }
});

test('edits the review instructions added to the copied review', async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('button', { name: 'Markdown' }).click();
  const preview = page.locator('.review-preview');
  await expect(preview).toContainText(
    'These instructions come from diff-webui',
  );
  await expect(preview).toContainText('CLAUDE.md/AGENTS.md');
  await closeSheet(page);
  await openSettings(page);
  const field = page.getByLabel(/Review instructions/);
  await expect(field).toHaveValue(/^These instructions come from diff-webui/);
  const reset = page.getByRole('button', { name: 'Reset to default' });
  await expect(reset).toBeDisabled();
  await field.fill('Answer in one line.');
  await expect(reset).toBeEnabled();
  await closeSheet(page);
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('button', { name: 'Markdown' }).click();
  await expect(preview).toHaveText(/^Answer in one line\.\s+---\s+Review of/);
  await closeSheet(page);
  await openSettings(page);
  await field.fill('');
  await closeSheet(page);
  await page.getByRole('button', { name: /^Review/ }).click();
  await page.getByRole('button', { name: 'Markdown' }).click();
  await expect(preview).toHaveText(/^Review of/);
  await closeSheet(page);
  await openSettings(page);
  await reset.click();
  await expect(field).toHaveValue(/^These instructions come from diff-webui/);
  await expect(reset).toBeDisabled();
});
