import i18next, { init, t as i18t, changeLanguage } from 'i18next';
import { languageResources } from 'virtual:i18n';

export const APPLICATION_NAME =
  '\u0059\u006f\u0075\u0054\u0075\u0062\u0065\u0020\u004d\u0075\u0073\u0069\u0063';

const FALLBACK_LANGUAGE = 'en';

// The locales i18next looks a key up in: 'pt-BR' -> 'pt' -> 'en'.
const getLookupLocales = (language: string) => {
  const parts = language.split('-');
  return [
    ...parts.map((_, i) => parts.slice(0, parts.length - i).join('-')),
    FALLBACK_LANGUAGE,
  ];
};

/**
 * @param language Load only the locales needed to translate to this language.
 * Omit it where the language can change later (the main process).
 */
export const loadI18n = async (language?: string) =>
  await init({
    resources: await languageResources(
      language === undefined ? undefined : getLookupLocales(language),
    ),
    lng: FALLBACK_LANGUAGE,
    fallbackLng: FALLBACK_LANGUAGE,
    interpolation: {
      escapeValue: false,
    },
  });

export const setLanguage = async (language: string) =>
  await changeLanguage(language);

export const t = i18t.bind(i18next);
