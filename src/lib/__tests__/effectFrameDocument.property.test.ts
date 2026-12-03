import { describe, expect, it } from 'vitest';

import { effectFrameCompositionKey } from '../effectFrameDocument';
import { fc } from './property';

// Runs under the default locale. Lane D owns the localeCompare collation case (SZ-07).

type Json = Record<string, unknown>;

const COLLECTIONS = [
  ['shaderLayers', 'shader'],
  ['effectLayers', 'effect'],
  ['textLayers', 'text'],
  ['logos', 'logo'],
  ['assets', 'asset'],
] as const;

const hex64Arb = fc.string({ maxLength: 64, minLength: 64, unit: fc.constantFrom(...'0123456789abcdef') });
const clockArb = fc.record({ engine: fc.constant('paper'), frame: fc.integer({ max: 10_000, min: 0 }), timelineTimeMs: fc.integer({ max: 10_000, min: 0 }), version: fc.constant(2) });
const frameArb = fc.record({
  assetId: hex64Arb.map((hex) => `shader-frame:${hex}`),
  height: fc.integer({ max: 512, min: 1 }),
  recipeKey: fc.string({ maxLength: 4 }),
  timeMs: fc.integer({ max: 10_000, min: 0 }),
  version: fc.constant(1),
  width: fc.integer({ max: 512, min: 1 }),
});

function layerArb(kind: string, id: string) {
  return fc.record({
    frameSnapshot: kind === 'shader' || kind === 'effect' ? fc.option(frameArb, { nil: undefined }) : fc.constant(undefined),
    frameState: kind === 'shader' || kind === 'effect' ? fc.option(clockArb, { nil: undefined }) : fc.constant(undefined),
    name: fc.string({ maxLength: 5 }),
    opacity: fc.integer({ max: 100, min: 0 }).map((value) => value / 100),
    settings: fc.dictionary(fc.constantFrom('speed', 'threshold', 'colorA'), fc.integer({ max: 9, min: 0 }), { maxKeys: 2 }),
    transform: kind === 'effect' ? fc.constant(undefined) : fc.record({ scale: fc.integer({ max: 3, min: 1 }), x: fc.integer({ max: 99, min: -99 }), y: fc.integer({ max: 99, min: -99 }) }),
    visible: fc.oneof({ arbitrary: fc.constant(true), weight: 3 }, { arbitrary: fc.constant(false), weight: 1 }),
  }).map((layer) => JSON.parse(JSON.stringify({ ...layer, id, ...(kind === 'shader' ? { materialId: 'paper-gem-smoke' } : {}) })) as Json);
}

type Scenario = { effectId: string; ids: string[]; snapshot: Json };

/** An artboard snapshot with every layer kind, applied content shaders, and one converter (or any layer) as the key target. */
const scenarioArb: fc.Arbitrary<Scenario> = fc.tuple(...COLLECTIONS.map(() => fc.integer({ max: 2, min: 0 })))
  .filter((counts) => counts.some((count) => count > 0))
  .chain((counts) => {
    const ids = COLLECTIONS.flatMap(([, kind], index) => Array.from({ length: counts[index]! }, (_, n) => `${kind}-${n}`));
    const contentIds = ids.filter((id) => !id.startsWith('shader-') && !id.startsWith('effect-'));
    return fc.record({
      applications: fc.subarray(contentIds).chain((keys) => fc.tuple(...keys.map(() => fc.record({
        frameSnapshot: fc.option(frameArb, { nil: undefined }),
        frameState: clockArb,
        materialId: fc.constantFrom('paper-warp', 'paper-gem-smoke'),
        settings: fc.dictionary(fc.constantFrom('speed', 'colorB'), fc.integer({ max: 9, min: 0 }), { maxKeys: 2 }),
      }))).map((values) => Object.fromEntries(keys.map((key, index) => [key, JSON.parse(JSON.stringify(values[index]))])))),
      backgroundColor: fc.constantFrom('#111111', '#FFFFFF', '#E8500A'),
      dimensions: fc.record({ height: fc.integer({ max: 2_000, min: 100 }), width: fc.integer({ max: 2_000, min: 100 }) }),
      effectIndex: fc.nat({ max: ids.length - 1 }),
      layers: fc.tuple(...COLLECTIONS.map(([, kind], index) => fc.tuple(...Array.from({ length: counts[index]! }, (_, n) => layerArb(kind, `${kind}-${n}`))))),
      order: fc.shuffledSubarray(ids, { maxLength: ids.length, minLength: ids.length }),
    }).map(({ applications, backgroundColor, dimensions, effectIndex, layers, order }) => ({
      effectId: order[effectIndex]!,
      ids,
      snapshot: {
        backgroundColor,
        dimensions,
        groups: [],
        layerOrder: order,
        layerShaders: applications,
        ratio: 'wide',
        shaderSequence: {},
        timeline: { frame: 0, paused: true, timeMs: 0 },
        ...Object.fromEntries(COLLECTIONS.map(([key], index) => [key, layers[index]!])),
      },
    }));
  });

/** Keys are cached per snapshot object, so every comparison uses a fresh copy. */
const key = (snapshot: Json, effectId: string) => effectFrameCompositionKey(structuredClone(snapshot), effectId);

function allLayers(snapshot: Json): Json[] {
  return COLLECTIONS.flatMap(([collection]) => snapshot[collection] as Json[]);
}

function layerById(snapshot: Json, id: string): Json {
  return allLayers(snapshot).find((layer) => layer.id === id)!;
}

function layersAtOrBefore(snapshot: Json, effectId: string): string[] {
  const order = snapshot.layerOrder as string[];
  return order.slice(0, order.indexOf(effectId) + 1);
}

type Edit = (snapshot: Json, effectId: string) => { effectId: string; snapshot: Json };

/** Edits that must not change the key: identity, editor metadata, clocks, hidden and later layers. */
const neutralEdits: Record<string, Edit> = {
  remapIds: (snapshot, effectId) => {
    // Paste gives every layer a fresh id of the same kind.
    const rename = (id: string) => id.replace(/^([a-z]+)-(\d+)$/, '$1-pasted-$2');
    const next = structuredClone(snapshot);
    for (const layer of allLayers(next)) layer.id = rename(layer.id as string);
    next.layerOrder = (next.layerOrder as string[]).map(rename);
    next.layerShaders = Object.fromEntries(Object.entries(next.layerShaders as Json).map(([id, value]) => [rename(id), value]));
    return { effectId: rename(effectId), snapshot: next };
  },
  renameLayers: (snapshot, effectId) => {
    const next = structuredClone(snapshot);
    for (const layer of allLayers(next)) layer.name = `${String(layer.name)} renamed`;
    return { effectId, snapshot: next };
  },
  tagLayerTypes: (snapshot, effectId) => {
    const next = structuredClone(snapshot);
    for (const layer of allLayers(next)) layer.layerType = String(layer.id).split('-')[0];
    return { effectId, snapshot: next };
  },
  moveClocks: (snapshot, effectId) => {
    const next = structuredClone(snapshot);
    for (const holder of [...allLayers(next), ...Object.values(next.layerShaders as Json) as Json[]]) {
      if (holder.frameState) (holder.frameState as Json).timelineTimeMs = Number((holder.frameState as Json).timelineTimeMs) + 24_000;
      if (holder.frameSnapshot) (holder.frameSnapshot as Json).timeMs = 24_000;
    }
    next.timeline = { frame: 7, paused: false, timeMs: 24_000 };
    return { effectId, snapshot: next };
  },
  editHiddenAndLaterLayers: (snapshot, effectId) => {
    const next = structuredClone(snapshot);
    const before = new Set(layersAtOrBefore(next, effectId));
    for (const layer of allLayers(next)) {
      if (layer.visible !== false && before.has(layer.id as string)) continue;
      layer.opacity = Number(layer.opacity) + 0.5;
      layer.settings = { ...layer.settings as Json, edited: true };
      const application = (next.layerShaders as Json)[layer.id as string] as Json | undefined;
      if (application) application.settings = { ...application.settings as Json, edited: true };
    }
    return { effectId, snapshot: next };
  },
};

/** Paint edits to one visible layer at or before the converter; each must change the key. */
const paintEdits = ['opacity', 'settings', 'transform', 'shader-frame', 'application'] as const;

function editPaint(snapshot: Json, layerId: string, edit: (typeof paintEdits)[number]): Json | null {
  const next = structuredClone(snapshot);
  const layer = layerById(next, layerId);
  const application = (next.layerShaders as Json)[layerId] as Json | undefined;
  switch (edit) {
    case 'opacity': layer.opacity = Number(layer.opacity) + 0.5; break;
    case 'settings': layer.settings = { ...layer.settings as Json, edited: true }; break;
    case 'transform':
      if (!layer.transform) return null;
      (layer.transform as Json).x = Number((layer.transform as Json).x) + 1;
      break;
    case 'shader-frame': {
      // New pixels underneath (a converter's own checkpoint is not an input).
      if (!layerId.startsWith('shader-') || !layer.frameSnapshot) return null;
      const frame = layer.frameSnapshot as Json;
      frame.assetId = `shader-frame:${String(frame.assetId).slice(-1) === 'a' ? 'b'.repeat(64) : 'a'.repeat(64)}`;
      break;
    }
    case 'application':
      if (!application) return null;
      application.settings = { ...application.settings as Json, edited: true };
      break;
  }
  return next;
}

describe('bug eb50fc0-q: converter checkpoints are keyed by paint inputs only', () => {
  it('keeps the key through id remaps, renames, layer types, clocks, and hidden or later layer edits', () => {
    fc.assert(fc.property(scenarioArb, fc.constantFrom(...Object.keys(neutralEdits)), ({ effectId, snapshot }, edit) => {
      const changed = neutralEdits[edit]!(snapshot, effectId);
      expect(key(changed.snapshot, changed.effectId)).toBe(key(snapshot, effectId));
    }));
  });

  it('changes the key for a paint edit to a visible layer at or before the converter, or a new background or size', () => {
    const editArb = scenarioArb.chain((scenario) => {
      const candidates = layersAtOrBefore(scenario.snapshot, scenario.effectId)
        .filter((id) => layerById(scenario.snapshot, id).visible !== false);
      return fc.record({
        edit: fc.constantFrom<(typeof paintEdits)[number] | 'background' | 'dimensions'>(...paintEdits, 'background', 'dimensions'),
        target: candidates.length ? fc.constantFrom(...candidates) : fc.constant(undefined),
      }).map((change) => ({ ...scenario, ...change }));
    });
    fc.assert(fc.property(editArb, ({ edit, effectId, snapshot, target }) => {
      let changed: Json | null;
      if (edit === 'background') changed = { ...structuredClone(snapshot), backgroundColor: `${String(snapshot.backgroundColor)}80` };
      else if (edit === 'dimensions') changed = { ...structuredClone(snapshot), dimensions: { ...snapshot.dimensions as Json, width: Number((snapshot.dimensions as Json).width) + 1 } };
      else changed = target === undefined ? null : editPaint(snapshot, target, edit);
      fc.pre(changed !== null);
      expect(key(changed!, effectId)).not.toBe(key(snapshot, effectId));
    }));
  });

  it('throws for a converter that is not in the layer order', () => {
    fc.assert(fc.property(scenarioArb, fc.constantFrom('effect-missing', 'shader-gone', ''), ({ snapshot }, missing) => {
      expect(() => key(snapshot, missing)).toThrow(TypeError);
    }));
  });
});
