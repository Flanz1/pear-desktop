import { randomUUID } from 'node:crypto';

import {
  type BrowserWindow,
  type IpcMainEvent,
  ipcMain,
  session,
} from 'electron';

import { CHANNELS } from '../channels';

import type {
  LyricsFetch,
  LyricsPagePort,
  LyricsRomanizer,
} from './lyrics.ts';

const REQUEST_TIMEOUT_MS = 10_000;
const ROMANIZE_TIMEOUT_MS = 15_000;

/**
 * LyricsPagePort + LyricsRomanizer over IPC to the page bridge
 * (renderer.ts -> catalog-page.ts / romanize.ts). Replies are only accepted
 * from our own window and sanitised by lyrics.ts.
 */
export class LyricsBridge implements LyricsPagePort, LyricsRomanizer {
  private readonly win: BrowserWindow;
  private readonly pending = new Map<string, (reply: unknown) => void>();
  private readonly pendingRomanize = new Map<
    string,
    (reply: string[] | null) => void
  >();

  constructor(win: BrowserWindow) {
    this.win = win;
  }

  start() {
    ipcMain.on(CHANNELS.lyricsReply, this.onReply);
    ipcMain.on(CHANNELS.romanizeReply, this.onRomanizeReply);
  }

  stop() {
    ipcMain.off(CHANNELS.lyricsReply, this.onReply);
    ipcMain.off(CHANNELS.romanizeReply, this.onRomanizeReply);
    for (const resolve of this.pending.values()) {
      resolve({ ok: false, code: 'not_ready' });
    }
    this.pending.clear();
    for (const resolve of this.pendingRomanize.values()) {
      resolve(null);
    }
    this.pendingRomanize.clear();
  }

  getLyrics(videoId: string): Promise<unknown> {
    if (this.win.isDestroyed()) {
      return Promise.resolve({ ok: false, code: 'not_ready' });
    }
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, code: 'unavailable' });
      }, REQUEST_TIMEOUT_MS);
      this.pending.set(requestId, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      this.win.webContents.send(CHANNELS.lyricsRequest, requestId, videoId);
    });
  }

  romanize(lines: readonly string[]): Promise<string[] | null> {
    if (this.win.isDestroyed() || lines.length === 0) {
      return Promise.resolve(null);
    }
    const requestId = randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingRomanize.delete(requestId);
        resolve(null);
      }, ROMANIZE_TIMEOUT_MS);
      this.pendingRomanize.set(requestId, (reply) => {
        clearTimeout(timer);
        resolve(reply);
      });
      this.win.webContents.send(
        CHANNELS.romanizeRequest,
        requestId,
        Array.from(lines),
      );
    });
  }

  private readonly onReply = (
    event: IpcMainEvent,
    requestId: unknown,
    reply: unknown,
  ) => {
    if (this.win.isDestroyed() || event.sender !== this.win.webContents) {
      return;
    }
    if (typeof requestId !== 'string') return;
    const resolve = this.pending.get(requestId);
    if (!resolve) return;
    this.pending.delete(requestId);
    resolve(reply);
  };

  private readonly onRomanizeReply = (
    event: IpcMainEvent,
    requestId: unknown,
    reply: unknown,
  ) => {
    if (this.win.isDestroyed() || event.sender !== this.win.webContents) {
      return;
    }
    if (typeof requestId !== 'string') return;
    const resolve = this.pendingRomanize.get(requestId);
    if (!resolve) return;
    this.pendingRomanize.delete(requestId);
    if (
      Array.isArray(reply) &&
      reply.every((item): item is string => typeof item === 'string')
    ) {
      resolve(reply);
    } else {
      resolve(null);
    }
  };
}

/**
 * LRCLib fetches run in an isolated in-memory session with no credentials,
 * so the user's Google cookies are never attached.
 */
export const lrclibFetch: LyricsFetch = (url, init) =>
  session.fromPartition('phone-remote-lyrics', { cache: false }).fetch(url, {
    signal: init.signal,
    credentials: 'omit',
    headers: {
      'Accept': 'application/json',
      'User-Agent': 'PearDesktop-PhoneRemote',
    },
  });
