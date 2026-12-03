import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ElementPreview, type ElementPreviewContext } from '@/components/brandElementPreviews';
import { brandTypographyFamily, brandTypographyRole, type BrandIdentity } from '@/lib/brandIdentity';
import { BRAND_ELEMENTS, createBrandElementSettings, type BrandElementSettings } from '@/lib/brandElements';
import { brandPalette } from '@/lib/brandOutputKit';
import { capVisibleFontWeight } from '@/lib/typography';
import { brandIdentityArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

const ROLES = ['Display', 'Body', 'Accent', 'Code'] as const;

function decodeHtml(value: string): string {
  return value
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

/** The artboard's inline custom properties (the preview root that sets the brand fonts). */
function artboardVariables(identity: BrandIdentity, elementIndex: number, settings: BrandElementSettings): Record<string, string> {
  const element = BRAND_ELEMENTS[elementIndex]!;
  const context: ElementPreviewContext = {
    editable: false,
    element,
    identity,
    onChange: () => undefined,
    palette: brandPalette(identity),
    scope: 'property',
    settings,
  };
  const markup = renderToStaticMarkup(<ElementPreview context={context} />);
  const style = /class="brand-element-artboard-surface[^"]*"[^>]*style="([^"]*)"/.exec(markup)?.[1]
    ?? /style="([^"]*--el-body[^"]*)"/.exec(markup)?.[1];
  expect(style, 'artboard style').toBeDefined();
  return Object.fromEntries(decodeHtml(style!).split(';').flatMap((declaration) => {
    const colon = declaration.indexOf(':');
    return colon > 0 ? [[declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()]] : [];
  }));
}

describe('bug f506a2d-c: element previews set body and code text in their own roles, whatever the display role', () => {
  const caseArb = fc.record({
    displayRoles: fc.tuple(fc.constantFrom(...ROLES), fc.constantFrom(...ROLES)),
    elementIndex: fc.integer({ max: BRAND_ELEMENTS.length - 1, min: 0 }),
    fontWeights: fc.tuple(fc.integer({ max: 900, min: 100 }), fc.integer({ max: 900, min: 100 })),
    identity: brandIdentityArb({ copy: false }),
  });

  it('keeps the body and code families and weights from the Body and Code roles for any settings.fontRole', () => {
    fc.assert(fc.property(caseArb, ({ displayRoles, elementIndex, fontWeights, identity }) => {
      const base = createBrandElementSettings(BRAND_ELEMENTS[elementIndex]!, identity);
      const [first, second] = displayRoles.map((fontRole, index) => artboardVariables(identity, elementIndex, { ...base, fontRole, fontWeight: fontWeights[index]! }));
      for (const key of ['--el-body', '--el-body-weight', '--el-code', '--el-code-weight']) expect(second![key], key).toBe(first![key]);
      const body = brandTypographyRole(identity, 'Body');
      expect(first!['--el-body']!.startsWith(`'${brandTypographyFamily(identity, 'Body')}'`)).toBe(true);
      expect(first!['--el-code']!.startsWith(`'${brandTypographyFamily(identity, 'Code')}'`)).toBe(true);
      expect(Number(first!['--el-body-weight'])).toBe(capVisibleFontWeight(body.weight ?? 400));
      // The display face still follows the chosen role.
      expect(first!['--el-display']!.startsWith(`'${brandTypographyFamily(identity, displayRoles[0])}'`)).toBe(true);
    }), { numRuns: 40 });
  });
});
