import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createImageEffectProcessorPool } from '../designLabImageEffectRuntime';
import { DESIGN_LAB_IMAGE_EFFECTS } from '../designLabImageEffects';
import { DEFAULT_LIVE_MATERIAL_SETTINGS, type LiveMaterialSettings } from '../liveMaterials';
import type { ShaderEffectProps } from '../shaderEffects';
import { getShaderEffectControls, resolveShaderEffectProps, shaderEffectPaletteProps, type ShaderEffectPalette } from '../shaderEffectsProps';
import { fc } from './property';

// The real processor runs; only WebGPU (shaders/core) and the upstream renderer are faked.
const rendered = vi.hoisted(() => ({ created: [] as unknown[], sources: [] as unknown[], updates: [] as unknown[] }));
vi.mock('shaders/core', () => ({
  getWebGPUSupport: async () => ({ supported: true }),
}));
vi.mock('../shaderEffectsRenderer', () => ({
  CANVAS_SOURCE: Symbol('canvas source'),
  createShaderEffectsRenderer: async (_canvas: unknown, _id: string, settings: unknown) => {
    rendered.created.push(settings);
    return {
      dispose: () => undefined,
      setSource: (canvas: unknown) => { rendered.sources.push(canvas); },
      renderer: {
        getFailureReason: () => null,
        renderSyntheticFrame: async () => undefined,
        resize: () => undefined,
        setResolutionScale: () => undefined,
        stopAnimation: () => undefined,
        updateUniformValue: () => undefined,
      },
      update: (settings: unknown) => { rendered.updates.push(settings); },
    };
  },
}));

beforeAll(() => {
  const canvas = () => ({ getContext: () => ({ clearRect: () => undefined, drawImage: () => undefined }), height: 0, width: 0 });
  vi.stubGlobal('document', { createElement: canvas });
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 0; });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// No toBlob: the source canvas goes to the GPU texture as it is, never encoded.
const source = { height: 6, width: 8 } as unknown as HTMLCanvasElement;

const hexArb = fc
  .tuple(fc.integer({ max: 255, min: 0 }), fc.integer({ max: 255, min: 0 }), fc.integer({ max: 255, min: 0 }))
  .map((channels) => `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase()}`);
const paletteArb: fc.Arbitrary<ShaderEffectPalette> = fc.record({ colorA: hexArb, colorB: hexArb, colorC: hexArb });

/** Colour controls a single palette stop seeds, which an explicit edit may override. */
function seededColorKeys(effectId: string): string[] {
  return Object.entries(getShaderEffectControls(effectId) ?? {})
    .filter(([, control]) => control.palette === 'base' || control.palette === 'main' || control.palette === 'highlight')
    .map(([key]) => key)
    .sort();
}

const IMAGE_EFFECT_IDS = DESIGN_LAB_IMAGE_EFFECTS.map(({ id }) => id);
// Most image effects have no palette-role colour; draw the ones that do half the time.
const PALETTE_EFFECT_IDS = IMAGE_EFFECT_IDS.filter((id) => Object.keys(shaderEffectPaletteProps(id, DEFAULT_LIVE_MATERIAL_SETTINGS)).length > 0);

const caseArb = fc.oneof(fc.constantFrom(...IMAGE_EFFECT_IDS), fc.constantFrom(...PALETTE_EFFECT_IDS)).chain((effectId) => fc.record({
  effectId: fc.constant(effectId),
  explicit: fc.subarray(seededColorKeys(effectId)).chain((keys) => fc.tuple(...keys.map((key) => hexArb.map((hex) => [key, hex] as const)))),
  palette: paletteArb,
  timeSeconds: fc.double({ max: 30, min: 0, noNaN: true }),
}));

describe('bug 051aec5: image effects take their palette colours from the active brand', () => {
  it('the processor renders with the brand palette, and only explicit edits override it', async () => {
    await fc.assert(fc.asyncProperty(caseArb, async ({ effectId, explicit, palette, timeSeconds }) => {
      const effectProps: ShaderEffectProps = Object.fromEntries(explicit);
      rendered.created.length = 0;
      rendered.sources.length = 0;
      rendered.updates.length = 0;
      const pool = createImageEffectProcessorPool();
      await pool.process('effect-layer', effectId, source, effectProps, timeSeconds, palette);
      pool.dispose();

      const expected = { ...DEFAULT_LIVE_MATERIAL_SETTINGS, ...palette, effectProps };
      expect(rendered.created).toEqual([expected]);
      expect(rendered.updates).toEqual([expected]);
      expect(rendered.sources).toEqual([source]);

      const resolved = resolveShaderEffectProps(effectId, rendered.updates[0] as LiveMaterialSettings);
      const seeded = shaderEffectPaletteProps(effectId, palette);
      for (const key of Object.keys(seeded)) {
        expect(resolved[key], key).toEqual(Object.hasOwn(effectProps, key) ? effectProps[key] : seeded[key]);
      }
    }), { numRuns: 50 });
  });
});
