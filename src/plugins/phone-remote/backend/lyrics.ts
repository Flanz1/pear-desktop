/**
 * Lyrics (protocol 1.2): fetches synced or plain lyrics on the desktop so the
 * phone never has to touch the internet. Prefers synced LRC lines from LRCLib,
 * falling back to YouTube Music's own lyrics tab via the page bridge.
 *
 * Pure Node (no Electron imports): runs under `node --test`.
 */
import {
  canonicalizeRomanized,
  hasRomanizableScript,
  isMeaningfullyDifferent,
  romanizeBasicScripts,
} from './romanize-core.ts';

import {
  LIMITS,
  type ErrorCode,
  type LyricsLine,
  type LyricsMessage,
  type Track,
} from '../../../../protocol/src/index.ts';

export interface LyricsPagePort {
  getLyrics(videoId: string): Promise<unknown>;
}

export interface LyricsRomanizer {
  romanize(lines: readonly string[]): Promise<string[] | null>;
}

export interface LyricsFetchInit {
  signal: AbortSignal;
}

export type LyricsFetch = (
  url: string,
  init: LyricsFetchInit,
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

export interface LyricsError {
  error: ErrorCode;
  message: string;
}

export type LyricsAnswer = LyricsMessage | LyricsError;

export interface LyricsHandler {
  handle(
    id: string,
    videoId: string,
    track: Track | null,
  ): Promise<LyricsAnswer>;
  clear(): void;
}

interface ResolvedLyrics {
  lines: LyricsLine[] | null;
  plain: string | null;
  plainRomanized?: string | null;
  source: string | null;
}

const LRCLIB_BASE = 'https://lrclib.net';
const FETCH_TIMEOUT_MS = 5_000;
const MAX_RESPONSE_CHARS = 256 * 1024;
const MAX_CACHE_ENTRIES = 100;
const MAX_SECONDS = 24 * 60 * 60;
const DURATION_TOLERANCE_SECONDS = 15;

// Matches `[mm:ss]`, `[mm:ss.xx]`, `[mm:ss.xxx]` (with `.` or `:`).
const LRC_TAG_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/**
 * Parses standard LRC text into sorted, protocol-bounded timed lines.
 * Supports multiple timestamps per line and drops metadata tags like `[ar:...]`.
 */
export const parseLrc = (raw: string): LyricsLine[] => {
  const entries: { startSeconds: number; text: string }[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const times: number[] = [];
    LRC_TAG_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = LRC_TAG_RE.exec(rawLine)) !== null) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fracStr = match[3] ?? '';
      const frac = fracStr
        ? Number(fracStr) / Math.pow(10, fracStr.length)
        : 0;
      const total = (minutes * 60) + seconds + frac;
      if (Number.isFinite(total) && total >= 0 && total <= MAX_SECONDS) {
        times.push(Math.round(total * 1000) / 1000);
      }
    }
    if (times.length === 0) continue;
    const text = rawLine.replace(LRC_TAG_RE, '').trim().slice(0, LIMITS.textMax);
    for (const startSeconds of times) {
      entries.push({ startSeconds, text });
    }
  }
  entries.sort((a, b) => a.startSeconds - b.startSeconds);
  const limited = entries.slice(0, LIMITS.lyricsMaxLines);
  return limited.map((entry, idx) => {
    const next = limited[idx + 1];
    const endSeconds =
      next && next.startSeconds > entry.startSeconds
        ? next.startSeconds
        : null;
    return {
      startSeconds: entry.startSeconds,
      endSeconds,
      text: entry.text,
    };
  });
};

const clampSeconds = (n: unknown): number | null => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  if (n < 0 || n > MAX_SECONDS) return null;
  return Math.round(n * 1000) / 1000;
};

const sanitizeLines = (raw: unknown): LyricsLine[] | null => {
  if (!Array.isArray(raw)) return null;
  const out: LyricsLine[] = [];
  for (const item of raw) {
    if (out.length >= LIMITS.lyricsMaxLines) break;
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const startSeconds = clampSeconds(r.startSeconds);
    if (startSeconds === null) continue;
    const endRaw = clampSeconds(r.endSeconds);
    const endSeconds =
      endRaw !== null && endRaw >= startSeconds ? endRaw : null;
    const text =
      typeof r.text === 'string' ? r.text.slice(0, LIMITS.textMax) : '';
    out.push({ startSeconds, endSeconds, text });
  }
  out.sort((a, b) => a.startSeconds - b.startSeconds);
  return out.length > 0 ? out : null;
};

const sanitizePlain = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, LIMITS.lyricsPlainMax);
  return trimmed.length > 0 ? trimmed : null;
};

const sanitizeSource = (raw: unknown): string | null => {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, LIMITS.textMax);
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const artistMatches = (expected: string, candidate: string): boolean => {
  const a = normalizeName(expected);
  const b = normalizeName(candidate);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const partsA = a.split(/[&,]/).map((p) => p.trim()).filter(Boolean);
  const partsB = b.split(/[&,]/).map((p) => p.trim()).filter(Boolean);
  return partsA.some((pa) => partsB.some((pb) => pa === pb));
};

interface LrcLibRecord {
  artistName?: unknown;
  duration?: unknown;
  instrumental?: unknown;
  plainLyrics?: unknown;
  syncedLyrics?: unknown;
}

const fetchJson = async (
  doFetch: LyricsFetch,
  url: string,
): Promise<{ status: number; data: unknown } | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await doFetch(url, { signal: controller.signal });
    if (res.status === 404) return { status: 404, data: null };
    if (!res.ok) return null;
    const text = await res.text();
    if (text.length > MAX_RESPONSE_CHARS) return null;
    const data: unknown = JSON.parse(text);
    return { status: res.status, data };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const extractLrcLibRecord = (rec: unknown): ResolvedLyrics | null => {
  if (!rec || typeof rec !== 'object') return null;
  const r = rec as LrcLibRecord;
  if (r.instrumental === true) return null;
  const syncedRaw = typeof r.syncedLyrics === 'string' ? r.syncedLyrics : null;
  const lines = syncedRaw ? parseLrc(syncedRaw) : [];
  if (lines.length > 0) {
    return { lines, plain: null, source: 'LRCLib' };
  }
  const plain = sanitizePlain(r.plainLyrics);
  if (plain) {
    return { lines: null, plain, source: 'LRCLib' };
  }
  return null;
};

export interface LyricsServiceOptions {
  page?: LyricsPagePort;
  lrclibFetch?: LyricsFetch;
  romanizer?: LyricsRomanizer;
  maxCacheEntries?: number;
}

export class LyricsService implements LyricsHandler {
  private readonly page: LyricsPagePort | null;
  private readonly lrclibFetch: LyricsFetch | null;
  private readonly romanizer: LyricsRomanizer | null;
  private readonly maxCache: number;
  private readonly cache = new Map<string, ResolvedLyrics>();
  private readonly inFlight = new Map<
    string,
    Promise<{ lyrics: ResolvedLyrics; complete: boolean } | LyricsError>
  >();
  private generation = 0;

  constructor(opts: LyricsServiceOptions) {
    this.page = opts.page ?? null;
    this.lrclibFetch = opts.lrclibFetch ?? null;
    this.romanizer = opts.romanizer ?? null;
    this.maxCache = opts.maxCacheEntries ?? MAX_CACHE_ENTRIES;
  }

  async handle(
    id: string,
    videoId: string,
    track: Track | null,
  ): Promise<LyricsAnswer> {
    const cached = this.cache.get(videoId);
    if (cached) {
      this.cache.delete(videoId);
      this.cache.set(videoId, cached);
      return { type: 'lyrics', id, videoId, ...cached };
    }

    const matchTrack =
      track && track.videoId === videoId && track.title && track.artist
        ? track
        : null;
    const gen = this.generation;
    const key = matchTrack ? `full:${videoId}` : `bare:${videoId}`;

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.resolve(videoId, matchTrack).finally(() => {
        if (this.inFlight.get(key) === pending) {
          this.inFlight.delete(key);
        }
      });
      this.inFlight.set(key, pending);
    }

    const result = await pending;
    if ('error' in result) return result;
    const hasLyrics =
      result.lyrics.lines !== null || result.lyrics.plain !== null;
    const allSourcesChecked = !this.lrclibFetch || matchTrack !== null;
    if (
      gen === this.generation &&
      (hasLyrics || (allSourcesChecked && result.complete))
    ) {
      this.remember(videoId, result.lyrics);
    }
    return { type: 'lyrics', id, videoId, ...result.lyrics };
  }

  clear(): void {
    this.generation += 1;
    this.cache.clear();
    this.inFlight.clear();
  }

  private remember(videoId: string, value: ResolvedLyrics): void {
    this.cache.delete(videoId);
    this.cache.set(videoId, value);
    while (this.cache.size > this.maxCache) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private async resolve(
    videoId: string,
    track: Track | null,
  ): Promise<{ lyrics: ResolvedLyrics; complete: boolean } | LyricsError> {
    const base = await this.fetchBase(videoId, track);
    if ('error' in base) return base;
    return {
      lyrics: await this.enrichRomanization(base.lyrics),
      complete: base.complete,
    };
  }

  private async fetchBase(
    videoId: string,
    track: Track | null,
  ): Promise<{ lyrics: ResolvedLyrics; complete: boolean } | LyricsError> {
    let lrcFallback: ResolvedLyrics | null = null;
    let lrcFailed = false;

    const matchTrack =
      track && track.videoId === videoId && track.title && track.artist
        ? track
        : null;

    if (this.lrclibFetch && matchTrack) {
      const lrc = await this.queryLrcLib(matchTrack);
      if (lrc === 'failed') {
        lrcFailed = true;
      } else if (lrc?.lines) {
        return { lyrics: lrc, complete: true };
      } else if (lrc?.plain) {
        lrcFallback = lrc;
      }
    }

    let pageFailed = false;
    if (this.page) {
      const pageRes = await this.queryPage(videoId);
      if (pageRes === 'failed') {
        pageFailed = true;
      } else if (pageRes && (pageRes.lines || pageRes.plain)) {
        return { lyrics: pageRes, complete: true };
      }
    }

    if (lrcFallback) return { lyrics: lrcFallback, complete: !pageFailed };

    const triedPage = this.page !== null;
    const triedLrc = this.lrclibFetch !== null && matchTrack !== null;
    if (
      (triedPage && pageFailed && (!triedLrc || lrcFailed)) ||
      (!triedPage && triedLrc && lrcFailed)
    ) {
      return { error: 'unavailable', message: 'Lyrics unavailable' };
    }

    return {
      lyrics: { lines: null, plain: null, source: null },
      complete: !lrcFailed && !pageFailed,
    };
  }

  private async romanizeBatch(
    texts: readonly string[],
  ): Promise<string[] | null> {
    if (!hasRomanizableScript(texts)) return null;
    if (this.romanizer) {
      try {
        const res = await this.romanizer.romanize(texts);
        if (res && res.length === texts.length) return res;
      } catch {
        // Fall through to basic pure-TS Cyrillic/Greek fallback so lyrics still deliver.
      }
    }
    return texts.map((t) => canonicalizeRomanized(romanizeBasicScripts(t)));
  }

  private async enrichRomanization(
    resolved: ResolvedLyrics,
  ): Promise<ResolvedLyrics> {
    if (resolved.lines && resolved.lines.length > 0) {
      const texts = resolved.lines.map((l) => l.text);
      const rom = await this.romanizeBatch(texts);
      if (!rom) return resolved;
      let anyChanged = false;
      const enriched: LyricsLine[] = resolved.lines.map((line, i) => {
        const candidate = canonicalizeRomanized(rom[i] ?? '').slice(
          0,
          LIMITS.textMax,
        );
        if (isMeaningfullyDifferent(line.text, candidate)) {
          anyChanged = true;
          return { ...line, romanized: candidate };
        }
        return line;
      });
      return anyChanged ? { ...resolved, lines: enriched } : resolved;
    }

    if (resolved.plain) {
      const split = resolved.plain.split(/\r?\n/);
      const rom = await this.romanizeBatch(split);
      if (!rom) return resolved;
      let anyChanged = false;
      const mapped = split.map((orig, i) => {
        const candidate = canonicalizeRomanized(rom[i] ?? '');
        if (isMeaningfullyDifferent(orig, candidate)) {
          anyChanged = true;
          return candidate;
        }
        return '';
      });
      if (!anyChanged) return resolved;
      const joined = mapped.join('\n').slice(0, LIMITS.lyricsPlainMax);
      if (joined.trim().length === 0) return resolved;
      return { ...resolved, plainRomanized: joined };
    }

    return resolved;
  }

  private async queryLrcLib(
    track: Track,
  ): Promise<ResolvedLyrics | null | 'failed'> {
    const doFetch = this.lrclibFetch;
    if (!doFetch) return null;

    // 1. Exact lookup via /api/get when duration is known.
    if (track.durationSeconds !== null) {
      const params = new URLSearchParams({
        track_name: track.title,
        artist_name: track.artist,
        duration: String(Math.round(track.durationSeconds)),
      });
      if (track.album) params.set('album_name', track.album);
      const exact = await fetchJson(
        doFetch,
        `${LRCLIB_BASE}/api/get?${params.toString()}`,
      );
      if (exact && exact.status !== 404) {
        const parsed = extractLrcLibRecord(exact.data);
        if (parsed) return parsed;
      }
    }

    // 2. Search fallback via /api/search.
    const searchParams = new URLSearchParams({
      track_name: track.title,
      artist_name: track.artist,
    });
    if (track.album) searchParams.set('album_name', track.album);
    const search = await fetchJson(
      doFetch,
      `${LRCLIB_BASE}/api/search?${searchParams.toString()}`,
    );
    if (!search) return 'failed';
    if (!Array.isArray(search.data)) return null;

    const candidates = search.data.filter((item): item is LrcLibRecord => {
      if (!item || typeof item !== 'object') return false;
      const r = item as LrcLibRecord;
      if (r.instrumental === true) return false;
      if (typeof r.artistName !== 'string') return false;
      if (!artistMatches(track.artist, r.artistName)) return false;
      if (
        track.durationSeconds !== null &&
        typeof r.duration === 'number' &&
        Math.abs(r.duration - track.durationSeconds) >
          DURATION_TOLERANCE_SECONDS
      ) {
        return false;
      }
      return true;
    });

    if (candidates.length === 0) return null;
    if (track.durationSeconds !== null) {
      const target = track.durationSeconds;
      candidates.sort((a, b) => {
        const da =
          typeof a.duration === 'number'
            ? Math.abs(a.duration - target)
            : Number.POSITIVE_INFINITY;
        const db =
          typeof b.duration === 'number'
            ? Math.abs(b.duration - target)
            : Number.POSITIVE_INFINITY;
        return da - db;
      });
    }

    let plainBest: ResolvedLyrics | null = null;
    for (const c of candidates) {
      const parsed = extractLrcLibRecord(c);
      if (parsed?.lines) return parsed;
      if (!plainBest && parsed?.plain) plainBest = parsed;
    }
    return plainBest;
  }

  private async queryPage(
    videoId: string,
  ): Promise<ResolvedLyrics | null | 'failed'> {
    if (!this.page) return null;
    try {
      const raw = await this.page.getLyrics(videoId);
      if (!raw || typeof raw !== 'object') return 'failed';
      const r = raw as Record<string, unknown>;
      if (r.ok !== true) return 'failed';
      const lines = sanitizeLines(r.lines);
      const plain = lines ? null : sanitizePlain(r.plain);
      const source =
        sanitizeSource(r.source) ??
        (lines || plain ? 'YouTube Music' : null);
      return { lines, plain, source };
    } catch {
      return 'failed';
    }
  }
}
