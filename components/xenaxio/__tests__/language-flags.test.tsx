import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

// Step 157: the language picker of the xenaxio build shows Russian by its
// code ("RU"), never by a flag; the other languages keep their flags.

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));
vi.mock('@/i18n/detect-locale', () => ({ getEffectiveLocale: () => 'en' }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('language picker in the xenaxio build', () => {
  it('shows RU instead of a flag, Ukrainian and German with flags', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_XENAXIO_BFF', '1');
    Element.prototype.scrollIntoView = vi.fn();
    const { useLocaleStore } = await import('@/stores/locale-store');
    const { LanguageSwitcher } = await import('@/components/ui/language-switcher');
    useLocaleStore.setState({ locale: 'en', setLocale: vi.fn() });
    render(<LanguageSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: /English/ }));
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      expect.stringContaining('Auto'),
      expect.stringContaining('Deutsch'),
      expect.stringContaining('English'),
      expect.stringContaining('Русский'),
      expect.stringContaining('Українська'),
    ]);
    const ru = options.find((o) => o.textContent?.includes('Русский'))!;
    expect(ru.querySelector('svg')).toBeNull();
    expect(ru.textContent).toContain('RU');
    for (const name of ['Українська', 'Deutsch']) {
      expect(options.find((o) => o.textContent?.includes(name))!.querySelector('svg')).not.toBeNull();
    }
  });
});
