/**
 * Renderer-side lyrics romanizer for phone-remote.
 *
 * Reuses the romanization libraries already bundled in Pear Desktop's renderer
 * (kuroshiro/kuromoji, es-hangul, hanja, pinyin-pro, @dehoist/romanize-thai,
 * @indic-transliteration/sanscript, tinyld) and adds song-level script
 * disambiguation (so Kanji-only lines in Japanese songs stay Japanese romaji
 * instead of falling back to Chinese pinyin) plus Cyrillic and Greek support.
 */
import { romanize as romanizeThaiFrag } from '@dehoist/romanize-thai';
import Sanscript from '@indic-transliteration/sanscript';
import { romanize as esHangulRomanize } from 'es-hangul';
import hanja from 'hanja';
import Kuroshiro from 'kuroshiro';
import KuromojiAnalyzer from 'kuroshiro-analyzer-kuromoji';
import { pinyin } from 'pinyin-pro';
import { detect } from 'tinyld';

import {
  canonicalizeRomanized,
  hasCjkIdeographs,
  hasCyrillicScript,
  hasGreekScript,
  hasIndicScript,
  hasJapaneseKana,
  hasKoreanHangul,
  hasRomanizableScript,
  hasThaiScript,
  romanizeBasicScripts,
} from './backend/romanize-core';

const KUROMOJI_DICT_URL = 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/';

let kuroshiroPromise: Promise<Kuroshiro> | null = null;

const getKuroshiro = (): Promise<Kuroshiro> => {
  if (!kuroshiroPromise) {
    const instance = new Kuroshiro();
    kuroshiroPromise = instance
      .init(new KuromojiAnalyzer({ dictPath: KUROMOJI_DICT_URL }))
      .then(() => instance)
      .catch((err: unknown) => {
        // Allow retry on a future request if the CDN was temporarily unreachable.
        kuroshiroPromise = null;
        throw err;
      });
  }
  return kuroshiroPromise;
};

const romanizeJapanese = async (line: string): Promise<string> => {
  try {
    const k = await getKuroshiro();
    return await k.convert(line, { to: 'romaji', mode: 'spaced' });
  } catch {
    // Offline fallback: convert Hiragana/Katakana locally even without the Kuromoji dict.
    try {
      return Kuroshiro.Util.kanaToRomaji(line, 'hepburn');
    } catch {
      return line;
    }
  }
};

const romanizeKorean = (line: string): string => {
  try {
    return esHangulRomanize(hanja.translate(line, 'SUBSTITUTION'));
  } catch {
    return line;
  }
};

const romanizeChinese = (line: string): string =>
  line.replaceAll(/[\u4E00-\u9FFF]+/g, (match) =>
    pinyin(match, { separator: ' ' }),
  );

const thaiSegmenter = Intl.Segmenter.supportedLocalesOf('th').includes('th')
  ? new Intl.Segmenter('th', { granularity: 'word' })
  : null;

const romanizeThai = (line: string): string => {
  try {
    if (!thaiSegmenter) return romanizeThaiFrag(line);
    const segments = Array.from(thaiSegmenter.segment(line));
    return segments
      .map((s) =>
        s.isWordLike ? romanizeThaiFrag(s.segment) : s.segment.trim(),
      )
      .join(' ')
      .trim();
  } catch {
    return line;
  }
};

const INDIC_SCRIPTS: readonly { re: RegExp; scheme: string }[] = [
  { re: /[\u0900-\u097F]+/g, scheme: 'devanagari' },
  { re: /[\u0980-\u09FF]+/g, scheme: 'bengali' },
  { re: /[\u0A00-\u0A7F]+/g, scheme: 'gurmukhi' },
  { re: /[\u0A80-\u0AFF]+/g, scheme: 'gujarati' },
  { re: /[\u0B00-\u0B7F]+/g, scheme: 'oriya' },
  { re: /[\u0B80-\u0BFF]+/g, scheme: 'tamil' },
  { re: /[\u0C00-\u0C7F]+/g, scheme: 'telugu' },
  { re: /[\u0C80-\u0CFF]+/g, scheme: 'kannada' },
  { re: /[\u0D00-\u0D7F]+/g, scheme: 'malayalam' },
];

const romanizeIndic = (line: string): string => {
  let out = line;
  for (const { re, scheme } of INDIC_SCRIPTS) {
    out = out.replaceAll(re, (segment) => {
      try {
        const iast = Sanscript.t(segment, scheme, 'iast');
        return iast
          .normalize('NFD')
          .replaceAll(/[\u0300-\u036F]/g, '')
          .replaceAll(/[\u09BC\u09BE-\u09CD]/g, '');
      } catch {
        return segment;
      }
    });
  }
  return out;
};

type SongCjkHint = 'ja' | 'ko' | 'zh' | null;

const detectSongCjkHint = (lines: readonly string[]): SongCjkHint => {
  if (hasJapaneseKana(lines)) return 'ja';
  if (hasKoreanHangul(lines)) return 'ko';
  if (!hasCjkIdeographs(lines)) return null;
  const sample = lines.join('\n').slice(0, 2000);
  const lang = detect(sample);
  if (lang === 'ja') return 'ja';
  if (lang === 'ko') return 'ko';
  return 'zh';
};

const romanizeLine = async (
  raw: string,
  cjkHint: SongCjkHint,
): Promise<string> => {
  if (!raw.trim() || !hasRomanizableScript([raw])) return raw;

  let out = raw;
  const lineHasKana = hasJapaneseKana([out]);
  const lineHasHangul = hasKoreanHangul([out]);
  const lineHasCjk = hasCjkIdeographs([out]);

  if (lineHasKana || (lineHasCjk && cjkHint === 'ja')) {
    out = await romanizeJapanese(out);
  } else if (lineHasHangul || (lineHasCjk && cjkHint === 'ko')) {
    out = romanizeKorean(out);
  } else if (lineHasCjk) {
    out = romanizeChinese(out);
  }

  // Handle mixed-script lines (e.g. a Japanese song with a Korean or Thai phrase).
  if (hasKoreanHangul([out])) out = romanizeKorean(out);
  if (hasCjkIdeographs([out])) out = romanizeChinese(out);
  if (hasThaiScript([out])) out = romanizeThai(out);
  if (hasIndicScript([out])) out = romanizeIndic(out);
  if (hasCyrillicScript([out]) || hasGreekScript([out])) {
    out = romanizeBasicScripts(out);
  }

  return canonicalizeRomanized(out);
};

/** Romanizes a batch of lyric lines, keeping 1:1 line indices. */
export const romanizeLines = async (
  lines: readonly string[],
): Promise<string[]> => {
  if (lines.length === 0 || !hasRomanizableScript(lines)) {
    return [...lines];
  }
  const cjkHint = detectSongCjkHint(lines);
  const result: string[] = [];
  for (const line of lines) {
    result.push(await romanizeLine(line, cjkHint));
  }
  return result;
};
