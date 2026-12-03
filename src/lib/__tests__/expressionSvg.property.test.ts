import { describe, expect, it } from 'vitest';

import type { CanvasElement } from '../canvasDocument';
import { newExpressionElement } from '../expressionModel';
import { defaultFontFamily, renderExpressionElement, type ExpressionRenderContext, type TextMeasure } from '../expressionSvg';
import { fc } from './property';

/** A deterministic proportional measure: per-character widths in em, scaled by the font size. */
function glyphEm(character: string): number {
  if (character === ' ') return 0.3;
  if (/[il.,;:'!|]/.test(character)) return 0.28;
  if (/[mwMW@%]/.test(character)) return 0.88;
  if (/[A-Z0-9]/.test(character)) return 0.64;
  return 0.55;
}

const fakeMeasure: TextMeasure = (text, { size }) => [...text].reduce((sum, character) => sum + glyphEm(character), 0) * size;

function renderContext(overrides: Partial<ExpressionRenderContext> = {}): ExpressionRenderContext {
  return {
    assetSource: () => null,
    colors: { emphasis: '#3355FF', ink: '#18181B', paper: '#FFFFFF' },
    fontFamily: (_id, family) => family,
    greetings: [],
    idPrefix: 'property',
    measure: fakeMeasure,
    pageCount: 1,
    pageIndex: 0,
    products: [],
    proof: [],
    ...overrides,
  };
}

function decodeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

// ---------------------------------------------------------------------------
// a35b78c-a: logos of known aspect are fitted by hand, not by preserveAspectRatio meet.

const ALIGNS = ['start', 'center', 'end'] as const;

const logoCaseArb = fc.record({
  align: fc.constantFrom(...ALIGNS),
  aspect: fc.double({ max: 8, min: 0.2, noNaN: true }),
  height: fc.integer({ max: 600, min: 20 }),
  source: fc.constantFrom('/uploads/logo.png', 'data:image/svg+xml,%3Csvg%2F%3E'),
  width: fc.integer({ max: 900, min: 20 }),
  x: fc.integer({ max: 800, min: 0 }),
  y: fc.integer({ max: 600, min: 0 }),
});

describe('bug a35b78c-a: a logo of known aspect is fitted, centred and aligned inside its box', () => {
  it('draws the image at the asset aspect, inside the box, filling the limiting axis, aligned per align', () => {
    fc.assert(fc.property(logoCaseArb, ({ align, aspect, height, source, width, x, y }) => {
      const element: CanvasElement = {
        ...newExpressionElement('logo-1', 'Brand logo', 'logo', { height, rotation: 0, width, x, y }, { align }),
        assetId: 'logo:upload',
      };
      const box = element.bounds;
      const svg = renderExpressionElement(element, renderContext({
        // An upload: no bundled LogoArtwork, so the box is fitted by the file's own aspect.
        assetArtwork: () => null,
        assetAspect: (assetId) => (assetId === 'logo:upload' ? aspect : null),
        assetSource: (assetId) => (assetId === 'logo:upload' ? source : null),
      }));
      const tag = /<image\b[^>]*>/.exec(svg)?.[0];
      expect(tag).toBeDefined();
      expect(attribute(tag!, 'preserveAspectRatio')).toBe('none');
      const drawn = { height: Number(attribute(tag!, 'height')), width: Number(attribute(tag!, 'width')), x: Number(attribute(tag!, 'x')), y: Number(attribute(tag!, 'y')) };
      // Attributes are rounded to 0.01 px.
      const slack = 0.011;
      expect(Math.abs(drawn.width - drawn.height * aspect)).toBeLessThanOrEqual(0.006 * (1 + aspect));
      expect(drawn.x).toBeGreaterThanOrEqual(box.x - slack);
      expect(drawn.y).toBeGreaterThanOrEqual(box.y - slack);
      expect(drawn.x + drawn.width).toBeLessThanOrEqual(box.x + box.width + 2 * slack);
      expect(drawn.y + drawn.height).toBeLessThanOrEqual(box.y + box.height + 2 * slack);
      expect(Math.min(Math.abs(drawn.width - box.width), Math.abs(drawn.height - box.height))).toBeLessThanOrEqual(slack);
      expect(Math.abs(drawn.y + drawn.height / 2 - (box.y + box.height / 2))).toBeLessThanOrEqual(slack);
      if (align === 'start') expect(Math.abs(drawn.x - box.x)).toBeLessThanOrEqual(slack);
      else if (align === 'end') expect(Math.abs(drawn.x + drawn.width - (box.x + box.width))).toBeLessThanOrEqual(2 * slack);
      else expect(Math.abs(drawn.x + drawn.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(slack);
    }));
  });
});

// ---------------------------------------------------------------------------
// a35b78c-b: long code lines stay inside the code window.

const CODE_WORDS = [
  'const', 'value', '=', 'await', 'fetch(url,', '{', '}', '=>', 'return', 'items.map((item)', 'item.id);', '42,', 'true;',
  '"https://api.example.com/v1/transactions?page_size=25"', 'process.env.API_TOKEN', '&&', '<Card>', 'if', '(ready)', 'export',
  'function', 'createPaymentIntentWithAutomaticMethods(options)', 'Wide', 'MMMMWWWW', 'illll', '//', 'comment',
] as const;

const codeLineArb = fc.tuple(
  fc.integer({ max: 6, min: 0 }),
  fc.array(fc.constantFrom(...CODE_WORDS), { maxLength: 22, minLength: 0 }),
).map(([indent, words]) => `${' '.repeat(indent)}${words.join(' ')}`.trimEnd());

const codeCaseArb = fc.record({
  baseSize: fc.integer({ max: 20, min: 12 }),
  chrome: fc.constantFrom('none', 'tabs', 'window'),
  code: fc.array(codeLineArb, { maxLength: 8, minLength: 1 }).map((lines) => lines.join('\n')),
  height: fc.integer({ max: 640, min: 220 }),
  language: fc.constantFrom('typescript', 'bash', 'json'),
  letterSpacing: fc.constantFrom(0, 0, -0.01, 0.02, 0.05),
  lineNumbers: fc.boolean(),
  width: fc.integer({ max: 900, min: 420 }),
  x: fc.integer({ max: 200, min: 0 }),
  y: fc.integer({ max: 200, min: 0 }),
});

type CodeCase = typeof codeCaseArb extends fc.Arbitrary<infer Case> ? Case : never;

function codeElement(input: CodeCase): CanvasElement {
  const element = newExpressionElement('code-1', 'Code window', 'component', { height: input.height, rotation: 0, width: input.width, x: input.x, y: input.y }, {
    activeTab: 'tab-1',
    chrome: input.chrome,
    component: 'code',
    lineNumbers: input.lineNumbers,
    tabs: [{ code: input.code, highlight: [], id: 'tab-1', language: input.language, name: 'index.ts' }],
    theme: 'brand-dark',
  });
  return {
    ...element,
    textStyle: {
      align: 'left', casing: 'none', color: '#FFFFFF', fontFamily: 'Geist Mono', fontId: 'font:mono', fontRole: 'Code',
      fontSize: input.baseSize, fontWeight: 400, letterSpacing: input.letterSpacing, lineHeight: 1.62, tokenBound: true,
    },
  };
}

describe('bug a35b78c-b: every visible code row fits inside the code window', () => {
  it('measures each drawn row no wider than width − 1.5·padX − gutter', () => {
    fc.assert(fc.property(codeCaseArb, (input) => {
      const element = codeElement(input);
      const svg = renderExpressionElement(element, renderContext());
      const padX = Math.round(Math.max(input.baseSize * 1.6, 24) * 100) / 100;
      const rows = [...svg.matchAll(/<text x="([\d.-]+)" y="[\d.-]+" fill="[^"]*" font-family="[^"]*" font-size="([\d.]+)" font-weight="[^"]*" letter-spacing="([\d.-]+)" xml:space="preserve">(.*?)<\/text>/g)];
      expect(rows.length).toBeGreaterThan(0);
      for (const [, textX, fontSize, , markup] of rows) {
        const size = Number(fontSize);
        // The row starts after the padding and the line-number gutter.
        const gutter = Number(textX) - element.bounds.x - padX;
        const room = element.bounds.width - padX * 1.5 - gutter;
        const text = decodeXml(markup!.replace(/<\/?tspan[^>]*>/g, ''));
        if ([...text.trim()].length <= 1) continue;
        const width = fakeMeasure(text, { family: 'Geist Mono', size, weight: 400 }) + Math.max(0, [...text].length - 1) * input.letterSpacing * size;
        // Font sizes and positions are written rounded to 0.01 px.
        expect(width, JSON.stringify(text)).toBeLessThanOrEqual(room + 0.01 * [...text].length + 0.05);
      }
    }));
  });
});

// ---------------------------------------------------------------------------
// a35b78c-g: a missing brand font falls back to a face of the same kind.

const FAMILY_PARTS = [
  'Mono', 'mono', 'Code', 'Serif', 'serif', 'Sans', 'sans', 'Flare', 'Garamond', 'Tiempos', 'Grotesk', 'Display', 'Text', 'Geist',
  'JetBrains', 'IBM Plex', 'Basement', 'Inter', 'Arizona', 'Instrument', 'Lausanne', 'Söhne', 'Kunst', 'APK', 'Teka', 'Source',
] as const;

const familyArb = fc.oneof(
  { arbitrary: fc.array(fc.constantFrom(...FAMILY_PARTS), { maxLength: 4, minLength: 1 }).map((parts) => parts.join(' ')), weight: 5 },
  { arbitrary: fc.string({ maxLength: 16, minLength: 1 }).filter((value) => !/[",]/.test(value)), weight: 1 },
);

describe('bug a35b78c-g: a missing brand font falls back to a stack of the same kind', () => {
  it('keeps the brand family first and ends in monospace, serif or sans-serif by the family name', () => {
    fc.assert(fc.property(familyArb, (family) => {
      const stack = defaultFontFamily(undefined, family);
      expect(stack.startsWith(`"${family}", `)).toBe(true);
      const last = stack.slice(stack.lastIndexOf(',') + 1).trim();
      const expected = /mono|code/i.test(family)
        ? 'monospace'
        : /serif|flare|garamond|tiempos/i.test(family) && !/sans/i.test(family) ? 'serif' : 'sans-serif';
      expect(last).toBe(expected);
    }));
  });
});
