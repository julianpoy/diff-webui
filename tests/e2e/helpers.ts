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

export async function expectStickyFilter(page: Page) {
  await expect(page.locator('.drawer')).toHaveCSS('transform', 'none');
  const scroller = page.locator('.drawer .drawer-scroll');
  const filter = page.locator('.drawer .filter-box');
  const scrolled = await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    return element.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(0);
  const area = await scroller.boundingBox();
  const box = await filter.boundingBox();
  if (!area || !box) throw new Error('The drawer has no box');
  expect(Math.abs(box.y - area.y - 6)).toBeLessThanOrEqual(1);
  const covered = await filter.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const points = [
      [rect.left + 4, rect.top + 4],
      [rect.left + rect.width / 2, rect.top + rect.height / 2],
      [rect.right - 4, rect.bottom - 4],
    ];
    return points.some(([x = 0, y = 0]) => {
      const hit = document.elementFromPoint(x, y);
      return !hit || !element.contains(hit);
    });
  });
  expect(covered).toBe(false);
  await filter.getByLabel('Filter files').fill('timers');
  await expect(page.locator('.drawer .file-row:not(.other)')).toHaveCount(1);
}

export async function commentOnSelection(page: Page) {
  await page.getByRole('button', { name: 'Comment on selected lines' }).click();
  await expect(page.locator('.composer textarea')).toBeVisible();
}
