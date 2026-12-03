import { describe, expect, it, vi } from 'vitest';

import { renderFrame, type RenderConfig, type StudioSource } from '../renderFrame';
import { fc } from './property';

/** Integer glyph widths plus negative pair kerning, so a pair measured together is narrower than apart. */
type KerningFont = { kerning: Record<string, number>; widths: Record<string, number> };

const ALPHABET = ['A', 'V', 'W', 'T', 'e', 'o', 'y', '.'] as const;

const kerningFontArb: fc.Arbitrary<KerningFont> = fc.record({
  kerning: fc.dictionary(
    fc.tuple(fc.constantFrom(...ALPHABET), fc.constantFrom(...ALPHABET)).map(([left, right]) => left + right),
    fc.integer({ max: -1, min: -8 }),
    { maxKeys: 24 },
  ),
  widths: fc.record(Object.fromEntries(ALPHABET.map((glyph) => [glyph, fc.integer({ max: 30, min: 10 })])) as Record<(typeof ALPHABET)[number], fc.Arbitrary<number>>),
});

function measure(font: KerningFont, text: string): number {
  let width = 0;
  for (let index = 0; index < text.length; index += 1) {
    width += font.widths[text[index]] ?? 20;
    if (index > 0) width += font.kerning[text[index - 1] + text[index]] ?? 0;
  }
  return width;
}

function fakeContext(font: KerningFont) {
  const translations: number[] = [];
  const glyphs: Array<{ text: string; x: number }> = [];
  const gradient = { addColorStop: vi.fn() };
  const context = {
    arc: vi.fn(),
    beginPath: vi.fn(),
    canvas: { height: 100, width: 2_000 },
    clip: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    drawImage: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    fillText: vi.fn((text: string, x: number) => { glyphs.push({ text, x }); }),
    filter: 'none',
    font: '',
    globalAlpha: 1,
    lineWidth: 1,
    measureText: vi.fn((text: string) => ({ width: measure(font, text) })),
    rect: vi.fn(),
    restore: vi.fn(),
    roundRect: vi.fn(),
    rotate: vi.fn(),
    save: vi.fn(),
    scale: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    strokeStyle: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    translate: vi.fn((x: number) => { translations.push(x); }),
  } as unknown as CanvasRenderingContext2D;
  return { context, glyphs, translations };
}

const config: RenderConfig = {
  alignX: 0,
  alignY: 0,
  background: '#111111',
  backgroundAngle: 0,
  backgroundSecondary: '#555555',
  backgroundStyle: 'solid',
  backgroundTransition: 'crossfade',
  bezier: [0.4, 0, 0.2, 1],
  blur: 8,
  fit: 'contain',
  fontSize: 24,
  fontWeight: 600,
  foreground: '#FFFFFF',
  height: 100,
  packageId: 'morph-fade',
  scale: 1,
  width: 2_000,
};

const position = { elapsedMs: 0, index: 0, nextIndex: 0, phase: 'hold' as const, progress: 0 };

function settledEntrance(text: string, preset: 'glyph-stagger' | 'tracking-in'): StudioSource {
  return {
    id: 'text',
    kind: 'text',
    // Late in the entrance: every glyph is visible, and the renderer still draws glyph by glyph.
    motionElapsedMs: 990,
    text,
    textAnimation: { durationMs: 1_000, easing: [0.4, 0, 0.2, 1], preset, staggerMs: 0 },
  };
}

const textArb = fc.array(fc.constantFrom(...ALPHABET), { maxLength: 8, minLength: 2 }).map((glyphs) => glyphs.join(''));

describe('bug e4251b6: text entrances keep their kerning', () => {
  it('glyph-stagger puts each glyph where the whole kerned string puts it', () => {
    fc.assert(fc.property(kerningFontArb, textArb, (font, text) => {
      const { context, translations } = fakeContext(font);
      renderFrame(context, [settledEntrance(text, 'glyph-stagger')], config, position);
      const glyphCenters = translations.slice(-text.length);
      const origin = -measure(font, text) / 2;
      glyphCenters.forEach((center, index) => {
        const ownWidth = measure(font, text[index]);
        // The glyph's right edge is where the string up to and including it ends.
        expect(center + ownWidth / 2).toBe(origin + measure(font, text.slice(0, index + 1)));
      });
    }));
  });

  it('tracking-in spaces glyphs by their kerned places plus one constant extra step', () => {
    fc.assert(fc.property(kerningFontArb, textArb, (font, text) => {
      const { context, glyphs } = fakeContext(font);
      renderFrame(context, [settledEntrance(text, 'tracking-in')], config, position);
      const placed = glyphs.slice(-text.length).map(({ x }) => x);
      const kernedStart = (index: number) => measure(font, text.slice(0, index + 1)) - measure(font, text[index]);
      // Whatever extra tracking the entrance adds is the same between every pair of glyphs.
      const extra = placed.slice(1).map((x, index) => x - placed[index] - (kernedStart(index + 1) - kernedStart(index)));
      extra.forEach((step) => expect(step).toBeCloseTo(extra[0], 9));
    }));
  });
});
