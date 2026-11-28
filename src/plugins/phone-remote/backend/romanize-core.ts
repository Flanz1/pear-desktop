/**
 * Pure-Node script detection, canonicalisation, and lightweight Cyrillic /
 * Greek transliteration for phone-remote lyrics romanization.
 *
 * Full CJK / Thai / Indic romanization runs in the renderer via romanize.ts
 * using the libraries already bundled by Pear Desktop; this module handles
 * fast-path script detection, diff checks, and Cyrillic/Greek without external
 * dependencies so backend unit tests run under plain `node --test`.
 */

const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF\uFF66-\uFF9F]/;
const HANGUL_RE = /[ㄱ-ㅎㅏ-ㅣ가-힣]/;
const CJK_RE = /[\u4E00-\u9FFF]/;
const THAI_RE = /[\u0E00-\u0E7F]/;
const INDIC_RE =
  /\p{Script=Devanagari}|\p{Script=Bengali}|\p{Script=Gurmukhi}|\p{Script=Gujarati}|\p{Script=Oriya}|\p{Script=Tamil}|\p{Script=Telugu}|\p{Script=Kannada}|\p{Script=Malayalam}/u;
const CYRILLIC_RE = /[\u0400-\u04FF]/;
const GREEK_RE = /[\u0370-\u03FF\u1F00-\u1FFF]/;

export const hasJapaneseKana = (lines: readonly string[]): boolean =>
  lines.some((line) => KANA_RE.test(line));

export const hasKoreanHangul = (lines: readonly string[]): boolean =>
  lines.some((line) => HANGUL_RE.test(line));

export const hasCjkIdeographs = (lines: readonly string[]): boolean =>
  lines.some((line) => CJK_RE.test(line));

export const hasThaiScript = (lines: readonly string[]): boolean =>
  lines.some((line) => THAI_RE.test(line));

export const hasIndicScript = (lines: readonly string[]): boolean =>
  lines.some((line) => INDIC_RE.test(line));

export const hasCyrillicScript = (lines: readonly string[]): boolean =>
  lines.some((line) => CYRILLIC_RE.test(line));

export const hasGreekScript = (lines: readonly string[]): boolean =>
  lines.some((line) => GREEK_RE.test(line));

export const hasRomanizableScript = (lines: readonly string[]): boolean =>
  hasJapaneseKana(lines) ||
  hasKoreanHangul(lines) ||
  hasCjkIdeographs(lines) ||
  hasThaiScript(lines) ||
  hasIndicScript(lines) ||
  hasCyrillicScript(lines) ||
  hasGreekScript(lines);

export const normalizeSpaces = (text: string): string =>
  text
    .replaceAll(/\u0020|\u00A0|[\u2000-\u200A]|\u202F|\u205F|\u3000/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();

export const canonicalizeRomanized = (text: string): string =>
  normalizeSpaces(text)
    .replaceAll(/([([]) ([^ ])/g, '$1$2')
    .replaceAll(/([^ ]) ([)\]])/g, '$1$2')
    .replaceAll(/([^ ]) ([.,!?])/g, '$1$2')
    .replaceAll(/\s+'\s+/g, "'")
    .trim();

/** True when romanization produced readable text that actually differs from the original. */
export const isMeaningfullyDifferent = (
  original: string,
  romanized: string,
): boolean => {
  const a = normalizeSpaces(original).toLowerCase();
  const b = normalizeSpaces(romanized).toLowerCase();
  return b.length > 0 && a !== b;
};

const CYRILLIC_MAP: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  ґ: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  є: 'ye',
  ж: 'zh',
  з: 'z',
  и: 'i',
  і: 'i',
  ї: 'yi',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ў: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ђ: 'dj',
  ј: 'j',
  љ: 'lj',
  њ: 'nj',
  ћ: 'c',
  џ: 'dz',
};

const GREEK_MAP: Readonly<Record<string, string>> = {
  α: 'a',
  β: 'v',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  ζ: 'z',
  η: 'i',
  θ: 'th',
  ι: 'i',
  κ: 'k',
  λ: 'l',
  μ: 'm',
  ν: 'n',
  ξ: 'x',
  ο: 'o',
  π: 'p',
  ρ: 'r',
  σ: 's',
  ς: 's',
  τ: 't',
  υ: 'y',
  φ: 'f',
  χ: 'ch',
  ψ: 'ps',
  ω: 'o',
};

const matchCase = (source: string, mapped: string): string => {
  if (!mapped) return '';
  const isUpper = source !== source.toLowerCase();
  if (!isUpper) return mapped;
  return mapped[0].toUpperCase() + mapped.slice(1);
};

export const romanizeCyrillic = (line: string): string => {
  if (!CYRILLIC_RE.test(line)) return line;
  let out = '';
  for (const ch of line) {
    const lower = ch.toLowerCase();
    if (lower in CYRILLIC_MAP) {
      out += matchCase(ch, CYRILLIC_MAP[lower]);
    } else {
      out += ch;
    }
  }
  return out;
};

export const romanizeGreek = (line: string): string => {
  if (!GREEK_RE.test(line)) return line;
  // Strip Greek diacritics (tonos, dialytika, polytonic) first so base letters map cleanly.
  const stripped = line.normalize('NFD').replaceAll(/[\u0300-\u036F]/g, '');
  let out = '';
  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    const lower = ch.toLowerCase();
    const nextLower = stripped[i + 1]?.toLowerCase() ?? '';
    if (lower === 'ο' && nextLower === 'υ') {
      out += matchCase(ch, 'ou');
      i += 1;
      continue;
    }
    if (lower in GREEK_MAP) {
      out += matchCase(ch, GREEK_MAP[lower]);
    } else {
      out += ch;
    }
  }
  return out;
};

/** Pure-TS fallback applied when only Cyrillic/Greek are present or IPC is unavailable. */
export const romanizeBasicScripts = (line: string): string => {
  let out = line;
  if (CYRILLIC_RE.test(out)) out = romanizeCyrillic(out);
  if (GREEK_RE.test(out)) out = romanizeGreek(out);
  return out;
};
