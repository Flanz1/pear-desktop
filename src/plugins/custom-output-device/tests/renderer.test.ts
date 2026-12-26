import { test, expect } from '@playwright/test';

import { loadModule } from '../../../../tests/load-module';

test('starts and lists output devices without a microphone', async () => {
  const listened: string[] = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: () =>
          Promise.reject(
            new DOMException('Requested device not found', 'NotFoundError'),
          ),
        enumerateDevices: () =>
          Promise.resolve([
            { kind: 'audiooutput', deviceId: 'speakers', label: 'Speakers' },
          ]),
      },
    },
  });
  Object.assign(globalThis, {
    document: { addEventListener: (type: string) => listened.push(type) },
  });

  const { renderer } = await loadModule<{
    renderer: { onPlayerApiReady(api: unknown, ctx: unknown): Promise<void> };
  }>('src/plugins/custom-output-device/renderer.ts', {
    '@/utils': { createRenderer: (def: unknown) => def },
  });

  let saved: unknown;
  await renderer.onPlayerApiReady(undefined, {
    getConfig: () =>
      Promise.resolve({ enabled: true, output: 'default', devices: {} }),
    setConfig: (config: unknown) => (saved = config),
  });

  expect(listened).toEqual(['peard:audio-can-play']);
  expect(saved).toMatchObject({ devices: { speakers: 'Speakers' } });
});
