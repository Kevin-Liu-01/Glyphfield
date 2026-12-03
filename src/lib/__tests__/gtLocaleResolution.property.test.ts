import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { fc } from './property';

type LocaleExports = {
  determineLocale: (locales: string | string[], approvedLocales: string[]) => string | undefined;
  LocaleConfig: new (options: { defaultLocale?: string; locales?: string[] }) => {
    determineLocale: (locales: string | string[]) => string | undefined;
  };
};

// The installed @generaltranslation/format that gt-next loads, with its pnpm patch applied.
// GLYPHFIELD_GT_FORMAT_ENTRY points the test at another build of the package's dist/index.cjs
// (a copy with the patch's shortcut removed proves the property catches its absence) without
// touching the shared install.
const requireGT = createRequire(createRequire(import.meta.url).resolve('gt-next'));
const formatEntry = process.env.GLYPHFIELD_GT_FORMAT_ENTRY || requireGT.resolve('@generaltranslation/format');

/** Valid locales in canonical form: regions, scripts, bare languages, and dialects of one language. */
const LOCALES = [
  'en-US', 'en-GB', 'en', 'fr-FR', 'fr-CA', 'fr', 'ar-EG', 'zh-Hant-TW', 'zh-Hans', 'zh-Hant', 'zh-CN',
  'de', 'de-AT', 'de-DE', 'ja-JP', 'es-419', 'es-ES', 'pt-BR', 'hi-IN', 'sr-Latn-RS', 'ko-KR', 'he-IL',
] as const;

const approvedArb = fc.uniqueArray(fc.constantFrom(...LOCALES), { maxLength: 8, minLength: 1 });
const exactMatchArb = approvedArb.chain((approved) => fc.record({ approved: fc.constant(approved), locale: fc.constantFrom(...approved) }));

describe.each(['ESM', 'CommonJS'] as const)('bug 3fe722c-r: an exact approved locale resolves without Intl metadata work (%s)', (entry) => {
  let format: LocaleExports;

  beforeAll(async () => {
    format = entry === 'ESM'
      ? await import(pathToFileURL(join(dirname(formatEntry), 'index.mjs')).href) as LocaleExports
      : createRequire(formatEntry)(formatEntry) as LocaleExports;
  });

  afterEach(() => vi.restoreAllMocks());

  it('determineLocale and LocaleConfig.determineLocale return an exact approved locale without maximize or minimize', () => {
    fc.assert(fc.property(exactMatchArb, ({ approved, locale }) => {
      const config = new format.LocaleConfig({ defaultLocale: approved[0], locales: approved });
      const maximize = vi.spyOn(Intl.Locale.prototype, 'maximize');
      const minimize = vi.spyOn(Intl.Locale.prototype, 'minimize');
      try {
        expect(format.determineLocale(locale, approved)).toBe(locale);
        expect(config.determineLocale(locale)).toBe(locale);
        expect({ maximize: maximize.mock.calls.length, minimize: minimize.mock.calls.length }).toEqual({ maximize: 0, minimize: 0 });
      } finally {
        maximize.mockRestore();
        minimize.mockRestore();
      }
    }));
  });

  it('a requested list resolves to the first requested locale that resolves alone, exact or not', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom(...LOCALES, 'ja', 'it', 'pt-PT'), { maxLength: 4, minLength: 1 }), approvedArb, (requested, approved) => {
      const alone = requested.map((locale) => format.determineLocale(locale, approved)).find((resolved) => resolved !== undefined);
      expect(format.determineLocale(requested, approved)).toBe(alone);
    }));
  });
});
