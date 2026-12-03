import { describe, expect, it } from 'vitest';

import { brandFontAssets, brandFontFaceCss, type BrandFontAsset } from '../brandIdentity';
import { brandIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const FAMILIES = ['Inter', 'Blockhead', 'Söhne', 'O\'Brien Sans', 'Grotesk "Display"', 'Display Block', 'Mono 2'] as const;

const fontAssetArb: fc.Arbitrary<BrandFontAsset> = fc
  .record({
    family: fc.constantFrom(...FAMILIES),
    file: fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/),
    format: fc.constantFrom('opentype', 'truetype', 'woff', 'woff2'),
    range: fc.option(fc.tuple(fc.integer({ max: 400, min: 100 }), fc.integer({ max: 900, min: 400 })), { nil: undefined }),
    source: fc.constantFrom('/fonts/brands/', '/fonts/', 'data:font/woff2;base64,', 'blob:'),
    style: fc.constantFrom('normal', 'italic'),
    weight: fc.integer({ max: 900, min: 100 }),
  })
  .map(({ family, file, format, range, source, style, weight }) => ({
    family,
    fileName: `${file}.${format === 'opentype' ? 'otf' : format === 'truetype' ? 'ttf' : format}`,
    format,
    id: file,
    label: family,
    path: `${source}${file}`,
    style,
    weight,
    ...(range ? { weightMax: range[1], weightMin: range[0] } : {}),
  }) as BrandFontAsset);

describe('bug f506a2d-b: brand @font-face rules swap in the brand face instead of hiding text', () => {
  it('sets font-display:swap on every rule and never block', () => {
    fc.assert(
      fc.property(brandIdentityArb({ colors: false, copy: false, samples: false }), fc.array(fontAssetArb, { maxLength: 6 }), (identity, fonts) => {
        const withFonts = { ...identity, fonts };
        const rules = brandFontFaceCss(withFonts).split('@font-face{').slice(1);
        expect(rules).toHaveLength(brandFontAssets(withFonts).length);
        for (const rule of rules) {
          expect([...rule.matchAll(/font-display:([a-z-]+);/g)].map(([, value]) => value)).toEqual(['swap']);
        }
      }),
    );
  });
});
