// Starts the built app with its own throwaway profile, for checking a plugin in
// the real app. Every step waits for the event it needs, not for a fixed time.
// See README.md in tests/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { _electron as electron } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..');
const host = 'https://music.\u0079\u006f\u0075\u0074\u0075\u0062\u0065.com';

/**
 * @param {object} [settings]
 * @param {Record<string, object>} [settings.plugins] Plugin config by plugin id, e.g. `{ 'ambient-mode': { enabled: true } }`
 * @param {object} [settings.options] App options, merged over quiet test defaults
 * @param {boolean} [settings.online] Use the real music page instead of the offline one. Ads can add minutes.
 * @param {string} [settings.appPath] Checkout to run; it must have been built
 */
export async function launchApp({
  plugins = {},
  options = {},
  online = false,
  appPath = root,
} = {}) {
  // Without this, a checkout that isn't built hangs until the launch times out.
  if (!fs.existsSync(path.join(appPath, 'dist/main/index.js'))) {
    throw new Error(`${appPath} is not built. Run \`pnpm build\` there first.`);
  }

  const { version } = JSON.parse(
    fs.readFileSync(path.join(appPath, 'package.json'), 'utf8'),
  );
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pear-test-'));
  const removeProfile = () =>
    fs.rmSync(profile, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  fs.writeFileSync(
    path.join(profile, 'config.json'),
    JSON.stringify({
      // Offline, start on an empty page until the stand-in is in place.
      url: online ? host : 'about:blank',
      options: {
        language: 'en',
        autoUpdates: false,
        resumeOnStart: true,
        ...options,
      },
      plugins,
      __internal__: { migrations: { version } },
    }),
  );

  const launch = electron.launch({
    cwd: appPath,
    args: [
      '-r',
      path.join(import.meta.dirname, 'electron-hook.cjs'),
      appPath,
      `--user-data-dir=${profile}`,
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      // Without these a covered window draws at 1 fps.
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
      ...(online ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND']),
      ...(process.env.CI
        ? ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
        : []),
    ],
    env: { ...process.env, NODE_ENV: 'production' },
  });
  const app = await launch.catch((error) => {
    removeProfile();
    throw error;
  });

  const logs = [];
  for (const stream of [app.process().stdout, app.process().stderr]) {
    stream.on('data', (data) => logs.push(`[main] ${data}`));
  }
  const close = async () => {
    try {
      await app.close();
    } finally {
      removeProfile();
    }
  };

  try {
    const userData = await app.evaluate((electron) =>
      electron.app.getPath('userData'),
    );
    if (path.resolve(userData) !== path.resolve(profile)) {
      throw new Error(`The app is not using the test profile, but ${userData}`);
    }

    // Counts player starts, so that waiting can't miss one that already happened.
    await app.evaluate(({ ipcMain }) => {
      globalThis.playerLoads = 0;
      ipcMain.on('peard:player-api-loaded', () => globalThis.playerLoads++);
    });

    const page = await app.firstWindow();
    page.on('console', (message) => logs.push(message.text()));
    page.on('pageerror', (error) => logs.push(`[pageerror] ${error.message}`));

    if (online) {
      await page.waitForURL(/\/\/(music|consent)\./, {
        waitUntil: 'domcontentloaded',
      });
      if (page.url().includes('//consent.')) {
        await page.locator('form[action*="/save"] button').first().click();
        await page.waitForURL(`${host}/**`, { waitUntil: 'domcontentloaded' });
      }
    } else {
      const serve = (file) => (route) =>
        route.fulfill({ path: path.join(import.meta.dirname, file) });
      await page.context().route(`${host}/watch?*`, serve('player.html'));
      await page.context().route(`${host}/song.webm`, serve('song.webm'));
    }
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.showInactive();
      }
    });

    return {
      app,
      page,
      logs,
      close,
      ...playerControls({ app, page, logs, online }),
    };
  } catch (error) {
    await close();
    throw error;
  }
}

function playerControls({ app, page, logs, online }) {
  const timeout = online ? 300_000 : 20_000;

  const player = (method, ...args) =>
    page.evaluate(
      ([method, args]) =>
        document.querySelector('#movie_player')[method](...args),
      [method, args],
    );

  const playerLoads = () => app.evaluate(() => globalThis.playerLoads);

  // Playing means the song itself moves forward, not an ad before it.
  const waitForPlayback = async ({ not = null } = {}) => {
    await page.evaluate(() => {
      window.lastPlayback = null;
    });
    await page.waitForFunction(
      (not) => {
        const player = document.querySelector('#movie_player');
        const video = document.querySelector('video');
        if (!video) return false;
        document
          .querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button-modern')
          ?.click();
        const id = player?.getVideoData?.()?.video_id;
        const length = player?.getDuration?.();
        // An ad has its own, much shorter length than the song.
        const isSong = length > 0 && Math.abs(video.duration - length) < 2;
        // Ads sometimes load paused and would stay that way.
        if (length > 0 && !isSong && video.paused) player.playVideo();
        if (!id || id === not || !isSong || video.paused) return false;
        const last = window.lastPlayback;
        window.lastPlayback = { id, time: video.currentTime };
        return last?.id === id && video.currentTime > last.time;
      },
      not,
      { timeout, polling: 100 },
    );
    return player('getVideoData');
  };

  return {
    /** Calls a method of the page's player, e.g. `player('pauseVideo')`. */
    player,
    waitForPlayback,
    /** Opens a song and waits until plugins are attached and it plays. */
    async play(videoId = 'dQw4w9WgXcQ') {
      const before = await playerLoads();
      await page.goto(`${host}/watch?v=${videoId}&list=RDAMVM${videoId}`, {
        waitUntil: 'domcontentloaded',
      });
      const deadline = Date.now() + timeout;
      while ((await playerLoads()) === before) {
        if (Date.now() > deadline) {
          throw new Error(`The player did not start:\n${logs.join('\n')}`);
        }
        await page.waitForTimeout(50);
      }
      return waitForPlayback();
    },
    /** Skips to the next song and waits until that one plays. */
    async next() {
      const { video_id: current } = await player('getVideoData');
      await player('nextVideo');
      return waitForPlayback({ not: current });
    },
    /** Switches a plugin on or off from the app menu, by its menu name. */
    async togglePlugin(name) {
      const click = () =>
        app.evaluate(({ Menu }, name) => {
          const plugins = Menu.getApplicationMenu()?.items.find(
            (item) => item.label === 'Plugins',
          )?.submenu.items;
          const item = plugins?.find((item) => item.label === name);
          if (!item) return plugins?.map((item) => item.label) ?? [];
          (
            item.submenu?.items.find((item) => item.label === 'Enabled') ?? item
          ).click();
          return null;
        }, name);

      // The menu is built a moment after the window opens.
      const deadline = Date.now() + 10_000;
      let others;
      while ((others = await click())) {
        if (Date.now() > deadline) {
          throw new Error(`No plugin "${name}" in: ${others.join(', ')}`);
        }
        await page.waitForTimeout(50);
      }
    },
  };
}
