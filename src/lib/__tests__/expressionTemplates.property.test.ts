/**
 * Properties for fixed expression-template bugs (lane C, group g5).
 *
 * Static imports stay limited to modules that exist at every parent commit
 * these rows are proved on (a35b78c^ has no expressionType.ts or
 * brandOutputKit.ts); rows that need those modules import them inside the test.
 */
import { describe, expect, it } from 'vitest';

import type { BrandIdentity } from '../brandIdentity';
import type { CanvasDocument, CanvasElement } from '../canvasDocument';
import { layoutCanvasText } from '../canvasText';
import { colorContrastRatio } from '../color';
import { elementSlot, expressionFormats, pageElements, resolveExpressionColor, type ExpressionFormat } from '../expressionModel';
import { estimateTextWidth, renderExpressionElement, type ExpressionRenderContext } from '../expressionSvg';
import {
  createExpressionDocument,
  defaultPartnerOption,
  expressionColors,
  expressionLayouts,
  expressionRecipe,
  lockupPartnersFor,
  metricFigures,
  monogramAspect,
  proofFigures,
} from '../expressionTemplates';
import { BUILT_IN_BRAND_IDENTITIES } from '../identityPresets';
import { brandIdentityArb, brandLineArb, builtInIdentityArb } from './arbitraries/brandIdentity';
import { fc } from './property';

/** The built-in identities with their own code sample, recipe and headline (CODE_SAMPLES keys). */
const KNOWN_IDS = new Set(['basement', 'cloudflare', 'gt', 'mintlify', 'ramp', 'starter', 'stripe', 'tailwind', 'viteplus']);

function firstPage(document: CanvasDocument): CanvasElement[] {
  return pageElements(document, document.pageIds[0]!);
}

function slot(elements: readonly CanvasElement[], name: string): CanvasElement | undefined {
  return elements.find((element) => elementSlot(element) === name);
}

const slideFormatArb: fc.Arbitrary<ExpressionFormat> = fc.constantFrom(...expressionFormats('slides'));
const socialFormatArb: fc.Arbitrary<ExpressionFormat> = fc.constantFrom(...expressionFormats('opengraph'));

/** A brand identity, sometimes under a project id the template tables do not know (its recipe then comes from its art direction). */
const anyIdentityArb: fc.Arbitrary<BrandIdentity> = fc
  .tuple(brandIdentityArb(), fc.constantFrom<string | null>(null, null, 'acme-project', 'northwind'))
  .map(([identity, id]) => (id ? { ...identity, id } : identity));

// ---------------------------------------------------------------------------

describe('bug 422be73-a: a brand without its own code sample shows its own code, never GT\'s', () => {
  const nameArb = fc.oneof(brandLineArb(3), fc.constantFrom("O'Brien & Sons", 'Back\\slash Co', "It's 'quoted'"));
  const unknownIdentityArb = fc
    .tuple(brandIdentityArb(), fc.constantFrom('acme-project', 'northwind', 'custom-brand'), nameArb, fc.oneof(brandLineArb(8), fc.constantFrom("Don't ship \\ guess", "'Single' quotes")))
    .map(([identity, id, name, tagline]) => ({ ...identity, id, name, tagline }));

  function unquote(code: string, key: string): string | undefined {
    const match = new RegExp(`\\n  ${key}: '((?:\\\\.|[^'\\\\])*)',`).exec(code);
    return match?.[1]!.replace(/\\(.)/g, '$1');
  }

  it('uses the trimmed samples.code snippet, or a brand.ts literal with its name and tagline', () => {
    fc.assert(fc.property(unknownIdentityArb, (identity) => {
      expect(KNOWN_IDS.has(identity.id)).toBe(false);
      const code = firstPage(createExpressionDocument('terminal', identity)).find((element) => element.kind === 'component' && element.data.component === 'code');
      expect(code).toBeDefined();
      const tabs = code!.data.tabs as Array<{ code: string }>;
      for (const tab of tabs) expect(tab.code).not.toContain("from 'gt-next'");
      const snippet = identity.samples?.code?.snippet.trim() ?? '';
      if (snippet) {
        expect(tabs[0]!.code).toBe(snippet);
      } else {
        expect(tabs[0]!.code.startsWith('export const brand = {')).toBe(true);
        expect(unquote(tabs[0]!.code, 'name')).toBe(identity.name);
        expect(unquote(tabs[0]!.code, 'tagline')).toBe(identity.tagline);
      }
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------

/** One quote slide; the quote text is the slide's headline content. */
function quoteSlide(identity: BrandIdentity, format: ExpressionFormat, quote: string) {
  const elements = firstPage(createExpressionDocument('slides', identity, { deck: [{ content: { headline: quote }, layout: 'quote' }], format }));
  return { attribution: slot(elements, 'attribution')!, quote: slot(elements, 'headline')! };
}

const DISPLAY_LEADING = 1.06;

describe('bug 2120bfa: the quote attribution clears the quote as it wraps in its own face', () => {
  it('sets the attribution at least min(box, lines · size · leading) + lead below the quote top', async () => {
    const { expressionTypeScale } = await import('../expressionType');
    const { fontMetrics } = await import('../brandOutputKit');
    fc.assert(fc.property(brandIdentityArb(), slideFormatArb, brandLineArb(14), (identity, format, quote) => {
      const { attribution, quote: quoteText } = quoteSlide(identity, format, quote);
      const style = quoteText.textStyle!;
      const text = style.casing === 'uppercase' ? quote.toLocaleUpperCase() : quote;
      // Width in the quote's own face: its family's character width against the generic face, plus its tracking.
      const faceScale = fontMetrics(style.fontFamily, style.fontWeight).charWidth / fontMetrics('geist').charWidth;
      const measure = (line: string) => estimateTextWidth(line, { family: style.fontFamily, size: style.fontSize, weight: 400 }) * faceScale
        + [...line].length * style.letterSpacing * style.fontSize;
      const lineCount = layoutCanvasText(text, quoteText.bounds.width, () => 0, 0, 'wrap', measure).length;
      const lead = expressionTypeScale('slides', format.width, format.height).lead;
      const quoteHeight = Math.round(Math.min(quoteText.bounds.height, lineCount * style.fontSize * DISPLAY_LEADING));
      expect(attribution.bounds.y).toBeGreaterThanOrEqual(quoteText.bounds.y + quoteHeight + lead - 0.01);
    }), { numRuns: 60 });
  });
});

describe('bug a35b78c-d: the quote attribution follows the quote, not a fixed line', () => {
  const shortWordArb = fc.constantFrom('Ship.', 'Yes.', 'Faster.', 'Build', 'Hello');

  it('puts the attribution a whole number of quote lines (capped at the box) plus the lead below the quote top', async () => {
    const { expressionTypeScale } = await import('../expressionType');
    fc.assert(fc.property(brandIdentityArb(), slideFormatArb, fc.oneof(shortWordArb, brandLineArb(14)), (identity, format, quote) => {
      const { attribution, quote: quoteText } = quoteSlide(identity, format, quote);
      const size = quoteText.textStyle!.fontSize;
      const lead = expressionTypeScale('slides', format.width, format.height).lead;
      const gap = attribution.bounds.y - quoteText.bounds.y - lead;
      const heights = [1, 2, 3, 4, 5, 6].map((count) => Math.round(Math.min(quoteText.bounds.height, count * size * DISPLAY_LEADING)));
      expect(heights.some((height) => Math.abs(gap - height) <= 0.01), `gap ${gap} for ${heights.join(', ')}`).toBe(true);
      // A single short word is one line in any face at quote size.
      if (!quote.includes(' ')) expect(gap).toBeCloseTo(heights[0]!, 1);
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------

describe('bug ab1388d-b: the website line over a light device field is set in ink', () => {
  const lightDeviceIdentityArb = anyIdentityArb.filter((identity) => {
    const recipe = expressionRecipe(identity);
    return recipe.media === null && ['interruption', 'ledger', 'window'].includes(recipe.device);
  });
  const landscapeFormats = expressionFormats('opengraph').filter(({ height, width }) => width / height >= 1.2);

  it('fills the split layout website text with the ink role on every landscape OpenGraph format', () => {
    fc.assert(fc.property(lightDeviceIdentityArb, fc.constantFrom(...landscapeFormats), (identity, format) => {
      const elements = firstPage(createExpressionDocument('opengraph', identity, { format, layout: 'split' }));
      const website = slot(elements, 'website');
      const proof = identity.id === 'gt' ? identity.website : identity.proof[0] ?? identity.products[0] ?? '';
      // The proof chip carries the address when the proof is the website; then there is no separate line.
      if (proof !== identity.website) expect(website).toBeDefined();
      if (website) expect(website.data.fill).toBe('ink');
    }), { numRuns: 40 });
  });
});

// ---------------------------------------------------------------------------

describe('bug a35b78c-c: slide content starts below the slide logo', () => {
  const CHROME = new Set(['background', 'logo', 'website', 'page-number']);

  it('places every content layer in the logo\'s column at or below the logo\'s bottom edge', () => {
    const layouts = expressionLayouts('slides').map(({ id }) => id);
    fc.assert(fc.property(anyIdentityArb, slideFormatArb, fc.constantFrom(...layouts), (identity, format, layout) => {
      const elements = firstPage(createExpressionDocument('slides', identity, { deck: [{ layout }], format }));
      const logo = slot(elements, 'logo');
      expect(logo).toBeDefined();
      const logoBottom = logo!.bounds.y + logo!.bounds.height;
      for (const element of elements) {
        const name = elementSlot(element) ?? '';
        if (CHROME.has(name)) continue;
        const { width, x, y } = element.bounds;
        const sharesColumn = x < logo!.bounds.x + logo!.bounds.width && logo!.bounds.x < x + width;
        if (sharesColumn) expect(y, `${layout} ${name}`).toBeGreaterThanOrEqual(logoBottom - 0.01);
      }
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------

describe('bug a35b78c-e: metric and chart slides show only the identity\'s own figures', () => {
  const FIGURE_LINES = ['98% uptime', '$1.2B processed', '3× faster launches', '42 markets', '10K+ teams', '7d to launch', '99.999% historical uptime'] as const;
  const proofArb = fc.array(fc.oneof(fc.constantFrom(...FIGURE_LINES), brandLineArb(6)), { maxLength: 5 });
  const identityArb = fc.tuple(brandIdentityArb(), proofArb).map(([identity, proof]) => ({ ...identity, proof }));
  const userMetricsArb = fc.subarray(['metric-1', 'metric-2', 'metric-3']).map((slots) => Object.fromEntries(slots.map((name, index) => [name, `user ${index + 1}`])));

  it('draws metricFigures from proofFigures (or "—"), and fills every metric slot it set from them', () => {
    fc.assert(fc.property(identityArb, userMetricsArb, (identity, userMetrics) => {
      const figures = proofFigures(identity);
      // proofFigures reads the identity's proof lines; it never makes a number up.
      for (const { value } of figures) expect(identity.proof.some((line) => line.trim().startsWith(value))).toBe(true);
      const allowed = new Set([...figures.map(({ value }) => value), '—']);
      for (const { value } of metricFigures(identity)) expect(allowed.has(value), value).toBe(true);
      const document = createExpressionDocument('slides', identity, { deck: [{ content: userMetrics, layout: 'metrics' }, { content: userMetrics, layout: 'chart' }] });
      for (const pageId of document.pageIds) {
        for (const element of pageElements(document, pageId)) {
          const name = elementSlot(element) ?? '';
          if (!/^metric-\d+$/.test(name) || name in userMetrics) continue;
          expect(allowed.has(element.content ?? ''), `${name}: ${element.content}`).toBe(true);
        }
      }
    }), { numRuns: 40 });
  });
});

// ---------------------------------------------------------------------------

describe('bug a35b78c-f: the default partner is one of the identity\'s own proof logos, else a written placeholder', () => {
  const PROOF_ASSETS = [...new Map(BUILT_IN_BRAND_IDENTITIES.flatMap(({ proofAssets }) => proofAssets).map((asset) => [asset.id, asset])).values()];
  const identityArb = fc
    .tuple(brandIdentityArb({ colors: false, samples: false }), fc.subarray(PROOF_ASSETS), fc.constantFrom<string | null>(null, 'acme-project'))
    .map(([identity, proofAssets, id]) => ({ ...identity, ...(id ? { id } : {}), proofAssets: structuredClone(proofAssets) }));

  it('picks a proof asset (Ramp first) or nothing, and the lockup shows that logo or "Partner"', () => {
    fc.assert(fc.property(identityArb, fc.boolean(), (identity, dark) => {
      const proofIds = new Set(identity.proofAssets.map(({ id }) => id));
      const option = defaultPartnerOption(identity);
      if (option) expect(proofIds.has(option.id)).toBe(true);
      if (proofIds.size > 0) expect(option?.id).toBe(proofIds.has('ramp') ? 'ramp' : identity.proofAssets[0]!.id);
      else expect(option ?? null).toBeNull();
      const partner = lockupPartnersFor(identity, dark).partners[1]!;
      if (partner.kind === 'logo') expect(proofIds.has(partner.sourceId ?? '')).toBe(true);
      else expect(partner.label).toBe('Partner');
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------

function renderContext(identity: BrandIdentity): ExpressionRenderContext {
  return {
    assetSource: () => null,
    colors: expressionColors(identity),
    fontFamily: (_id, family) => family,
    greetings: identity.greetings,
    idPrefix: 'property',
    measure: estimateTextWidth,
    pageCount: 1,
    pageIndex: 0,
    products: identity.products,
    proof: identity.proof,
  };
}

describe('bug e49b087-c: the OpenGraph proof chip text is whichever of ink or paper reads best on the chip', () => {
  it('fills the proof with the higher-contrast role and exports the chip and text in those colours', () => {
    fc.assert(fc.property(anyIdentityArb, socialFormatArb, fc.constantFrom<string | undefined>(undefined, 'ink', 'paper', 'emphasis', 'muted'), (identity, format, surface) => {
      const elements = firstPage(createExpressionDocument('opengraph', identity, { format, layout: 'split', surface }));
      const chip = slot(elements, 'proof-chip');
      const proof = slot(elements, 'proof');
      if (!chip) {
        expect(proof).toBeUndefined();
        return;
      }
      const colors = expressionColors(identity);
      const chipHex = resolveExpressionColor(String(chip.data.fill), colors, '#000000');
      const role = proof!.data.fill;
      expect(['ink', 'paper']).toContain(role);
      const other = role === 'ink' ? 'paper' : 'ink';
      expect(colorContrastRatio(colors[role as string]!, chipHex)).toBeGreaterThanOrEqual(colorContrastRatio(colors[other]!, chipHex));
      // The editor preview and the exported SVG draw these layers with the same renderer and colours.
      const context = renderContext(identity);
      expect(renderExpressionElement(chip, context)).toContain(`fill="${chipHex}"`);
      expect(renderExpressionElement(proof!, context)).toContain(`fill="${colors[role as string]}"`);
    }), { numRuns: 60 });
  });
});

// ---------------------------------------------------------------------------
// Weak rows: these bounds come from tuned layout constants, not a correctness rule.

describe('bug 1f75b78: the partnership lockup is at least as tall as any text in its layout', () => {
  it('sizes the lockup box at or above every text size, for every format and layout', () => {
    const layouts = expressionLayouts('partnership').map(({ id }) => id);
    fc.assert(fc.property(anyIdentityArb, socialFormatArb, fc.constantFrom(...layouts), (identity, format, layout) => {
      const elements = firstPage(createExpressionDocument('partnership', identity, { format, layout }));
      const lockup = slot(elements, 'lockup');
      expect(lockup).toBeDefined();
      for (const element of elements) {
        if (element.kind !== 'text') continue;
        expect(lockup!.bounds.height, `${layout} ${elementSlot(element)}`).toBeGreaterThanOrEqual(element.textStyle!.fontSize);
      }
    }), { numRuns: 40 });
  });
});

describe('bug ab1388d-a: the slide signature logo is sized from the headline step', () => {
  it('gives the slide-chrome logo a height of at least t.headline · aspect^−0.4 unless its width is capped', async () => {
    const { expressionTypeScale, inkAspect, logoArtwork } = await import('../expressionType');
    const layouts = expressionLayouts('slides').map(({ id }) => id).filter((id) => id !== 'closing');
    fc.assert(fc.property(builtInIdentityArb, slideFormatArb, fc.constantFrom(...layouts), (identity, format, layout) => {
      const document = createExpressionDocument('slides', identity, { deck: [{ layout }], format });
      const logo = slot(firstPage(document), 'logo')!;
      const asset = document.assets[logo.assetId!]!;
      const artwork = logoArtwork(asset.source);
      const aspect = artwork ? inkAspect(artwork.aspect, artwork.ink) : asset.id === 'logo:monogram' ? monogramAspect(identity) : 3.2;
      const t = expressionTypeScale('slides', format.width, format.height);
      const capped = logo.bounds.width >= Math.round(format.width * 0.28) - 0.5;
      // Box sizes are rounded to whole pixels.
      if (!capped) expect(logo.bounds.height).toBeGreaterThanOrEqual(t.headline * Math.max(0.2, aspect) ** -0.4 - 0.5);
    }), { numRuns: 40 });
  });
});
