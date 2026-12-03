import { describe, expect, it } from 'vitest';

import { APP_THEME_CONFIG as config, initializeAppTheme, type ThemePreference } from '../appTheme';
import { fc } from './property';

type ResolvedTheme = 'light' | 'dark';
const KEYS = [config.storageKey, config.legacyGlobalKey, config.legacyAppearanceKey, config.legacyMarketingKey] as const;
type StorageKey = (typeof KEYS)[number];

type StorageFaults = {
  /** Every access to window.localStorage throws (blocked storage). */
  blocked: boolean;
  /** getItem throws for these keys. */
  unreadable: readonly StorageKey[];
  /** setItem throws (quota or denied writes). */
  unwritable: boolean;
};

/** A fresh document lifetime: no controller or listener leaks between cases. */
function themeWindow(dark: boolean, entries: Partial<Record<StorageKey, string>>, faults: StorageFaults, rootClasses: readonly string[]) {
  const values = new Map<string, string>(Object.entries(entries) as Array<[string, string]>);
  const storage = {
    getItem: (key: string) => {
      if ((faults.unreadable as readonly string[]).includes(key)) throw new DOMException('Denied', 'SecurityError');
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (faults.unwritable) throw new DOMException('Full', 'QuotaExceededError');
      values.set(key, value);
    },
  };
  const classes = new Set(rootClasses);
  const root = {
    classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
    dataset: {} as Record<string, string>,
    style: { colorScheme: '' },
  };
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  const media = Object.assign(new EventTarget(), { matches: dark });
  const target = Object.assign(new EventTarget(), {
    cancelAnimationFrame: (id: number) => { frames.delete(id); },
    document: { documentElement: root, getElementById: () => ({ setAttribute: () => undefined }) },
    matchMedia: () => media,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    },
  });
  Object.defineProperty(target, 'localStorage', {
    get() {
      if (faults.blocked) throw new DOMException('Storage is blocked', 'SecurityError');
      return storage;
    },
  });
  return {
    browser: target as unknown as Window,
    classes,
    flushFrame() {
      // Callbacks queued by this batch belong to the next paint.
      for (const [id, callback] of Array.from(frames)) {
        if (frames.delete(id)) callback(0);
      }
    },
    native(next: boolean) { media.matches = next; media.dispatchEvent(new Event('change')); },
    restoreFromBFCache() { target.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); },
    root,
    values,
  };
}

function isPreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** The documented precedence: valid v1; invalid v1 means system; then legacy global, Studio, marketing explicit choices. */
function expectedPreference(entries: Partial<Record<StorageKey, string>>, faults: StorageFaults): ThemePreference {
  const read = (key: StorageKey) => (faults.blocked || faults.unreadable.includes(key) ? null : entries[key] ?? null);
  const current = read(config.storageKey);
  if (current !== null) return isPreference(current) ? current : 'system';
  const global = read(config.legacyGlobalKey);
  if (global === 'light' || global === 'dark') return global;
  let appearance: unknown = null;
  try { appearance = JSON.parse(read(config.legacyAppearanceKey) ?? 'null'); } catch { /* malformed */ }
  const appearanceTheme = (appearance as { theme?: unknown } | null)?.theme;
  if (appearanceTheme === 'light' || appearanceTheme === 'dark') return appearanceTheme;
  const marketing = read(config.legacyMarketingKey);
  return marketing === 'light' || marketing === 'dark' ? marketing : 'system';
}

function resolve(preference: ThemePreference, dark: boolean): ResolvedTheme {
  return preference === 'system' ? (dark ? 'dark' : 'light') : preference;
}

const themeWordArb = fc.constantFrom('light', 'dark', 'system', 'sepia', '', 'Dark', 'LIGHT');
const optionalValue = (arbitrary: fc.Arbitrary<string>) => fc.option(arbitrary, { nil: undefined });

const entriesArb: fc.Arbitrary<Partial<Record<StorageKey, string>>> = fc.record({
  [config.legacyAppearanceKey]: optionalValue(fc.oneof(
    fc.record({ accent: fc.constantFrom('teal', 'neutral'), theme: fc.oneof(themeWordArb, fc.constant(5), fc.constant(null)) }, { requiredKeys: [] }).map((value) => JSON.stringify(value)),
    fc.constantFrom('null', '{invalid', '"dark"', '[]', '5', '{"theme":["dark"]}'),
    fc.string({ maxLength: 12 }),
  )),
  [config.legacyGlobalKey]: optionalValue(fc.oneof(themeWordArb, fc.string({ maxLength: 8 }))),
  [config.legacyMarketingKey]: optionalValue(fc.oneof(themeWordArb, fc.string({ maxLength: 8 }))),
  [config.storageKey]: optionalValue(fc.oneof({ arbitrary: themeWordArb, weight: 3 }, { arbitrary: fc.string({ maxLength: 8 }), weight: 1 })),
}, { requiredKeys: [] }).map((entries) => Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== undefined)));

const faultsArb: fc.Arbitrary<StorageFaults> = fc.record({
  blocked: fc.oneof({ arbitrary: fc.constant(false), weight: 4 }, { arbitrary: fc.constant(true), weight: 1 }),
  unreadable: fc.subarray([...KEYS]),
  unwritable: fc.boolean(),
});

describe('bug b72019d-b: one theme preference, resolved in a fixed order from every legacy key', () => {
  it('picks the preference by precedence, owns exactly one root theme class, and is installed once', () => {
    fc.assert(fc.property(
      entriesArb, faultsArb, fc.boolean(), fc.subarray(['light', 'dark', 'unrelated-root-class']), fc.constantFrom<ThemePreference>('light', 'dark', 'system'),
      (entries, faults, dark, rootClasses, next) => {
        const page = themeWindow(dark, entries, faults, rootClasses);
        const preference = expectedPreference(entries, faults);
        const resolved = resolve(preference, dark);

        const controller = initializeAppTheme(page.browser, config);
        expect(controller.getSnapshot()).toBe(`${preference}:${resolved}`);
        expect(page.classes.has(resolved)).toBe(true);
        expect(page.classes.has(resolved === 'dark' ? 'light' : 'dark')).toBe(false);
        expect(page.classes.has('unrelated-root-class')).toBe(rootClasses.includes('unrelated-root-class'));
        expect(page.root.style.colorScheme).toBe(resolved);
        expect(page.root.dataset.themePreference).toBe(preference);
        // Legacy keys are read, never rewritten.
        for (const key of KEYS.slice(1)) expect(page.values.get(key)).toBe(entries[key]);
        expect(initializeAppTheme(page.browser, config)).toBe(controller);

        // A choice applies in memory whatever storage does, and survives a BFCache restore.
        controller.setTheme(next);
        expect(controller.getSnapshot()).toBe(`${next}:${resolve(next, dark)}`);
        page.restoreFromBFCache();
        expect(controller.getSnapshot()).toBe(`${next}:${resolve(next, dark)}`);
        expect(page.classes.has(resolve(next, dark))).toBe(true);
        expect(page.classes.has(resolve(next, dark) === 'dark' ? 'light' : 'dark')).toBe(false);
      },
    ));
  });
});

type ThemeAction =
  | { preference: ThemePreference; type: 'set' }
  | { type: 'toggle' }
  | { dark: boolean; type: 'native' }
  | { type: 'frame' };

const themeActionArb: fc.Arbitrary<ThemeAction> = fc.oneof(
  fc.record({ preference: fc.constantFrom<ThemePreference>('light', 'dark', 'system'), type: fc.constant('set' as const) }),
  fc.constant<ThemeAction>({ type: 'toggle' }),
  fc.record({ dark: fc.boolean(), type: fc.constant('native' as const) }),
  { arbitrary: fc.constant<ThemeAction>({ type: 'frame' }), weight: 2 },
);

describe('bug b72019d-c: a theme change freezes transitions for exactly two frames', () => {
  it('sets data-theme-changing exactly when the resolved theme changes and clears it two frames after the last change', () => {
    fc.assert(fc.property(fc.boolean(), fc.option(fc.constantFrom('light', 'dark', 'system'), { nil: undefined }), fc.array(themeActionArb, { maxLength: 24 }), (initialDark, stored, actions) => {
      const page = themeWindow(initialDark, stored === undefined ? {} : { [config.storageKey]: stored }, { blocked: false, unreadable: [], unwritable: false }, []);
      const controller = initializeAppTheme(page.browser, config);
      let preference: ThemePreference = stored === undefined ? 'system' : stored as ThemePreference;
      let dark = initialDark;
      let resolved = resolve(preference, dark);
      let framesLeft = 0;
      // The first paint is not a change.
      expect('themeChanging' in page.root.dataset).toBe(false);

      const applyPreference = (next: ThemePreference) => {
        const nextResolved = resolve(next, dark);
        if (nextResolved !== resolved) framesLeft = 2;
        preference = next;
        resolved = nextResolved;
      };
      for (const action of actions) {
        if (action.type === 'set') {
          controller.setTheme(action.preference);
          applyPreference(action.preference);
        } else if (action.type === 'toggle') {
          controller.toggleTheme();
          applyPreference(resolved === 'dark' ? 'light' : 'dark');
        } else if (action.type === 'native') {
          page.native(action.dark);
          dark = action.dark;
          if (preference === 'system') applyPreference('system');
        } else {
          page.flushFrame();
          framesLeft = Math.max(0, framesLeft - 1);
        }
        expect(controller.getSnapshot()).toBe(`${preference}:${resolved}`);
        expect(page.root.dataset.themeChanging).toBe(framesLeft > 0 ? '' : undefined);
      }
    }));
  });
});
