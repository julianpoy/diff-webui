import { defineConfig, devices, type Project } from '@playwright/test';

const server = process.env['DIFF_WEBUI_BIN']
  ? JSON.stringify(process.env['DIFF_WEBUI_BIN'])
  : 'node src/server/main.ts';
const readOnlyPort = 4301;
const stagingPort = 4302;
const persistPort = 4303;
const persistWebkitPort = 4304;

export const urls = {
  readOnly: `http://127.0.0.1:${readOnlyPort}/`,
  staging: `http://127.0.0.1:${stagingPort}/`,
  persist: `http://127.0.0.1:${persistPort}/`,
  persistWebkit: `http://127.0.0.1:${persistWebkitPort}/`,
};

const browsers = new Set(
  (process.env['E2E_BROWSERS'] ?? 'chromium')
    .split(',')
    .map((name) => name.trim()),
);

const chromium: Project[] = [
  {
    name: 'phone',
    use: { ...devices['iPhone 15'], browserName: 'chromium' },
    testIgnore: /desktop\.spec\.ts/,
  },
  {
    name: 'desktop',
    use: {
      ...devices['Desktop Chrome'],
      viewport: { width: 1440, height: 900 },
    },
    testMatch: /desktop\.spec\.ts/,
  },
];

const webkit: Project[] = [
  {
    name: 'webkit-phone',
    use: { ...devices['iPhone 15'] },
    testIgnore: /desktop\.spec\.ts/,
  },
  {
    name: 'webkit-desktop',
    use: {
      ...devices['Desktop Safari'],
      viewport: { width: 1440, height: 900 },
    },
    testMatch: /desktop\.spec\.ts/,
  },
];

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  timeout: 30000,
  use: {
    baseURL: urls.readOnly,
    trace: 'retain-on-failure',
  },
  projects: [
    ...(browsers.has('chromium') ? chromium : []),
    ...(browsers.has('webkit') ? webkit : []),
  ],
  webServer: [
    {
      command: `node tests/fixtures/makeRepo.ts .tmp/e2e-readonly && ${server} .tmp/e2e-readonly/demo-app --port ${readOnlyPort} --no-persist`,
      url: `${urls.readOnly}api/meta`,
      reuseExistingServer: false,
    },
    {
      command: `node tests/fixtures/makeRepo.ts .tmp/e2e-staging && ${server} .tmp/e2e-staging/demo-app --port ${stagingPort} --allow-staging --no-persist`,
      url: `${urls.staging}api/meta`,
      reuseExistingServer: false,
    },
    {
      command: `node tests/fixtures/makeRepo.ts .tmp/e2e-persist && ${server} .tmp/e2e-persist/demo-app --port ${persistPort}`,
      url: `${urls.persist}api/meta`,
      reuseExistingServer: false,
    },
    {
      command: `node tests/fixtures/makeRepo.ts .tmp/e2e-persist-webkit && ${server} .tmp/e2e-persist-webkit/demo-app --port ${persistWebkitPort}`,
      url: `${urls.persistWebkit}api/meta`,
      reuseExistingServer: false,
    },
  ],
});
