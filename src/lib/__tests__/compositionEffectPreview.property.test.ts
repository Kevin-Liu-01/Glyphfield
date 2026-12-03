import { describe, expect, it } from 'vitest';

import { defaultCompositionEffectSettings, type CompositionEffectKind, type CompositionEffectSettings } from '../compositionEffects';
import { assertCompositionEffectCaptureReady, resolveCompositionEffectPreview } from '../compositionEffectPreview';
import { fc } from './property';

const KINDS: readonly CompositionEffectKind[] = ['ascii', 'bayer', 'halftone', 'posterize'];
const IDS = ['effect-1', 'effect-2', 'effect-3', 'effect-4'] as const;
const SETTING_KEYS = ['background', 'cellSize', 'contrast', 'foreground', 'invert', 'kind', 'levels', 'threshold'] as const satisfies readonly (keyof CompositionEffectSettings)[];

type Layer = { id: string; opacity: number; settings: CompositionEffectSettings };
type Preview = { opacity?: number; settings?: Partial<CompositionEffectSettings> };

const hexArb = fc.constantFrom('#000000', '#FFFFFF', '#101820', '#FF5A1F', '#F4F1EA');
const opacityArb = fc.double({ max: 1, min: 0, noNaN: true });

const settingsArb: fc.Arbitrary<CompositionEffectSettings> = fc.record({
  background: hexArb,
  cellSize: fc.integer({ max: 48, min: 2 }),
  contrast: fc.double({ max: 3, min: 0, noNaN: true }),
  foreground: hexArb,
  invert: fc.boolean(),
  kind: fc.constantFrom(...KINDS),
  levels: fc.integer({ max: 16, min: 2 }),
  threshold: fc.double({ max: 1, min: 0, noNaN: true }),
}).map((settings) => ({ ...defaultCompositionEffectSettings(settings.kind), ...settings }));

/** A value for `key` that is not the layer's own. */
function differentValue<K extends keyof CompositionEffectSettings>(settings: CompositionEffectSettings, key: K, seed: number): CompositionEffectSettings[K] {
  const current = settings[key];
  if (typeof current === 'boolean') return !current as CompositionEffectSettings[K];
  if (typeof current === 'number') return (current + 1 + seed) as CompositionEffectSettings[K];
  if (key === 'kind') return KINDS[(KINDS.indexOf(current as CompositionEffectKind) + 1 + (seed % 3)) % KINDS.length] as CompositionEffectSettings[K];
  return (current === '#123456' ? '#654321' : '#123456') as CompositionEffectSettings[K];
}

/** One preview field: absent, an uncommitted edit, or a leftover equal to the committed value. */
type FieldPlan = 'absent' | 'same' | 'different';
type PreviewPlan = { opacity: FieldPlan; seed: number; settings?: Partial<Record<keyof CompositionEffectSettings, FieldPlan>> };
type Case = { layers: Layer[]; plans: Partial<Record<string, PreviewPlan>>; visible: string[] };

const fieldPlanArb = fc.constantFrom<FieldPlan>('absent', 'same', 'different');

const caseArb: fc.Arbitrary<Case> = fc.record({
  layers: fc.uniqueArray(fc.record({ id: fc.constantFrom(...IDS), opacity: opacityArb, settings: settingsArb }), { maxLength: IDS.length, selector: ({ id }) => id }),
  plans: fc.dictionary(fc.constantFrom(...IDS, 'removed-layer'), fc.record({
    opacity: fieldPlanArb,
    seed: fc.integer({ max: 5, min: 0 }),
    settings: fc.option(fc.dictionary(fc.constantFrom(...SETTING_KEYS), fieldPlanArb), { nil: undefined }),
  }), { maxKeys: 5 }),
  visible: fc.subarray([...IDS, 'removed-layer']),
});

/** The preview a plan describes for `layer`, and whether it holds an uncommitted edit. */
function buildPreview(layer: Layer, plan: PreviewPlan): { changed: boolean; preview: Preview } {
  const preview: Preview = {};
  let changed = plan.opacity === 'different';
  if (plan.opacity !== 'absent') preview.opacity = plan.opacity === 'same' ? layer.opacity : layer.opacity + 0.25 + plan.seed;
  if (!plan.settings) return { changed, preview };
  const settings: Partial<Record<keyof CompositionEffectSettings, unknown>> = {};
  for (const [key, fieldPlan] of Object.entries(plan.settings) as [keyof CompositionEffectSettings, FieldPlan][]) {
    if (fieldPlan === 'absent') continue;
    settings[key] = fieldPlan === 'same' ? layer.settings[key] : differentValue(layer.settings, key, plan.seed);
    changed ||= fieldPlan === 'different';
  }
  preview.settings = settings as Partial<CompositionEffectSettings>;
  return { changed, preview };
}

function buildCase({ layers, plans, visible }: Case) {
  const previews = new Map<string, Preview>();
  let editing = false;
  const visibleIds = new Set(visible);
  for (const [id, plan] of Object.entries(plans)) {
    if (!plan) continue;
    const existing = layers.find((candidate) => candidate.id === id);
    const { changed, preview } = buildPreview(existing ?? { id, opacity: 0.5, settings: defaultCompositionEffectSettings('bayer') }, plan);
    previews.set(id, preview);
    // Only a visible layer that still exists blocks a capture.
    if (changed && existing && visibleIds.has(id)) editing = true;
  }
  return { editing, previews, visibleIds };
}

describe('bug eb50fc0-m: converter captures use the committed recipe, never a drag preview', () => {
  it('a capture is refused exactly when a visible converter has an uncommitted preview edit', () => {
    fc.assert(fc.property(caseArb, (generated) => {
      const { editing, previews, visibleIds } = buildCase(generated);
      const check = () => assertCompositionEffectCaptureReady(generated.layers, visibleIds, previews);
      if (editing) expect(check).toThrow('Finish editing the converter control');
      else expect(check).not.toThrow();
    }));
  });

  it('while capturing, a converter resolves to its committed layer whatever the preview holds', () => {
    fc.assert(fc.property(caseArb, (generated) => {
      const { previews } = buildCase(generated);
      for (const layer of generated.layers) {
        expect(resolveCompositionEffectPreview(layer, previews.get(layer.id), true)).toBe(layer);
      }
    }));
  });
});
