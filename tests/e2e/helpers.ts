import { expect, type Page } from '@playwright/test';

export const longPath =
  'packages/really/deeply/nested/directory/structure/that/goes/on/and/on/component-with-a-long-name.tsx';

export function fileSection(page: Page, path: string) {
  return page.locator(`.file[data-path="${path}"]`);
}

export async function openApp(page: Page, query = '') {
  await page.goto(`./${query}`);
  await expect(page.locator('.file').first()).toBeVisible();
}

export async function openDrawer(page: Page) {
  await page.getByRole('button', { name: 'Open files and worktrees' }).click();
  await expect(page.locator('.drawer.open')).toBeVisible();
}

export async function headerOffset(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      document.querySelector('.topbar')?.getBoundingClientRect().height ?? 0,
  );
}

export async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
}

export async function closeSheet(page: Page) {
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

export async function moreMenu(page: Page, item: string) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
}
