import { afterEach, describe, expect, it, vi } from 'vitest';

// The xenaxio build only has DE/EN/RU/UK pages (spec W6, step 157,
// LITE_LOCALES=en,de,ru,uk). A browser in another language used to switch the
// app to a locale the build has no pages for, which is a 404.

function setBrowserLanguages(languages: string[]) {
  vi.stubGlobal('navigator', { languages, language: languages[0] });
}

async function loadDetect(bff: boolean) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_XENAXIO_BFF', bff ? '1' : '');
  return import('@/i18n/detect-locale');
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('locale detection in the xenaxio build', () => {
  it('ignores browser languages the product does not have', async () => {
    const { detectBrowserLocale } = await loadDetect(true);
    setBrowserLanguages(['fr-FR', 'fr', 'en-US']);
    expect(detectBrowserLocale('en')).toBe('en');
    setBrowserLanguages(['fr', 'de-DE']);
    expect(detectBrowserLocale('en')).toBe('de');
  });

  it('picks Russian and Ukrainian from the browser (step 157)', async () => {
    const { detectBrowserLocale } = await loadDetect(true);
    setBrowserLanguages(['ru-RU', 'ru', 'en-US']);
    expect(detectBrowserLocale('en')).toBe('ru');
    setBrowserLanguages(['uk-UA', 'de-DE']);
    expect(detectBrowserLocale('en')).toBe('uk');
  });

  it('treats a stored choice outside the product languages as auto', async () => {
    const { isUsableLocaleChoice } = await loadDetect(true);
    expect(isUsableLocaleChoice('fr')).toBe(false);
    expect(isUsableLocaleChoice('auto')).toBe(false);
    expect(isUsableLocaleChoice('de')).toBe(true);
    expect(isUsableLocaleChoice('ru')).toBe(true);
    expect(isUsableLocaleChoice('uk')).toBe(true);
  });

  it('keeps upstream behaviour without the BFF flag', async () => {
    const { detectBrowserLocale, isUsableLocaleChoice } = await loadDetect(false);
    setBrowserLanguages(['fr-FR']);
    expect(detectBrowserLocale('en')).toBe('fr');
    expect(isUsableLocaleChoice('fr')).toBe(true);
  });
});
