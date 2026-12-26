import { test, expect } from '@playwright/test';

import { loadModule } from '../../../../tests/load-module';

class FakeMedia extends EventTarget {
  volume = 1;
  currentTime = 0;
  duration = 200;
}

class FakeHowl {
  _sounds = [{ _node: new FakeMedia() }];
  state = () => 'loaded';
  play() {}
  pause() {}
  seek() {}
  unload() {}
}

type Renderer = {
  start(ctx: unknown): Promise<void>;
  onPlayerApiReady(): void;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts the plugin on a fake page and plays `songs` songs in a row. */
const playSongs = async (songs: number) => {
  const video = new FakeMedia();
  const navigation = Object.assign(new EventTarget(), {
    currentEntry: { url: 'https://example.com/watch?v=song0' },
  });
  const clicks = { next: 0 };
  Object.assign(globalThis, {
    HTMLMediaElement: FakeMedia,
    window: {
      navigation,
      requestAnimationFrame: (cb: () => void) => setTimeout(cb, 1),
    },
    document: {
      querySelector: (selector: string) =>
        selector === 'video' ? video : { click: () => clicks.next++ },
    },
  });

  const { default: plugin } = await loadModule<{
    default: { renderer: Renderer };
  }>('src/plugins/crossfade/index.ts', {
    'custom-electron-prompt': { default: () => {} },
    'howler': { Howl: FakeHowl },
    'youtubei.js': { Innertube: {} },
    '@/i18n': { t: (key: string) => key },
    '@/plugins/utils/main': { getNetFetchAsFetch: () => {} },
    '@/providers/prompt-options': { default: () => ({}) },
    '@/utils': { createPlugin: (def: unknown) => def },
  });
  await plugin.renderer.start({
    getConfig: () =>
      Promise.resolve({
        fadeInDuration: 20,
        fadeOutDuration: 5,
        secondsBeforeEnd: 10,
        fadeScaling: 'linear',
      }),
    ipc: { invoke: () => Promise.resolve('https://example.com/audio') },
  });
  plugin.renderer.onPlayerApiReady();

  for (let i = 1; i <= songs; i++) {
    const url = `https://example.com/watch?v=song${i}`;
    navigation.dispatchEvent(
      Object.assign(new Event('navigate'), { destination: { url } }),
    );
    navigation.currentEntry = { url };
    await wait(40); // fade-out, then the new song's audio is created
    video.volume = 0.8; // the page applies the user's volume to the new song
  }
  return { video, clicks };
};

for (const songs of [1, 3]) {
  test(`pause and resume keeps the volume after ${songs} song(s)`, async () => {
    const { video } = await playSongs(songs);
    video.dispatchEvent(new Event('pause'));
    video.dispatchEvent(new Event('play'));
    await wait(80);
    expect(video.volume).toBeCloseTo(0.8);
  });

  test(`goes to the next song once after ${songs} song(s)`, async () => {
    const { video, clicks } = await playSongs(songs);
    video.currentTime = 195;
    video.dispatchEvent(new Event('timeupdate'));
    video.dispatchEvent(new Event('timeupdate'));
    expect(clicks.next).toBe(1);
  });
}
