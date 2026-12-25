import { t } from '@/i18n';
import { createPlugin } from '@/utils';
import { waitForElement } from '@/utils/wait-for-element';

import { menu } from './menu';
import style from './style.css?inline';
import { type AmbientModePluginConfig } from './types';

const defaultConfig: AmbientModePluginConfig = {
  enabled: false,
  quality: 50,
  buffer: 30,
  interpolationTime: 1500,
  blur: 100,
  size: 100,
  opacity: 1,
  fullscreen: false,
};

export default createPlugin({
  name: () => t('plugins.ambient-mode.name'),
  description: () => t('plugins.ambient-mode.description'),
  restartNeeded: false,
  config: defaultConfig,
  stylesheets: [style],
  menu: menu,

  renderer: {
    interpolationTime: defaultConfig.interpolationTime,
    buffer: defaultConfig.buffer,
    qualityRatio: defaultConfig.quality,
    size: defaultConfig.size,
    blur: defaultConfig.blur,
    opacity: defaultConfig.opacity,
    isFullscreen: defaultConfig.fullscreen,

    unregister: null as (() => void) | null,
    update: null as (() => void) | null,
    ticker: null as NodeJS.Timeout | null,
    /** Changes on every start and stop, so older runs know they are over. */
    runId: 0,
    observer: null as MutationObserver | null,
    lastMediaType: null as 'video' | 'image' | null,
    lastVideoSource: null as string | null,
    lastImageSource: null as string | null,

    async start({ getConfig }) {
      const runId = ++this.runId;

      const config = await getConfig();
      if (this.runId !== runId) return;

      this.interpolationTime = config.interpolationTime;
      this.buffer = config.buffer;
      this.qualityRatio = config.quality;
      this.size = config.size;
      this.blur = config.blur;
      this.opacity = config.opacity;
      this.isFullscreen = config.fullscreen;

      const songImage = document.querySelector<HTMLImageElement>('#song-image');
      const songVideo = document.querySelector<HTMLDivElement>('#song-video');
      const image = songImage?.querySelector<HTMLImageElement>(
        'yt-img-shadow > img',
      );
      const video = await waitForElement<HTMLVideoElement>(
        '.html5-video-container > video',
      );
      if (this.runId !== runId) return;

      const videoWrapper = document.querySelector(
        '#song-video > .player-wrapper',
      );

      const injectBlurImage = () => {
        if (!songImage || !image) return null;

        this.lastImageSource = image.src;

        const blurImage = document.createElement('img');
        blurImage.classList.add('html5-blur-image');
        blurImage.src = image.src;

        this.update = () => {
          if (this.isFullscreen) blurImage.classList.add('fullscreen');
          else blurImage.classList.remove('fullscreen');

          blurImage.style.setProperty('--width', `${this.size}%`);
          blurImage.style.setProperty('--height', `${this.size}%`);
          blurImage.style.setProperty('--blur', `${this.blur}px`);
          blurImage.style.setProperty('--opacity', `${this.opacity}`);
        };
        this.update();

        /* injecting */
        songImage.prepend(blurImage);

        /* cleanup */
        return () => {
          if (blurImage.isConnected) blurImage.remove();
        };
      };

      const injectBlurVideo = () => {
        if (!songVideo || !video || !videoWrapper) return null;

        this.lastVideoSource = video.src;

        const blurCanvas = document.createElement('canvas');
        blurCanvas.classList.add('html5-blur-canvas');

        const context = blurCanvas.getContext('2d', {
          willReadFrequently: true,
        });

        /* effect */
        let lastEffectWorkId: number | null = null;
        let lastImageData: ImageData | null = null;

        const onSync = () => {
          if (typeof lastEffectWorkId === 'number')
            cancelAnimationFrame(lastEffectWorkId);

          lastEffectWorkId = requestAnimationFrame(() => {
            if (!context) return;

            const width = this.qualityRatio;
            let height = Math.max(
              Math.floor((blurCanvas.height / blurCanvas.width) * width),
              1,
            );
            if (!Number.isFinite(height)) height = width;
            if (!height) return;

            context.globalAlpha = 1;
            if (lastImageData) {
              const frameOffset =
                (1 / this.buffer) * (1000 / this.interpolationTime);
              context.globalAlpha = 1 - (frameOffset * 2); // because of alpha value must be < 1
              context.putImageData(lastImageData, 0, 0);
              context.globalAlpha = frameOffset;
            }
            context.drawImage(video, 0, 0, width, height);

            lastImageData = context.getImageData(0, 0, width, height); // current image data

            lastEffectWorkId = null;
          });
        };

        this.update = () => {
          const rect = video.getBoundingClientRect();

          const newWidth = Math.floor(video.width || rect.width);
          const newHeight = Math.floor(video.height || rect.height);

          if (newWidth === 0 || newHeight === 0) return;

          blurCanvas.width = this.qualityRatio;
          blurCanvas.height = Math.floor(
            (newHeight / newWidth) * this.qualityRatio,
          );

          if (this.isFullscreen) blurCanvas.classList.add('fullscreen');
          else blurCanvas.classList.remove('fullscreen');

          blurCanvas.style.setProperty('--width', `${this.size}%`);
          blurCanvas.style.setProperty('--height', `${this.size}%`);
          blurCanvas.style.setProperty('--blur', `${this.blur}px`);
          blurCanvas.style.setProperty('--opacity', `${this.opacity}`);
        };
        this.update();

        /* hooking */
        let syncTimeout: NodeJS.Timeout | null = null;
        let settleTimeout: NodeJS.Timeout | null = null;
        let syncId = 0;

        const stopSync = () => {
          syncId++;
          if (syncTimeout) clearTimeout(syncTimeout);
          if (settleTimeout) clearTimeout(settleTimeout);
          if (typeof lastEffectWorkId === 'number')
            cancelAnimationFrame(lastEffectWorkId);
          syncTimeout = null;
          settleTimeout = null;
          lastEffectWorkId = null;
        };
        // Not setInterval: YouTube Music replaces the page's timer functions,
        // and its clearInterval doesn't always stop the interval.
        const startSync = () => {
          stopSync();
          const id = syncId;
          const delay = Math.max(1, Math.ceil(1000 / this.buffer));
          let due = performance.now();
          // Timeouts fire late, so aim at fixed times to keep the frame rate.
          const scheduleTick = () => {
            const now = performance.now();
            due = Math.max(due + delay, now);
            syncTimeout = setTimeout(tick, due - now);
          };
          const tick = () => {
            if (syncId !== id) return;
            scheduleTick();
            onSync();
          };
          scheduleTick();
        };
        // While paused the frame doesn't change: draw only until the blend
        // towards it has settled, then stop.
        const settle = () => {
          startSync();
          const id = syncId;
          settleTimeout = setTimeout(() => {
            if (syncId === id) stopSync();
          }, this.interpolationTime * 2);
        };
        const onSeeked = () => {
          if (video.paused) settle();
        };

        if (video.paused) settle();
        else startSync();

        // On the video itself: media events don't bubble to #song-video.
        video.addEventListener('pause', settle);
        video.addEventListener('play', startSync);
        video.addEventListener('seeked', onSeeked);

        /* injecting */
        videoWrapper.prepend(blurCanvas);

        /* cleanup */
        return () => {
          stopSync();

          video.removeEventListener('pause', settle);
          video.removeEventListener('play', startSync);
          video.removeEventListener('seeked', onSeeked);

          if (blurCanvas.isConnected) blurCanvas.remove();
        };
      };

      const isVideoMode = () => {
        const songVideo = document.querySelector<HTMLDivElement>('#song-video');
        if (!songVideo) {
          this.lastMediaType = 'image';
          return false;
        }

        const isVideo = getComputedStyle(songVideo).display !== 'none';
        this.lastMediaType = isVideo ? 'video' : 'image';
        return isVideo;
      };

      const playerPage = document.querySelector<HTMLElement>('#player-page');
      const ytmusicAppLayout = document.querySelector<HTMLElement>('#layout');

      const injectBlurElement = (force?: boolean): boolean | void => {
        const isPageOpen = ytmusicAppLayout?.hasAttribute('player-page-open');
        if (isPageOpen) {
          const isVideo = isVideoMode();
          if (!force) {
            if (
              this.lastMediaType === 'video' &&
              this.lastVideoSource === video?.src
            )
              return false;
            if (
              this.lastMediaType === 'image' &&
              this.lastImageSource === image?.src
            )
              return false;
          }
          this.unregister?.();
          this.unregister =
            (isVideo ? injectBlurVideo() : injectBlurImage()) ?? null;
        } else {
          this.unregister?.();
          this.unregister = null;
        }
      };

      /* needed for switching between different views (e.g. miniplayer) */
      this.observer = new MutationObserver((mutationsList) => {
        for (const mutation of mutationsList) {
          if (mutation.type === 'attributes') {
            injectBlurElement(true);
            break;
          }
        }
      });

      if (playerPage) {
        this.observer.observe(playerPage, { attributes: true });

        /* fallback ticker for when the observer isn't triggered */
        const tick = () => {
          if (this.runId !== runId) return;
          this.ticker = setTimeout(tick, 1000);
          injectBlurElement();
        };
        this.ticker = setTimeout(tick, 1000);
      }
    },
    onConfigChange(newConfig) {
      this.interpolationTime = newConfig.interpolationTime;
      this.buffer = newConfig.buffer;
      this.qualityRatio = newConfig.quality;
      this.size = newConfig.size;
      this.blur = newConfig.blur;
      this.opacity = newConfig.opacity;
      this.isFullscreen = newConfig.fullscreen;

      this.update?.();
    },
    stop() {
      this.runId++;
      this.update = null;
      this.observer?.disconnect();
      this.observer = null;
      this.unregister?.();
      this.unregister = null;
      if (this.ticker) clearTimeout(this.ticker);
      this.ticker = null;
      // so that enabling the plugin again injects the effect at once
      this.lastMediaType = null;
      this.lastVideoSource = null;
      this.lastImageSource = null;
    },
  },
});
