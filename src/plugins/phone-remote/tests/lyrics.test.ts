import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  connectHello,
  pairWithSecret,
  startHarness,
  v11,
  v12,
} from './helpers.ts';

import { LyricsService, parseLrc } from '../backend/lyrics.ts';
import {
  findLyricsBrowseId,
  parseLyricsBrowse,
} from '../catalog-page.ts';

describe('parseLrc', () => {
  it('parses standard LRC with multiple timestamps and metadata tags', () => {
    const raw = [
      '[ar:Rick Astley]',
      '[ti:Never Gonna Give You Up]',
      '[00:18.50]We are no strangers to love',
      '[00:22.100][01:05.00]You know the rules and so do I',
      '[00:40.00]',
    ].join('\n');
    const lines = parseLrc(raw);
    assert.deepEqual(lines, [
      {
        startSeconds: 18.5,
        endSeconds: 22.1,
        text: 'We are no strangers to love',
      },
      {
        startSeconds: 22.1,
        endSeconds: 40,
        text: 'You know the rules and so do I',
      },
      { startSeconds: 40, endSeconds: 65, text: '' },
      {
        startSeconds: 65,
        endSeconds: null,
        text: 'You know the rules and so do I',
      },
    ]);
  });

  it('returns empty array for plain text with no timestamps', () => {
    assert.deepEqual(parseLrc('Just plain lyrics\nLine two'), []);
  });
});

describe('YT Music lyrics page parsing', () => {
  it('finds MUSIC_PAGE_TYPE_TRACK_LYRICS browseId in /next', () => {
    const next = {
      contents: {
        singleColumnMusicWatchNextResultsRenderer: {
          tabbedRenderer: {
            watchNextTabbedResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    endpoint: {
                      browseEndpoint: {
                        browseId: 'MPREb_1',
                        browseEndpointContextSupportedConfigs: {
                          browseEndpointContextMusicConfig: {
                            pageType: 'MUSIC_PAGE_TYPE_TRACK_RELATED',
                          },
                        },
                      },
                    },
                  },
                },
                {
                  tabRenderer: {
                    endpoint: {
                      browseEndpoint: {
                        browseId: 'MPLYt_abc123',
                        browseEndpointContextSupportedConfigs: {
                          browseEndpointContextMusicConfig: {
                            pageType: 'MUSIC_PAGE_TYPE_TRACK_LYRICS',
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    };
    assert.equal(findLyricsBrowseId(next), 'MPLYt_abc123');
  });

  it('extracts plain lyrics and footer source from /browse', () => {
    const browse = {
      contents: {
        sectionListRenderer: {
          contents: [
            {
              musicDescriptionShelfRenderer: {
                description: { runs: [{ text: 'Line 1\nLine 2' }] },
                footer: { runs: [{ text: 'Source: LyricFind' }] },
              },
            },
          ],
        },
      },
    };
    assert.deepEqual(parseLyricsBrowse(browse), {
      lines: null,
      plain: 'Line 1\nLine 2',
      source: 'Source: LyricFind',
    });
  });
});

describe('LyricsService', () => {
  const track = {
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artist: 'Rick Astley',
    album: 'Whenever You Need Somebody',
    durationSeconds: 213,
    thumbnailUrl: null,
  };

  it('prefers synced lyrics from LRCLib and caches the result', async () => {
    let lrcCalls = 0;
    let pageCalls = 0;
    const svc = new LyricsService({
      page: {
        getLyrics() {
          pageCalls += 1;
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Plain YT lyrics',
            source: 'Source: LyricFind',
          });
        },
      },
      lrclibFetch() {
        lrcCalls += 1;
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                syncedLyrics: '[00:01.00]Hello\n[00:05.00]World',
                plainLyrics: 'Hello\nWorld',
              }),
            ),
        });
      },
    });

    const first = await svc.handle('r1', track.videoId, track);
    assert.ok(!('error' in first));
    assert.equal(first.type, 'lyrics');
    assert.equal(first.lines?.length, 2);
    assert.equal(first.plain, null);
    assert.equal(first.source, 'LRCLib');
    assert.equal(pageCalls, 0);

    const second = await svc.handle('r2', track.videoId, track);
    assert.ok(!('error' in second));
    assert.equal(second.id, 'r2');
    assert.equal(lrcCalls, 1, 'second lookup served from cache');
  });

  it('falls back to YT Music page lyrics when LRCLib has no synced lyrics', async () => {
    const svc = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Plain YT lyrics',
            source: 'Source: Musixmatch',
          });
        },
      },
      lrclibFetch() {
        return Promise.resolve({
          ok: false,
          status: 404,
          text: () => Promise.resolve(''),
        });
      },
    });

    const res = await svc.handle('r1', track.videoId, track);
    assert.ok(!('error' in res));
    assert.equal(res.lines, null);
    assert.equal(res.plain, 'Plain YT lyrics');
    assert.equal(res.source, 'Source: Musixmatch');
  });
});

describe('lyrics (1.2) on RemoteServer', () => {
  it('advertises lyrics only at 1.2 and gates 1.1 sessions', async () => {
    const lyrics = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: [
              { startSeconds: 1.5, endSeconds: 4.0, text: 'First line' },
              { startSeconds: 4.0, endSeconds: null, text: 'Second line' },
            ],
            plain: null,
            source: 'LRCLib',
          });
        },
      },
    });
    const h = await startHarness({ lyrics });
    try {
      const { result } = await pairWithSecret(h);

      // 1.1 client does not receive `lyrics` capability and gets unknown_type.
      const c11 = await connectHello(h, result.deviceId, result.token, v11);
      const w11 = await c11.waitFor('welcome');
      assert.deepEqual(w11.protocol, v11);
      assert.ok(!w11.capabilities.includes('lyrics'));
      c11.send({ type: 'lyrics.get', id: 'l0', videoId: 'dQw4w9WgXcQ' });
      const err11 = await c11.waitFor('error', (m) => m.id === 'l0');
      assert.equal(err11.code, 'unknown_type');
      c11.ws.close();

      // 1.2 client receives `lyrics` capability and gets lyrics response.
      const c12 = await connectHello(h, result.deviceId, result.token, v12);
      const w12 = await c12.waitFor('welcome');
      assert.deepEqual(w12.protocol, v12);
      assert.ok(w12.capabilities.includes('lyrics'));
      c12.send({ type: 'lyrics.get', id: 'l1', videoId: 'dQw4w9WgXcQ' });
      const msg = await c12.waitFor('lyrics', (m) => m.id === 'l1');
      assert.equal(msg.videoId, 'dQw4w9WgXcQ');
      assert.equal(msg.lines?.length, 2);
      assert.equal(msg.source, 'LRCLib');
      assert.deepEqual(c12.invalid, []);
      c12.ws.close();
    } finally {
      await h.stop();
    }
  });
});
