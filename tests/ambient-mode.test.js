import { expect, test } from '@playwright/test';

import { launchApp } from './helpers/app.mjs';

// Frames the plugin draws in a second.
const drawsPerSecond = (page) =>
  page.evaluate(async () => {
    window.draws = 0;
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return window.draws;
  });

// Mostly one-second samples, plus the time the effect takes to settle.
test.setTimeout(90_000);

test('Ambient Mode draws only while a song plays and the plugin is on', async () => {
  const { page, logs, close, play, next, player, togglePlugin } =
    await launchApp({
      plugins: { 'ambient-mode': { enabled: true } },
    });

  try {
    await page.addInitScript(() => {
      window.draws = 0;
      const { drawImage } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.classList.contains('html5-blur-canvas')) window.draws++;
        return drawImage.apply(this, args);
      };
    });
    await play();
    const canvas = page.locator('.html5-blur-canvas');
    await expect(canvas).toHaveCount(1);
    expect(await drawsPerSecond(page)).toBeGreaterThan(5);

    // The next song gets a new canvas, and the old one goes away.
    await canvas.evaluate((element) => element.setAttribute('data-old', ''));
    await next();
    await expect(
      page.locator('.html5-blur-canvas:not([data-old])'),
    ).toHaveCount(1);
    await expect(canvas).toHaveCount(1);
    expect(await drawsPerSecond(page)).toBeGreaterThan(5);

    await player('pauseVideo');
    await expect.poll(() => drawsPerSecond(page), { timeout: 15_000 }).toBe(0);

    await player('playVideo');
    await expect.poll(() => drawsPerSecond(page)).toBeGreaterThan(5);

    await togglePlugin('Ambient Mode');
    await expect(canvas).toHaveCount(0);
    expect(await drawsPerSecond(page)).toBe(0);

    await togglePlugin('Ambient Mode');
    await expect(canvas).toHaveCount(1);
    expect(await drawsPerSecond(page)).toBeGreaterThan(5);
    expect(logs.filter((line) => line.startsWith('[pageerror]'))).toEqual([]);
  } finally {
    await close();
  }
});
