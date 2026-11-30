import { describe, expect, it } from '@rstest/core';
import {
  LANG_STORAGE_KEY,
  SECONDARY_LANGS,
  SUPPORTED_UI_LANGS,
  applyLangToDocument,
  approved,
  createI18nInstance,
  detectUiLang,
  fmtAmount,
  fmtDate,
  fmtNumber,
  getApprovedUiLanguages,
  getLangMeta,
  getSecondaryLanguages,
  getUiLanguages,
  readStoredUiLang,
  resolveApprovedUiLang,
  resolveSecondLang,
  writeStoredUiLang,
} from './index.ts';

describe('i18n/registry & Rechts-Gate (ADR-003)', () => {
  it('kennt alle 7 v1-Sprachen und gibt DE, EN, FR, IT, ES und PT frei', () => {
    expect(getUiLanguages()).toEqual(['de', 'en', 'fr', 'it', 'es', 'ja', 'pt']);
    expect(getApprovedUiLanguages()).toEqual([
      'de',
      'en',
      'fr',
      'it',
      'es',
      'pt',
    ]);

    for (const code of ['de', 'en', 'fr', 'it', 'es', 'pt']) {
      expect(approved(code)).toBe(true);
    }
    expect(approved('ja')).toBe(false);
    for (const bad of ['constructor', '__proto__', 'toString', 'xx', '']) {
      expect(approved(bad)).toBe(false);
      expect(getLangMeta(bad)).toBeUndefined();
    }
  });

  it('maps approved device tags and keeps ja and unknown tags on en', () => {
    expect(detectUiLang(['de-CH'])).toEqual({
      code: 'de',
      device: 'de-CH',
      matched: true,
    });
    expect(detectUiLang(['en-GB'])).toEqual({
      code: 'en',
      device: 'en-GB',
      matched: true,
    });
    expect(detectUiLang(['en-US'])).toEqual({
      code: 'en',
      device: 'en-US',
      matched: true,
    });
    expect(detectUiLang(['pt-BR'])).toEqual({
      code: 'pt',
      device: 'pt-BR',
      matched: true,
    });
    expect(detectUiLang(['pt-PT'])).toEqual({
      code: 'pt',
      device: 'pt-PT',
      matched: true,
    });
    expect(detectUiLang(['es-ES'])).toEqual({
      code: 'es',
      device: 'es-ES',
      matched: true,
    });
    expect(detectUiLang(['es-MX'])).toEqual({
      code: 'es',
      device: 'es-MX',
      matched: true,
    });
    expect(detectUiLang(['it-CH'])).toEqual({
      code: 'it',
      device: 'it-CH',
      matched: true,
    });
    expect(detectUiLang(['it-IT'])).toEqual({
      code: 'it',
      device: 'it-IT',
      matched: true,
    });
    expect(detectUiLang(['fr-CH'])).toEqual({
      code: 'fr',
      device: 'fr-CH',
      matched: true,
    });
    expect(detectUiLang(['fr-FR'])).toEqual({
      code: 'fr',
      device: 'fr-FR',
      matched: true,
    });
    expect(detectUiLang(['ja-JP', 'de-AT'])).toEqual({
      code: 'de',
      device: 'de-AT',
      matched: true,
    });
    expect(detectUiLang(['ja-JP'])).toEqual({
      code: 'en',
      device: 'ja-JP',
      matched: false,
    });
    expect(detectUiLang(['constructor', '__proto__'])).toEqual({
      code: 'en',
      device: 'constructor',
      matched: false,
    });
  });

  it('normalisiert uiLang gegen die Whitelist freigegebener Sprachen (N2, F1)', () => {
    expect(SUPPORTED_UI_LANGS).toEqual(getUiLanguages());
    expect(SECONDARY_LANGS).toEqual(getSecondaryLanguages());

    expect(resolveApprovedUiLang('de')).toBe('de');
    expect(resolveApprovedUiLang('de-CH')).toBe('de');
    expect(resolveApprovedUiLang('en')).toBe('en');
    expect(resolveApprovedUiLang('pt')).toBe('pt');
    expect(resolveApprovedUiLang('fr')).toBe('fr');
    expect(resolveApprovedUiLang('es')).toBe('es');
    expect(resolveApprovedUiLang('it')).toBe('it');
    expect(resolveApprovedUiLang('ja')).toBe('en');
    expect(resolveApprovedUiLang('constructor')).toBe('en');
    expect(resolveApprovedUiLang('__proto__')).toBe('en');
    expect(resolveApprovedUiLang(null)).toBe('en');
  });

  it('persists an approved uiLang and ignores ja and constructor', () => {
    window.localStorage.clear();
    expect(writeStoredUiLang('fr')).toBe(true);
    expect(window.localStorage.getItem(LANG_STORAGE_KEY)).toBe('fr');
    expect(readStoredUiLang()).toBe('fr');
    expect(writeStoredUiLang('pt')).toBe(true);
    expect(readStoredUiLang()).toBe('pt');
    expect(writeStoredUiLang('es')).toBe(true);
    expect(readStoredUiLang()).toBe('es');
    expect(writeStoredUiLang('it')).toBe(true);
    expect(readStoredUiLang()).toBe('it');

    expect(writeStoredUiLang('ja')).toBe(false);
    window.localStorage.setItem(LANG_STORAGE_KEY, 'ja');
    expect(readStoredUiLang()).toBeNull();
    window.localStorage.setItem(LANG_STORAGE_KEY, 'constructor');
    expect(readStoredUiLang()).toBeNull();
    window.localStorage.clear();
  });

  it('sets document lang from meta.locale for the unlocked languages', () => {
    const cases = [
      ['pt', 'pt-BR'],
      ['es', 'es-ES'],
      ['it', 'it-CH'],
      ['fr', 'fr-CH'],
    ] as const;
    for (const [code, locale] of cases) {
      expect(getLangMeta(code)?.locale).toBe(locale);
      applyLangToDocument(code);
      expect(document.documentElement.getAttribute('lang')).toBe(locale);
      expect(fmtNumber(1500, locale)).toMatch(/\d/);
      expect(fmtDate(new Date('2026-11-23T12:00:00Z'), locale)).toContain(
        '2026',
      );
    }
  });

  it('prüft secondLang gegen registry.secondary mit Fallback null (F3a, E12 inkl. fr/it/es)', () => {
    expect(resolveSecondLang('pt')).toBe('pt');
    expect(resolveSecondLang('pt-BR')).toBe('pt');
    expect(resolveSecondLang('ja-JP')).toBe('ja');
    expect(resolveSecondLang('fr-CH')).toBe('fr');
    expect(resolveSecondLang('it-CH')).toBe('it');
    expect(resolveSecondLang('es-ES')).toBe('es');
    expect(resolveSecondLang('de')).toBe('de');
    expect(resolveSecondLang('en')).toBe('en');
    expect(resolveSecondLang(null)).toBeNull();
    expect(resolveSecondLang('vi')).toBeNull();
    expect(resolveSecondLang('xx')).toBeNull();
    expect(resolveSecondLang('constructor')).toBeNull();
    expect(resolveSecondLang('__proto__')).toBeNull();
  });
});

describe('i18n/instance (i18next + i18next-icu)', () => {
  it('interpoliert ICU-Platzhalter und wechselt Sprache ohne Neustart', async () => {
    const inst = createI18nInstance({ initialLang: 'de' });
    expect(inst.t('start.willkommen_bei_edovita')).toBe('Willkommen bei Edovita');
    expect(inst.t('lang.detected', { name: 'Deutsch' })).toBe('Erkannt: Deutsch');

    await inst.changeLanguage('en');
    expect(inst.t('start.willkommen_bei_edovita')).toBe('Welcome to Edovita');
    expect(inst.t('lang.fallback.x', { device: 'pt-BR' })).toContain('pt-BR');
  });

  it('unterstützt ICU-Pluralformatierung über i18next-icu', () => {
    const inst = createI18nInstance({
      initialLang: 'de',
      locales: {
        de: {
          'test.items': '{count, plural, =0 {Keine Artikel} one {# Artikel} other {# Artikel}}',
        },
        en: {
          'test.items': '{count, plural, =0 {No items} one {# item} other {# items}}',
        },
      },
    });
    expect(inst.t('test.items', { count: 0 })).toBe('Keine Artikel');
    expect(inst.t('test.items', { count: 1 })).toBe('1 Artikel');
    expect(inst.t('test.items', { count: 4 })).toBe('4 Artikel');
  });
});

describe('E17e adapt copy', () => {
  it('keeps ICU placeholders in all seven locales and avoids deficit wording on gain', () => {
    const gainKeys = [
      'adapt.gain.title',
      'adapt.gain.text',
      'adapt.gain.room.title',
      'adapt.gain.room.text',
      'adapt.confirm.gain_title',
      'adapt.confirm.gain_text',
      'adapt.gain.larger',
      'adapt.open_plan',
    ] as const;
    for (const lang of ['de', 'en', 'fr', 'it', 'es', 'pt', 'ja'] as const) {
      const inst = createI18nInstance({ initialLang: lang });
      const room = inst.t('adapt.gain.room.text', { n: '40', cap: '2500' });
      expect(room).toContain('40');
      expect(room).toContain('2500');
      expect(inst.t('adapt.over', { n: '120' })).toContain('120');
      const change = inst.t('adapt.confirm.change', {
        from: 4,
        to: 3,
        kcal: '400',
      });
      expect(change).toContain('4');
      expect(change).toContain('3');
      expect(change).toContain('400');
      for (const key of gainKeys) {
        expect(inst.t(key, { n: '1', cap: '2' }).toLowerCase()).not.toMatch(
          /defizit|deficit|abnehmen|déficit/,
        );
      }
    }
  });
});

describe('i18n/format (Intl-Formatierer, metrisch)', () => {
  it('formatiert Zahlen, metrische Mengen und Daten sprachabhängig', () => {
    expect(fmtNumber(1500, 'en-GB')).toBe('1,500');
    expect(fmtNumber(1.5, 'de-CH', 1)).toMatch(/1[.,]5/);
    expect(fmtAmount(250, 'g', 'de-CH')).toContain('250');
    expect(fmtAmount(250, 'g', 'de-CH')).toContain('g');
    expect(fmtAmount(100, 'ml', 'en-GB')).toContain('100');
    expect(fmtAmount(100, 'ml', 'en-GB')).toContain('ml');
    expect(fmtAmount(2, 'tbsp', 'de-CH')).toBe('2 EL');
    expect(fmtAmount(2, 'tbsp', 'en-GB')).toBe('2 tbsp');
    expect(fmtDate(new Date('2026-11-23T12:00:00Z'), 'en-GB')).toContain('2026');
  });

  it('formats metric amounts for pt-BR, es-ES, it-CH and fr-CH', () => {
    for (const locale of ['pt-BR', 'es-ES', 'it-CH', 'fr-CH'] as const) {
      expect(fmtAmount(2, 'g', locale)).toContain('2');
      expect(fmtAmount(2, 'g', locale)).toContain('g');
      expect(fmtAmount(100, 'ml', locale)).toContain('100');
      expect(fmtAmount(100, 'ml', locale)).toContain('ml');
      expect(fmtAmount(1.5, 'g', locale)).toContain('g');
    }

    expect(fmtAmount(2, 'tbsp', 'pt-BR')).toBe('2 c. sopa');
    expect(fmtAmount(2, 'tsp', 'pt-BR')).toBe('2 c. chá');
    expect(fmtAmount(2, 'pc', 'pt-BR')).toBe('2 un.');
    expect(fmtAmount(1, 'pinch', 'pt-BR')).toBe('1 pitada');
    expect(fmtAmount(2, 'pinch', 'pt-BR')).toBe('2 pitadas');

    expect(fmtAmount(2, 'tbsp', 'es-ES')).toBe('2 cda.');
    expect(fmtAmount(2, 'tsp', 'es-ES')).toBe('2 cdta.');
    expect(fmtAmount(4, 'pc', 'es-ES')).toBe('4 ud.');
    expect(fmtAmount(1, 'pinch', 'es-ES')).toBe('1 pizca');
    expect(fmtAmount(2, 'pinch', 'es-ES')).toBe('2 pizcas');

    expect(fmtAmount(1, 'tbsp', 'it-CH')).toBe('1 cucchiaio');
    expect(fmtAmount(2, 'tbsp', 'it-CH')).toBe('2 cucchiai');
    expect(fmtAmount(1, 'tsp', 'it-CH')).toBe('1 cucchiaino');
    expect(fmtAmount(2, 'tsp', 'it-CH')).toBe('2 cucchiaini');
    expect(fmtAmount(2, 'pc', 'it-CH')).toBe('2 pz');
    expect(fmtAmount(1, 'pinch', 'it-CH')).toBe('1 pizzico');
    expect(fmtAmount(0, 'pinch', 'it-CH')).toBe('0 pizzichi');

    expect(fmtAmount(2, 'tbsp', 'fr-CH')).toBe('2 c. à s.');
    expect(fmtAmount(2, 'tsp', 'fr-CH')).toBe('2 c. à c.');
    expect(fmtAmount(3, 'pc', 'fr-CH')).toBe('3 pce');
    expect(fmtAmount(1, 'pinch', 'fr-CH')).toBe('1 pincée');
    expect(fmtAmount(2, 'pinch', 'fr-CH')).toBe('2 pincées');
    expect(fmtAmount(-1, 'pinch', 'fr-CH')).toBe('-1 pincée');

    expect(fmtAmount(2, 'tbsp', 'pt-PT')).toBe('2 c. sopa');
    expect(fmtAmount(2, 'tbsp', 'sv-SE')).toBe('2 tbsp');
    expect(fmtAmount(Number.NaN, 'tbsp', 'pt-BR')).toBe('NaN');
  });
});
