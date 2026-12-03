import { describe, expect, it, vi } from 'vitest';

import type { CanvasAsset } from '../canvasDocument';
import {
  designLabCutTarget,
  parseDesignLabClipboard,
  reanchorDesignLabClipboardSnapshot,
  serializeDesignLabClipboard,
  writePreparedDesignLabClipboard,
  type DesignLabClipboardSnapshot,
} from '../designLabClipboard';
import { fc } from './property';

type Json = Record<string, unknown>;

const COLLECTIONS = [
  ['shaderLayers', 'shader'],
  ['effectLayers', 'effect'],
  ['textLayers', 'text'],
  ['logos', 'logo'],
  ['assets', 'asset'],
] as const;
type CollectionKey = (typeof COLLECTIONS)[number][0];

const hex64Arb = fc.string({ maxLength: 64, minLength: 64, unit: fc.constantFrom(...'0123456789abcdef') });

/** Embedded PNG frame assets with the dimensions every snapshot that names them must repeat. */
const framePoolArb = fc.uniqueArray(hex64Arb, { maxLength: 4, minLength: 1 }).chain((hexes) => fc.tuple(...hexes.map((hex) => fc.record({
  base64: fc.base64String({ maxLength: 24, minLength: 4 }),
  height: fc.integer({ max: 64, min: 1 }),
  width: fc.integer({ max: 64, min: 1 }),
}).map(({ base64, height, width }) => ({
  asset: {
    byteLength: Math.max(1, Math.floor(base64.length * 3 / 4)),
    id: `shader-frame:${hex}`,
    kind: 'image',
    mimeType: 'image/png',
    name: 'Shader frame',
    source: `data:image/png;base64,${base64}`,
  } satisfies CanvasAsset,
  height,
  width,
})))));
type FramePool = Array<{ asset: CanvasAsset; height: number; width: number }>;

const ENGINES = ['paper', 'webgl', 'canvas2d', 'shadergradient', 'fluid', 'webgpu'] as const;

/** Normalizable native clocks keep unknown fields; a few use an unknown engine and must stay untouched. */
const frameStateArb = fc.oneof(
  { arbitrary: fc.record({
    engine: fc.constantFrom(...ENGINES),
    frame: fc.double({ max: 1e6, min: -1e6, noNaN: true }).map((value) => value + 0),
    futureClockField: fc.string({ maxLength: 4 }),
    timelineTimeMs: fc.double({ max: 1e6, min: 0, noNaN: true }).map((value) => value + 0),
    version: fc.constant(2),
  }), weight: 4 },
  { arbitrary: fc.record({ engine: fc.constant('retired-engine'), frame: fc.integer(), timelineTimeMs: fc.nat(), version: fc.constant(2) }), weight: 1 },
);

function frameSnapshotArb(pool: FramePool) {
  return fc.record({
    futureSnapshotField: fc.string({ maxLength: 4 }),
    index: fc.nat({ max: pool.length - 1 }),
    recipeKey: fc.string({ maxLength: 6 }),
    timeMs: fc.double({ max: 1e6, min: 0, noNaN: true }).map((value) => value + 0),
  }).map(({ index, ...rest }) => ({
    ...rest,
    assetId: pool[index]!.asset.id,
    height: pool[index]!.height,
    version: 1 as const,
    width: pool[index]!.width,
  }));
}

function layerArb(id: string, pool: FramePool, withFrame: boolean) {
  return fc.record({
    frameSnapshot: withFrame ? frameSnapshotArb(pool) : fc.constant(undefined),
    frameState: withFrame ? frameStateArb : fc.constant(undefined),
    name: fc.string({ maxLength: 6 }),
    settings: fc.dictionary(fc.constantFrom('speed', 'scale', 'colorA'), fc.oneof(fc.integer(), fc.string({ maxLength: 4 })), { maxKeys: 2 }),
    transform: fc.record({ scale: fc.integer({ max: 4, min: 1 }), x: fc.integer({ max: 500, min: -500 }), y: fc.integer({ max: 500, min: -500 }) }),
  }, { requiredKeys: ['name', 'settings', 'transform'] }).map((layer) => {
    const clean: Json = { id, ...layer };
    if (clean.frameSnapshot === undefined) delete clean.frameSnapshot;
    if (clean.frameState === undefined) delete clean.frameState;
    return clean;
  });
}

type Scenario = { assets: CanvasAsset[]; pool: FramePool; selection: string[]; snapshot: DesignLabClipboardSnapshot };

/** A Design Lab artboard snapshot: kind-prefixed ids, frames on shaders, effects and applied shaders. */
const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  counts: fc.tuple(...COLLECTIONS.map(() => fc.integer({ max: 3, min: 0 }))),
  pool: framePoolArb,
}).filter(({ counts }) => counts.some((count) => count > 0)).chain(({ counts, pool }) => {
  const ids = COLLECTIONS.flatMap(([, kind], index) => Array.from({ length: counts[index]! }, (_, n) => `${kind}-${n}`));
  const contentIds = ids.filter((id) => !id.startsWith('shader-') && !id.startsWith('effect-'));
  const collectionArbs = COLLECTIONS.map(([, kind], index) => fc.tuple(...Array.from({ length: counts[index]! }, (_, n) =>
    fc.boolean().chain((withFrame) => layerArb(`${kind}-${n}`, pool, withFrame && (kind === 'shader' || kind === 'effect'))))));
  const applicationArb = fc.record({
    frameSnapshot: fc.option(frameSnapshotArb(pool), { nil: undefined }),
    frameState: fc.option(frameStateArb, { nil: undefined }),
    materialId: fc.constantFrom('paper-gem-smoke', 'paper-warp'),
    settings: fc.dictionary(fc.constantFrom('speed', 'colorB'), fc.integer(), { maxKeys: 2 }),
  }).map((application) => JSON.parse(JSON.stringify(application)) as Json);
  return fc.record({
    collections: fc.tuple(...collectionArbs),
    extraAssets: fc.boolean(),
    groups: ids.length >= 2 ? fc.array(fc.subarray(ids, { minLength: 2 }), { maxLength: 2 }) : fc.constant<string[][]>([]),
    layerOrder: fc.shuffledSubarray(ids, { maxLength: ids.length, minLength: ids.length }),
    layerShaders: fc.subarray(contentIds).chain((keys) => fc.tuple(...keys.map(() => applicationArb))
      .map((applications) => Object.fromEntries(keys.map((key, index) => [key, applications[index]!])))),
    selection: fc.subarray(ids),
    target: fc.option(fc.constantFrom(...ids), { nil: undefined }),
  }).map(({ collections, extraAssets, groups, layerOrder, layerShaders, selection, target }) => {
    const snapshot = {
      backgroundColor: '#111216',
      groups: groups.map((layerIds, index) => ({ id: `group-${index}`, layerIds, name: `Group ${index}` })),
      layerOrder,
      layerShaders,
      ratio: 'wide',
      shaderSequence: target === undefined ? { cutCount: 3 } : { cutCount: 3, targetLayerId: target },
      ...Object.fromEntries(COLLECTIONS.map(([key], index) => [key, collections[index]!])),
    } as unknown as DesignLabClipboardSnapshot;
    // The copy flow hands every frame of the document to serialize; only the selection's travel.
    const referenced = new Set(referencedFrameIds(snapshot, new Set(ids)));
    const assets = pool.map(({ asset }) => asset).filter(({ id }) => extraAssets || referenced.has(id));
    return { assets, pool, selection, snapshot };
  });
});

function referencedFrameIds(snapshot: DesignLabClipboardSnapshot, selected: ReadonlySet<string>): string[] {
  const layers = COLLECTIONS.flatMap(([key]) => snapshot[key as CollectionKey]).filter(({ id }) => selected.has(id));
  const applications = Object.entries(snapshot.layerShaders).filter(([id]) => selected.has(id)).map(([, value]) => value as Json);
  return [...new Set([...layers, ...applications].flatMap((value) => {
    const frame = value.frameSnapshot as Json | undefined;
    return typeof frame?.assetId === 'string' ? [frame.assetId] : [];
  }))];
}

function byId(assets: readonly CanvasAsset[]): CanvasAsset[] {
  return [...assets].sort((left, right) => left.id.localeCompare(right.id));
}

describe('bug 110be86-b: Cut never removes a locked layer chosen in the layer list', () => {
  it('cuts the canvas selection iff there is one, and only copies a locked chosen layer', () => {
    fc.assert(fc.property(fc.nat({ max: 1_000 }), fc.boolean(), (canvasSelectionCount, chosenLayerLocked) => {
      const target = designLabCutTarget({ canvasSelectionCount, chosenLayerLocked });
      expect(target === 'canvas-selection').toBe(canvasSelectionCount > 0);
      if (canvasSelectionCount === 0) expect(target).toBe(chosenLayerLocked ? 'copy-only' : 'chosen-layer');
    }));
  });
});

describe('bug eb50fc0-s: copied layers carry only the selection and its frame PNGs', () => {
  it('restricts every collection, order, application, group and target to the selection', () => {
    fc.assert(fc.property(scenarioArb, ({ assets, selection, snapshot }) => {
      const before = structuredClone(snapshot);
      const selected = new Set(selection);
      const parsed = parseDesignLabClipboard(serializeDesignLabClipboard({ frameAssets: assets, kind: 'layers', layerIds: selection, snapshot }));
      expect(parsed?.kind).toBe('layers');
      if (parsed?.kind !== 'layers') return;
      const copy = parsed.snapshot;
      for (const [key] of COLLECTIONS) expect(copy[key]).toEqual(before[key].filter(({ id }) => selected.has(id)));
      expect(copy.layerOrder).toEqual(before.layerOrder.filter((id) => selected.has(id)));
      expect(copy.layerShaders).toEqual(Object.fromEntries(Object.entries(before.layerShaders).filter(([id]) => selected.has(id))));
      expect(copy.groups).toEqual(before.groups.filter(({ layerIds }) => layerIds.every((id) => selected.has(id))));
      const target = before.shaderSequence.targetLayerId;
      expect(copy.shaderSequence.targetLayerId).toEqual(typeof target === 'string' && !selected.has(target) ? null : target);
      expect(copy.backgroundColor).toBe(before.backgroundColor);
      expect(parsed.layerIds).toEqual(selection);
      expect(snapshot).toEqual(before);
    }));
  });

  it('embeds exactly the PNG assets the selected layers reference, and none when they reference none', () => {
    fc.assert(fc.property(scenarioArb, ({ assets, selection, snapshot }) => {
      const parsed = parseDesignLabClipboard(serializeDesignLabClipboard({ frameAssets: assets, kind: 'layers', layerIds: selection, snapshot }));
      const referenced = new Set(referencedFrameIds(snapshot, new Set(selection)));
      if (referenced.size === 0) {
        expect(parsed?.frameAssets).toBeUndefined();
      } else {
        expect(byId(parsed?.frameAssets ?? [])).toEqual(byId(assets.filter(({ id }) => referenced.has(id))));
      }
    }));
  });

  it('refuses to copy when a referenced frame is missing, duplicated or not an embedded PNG', () => {
    const withReferenceArb = scenarioArb
      .filter(({ selection, snapshot }) => referencedFrameIds(snapshot, new Set(selection)).length > 0)
      .chain((scenario) => fc.record({
        badSource: fc.constantFrom('blob:frame', 'https://example.com/frame.png', 'data:image/jpeg;base64,AAAA', 'glyphfield-shader-frame:remote'),
        corruption: fc.constantFrom('missing', 'duplicate', 'remote'),
        pick: fc.nat({ max: referencedFrameIds(scenario.snapshot, new Set(scenario.selection)).length - 1 }),
      }).map((change) => ({ ...scenario, ...change })));
    fc.assert(fc.property(withReferenceArb, ({ assets, badSource, corruption, pick, selection, snapshot }) => {
      const victim = referencedFrameIds(snapshot, new Set(selection))[pick]!;
      const frameAssets = corruption === 'missing'
        ? assets.filter(({ id }) => id !== victim)
        : corruption === 'duplicate'
          ? [...assets, assets.find(({ id }) => id === victim)!]
          : assets.map((asset) => asset.id === victim ? { ...asset, source: badSource } : asset);
      expect(() => serializeDesignLabClipboard({ frameAssets, kind: 'layers', layerIds: selection, snapshot }))
        .toThrow(TypeError);
    }));
  });
});

function normalizable(state: unknown): state is Json {
  const value = state as Json | undefined;
  return Boolean(value) && ENGINES.includes(value!.engine as (typeof ENGINES)[number]);
}

describe('bug eb50fc0-t: pasted shaders adopt the destination clock', () => {
  const timeArb = fc.double({ max: 1e7, min: 0, noNaN: true });

  it('anchors every native clock and frame snapshot at t and keeps pixels, recipes and unknown fields', () => {
    fc.assert(fc.property(scenarioArb, timeArb, ({ snapshot }, timeMs) => {
      const before = structuredClone(snapshot);
      const anchored = reanchorDesignLabClipboardSnapshot(snapshot, timeMs);
      const pairs: Array<[Json, Json]> = [
        ...before.shaderLayers.map((layer, index): [Json, Json] => [layer, anchored.shaderLayers[index]!]),
        ...Object.entries(before.layerShaders).map(([id, application]): [Json, Json] => [application as Json, anchored.layerShaders[id] as Json]),
      ];
      for (const [source, result] of pairs) {
        if (normalizable(source.frameState)) {
          const { timelineTimeMs: _anchor, ...rest } = source.frameState;
          expect(result.frameState).toMatchObject({ ...rest, timelineTimeMs: timeMs });
        } else {
          expect(result.frameState).toEqual(source.frameState);
        }
        if (source.frameSnapshot) expect(result.frameSnapshot).toEqual({ ...source.frameSnapshot as Json, timeMs });
        else expect(result).not.toHaveProperty('frameSnapshot');
      }
      expect(anchored.timeline).toEqual({ paused: true, timeMs });
      expect(snapshot).toEqual(before);
    }));
  });

  it('rejects a negative or non-finite destination time', () => {
    const badTimeArb = fc.oneof(fc.double({ max: -Number.MIN_VALUE, noNaN: true }), fc.constantFrom(Number.NaN, Infinity, -Infinity));
    fc.assert(fc.property(scenarioArb, badTimeArb, ({ snapshot }, timeMs) => {
      expect(() => reanchorDesignLabClipboardSnapshot(snapshot, timeMs)).toThrow(TypeError);
    }));
  });
});

type Api = 'absent' | 'ok' | 'rejects';

class FakeClipboardItem {
  constructor(readonly data: Record<string, Promise<Blob>>) {}
}

describe('bug eb50fc0-u: copy writes during the user gesture and falls back to text', () => {
  const environmentArb = fc.record({
    item: fc.boolean(),
    source: fc.oneof(fc.string({ maxLength: 12 }).map((value) => ({ ok: true as const, value })), fc.constant({ ok: false as const })),
    write: fc.constantFrom<Api>('absent', 'ok', 'rejects'),
    writeText: fc.constantFrom<Api>('absent', 'ok', 'rejects'),
  });

  it('starts write before the source settles, retries as text once, and reports true only when s was accepted', async () => {
    await fc.assert(fc.asyncProperty(environmentArb, async ({ item, source, write, writeText }) => {
      let settle!: () => void;
      const prepared = new Promise<string>((resolve, reject) => {
        settle = () => source.ok ? resolve(source.value) : reject(new Error('Capture failed'));
      });
      const written: string[] = [];
      const writeFn = vi.fn(async ([clipboardItem]: FakeClipboardItem[]) => {
        if (write === 'rejects') throw new DOMException('Write permission denied', 'NotAllowedError');
        // A real clipboard consumes the promised data and fails if it rejects.
        written.push(await (await clipboardItem!.data['text/plain']!).text());
      });
      const writeTextFn = vi.fn(async (value: string) => {
        if (writeText === 'rejects') throw new DOMException('Text permission denied', 'NotAllowedError');
        written.push(value);
      });
      const clipboard = {
        ...(write === 'absent' ? {} : { write: writeFn }),
        ...(writeText === 'absent' ? {} : { writeText: writeTextFn }),
      } as unknown as Partial<Pick<Clipboard, 'write' | 'writeText'>>;
      const structured = write !== 'absent' && item;

      const result = writePreparedDesignLabClipboard(prepared, {
        clipboard,
        clipboardItem: item ? FakeClipboardItem as unknown as typeof ClipboardItem : null,
      });
      const outcome = result.then((value) => ({ value }), (error: unknown) => ({ error }));
      // Inside the copy gesture: the structured write has begun before capture finished.
      expect(writeFn).toHaveBeenCalledTimes(structured ? 1 : 0);
      settle();
      const settled = await outcome;

      if (!source.ok) {
        expect(settled).toHaveProperty('error');
        expect(writeTextFn).not.toHaveBeenCalled();
        expect(written).toEqual([]);
        return;
      }
      const structuredAccepted = structured && write === 'ok';
      const textTried = !structuredAccepted && writeText !== 'absent';
      expect(writeTextFn).toHaveBeenCalledTimes(textTried ? 1 : 0);
      if (textTried) expect(writeTextFn).toHaveBeenCalledWith(source.value);
      const accepted = structuredAccepted || (textTried && writeText === 'ok');
      expect(settled).toEqual({ value: accepted });
      expect(written).toEqual(accepted ? [source.value] : []);
    }));
  });
});
