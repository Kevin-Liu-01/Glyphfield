import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_LIVE_MATERIAL_SETTINGS } from '../liveMaterials';
import { renderFrame, type RenderConfig, type StudioBackground, type StudioSource } from '../renderFrame';
import * as shaderPresentation from '../shaderFramePresentation';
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

const shaderBackgroundBase: StudioBackground = {
  angle: 0,
  colorA: '#111111',
  colorB: '#555555',
  colorC: '#FFFFFF',
  materialId: 'paper-dithering-swirl',
  materialSettings: DEFAULT_LIVE_MATERIAL_SETTINGS,
  style: 'shader',
};

const presentationArb: fc.Arbitrary<shaderPresentation.ShaderFramePresentation> = fc.record({
  filter: fc.constantFrom('brightness(1.35)', 'contrast(0.8) saturate(1.2)', 'saturate(0)', 'none', 'brightness(1)'),
  grainOpacity: fc.double({ max: 1, min: 0, noNaN: true }),
  grainTileSize: fc.integer({ max: 640, min: 1 }),
}, { requiredKeys: [] });

const sceneArb = fc.record({
  config: fc.record({
    backgroundTransition: fc.constantFrom('crossfade' as const, 'wipe' as const, 'radial' as const),
    height: fc.integer({ max: 400, min: 20 }),
    width: fc.integer({ max: 400, min: 20 }),
  }),
  image: fc.record({ height: fc.integer({ max: 2_000, min: 1 }), width: fc.integer({ max: 2_000, min: 1 }) }),
  opacity: fc.option(fc.double({ max: 1, min: 0, noNaN: true }), { nil: undefined }),
  presentation: fc.option(presentationArb, { nil: undefined }),
  sceneCount: fc.integer({ max: 3, min: 1 }),
}).chain((scene) => fc.record({
  current: fc.integer({ max: scene.sceneCount - 1, min: 0 }),
  phase: fc.constantFrom('hold' as const, 'transition' as const),
  progress: fc.double({ max: 1, min: 0, noNaN: true }),
  scene: fc.constant(scene),
}));

function shaderContext() {
  const gradient = { addColorStop: vi.fn() };
  return {
    arc: vi.fn(),
    beginPath: vi.fn(),
    clip: vi.fn(),
    createLinearGradient: vi.fn(() => gradient),
    createRadialGradient: vi.fn(() => gradient),
    drawImage: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    fillText: vi.fn(),
    filter: 'none',
    font: '',
    globalAlpha: 1,
    lineWidth: 1,
    measureText: vi.fn((text: string) => ({ width: Math.max(1, text.length * 20) })),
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
    translate: vi.fn(),
  };
}

describe('bug dbc5ed8-l: animation frames draw live shader backgrounds with their presentation', () => {
  it('a background image with a presentation goes through drawShaderFramePresentation once, at its cover bounds', () => {
    const draw = vi.spyOn(shaderPresentation, 'drawShaderFramePresentation').mockImplementation(() => undefined);
    try {
      fc.assert(fc.property(sceneArb, ({ current, phase, progress, scene }) => {
        draw.mockClear();
        const context = shaderContext();
        const image = { height: scene.image.height, width: scene.image.width } as HTMLCanvasElement;
        const sources: StudioSource[] = Array.from({ length: scene.sceneCount }, (_, index) => ({
          // Only the current scene has a captured shader frame; the others fall back to their gradient.
          background: index === current
            ? { ...shaderBackgroundBase, image, opacity: scene.opacity, ...(scene.presentation ? { shaderPresentation: scene.presentation } : {}) }
            : shaderBackgroundBase,
          id: `scene-${index}`,
          kind: 'text',
          text: `Scene ${index}`,
        }));
        const config: RenderConfig = {
          alignX: 0, alignY: 0, background: '#111111', backgroundAngle: 0, backgroundSecondary: '#555555',
          backgroundStyle: 'shader', backgroundTransition: scene.config.backgroundTransition, bezier: [0.4, 0, 0.2, 1],
          blur: 8, fit: 'contain', fontSize: 24, fontWeight: 600, foreground: '#FFFFFF', height: scene.config.height,
          packageId: 'morph-fade', scale: 1, width: scene.config.width,
        };
        renderFrame(context as unknown as CanvasRenderingContext2D, sources, config, {
          elapsedMs: 0, index: current, nextIndex: (current + 1) % scene.sceneCount, phase, progress,
        });

        const scale = Math.max(config.width / image.width, config.height / image.height);
        const cover = {
          height: image.height * scale,
          width: image.width * scale,
          x: (config.width - image.width * scale) / 2,
          y: (config.height - image.height * scale) / 2,
        };
        const imageDraws = context.drawImage.mock.calls.filter(([drawn]) => drawn === image);
        if (scene.presentation) {
          expect(draw).toHaveBeenCalledTimes(1);
          expect(draw).toHaveBeenCalledWith(context, image, scene.presentation, cover);
          expect(imageDraws).toHaveLength(0);
        } else {
          expect(draw).not.toHaveBeenCalled();
          expect(imageDraws).toEqual([[image, cover.x, cover.y, cover.width, cover.height]]);
        }
      }));
    } finally {
      draw.mockRestore();
    }
  });
});
