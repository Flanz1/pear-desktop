import { EventEmitter } from 'node:events';

import { test, expect } from '@playwright/test';

import { loadModule } from '../../../../tests/load-module';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const createConfig = () => ({
  scrobblers: {
    lastfm: {
      apiKey: 'key',
      apiRoot: 'https://example.com/',
      secret: 'secret',
      token: undefined as string | undefined,
      sessionKey: undefined as string | undefined,
    },
  },
});

/** A fake Last.fm where a token is valid once its login page is approved. */
const setup = async (loadURL: () => Promise<void>) => {
  const windows: FakeWindow[] = [];
  const approved = new Set<string>();
  let tokens = 0;

  class FakeWindow extends EventEmitter {
    url = '';
    webContents = Object.assign(new EventEmitter(), {
      executeJavaScript: () => Promise.resolve(false),
    });
    constructor() {
      super();
      windows.push(this);
    }
    loadURL(url: string) {
      this.url = url;
      return loadURL();
    }
    show() {}
    destroy() {}
    close() {
      this.emit('closed');
    }
    approve() {
      approved.add(new URL(this.url).searchParams.get('token')!);
      this.webContents.emit('did-navigate', {}, 'https://www.last.fm/api/auth');
    }
  }

  const fetch = (url: string) => {
    const query = new URL(url).searchParams;
    const json =
      query.get('method') === 'auth.gettoken'
        ? { token: `token${++tokens}` }
        : approved.has(query.get('token')!)
          ? { session: { key: 'session' } }
          : { error: 14 };
    return Promise.resolve({ json: () => Promise.resolve(json) });
  };

  const { LastFmScrobbler } = await loadModule<{
    LastFmScrobbler: new (window: unknown) => {
      createSession(config: unknown, setConfig: unknown): Promise<unknown>;
    };
  }>('src/plugins/scrobbler/services/lastfm.ts', {
    'electron': {
      BrowserWindow: FakeWindow,
      dialog: { showMessageBox: () => {} },
      net: { fetch },
    },
    '@/i18n': { t: (key: string) => key },
  });
  return { scrobbler: new LastFmScrobbler({}), windows };
};

test('a second login while the window is open does not block', async () => {
  const { scrobbler, windows } = await setup(() => Promise.resolve());
  const first = createConfig();
  const saved: (string | undefined)[] = [];
  const setConfig = (config: typeof first) =>
    saved.push(config.scrobblers.lastfm.sessionKey);

  await scrobbler.createSession(first, setConfig);
  await scrobbler.createSession(createConfig(), setConfig);
  await wait(20);
  expect(windows).toHaveLength(1);

  windows[0].approve();
  await wait(20);
  expect(saved.at(-1)).toBe('session');
  expect(windows).toHaveLength(1);
});

test('login can be retried after the login page failed to load', async () => {
  const { scrobbler, windows } = await setup(() =>
    Promise.reject(new Error('ERR_INTERNET_DISCONNECTED')),
  );
  await scrobbler.createSession(createConfig(), () => {});
  await wait(20);
  await scrobbler.createSession(createConfig(), () => {});
  await wait(20);
  expect(windows).toHaveLength(2);
});
