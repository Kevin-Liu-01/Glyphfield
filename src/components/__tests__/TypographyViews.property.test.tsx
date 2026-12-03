import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { roleStyle } from '@/components/tools/typography/TypographyViews';
import type { BrandTypography } from '@/lib/brandIdentity';
import { defaultComponentSettings, type ComponentLibrarySettings } from '@/lib/componentLibrary';
import { componentCss, markupContext } from '@/lib/componentMarkup';
import { brandHexArb, brandIdentityArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

vi.mock('gt-next', () => ({ T: ({ children }: { children: ReactNode }) => children, useGT: () => (text: string) => text }));

const ROLES = ['Display', 'Body', 'Accent', 'Code'] as const satisfies readonly BrandTypography['role'][];

/** A generated identity whose roles may fix the optical size or slant. */
const identityArb = fc
  .tuple(
    brandIdentityArb(),
    fc.array(fc.record({ opticalSize: fc.option(fc.integer({ max: 144, min: 0 }), { nil: undefined }), slant: fc.option(fc.integer({ max: 20, min: -20 }), { nil: undefined }) }), { maxLength: 4, minLength: 4 }),
  )
  .map(([identity, axes]) => ({
    ...identity,
    typography: identity.typography.map((entry, index) => {
      const { opticalSize: _opsz, slant: _slant, ...rest } = entry;
      const fixed = axes[index % axes.length]!;
      return { ...rest, ...(fixed.opticalSize === undefined ? {} : { opticalSize: fixed.opticalSize }), ...(fixed.slant === undefined ? {} : { slant: fixed.slant }) };
    }),
  }));

describe('bug 8d96e6e-b: brand type previews and generated components render with kerning', () => {
  it('sets kerning and the kern feature on every role, with automatic optical sizing unless an axis is fixed', () => {
    fc.assert(
      fc.property(identityArb, fc.constantFrom(...ROLES), fc.option(fc.integer({ max: 160, min: 8 }), { nil: undefined }), (identity, role, size) => {
        const style = roleStyle(identity, role, size);
        expect(style.fontKerning).toBe('normal');
        expect(style.fontFeatureSettings).toBe('"kern" 1');
        expect(style.fontOpticalSizing).toBe(style.fontVariationSettings ? 'none' : 'auto');
      }),
    );
  });

  it('declares kerning and automatic optical sizing on the generated component root', () => {
    const settingsArb = fc.tuple(brandIdentityArb(), fc.constantFrom(...ROLES)).map(([identity, role]) => {
      const settings = defaultComponentSettings(identity);
      return { ...settings, typography: { ...settings.typography, role } } as ComponentLibrarySettings;
    });
    fc.assert(
      fc.property(settingsArb, brandHexArb, fc.boolean(), fc.constantFrom('', '[data-gf-root]'), (settings, foreground, preview, scope) => {
        const css = componentCss(new Set(['gf-root']), markupContext(settings, foreground, preview), scope);
        const root = css.split('\n\n').find((block) => block.split(' {\n')[0]!.trim().endsWith('.gf-root'));
        expect(root).toBeDefined();
        expect(root).toContain('  font-kerning: normal;');
        expect(root).toContain('  font-optical-sizing: auto;');
      }),
    );
  });
});
