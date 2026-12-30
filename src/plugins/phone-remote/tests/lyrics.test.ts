import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  connectHello,
  pairWithSecret,
  startHarness,
  v11,
  v12,
  v13,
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

  it('enriches non-Latin synced and plain lyrics via romanizer and omits unchanged Latin lines', async () => {
    const svc = new LyricsService({
      page: {
        getLyrics(vid) {
          if (vid === 'dQw4w9WgXcQ') {
            return Promise.resolve({
              ok: true,
              lines: [
                { startSeconds: 0, endSeconds: 3, text: '夜に駆ける' },
                { startSeconds: 3, endSeconds: null, text: 'Hello world' },
              ],
              plain: null,
              source: 'LRCLib',
            });
          }
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Привет мир\nHello\nΚαλημέρα',
            source: 'YouTube Music',
          });
        },
      },
      romanizer: {
        romanize(lines) {
          return Promise.resolve(
            lines.map((l) => (l === '夜に駆ける' ? 'yoru ni kakeru' : l)),
          );
        },
      },
    });

    const jp = await svc.handle('r1', 'dQw4w9WgXcQ', null);
    assert.ok(!('error' in jp));
    assert.equal(jp.lines?.[0]?.romanized, 'yoru ni kakeru');
    assert.equal(jp.lines?.[1]?.romanized, undefined);

    // Without custom mappings, Cyrillic and Greek still romanize via romanize-core fallback.
    const svcBasic = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Привет мир\nHello\nΚαλημέρα',
            source: 'YouTube Music',
          });
        },
      },
    });
    const plain = await svcBasic.handle('r2', 'oHg5SJYRHA0', null);
    assert.ok(!('error' in plain));
    assert.equal(plain.plainRomanized, 'Privet mir\n\nKalimera');
  });

  it('does not cache empty lyrics when track metadata was missing for LRCLib', async () => {
    let lrcCalls = 0;
    const svc = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: null,
            source: null,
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
                syncedLyrics: '[00:01.00]Found later',
              }),
            ),
        });
      },
    });

    // First lookup without track metadata skips LRCLib and gets empty from page.
    const bare = await svc.handle('r1', track.videoId, null);
    assert.ok(!('error' in bare));
    assert.equal(bare.lines, null);
    assert.equal(lrcCalls, 0);

    // Subsequent lookup once track metadata is available still queries LRCLib.
    const full = await svc.handle('r2', track.videoId, track);
    assert.ok(!('error' in full));
    assert.equal(full.lines?.[0]?.text, 'Found later');
    assert.equal(lrcCalls, 1);
  });

  it('does not cache an in-flight lookup that finishes after clear()', async () => {
    let release!: () => void;
    let calls = 0;
    const svc = new LyricsService({
      page: {
        getLyrics() {
          calls += 1;
          if (calls === 1) {
            return new Promise((resolve) => {
              release = () =>
                resolve({
                  ok: true,
                  lines: null,
                  plain: 'First',
                  source: 'YouTube Music',
                });
            });
          }
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Second',
            source: 'YouTube Music',
          });
        },
      },
    });

    const firstPromise = svc.handle('r1', track.videoId, null);
    svc.clear();
    release();
    const first = await firstPromise;
    assert.ok(!('error' in first));
    assert.equal(first.plain, 'First');

    const second = await svc.handle('r2', track.videoId, null);
    assert.ok(!('error' in second));
    assert.equal(second.plain, 'Second');
    assert.equal(calls, 2);
  });

  it('does not cache empty lyrics when one source transiently failed', async () => {
    let lrcAttempt = 0;
    const svcLrcTransient = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: null,
            source: null,
          });
        },
      },
      lrclibFetch() {
        lrcAttempt += 1;
        if (lrcAttempt <= 2) {
          return Promise.resolve({
            ok: false,
            status: 500,
            text: () => Promise.resolve(''),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({ syncedLyrics: '[00:02.00]Recovered' }),
            ),
        });
      },
    });

    const first = await svcLrcTransient.handle('r1', track.videoId, track);
    assert.ok(!('error' in first));
    assert.equal(first.lines, null);
    assert.equal(first.plain, null);

    const second = await svcLrcTransient.handle('r2', track.videoId, track);
    assert.ok(!('error' in second));
    assert.equal(second.lines?.[0]?.text, 'Recovered');

    let pageAttempt = 0;
    const svcPageTransient = new LyricsService({
      page: {
        getLyrics() {
          pageAttempt += 1;
          if (pageAttempt === 1) {
            return Promise.resolve({ ok: false, code: 'unavailable' });
          }
          return Promise.resolve({
            ok: true,
            lines: null,
            plain: 'Recovered from page',
            source: 'YouTube Music',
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

    const p1 = await svcPageTransient.handle('r3', track.videoId, track);
    assert.ok(!('error' in p1));
    assert.equal(p1.plain, null);

    const p2 = await svcPageTransient.handle('r4', track.videoId, track);
    assert.ok(!('error' in p2));
    assert.equal(p2.plain, 'Recovered from page');
  });
});

describe('lyrics (1.2 / 1.3) on RemoteServer', () => {
  it('advertises lyrics at 1.2, lyrics.romanize at 1.3, and strips romanized fields for 1.2 clients', async () => {
    const lyrics = new LyricsService({
      page: {
        getLyrics() {
          return Promise.resolve({
            ok: true,
            lines: [
              { startSeconds: 1.5, endSeconds: 4.0, text: '夜に駆ける' },
              { startSeconds: 4.0, endSeconds: null, text: 'Second line' },
            ],
            plain: null,
            source: 'LRCLib',
          });
        },
      },
      romanizer: {
        romanize(lines) {
          return Promise.resolve(
            lines.map((l) => (l === '夜に駆ける' ? 'yoru ni kakeru' : l)),
          );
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
      assert.ok(!w11.capabilities.includes('lyrics.romanize'));
      c11.send({ type: 'lyrics.get', id: 'l0', videoId: 'dQw4w9WgXcQ' });
      const err11 = await c11.waitFor('error', (m) => m.id === 'l0');
      assert.equal(err11.code, 'unknown_type');
      c11.ws.close();

      // 1.2 client receives `lyrics` (not `lyrics.romanize`) and has romanized fields stripped.
      const c12 = await connectHello(h, result.deviceId, result.token, v12);
      const w12 = await c12.waitFor('welcome');
      assert.deepEqual(w12.protocol, v12);
      assert.ok(w12.capabilities.includes('lyrics'));
      assert.ok(!w12.capabilities.includes('lyrics.romanize'));
      c12.send({ type: 'lyrics.get', id: 'l1', videoId: 'dQw4w9WgXcQ' });
      const msg12 = await c12.waitFor('lyrics', (m) => m.id === 'l1');
      assert.equal(msg12.videoId, 'dQw4w9WgXcQ');
      assert.equal(msg12.lines?.length, 2);
      assert.equal(msg12.lines?.[0]?.romanized, undefined);
      assert.equal(msg12.source, 'LRCLib');
      assert.deepEqual(c12.invalid, []);
      c12.ws.close();

      // 1.3 client receives `lyrics.romanize` and gets romanized lines.
      const c13 = await connectHello(h, result.deviceId, result.token, v13);
      const w13 = await c13.waitFor('welcome');
      assert.deepEqual(w13.protocol, v13);
      assert.ok(w13.capabilities.includes('lyrics'));
      assert.ok(w13.capabilities.includes('lyrics.romanize'));
      c13.send({ type: 'lyrics.get', id: 'l2', videoId: 'dQw4w9WgXcQ' });
      const msg13 = await c13.waitFor('lyrics', (m) => m.id === 'l2');
      assert.equal(msg13.lines?.[0]?.romanized, 'yoru ni kakeru');
      assert.equal(msg13.lines?.[1]?.romanized, undefined);
      assert.deepEqual(c13.invalid, []);
      c13.ws.close();
    } finally {
      await h.stop();
    }
  });
});
