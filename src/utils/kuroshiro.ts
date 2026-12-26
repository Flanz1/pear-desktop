import Kuroshiro from 'kuroshiro';
import KuromojiAnalyzer from 'kuroshiro-analyzer-kuromoji';

const KUROMOJI_DICT_URL = 'https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/';

let kuroshiroPromise: Promise<Kuroshiro> | null = null;

/**
 * The renderer's only Japanese analyzer. Its dictionary takes about 170 MB of
 * memory, so plugins must share it instead of creating their own.
 */
export const getKuroshiro = (): Promise<Kuroshiro> => {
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
