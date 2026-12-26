import { test, expect } from '@playwright/test';

import { loadModule } from '../../../../tests/load-module';

test('an unset download folder means the Downloads folder', async () => {
  const { getFolder } = await loadModule<{
    getFolder: (folder?: string) => string;
  }>('src/plugins/downloader/main/utils.ts', {
    'electron': { app: { getPath: (name: string) => `/home/user/${name}` } },
    'electron-is': { default: {} },
  });

  expect(getFolder(undefined)).toBe('/home/user/downloads');
  expect(getFolder('')).toBe('/home/user/downloads'); // what playlists pass
  expect(getFolder('/music')).toBe('/music');
});
