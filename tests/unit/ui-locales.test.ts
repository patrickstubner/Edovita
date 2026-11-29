import { describe, expect, it } from '@rstest/core';
import { createI18nInstance } from '../../src/i18n/index.ts';

describe('UI-Locales (content/locales/{de,en}/ui.json)', () => {
  it('delivers start and today texts via the i18n layer in DE and EN', async () => {
    const inst = createI18nInstance({ initialLang: 'de' });
    expect(inst.t('start.willkommen_bei_edovita')).toBe('Willkommen bei Edovita');
    expect(inst.t('heute.tab')).toBe('Heute');
    expect(inst.t('heute.setup.title')).toContain('Tagesziel');

    await inst.changeLanguage('en');
    expect(inst.t('start.willkommen_bei_edovita')).toBe('Welcome to Edovita');
    expect(inst.t('heute.tab')).toBe('Today');
  });
});
