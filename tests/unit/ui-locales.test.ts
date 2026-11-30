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

  it('returns French, Italian, Spanish, and Brazilian Portuguese wording', async () => {
    const inst = createI18nInstance({ initialLang: 'en' });
    const welcome = 'start.willkommen_bei_edovita';

    await inst.changeLanguage('fr');
    expect(inst.t(welcome)).toBe('Bienvenue sur Edovita');
    expect(inst.t('meal.breakfast')).toBe('Déjeuner');

    await inst.changeLanguage('it');
    expect(inst.t(welcome)).toBe('Ti diamo il benvenuto in Edovita');
    expect(inst.t('meal.snack')).toBe('Spuntino');

    await inst.changeLanguage('es');
    expect(inst.t(welcome)).toBe('Te damos la bienvenida a Edovita');
    expect(inst.t('meal.lunch')).toBe('Comida');

    await inst.changeLanguage('pt');
    expect(inst.t(welcome)).toBe('Boas-vindas ao Edovita');
    expect(inst.t('meal.breakfast')).toBe('Café da manhã');
  });
});
