import { describe, expect, it } from 'vitest';

import { defaultComponentSettings, type ComponentLibrarySettings } from '../componentLibrary';
import { componentCss, markupContext, tailwindClassName } from '../componentMarkup';
import { brandHexArb, brandIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

/** Component settings from a generated identity with the controls a person can change. */
const settingsArb: fc.Arbitrary<ComponentLibrarySettings> = fc
  .tuple(
    brandIdentityArb(),
    fc.record({
      borderWidth: fc.integer({ max: 4, min: 0 }),
      density: fc.constantFrom('compact', 'comfortable', 'spacious'),
      elevation: fc.constantFrom('none', 'soft', 'strong'),
      letterSpacing: fc.double({ max: 0.05, min: -0.05, noNaN: true }),
      radius: fc.integer({ max: 32, min: 0 }),
      size: fc.constantFrom('sm', 'default', 'lg'),
      textScale: fc.integer({ max: 140, min: 80 }),
    }),
    fc.constantFrom('Display', 'Body', 'Accent', 'Code'),
  )
  .map(([identity, controls, role]) => {
    const settings = defaultComponentSettings(identity);
    return { ...settings, ...controls, typography: { ...settings.typography, role } } as ComponentLibrarySettings;
  });

const markupContextArb = fc.tuple(settingsArb, brandHexArb, fc.boolean()).map(([settings, foreground, preview]) => markupContext(settings, foreground, preview));

/** Declarations of the base rule for one class, as property → value. */
function baseDeclarations(css: string, className: string): Record<string, string> {
  const block = css.split('\n\n').find((candidate) => candidate.split(' {\n')[0]!.split(',\n').some((selector) => selector.trim().split(' ').at(-1) === `.${className}`));
  expect(block, className).toBeDefined();
  return Object.fromEntries(block!.split('\n').slice(1, -1).map((line) => {
    const [property, ...value] = line.trim().replace(/;$/, '').split(': ');
    return [property!, value.join(': ')];
  }));
}

describe('bug bf6ffb9-b: scrims stay black in both themes and skeletons are blocks', () => {
  it('emits black scrims and a block skeleton for every markup context', () => {
    fc.assert(
      fc.property(markupContextArb, fc.constantFrom('', '[data-gf-root]'), (context, scope) => {
        const css = componentCss(new Set(['gf-root', 'gf-scrim', 'gf-sheet-scrim', 'gf-skeleton']), context, scope);
        expect(baseDeclarations(css, 'gf-scrim')['background-color']).toBe('rgb(0 0 0 / 0.45)');
        expect(baseDeclarations(css, 'gf-sheet-scrim')['background-color']).toBe('rgb(0 0 0 / 0.3)');
        expect(baseDeclarations(css, 'gf-skeleton').display).toBe('block');
      }),
    );
  });

  it('maps the scrims to bg-black in Tailwind for every markup context', () => {
    fc.assert(
      fc.property(markupContextArb, (context) => {
        const scrim = tailwindClassName('gf-scrim', context).split(' ');
        const sheetScrim = tailwindClassName('gf-sheet-scrim', context).split(' ');
        expect(scrim).toContain('bg-black/45');
        expect(sheetScrim).toContain('bg-black/30');
        expect([...scrim, ...sheetScrim].filter((name) => name.startsWith('bg-') && !name.startsWith('bg-black/'))).toEqual([]);
        expect(tailwindClassName('gf-skeleton', context).split(' ')).toContain('block');
      }),
    );
  });
});
