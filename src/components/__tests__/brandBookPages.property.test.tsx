import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { BookPageView, type BookPageContext } from '@/components/brandBookPages';
import type { BrandIdentity } from '@/lib/brandIdentity';
import { resolveBook, type BookPage } from '@/lib/brandBookModel';
import { BRAND_SURFACE_TONES, brandDeviceBase, brandPalette, brandSurface, contrastRatio, isDarkColor, readableOn, wcagRating } from '@/lib/brandOutputKit';
import { brandIdentityArb } from '@/lib/__tests__/arbitraries/brandIdentity';
import { fc } from '@/lib/__tests__/property';

function renderPage(identity: BrandIdentity, page: BookPage): string {
  const context: BookPageContext = {
    editable: false,
    folios: new Map(),
    identity,
    onCopy: () => undefined,
    page,
    palette: brandPalette(identity),
    scope: 'p',
    sectionNumber: '01',
    sections: [],
  };
  return renderToStaticMarkup(<BookPageView context={context} folio={3} sectionName='Section' />);
}

function pagesOf(identity: BrandIdentity, kind: BookPage['kind']): BookPage[] {
  return resolveBook(identity, {}).flatMap(({ pages }) => pages).filter((page) => page.kind === kind);
}

const decode = (value: string) => value.replaceAll('&quot;', '"').replaceAll('&amp;', '&');

describe('bug 144fccf: pairing cells keep their ratio and rating readable on every surface', () => {
  it('sets cell text in the readable colour, the sample in the pairing colour, and marks same-colour cells', () => {
    fc.assert(
      fc.property(brandIdentityArb({ copy: false, samples: false }), (identity) => {
        const palette = brandPalette(identity);
        const page = pagesOf(identity, 'colourPairings')[0]!;
        const cells = [...renderPage(identity, page).matchAll(/<td data-pass="(?:true|false)" style="([^"]*)">([\s\S]*?)<\/td>/g)];
        const backgrounds = [palette.paper, palette.muted, palette.accent, palette.deep];
        const foregrounds = [palette.ink, palette.paper, palette.accent];
        expect(cells).toHaveLength(foregrounds.length * backgrounds.length);
        cells.forEach(([, style, content], index) => {
          const foreground = foregrounds[Math.floor(index / backgrounds.length)]!;
          const background = backgrounds[index % backgrounds.length]!;
          expect(decode(style!)).toBe(`background:${background};color:${readableOn(background, palette)}`);
          if (foreground.toUpperCase() === background.toUpperCase()) {
            expect(content).toContain('Same colour');
            expect(content).not.toContain(' : 1');
          } else {
            expect(content).toMatch(new RegExp(`style="color:${foreground}">Aa</span>`));
            expect(content).toContain(`${contrastRatio(foreground, background).toFixed(1)} : 1`);
            expect(content).toContain(`>${wcagRating(contrastRatio(foreground, background))}<`);
          }
        });
      }),
      { numRuns: 50 },
    );
  });
});

const DEVICE_LED = [
  { kind: 'cover', variant: 'device' },
  { kind: 'opener', variant: 'device' },
  { kind: 'deviceHero', variant: 'full' },
  { kind: 'deviceHero', variant: 'split' },
] as const;

describe('bug eb48aab-b: device-led book pages sit on the device\'s own base colour', () => {
  it('sets the page background to the device base for the tone and the text readable on it', () => {
    fc.assert(
      fc.property(
        brandIdentityArb({ copy: false, samples: false }),
        fc.constantFrom(...DEVICE_LED),
        fc.constantFrom(...BRAND_SURFACE_TONES),
        fc.nat(),
        (identity, { kind, variant }, tone, pick) => {
          const pages = pagesOf(identity, kind);
          const page = { ...pages[pick % pages.length]!, tone, variant };
          const palette = brandPalette(identity);
          const base = brandDeviceBase(identity, isDarkColor(brandSurface(palette, tone).background) ? 'dark' : 'light');
          const style = renderPage(identity, page).match(/<article\b[^>]*\sstyle="([^"]*)"/)![1]!;
          const variables = Object.fromEntries(style.split(';').map((declaration) => declaration.split(':') as [string, string]));
          expect(variables['--page-bg']).toBe(base);
          expect(variables['--page-fg']).toBe(readableOn(base, palette));
        },
      ),
      { numRuns: 40 },
    );
  });
});
