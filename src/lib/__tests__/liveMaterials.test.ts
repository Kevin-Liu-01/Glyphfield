import { describe, expect, it } from 'vitest';

import {
  DEFAULT_LIVE_MATERIAL_SETTINGS,
  DEFAULT_LIVE_MATERIAL_ID,
  brandMaterialPalette,
  LIVE_MATERIAL_LOOK_PRESETS,
  LIVE_MATERIAL_PALETTES,
  LIVE_MATERIAL_OPTIONS,
  PAPER_SHADER_FAMILIES,
  PAPER_SHADERS_SOURCE_URL,
  HOLOCLOTH_SOURCE_URL,
  STATIC_SURFACE_MATERIAL_IDS,
  DISCOVERABLE_LIVE_MATERIAL_OPTIONS,
  liveMaterialLookPreset,
  liveMaterialMotionRate,
  liveMaterialMotionTimeMs,
  liveMaterialSourceName,
  liveMaterialCenterOffset,
  normalizeLiveMaterialId,
  WEBGL_FLUID_SOURCE_URL,
  shaderGradientPathRadius,
} from '../liveMaterials';

describe('live materials', () => {
  it('maps low authoring speeds to visible motion without breaking pause', () => {
    expect(liveMaterialMotionRate(0)).toBe(0);
    expect(liveMaterialMotionRate(0.22)).toBeCloseTo(1, 1);
    expect(liveMaterialMotionRate(0.62)).toBeGreaterThan(liveMaterialMotionRate(0.22));
    expect(liveMaterialMotionRate(1.5)).toBeLessThanOrEqual(2.6);
    expect(liveMaterialMotionRate(Number.NaN)).toBe(0);
    expect(liveMaterialMotionTimeMs(1_000, 0.22)).toBeCloseTo(liveMaterialMotionRate(0.22) * 1_000);
    expect(liveMaterialMotionTimeMs(0, 0.22)).toBe(0);
  });

  it('preserves the supplied ShaderGradient preset as editable defaults', () => {
    expect(DEFAULT_LIVE_MATERIAL_SETTINGS).toMatchObject({
      amplitude: 3.2,
      brightness: 0.8,
      centerX: 0.5,
      centerY: 0.5,
      colorA: '#73BFC4',
      colorB: '#FF810A',
      colorC: '#8DA0CE',
      density: 0.8,
      frequency: 5.5,
      rotationY: 130,
      rotationZ: 70,
      strength: 0.3,
    });
  });

  it('centers Paper materials by default and converts editable focal points to shader offsets', () => {
    expect(liveMaterialCenterOffset(DEFAULT_LIVE_MATERIAL_SETTINGS)).toEqual({ x: 0, y: 0 });
    expect(liveMaterialCenterOffset({ centerX: 0.75, centerY: 0.25 })).toEqual({ x: 0.5, y: -0.5 });
    expect(liveMaterialCenterOffset({})).toEqual({ x: 0, y: 0 });
  });

  it('offers the curated Shaders.com study scene families without Dedalus Bloom', () => {
    const shadersMaterials = LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine === 'Shaders.com study');
    expect(shadersMaterials).toHaveLength(9);
    expect(shadersMaterials.map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        'shaders-fluid-chrome',
        'shaders-pixel-beams',
        'shaders-soft-register',
        'shaders-circuit',
      ])
    );
    expect(LIVE_MATERIAL_OPTIONS.some(({ id }) => String(id) === 'shaders-dedalus-bloom')).toBe(false);
  });

  it('offers the glyph field alongside the original Glyphfield materials', () => {
    const glyphfieldMaterials = LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine === 'Glyphfield');
    expect(glyphfieldMaterials.map(({ id }) => id)).toEqual([
      'glyphfield-liquid-glass',
      'glyphfield-caustics',
      'glyphfield-iridescent-foil',
      'glyphfield-nebula',
      'glyphfield-silk-ribbons',
      'glyphfield-glyph-field',
      'glyphfield-mesh-gradient',
      'glyphfield-grain-gradient',
      'glyphfield-dither-gradient',
    ]);
  });

  it('credits the MIT-licensed WebGL fluid material at its source', () => {
    expect(LIVE_MATERIAL_OPTIONS.find(({ id }) => id === 'pavel-fluid-energy')).toMatchObject({
      engine: 'WebGL Fluid',
      sourceLabel: 'PavelDoGreat · MIT',
      sourceUrl: WEBGL_FLUID_SOURCE_URL,
    });
    expect(WEBGL_FLUID_SOURCE_URL).toBe('https://github.com/PavelDoGreat/WebGL-Fluid-Simulation');
  });

  it('keeps Holo Cloth as the attributable first-class holographic material', () => {
    expect(LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine === 'Holo material')).toEqual([
      expect.objectContaining({ id: 'holo-cloth-silk', sourceLabel: 'HoloCloth · MIT', sourceUrl: HOLOCLOTH_SOURCE_URL }),
    ]);
  });

  it('uses one compact source tag for every shader family without special-casing Holo', () => {
    const sourceTags = Object.fromEntries(DISCOVERABLE_LIVE_MATERIAL_OPTIONS.map((material) => [
      material.id,
      liveMaterialSourceName(material),
    ]));
    expect(sourceTags['holo-cloth-silk']).toBe('HoloCloth');
    expect(sourceTags['paper-liquid-metal']).toBe('Paper');
    expect(sourceTags['pavel-fluid-energy']).toBe('WebGL');
    expect(sourceTags['shaders-spectral-bloom']).toBe('Shaders.com');
    expect(sourceTags['study-radiant-void']).toBe('Grainient');
  });

  it('offers the shared Apache-licensed Paper shader collection', () => {
    const paperMaterials = LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine === 'Paper Shaders');
    expect(PAPER_SHADER_FAMILIES).toHaveLength(29);
    expect(paperMaterials).toHaveLength(120);
    expect(LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine !== 'Shaders.com WebGPU')).toHaveLength(147);
    expect(new Set(paperMaterials.map(({ sourceUrl }) => sourceUrl))).toEqual(new Set([PAPER_SHADERS_SOURCE_URL]));
    expect(paperMaterials.every(({ sourceLabel }) => sourceLabel === 'Paper · Apache-2.0')).toBe(true);
  });

  it('routes explicitly static Paper fields to Surface Lab discovery', () => {
    expect(STATIC_SURFACE_MATERIAL_IDS).toHaveLength(8);
    expect(STATIC_SURFACE_MATERIAL_IDS.every((id) =>
      String(id).startsWith('paper-static-mesh-gradient')
      || String(id).startsWith('paper-static-radial-gradient')
    )).toBe(true);
    expect(DISCOVERABLE_LIVE_MATERIAL_OPTIONS).toHaveLength(LIVE_MATERIAL_OPTIONS.length - 8);
    expect(DISCOVERABLE_LIVE_MATERIAL_OPTIONS.some(({ id }) => STATIC_SURFACE_MATERIAL_IDS.includes(id))).toBe(false);
  });

  it('curates all sources by visual quality and includes attributable design studies', () => {
    const qualityScores = LIVE_MATERIAL_OPTIONS.map(({ qualityScore }) => qualityScore);
    expect(qualityScores).toEqual(qualityScores.toSorted((left, right) => right - left));
    expect(LIVE_MATERIAL_OPTIONS.slice(0, 12).map(({ engine }) => engine)).toEqual(
      expect.arrayContaining(['Shaders.com study', 'Design study', 'WebGL Fluid', 'Paper Shaders'])
    );
    expect(LIVE_MATERIAL_OPTIONS.filter(({ engine }) => engine === 'Design study').map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        'study-line-field',
        'study-relief-gradient',
        'study-radiant-void',
        'study-galactic-rings',
      ])
    );
  });

  it('ships original color combinations and migrates legacy scene prefixes', () => {
    expect(LIVE_MATERIAL_PALETTES).toHaveLength(15);
    expect(new Set(LIVE_MATERIAL_PALETTES.flatMap(({ colors }) => colors)).size).toBeGreaterThan(32);
    expect(LIVE_MATERIAL_PALETTES.map(({ id }) => id)).toEqual(expect.arrayContaining([
      'surface-paper-aperture',
      'surface-signal-dither',
      'surface-solar-orbit',
    ]));
    expect(normalizeLiveMaterialId('legacy-fluid-chrome')).toBe('shaders-fluid-chrome');
    expect(normalizeLiveMaterialId(undefined)).toBe(DEFAULT_LIVE_MATERIAL_ID);
    expect(normalizeLiveMaterialId(null)).toBe(DEFAULT_LIVE_MATERIAL_ID);
  });

  it('shares a broad set of editable look presets across material surfaces', () => {
    expect(LIVE_MATERIAL_LOOK_PRESETS).toHaveLength(9);
    expect(new Set(LIVE_MATERIAL_LOOK_PRESETS.map(({ materialId }) => materialId)).size).toBeGreaterThan(5);
    expect(liveMaterialLookPreset('polished-chrome')).toMatchObject({
      materialId: 'shaders-fluid-chrome',
      settings: {
        brightness: 0.82,
        grain: 8,
        strength: 0.46,
      },
    });
  });

  it('builds the default material palette from the active brand colors', () => {
    expect(brandMaterialPalette({
      colors: [
        { hex: '#111111', id: 'ink', name: 'Ink', role: 'Primary' },
        { hex: '#FFFFFF', id: 'paper', name: 'Paper', role: 'Surface' },
        { hex: '#5B4DFF', id: 'emphasis', name: 'Signal', role: 'Accent' },
      ],
      id: 'sample',
      name: 'Sample Brand',
      shortName: 'Sample',
    })).toMatchObject({
      colors: ['#111111', '#5B4DFF', '#FFFFFF'],
      id: 'brand-sample',
      name: 'Sample colors',
    });
  });
});

describe('ShaderGradient path radius', () => {
  it('keeps the sphere\'s loop path near the preset radius at every speed', () => {
    expect(shaderGradientPathRadius(0)).toBe(0);
    expect(shaderGradientPathRadius(1)).toBeCloseTo(0.4);
    expect(shaderGradientPathRadius(10)).toBeLessThanOrEqual(0.5);
  });
});

