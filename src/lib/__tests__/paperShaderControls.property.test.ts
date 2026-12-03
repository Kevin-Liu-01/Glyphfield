import { describe, expect, it } from 'vitest';

import { PAPER_ADDITIONAL_SHADER_RENDERERS } from '@/components/paperShaderAdditionalRegistry';
import { readPaperShaderRenderer } from '@/components/paperShaderRegistry';
import type { PaperShaderRenderer } from '@/components/paperShaderRenderer';
import { DEFAULT_LIVE_MATERIAL_SETTINGS, PAPER_SHADER_FAMILIES, type LiveMaterialSettings } from '@/lib/liveMaterials';
import { paperPaletteOverrides, resolvePaperShaderScale } from '@/lib/paperShaderControls';
import { clampShaderZoom } from '@/lib/shaderZoom';

import { fc } from './property';

type Channels = readonly [number, number, number];

const channelsArb: fc.Arbitrary<Channels> = fc.tuple(
  fc.integer({ max: 255, min: 0 }),
  fc.integer({ max: 255, min: 0 }),
  fc.integer({ max: 255, min: 0 }),
);

function hex(channels: Channels): string {
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function channelsOf(color: string): Channels {
  const value = Number.parseInt(color.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Every preset of every Paper family the catalog lists. */
const PRESETS = PAPER_SHADER_FAMILIES.flatMap(({ slug }) => {
  const renderer: PaperShaderRenderer | undefined = readPaperShaderRenderer(slug)
    ?? PAPER_ADDITIONAL_SHADER_RENDERERS[slug as keyof typeof PAPER_ADDITIONAL_SHADER_RENDERERS];
  return (renderer?.presets ?? []).map((preset) => ({ family: slug, name: preset.name, params: preset.params }));
});

const presetArb = fc.constantFrom(...PRESETS);

const paletteSettingsArb: fc.Arbitrary<LiveMaterialSettings> = fc
  .tuple(channelsArb, channelsArb, channelsArb)
  .map(([colorA, colorB, colorC]) => ({ ...DEFAULT_LIVE_MATERIAL_SETTINGS, colorA: hex(colorA), colorB: hex(colorB), colorC: hex(colorC) }));

describe('bug 28c40f7: Paper presets keep the whole three-stop palette', () => {
  it('a native colour ramp of any length carries Base, Mid and Light', () => {
    expect(PRESETS.some(({ params }) => Array.isArray(params.colors) && params.colors.length < 3)).toBe(true);
    fc.assert(fc.property(presetArb, paletteSettingsArb, ({ params }, settings) => {
      const overrides = paperPaletteOverrides(params, settings);
      if (!Array.isArray(params.colors)) return;
      const colors = overrides.colors as unknown[];
      expect(colors.length).toBeGreaterThanOrEqual(Math.max(3, params.colors.length));
      expect(colors).toContain(settings.colorA);
      expect(colors).toContain(settings.colorB);
      expect(colors).toContain(settings.colorC);
    }));
  });

  it('changing any one palette stop changes what the preset renders', () => {
    // A stop may reach a preset only through a 50 % mix, which rounds; a 3-step channel change always survives it.
    const changeArb = fc.tuple(
      fc.constantFrom('colorA', 'colorB', 'colorC'),
      channelsArb,
    );
    fc.assert(fc.property(presetArb, paletteSettingsArb, changeArb, ({ params }, settings, [key, replacement]) => {
      const current = channelsOf(settings[key]);
      fc.pre(replacement.some((channel, index) => Math.abs(channel - current[index]) >= 3));
      const changed = paperPaletteOverrides(params, { ...settings, [key]: hex(replacement) });
      expect(changed).not.toEqual(paperPaletteOverrides(params, settings));
    }));
  });
});

const presetScaleArb = fc.oneof(
  fc.double({ max: 8, min: 0.05, noNaN: true }),
  fc.constantFrom(undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '2'),
);
const zoomArb = fc.oneof(
  fc.double({ max: 10, min: 0.1, noNaN: true }),
  fc.double({ max: 100, min: -10, noNaN: true }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
);
const familyArb = fc.record({
  gemSmoke: fc.boolean(),
  rendersBackdrop: fc.boolean(),
  rotation: fc.double({ max: 720, min: -720, noNaN: true }),
});

describe('bug 70d3688-e: Paper shader zoom scales every family by exactly the zoom', () => {
  it('two zooms of one preset differ by exactly the ratio of the clamped zooms', () => {
    fc.assert(fc.property(presetScaleArb, zoomArb, zoomArb, familyArb, (presetScale, first, second, family) => {
      const ratio = resolvePaperShaderScale(presetScale, first, family) / resolvePaperShaderScale(presetScale, second, family);
      const expected = clampShaderZoom(first) / clampShaderZoom(second);
      expect(Math.abs(ratio - expected)).toBeLessThanOrEqual(expected * 1e-12);
    }));
  });
});
