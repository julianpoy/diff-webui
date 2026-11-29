import {
  devices,
  expect,
  test,
  type Browser,
  type Page,
} from '@playwright/test';
import { z } from 'zod';
import { urls } from '../../playwright.config.ts';
import { reviewStateSchema } from '../../src/shared/reviewState.ts';
import {
  commentOnSelection,
  fileSection,
  openApp,
  openSettings,
} from './helpers.ts';

function persistUrl(): string {
  return test.info().project.name.startsWith('webkit')
    ? urls.persistWebkit
    : urls.persist;
}

test.use({
  baseURL: async ({}, use, testInfo) => {
    await use(
      testInfo.project.name.startsWith('webkit')
        ? urls.persistWebkit
        : urls.persist,
    );
  },
});

const stateSchema = z.object({ version: z.number(), state: reviewStateSchema });
const metaSchema = z.object({
  repoName: z.string(),
  defaultWorktree: z.string(),
});

async function savedState(page: Page) {
  const response = await page.request.get(`${persistUrl()}api/state`);
  return stateSchema.parse(await response.json());
}

async function newDevice(browser: Browser) {
  const context = await browser.newContext({
    ...devices['iPhone 15'],
    baseURL: persistUrl(),
  });
  return context.newPage();
}

async function comment(page: Page, line: number, body: string) {
  const section = fileSection(page, 'src/server.ts');
  await section
    .locator(`.ln[data-side="new"][data-line="${line}"] .gutter`)
    .tap();
  await commentOnSelection(page);
  await page.locator('.composer textarea').fill(body);
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(
    section.locator('.comment-card', { hasText: body }),
  ).toBeVisible();
}

test('moves comments saved in the browser to the server', async ({ page }) => {
  const meta = metaSchema.parse(
    await (await page.request.get(`${persistUrl()}api/meta`)).json(),
  );
  expect((await savedState(page)).state.reviews).toEqual({});
  const scope = `${meta.repoName}|${meta.defaultWorktree}`;
  await page.goto('./manifest.webmanifest');
  await page.evaluate(
    ({ scope }) => {
      window.localStorage.setItem(
        `diff-webui:review:${scope}`,
        JSON.stringify({
          summary: '',
          comments: [
            {
              id: 'legacy-1',
              path: 'src/server.ts',
              side: 'new',
              start: 12,
              end: 12,
              body: 'Saved before the server kept comments.',
              snippet: [],
              createdAt: 1,
            },
          ],
        }),
      );
    },
    { scope },
  );
  await openApp(page);
  await expect(
    fileSection(page, 'src/server.ts').locator('.comment-card'),
  ).toContainText('Saved before the server kept comments.');
  await expect
    .poll(async () => (await savedState(page)).state.reviews[scope]?.comments)
    .toHaveLength(1);
  expect(
    await page.evaluate(() =>
      Object.keys(window.localStorage).filter((key) =>
        key.startsWith('diff-webui:review:'),
      ),
    ),
  ).toEqual([]);
});

test('keeps comments after a reload and in a new browser', async ({
  page,
  browser,
}) => {
  await openApp(page);
  await comment(page, 13, 'Kept on the server.');
  await page.reload();
  await expect(
    fileSection(page, 'src/server.ts').locator('.comment-card', {
      hasText: 'Kept on the server.',
    }),
  ).toBeVisible();
  const other = await newDevice(browser);
  await openApp(other);
  await expect(
    fileSection(other, 'src/server.ts').locator('.comment-card', {
      hasText: 'Kept on the server.',
    }),
  ).toBeVisible();
  await other.context().close();
});

test('syncs comments and viewed marks between devices', async ({
  page,
  browser,
}) => {
  await openApp(page);
  const other = await newDevice(browser);
  await openApp(other);
  await comment(page, 14, 'Seen on the other device.');
  const remote = fileSection(other, 'src/server.ts').locator('.comment-card', {
    hasText: 'Seen on the other device.',
  });
  await expect(remote).toBeVisible({ timeout: 15000 });
  await fileSection(page, 'README.md').locator('.viewed-toggle').click();
  await expect(fileSection(other, 'README.md')).toHaveClass(/viewed/, {
    timeout: 15000,
  });
  await remote.getByRole('button', { name: 'Delete' }).click();
  await expect(
    fileSection(page, 'src/server.ts').locator('.comment-card', {
      hasText: 'Seen on the other device.',
    }),
  ).toHaveCount(0, { timeout: 15000 });
  await other.context().close();
});

test('shares the review instructions between devices', async ({
  page,
  browser,
}) => {
  await openApp(page);
  await openSettings(page);
  await page.getByLabel(/Review instructions/).fill('Shared instructions.');
  await expect
    .poll(async () => (await savedState(page)).state.instructions)
    .toBe('Shared instructions.');
  const other = await newDevice(browser);
  await openApp(other);
  await openSettings(other);
  await expect(other.getByLabel(/Review instructions/)).toHaveValue(
    'Shared instructions.',
  );
  await other.getByRole('button', { name: 'Reset to default' }).click();
  await expect
    .poll(async () => (await savedState(page)).state.instructions)
    .toBeNull();
  await other.context().close();
});
