import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseCanvasDocument, type CanvasAsset, type CanvasDocument } from '../canvasDocument';
import { createDesignLabCanvasDocument } from '../designLabDocument';
import { shaderFrameCanvasAsset } from '../shaderFrameAssets';
import { applyShaderFrameCaptures, prepareShaderFrameDocumentSource, type ShaderFrameCapture } from '../shaderFrameDocument';
import { fc } from './property';

type Json = Record<string, unknown>;
type PoolFrame = { embedded: CanvasAsset; height: number; id: string; width: number };
type CaptureOptions = { activeArtboardId: string; timeline: { frame: number; paused: boolean; timeMs?: number } };
type Fixture = { captures: Map<string, ShaderFrameCapture>; document: CanvasDocument; options: CaptureOptions };

const MATERIALS = ['paper-gem-smoke', 'paper-warp', 'paper-dithering'] as const;
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const hex64Arb = fc.string({ maxLength: 64, minLength: 64, unit: fc.constantFrom(...'0123456789abcdef') });

const poolArb = fc.uniqueArray(hex64Arb, { maxLength: 6, minLength: 2 }).chain((hexes) => fc.tuple(...hexes.map((hex) => fc.record({
  height: fc.integer({ max: 2_048, min: 1 }),
  width: fc.integer({ max: 2_048, min: 1 }),
}).map(({ height, width }): PoolFrame => {
  const id = `shader-frame:${hex}`;
  return {
    embedded: { byteLength: 68, id, kind: 'image', mimeType: 'image/png', name: 'Captured shader frame', source: `data:image/png;base64,${PNG_BASE64}` },
    height,
    id,
    width,
  };
}))));

function frameSnapshot(frame: PoolFrame) {
  return { assetId: frame.id, height: frame.height, recipeKey: 'recipe', timeMs: 400, version: 1 as const, width: frame.width };
}

/** A pool index, or none. */
const pickArb = (pool: readonly PoolFrame[]) => fc.option(fc.nat({ max: pool.length - 1 }), { nil: undefined });

/**
 * A Design Lab document whose frame PNGs are referenced from active shaders,
 * applied content shaders, inactive artboards, unknown metadata (by id or by
 * `glyphfield-<id>`), an ordinary asset, and other frame assets; some are not
 * referenced at all. Plus captures for the active artboard.
 */
const fixtureArb = poolArb.chain((pool) => fc.record({
  abandonedLocators: fc.uniqueArray(hex64Arb, { maxLength: 2 }),
  applicationFrames: fc.array(pickArb(pool), { maxLength: 2 }),
  assetDependencies: fc.array(pickArb(pool), { maxLength: pool.length, minLength: pool.length }),
  captureFresh: fc.array(fc.oneof(hex64Arb.map((hex) => ({ hex })), fc.nat({ max: pool.length - 1 }).map((index) => ({ index }))), { maxLength: 5, minLength: 5 }),
  capturedApplications: fc.array(fc.boolean(), { maxLength: 2, minLength: 2 }),
  capturedShaders: fc.array(fc.boolean(), { maxLength: 3, minLength: 3 }),
  inactiveFrames: fc.array(fc.array(pickArb(pool), { maxLength: 2 }), { maxLength: 2 }),
  materials: fc.array(fc.constantFrom(...MATERIALS), { maxLength: 5, minLength: 5 }),
  metadataById: fc.subarray(pool.map(({ id }) => id)),
  metadataBySource: fc.subarray(pool.map(({ id }) => id)),
  ordinaryDependency: pickArb(pool),
  shaderFrames: fc.array(pickArb(pool), { maxLength: 3, minLength: 1 }),
  timeline: fc.record({ frame: fc.nat({ max: 10_000 }), paused: fc.boolean(), timeMs: fc.option(fc.double({ max: 1e6, min: 0, noNaN: true }).map((value) => value + 0), { nil: undefined }) }),
  unreferencedLocator: fc.boolean(),
}).map((choice): Fixture & { pool: PoolFrame[] } => {
  const withFrame = (layer: Json, pick: number | undefined) => pick === undefined ? layer : { ...layer, frameSnapshot: frameSnapshot(pool[pick]!) };
  const shaderLayers = choice.shaderFrames.map((pick, index) => withFrame({
    id: `shader-${index}`, materialId: choice.materials[index]!, name: `Shader ${index}`, opacity: 1,
    settings: { speed: index }, shaderSize: 1, transform: { scale: 1, x: index * 10, y: 0 }, visible: true,
  }, pick));
  const textLayers = choice.applicationFrames.map((_, index) => ({
    id: `text-${index}`, name: `Text ${index}`, transform: { scale: 0.5, x: 20, y: 30 * index }, value: `Line ${index}`, visible: true,
  }));
  const layerShaders = Object.fromEntries(choice.applicationFrames.map((pick, index) => [`text-${index}`,
    withFrame({ futureApplicationField: 'retain', materialId: choice.materials[3 + index]!, settings: { colorA: '#FFFFFF' } }, pick)]));
  const activeSnapshot = { futureSnapshotField: 'retain', layerShaders: structuredClone(layerShaders), shaderLayers: structuredClone(shaderLayers), timeline: { frame: 0, futureTimeline: true, paused: false } };
  const inactive = choice.inactiveFrames.map((picks, board) => ({
    id: `inactive-${board}`,
    snapshot: { shaderLayers: picks.map((pick, index) => withFrame({ id: `shader-${index}`, materialId: 'paper-warp', settings: {} }, pick)) },
    x: 900 * (board + 1),
    y: 30,
  }));
  let document = createDesignLabCanvasDocument({
    assets: [], backgroundColor: '#111111', brandId: 'gt', createdAt: '2026-09-07T00:00:00.000Z',
    effectLayers: [], exportSettings: { durationMs: 1600, fps: 30 }, frameAssets: pool.map(({ embedded }) => embedded),
    groups: [], height: 540, id: 'capture-property', layerOrder: [...shaderLayers.map(({ id }) => id as string), ...textLayers.map(({ id }) => id)],
    layerShaders, logos: [], ratio: 'wide', revision: 3, shaderLayers, shaderSequence: {}, textLayers,
    timeline: { frame: 0, futureTimeline: true, paused: false }, title: 'Capture property', updatedAt: '2026-09-07T00:00:00.000Z', width: 960,
    workspace: { activeArtboardId: 'active', artboards: [{ futureArtboardField: 'retain', id: 'active', snapshot: activeSnapshot, x: 20, y: 30 }, ...inactive] },
  });
  const assets: Record<string, CanvasAsset> = { ...document.assets };
  pool.forEach((frame, index) => {
    const dependency = choice.assetDependencies[index];
    const base = assets[frame.id] ?? frame.embedded;
    // An unknown future field of one frame asset can depend on another frame PNG.
    assets[frame.id] = dependency === undefined ? base : { ...base, futureDependency: { source: `glyphfield-${pool[dependency]!.id}` } } as CanvasAsset;
  });
  const ordinary = { byteLength: 68, id: 'ordinary-image', kind: 'image', mimeType: 'image/png', name: 'Unrelated image', source: `data:image/png;base64,${PNG_BASE64}` } as CanvasAsset;
  assets[ordinary.id] = choice.ordinaryDependency === undefined ? ordinary : { ...ordinary, futureDependency: pool[choice.ordinaryDependency]!.id } as CanvasAsset;
  for (const hex of choice.abandonedLocators) {
    // Runtime IndexedDB locators that nothing references any more.
    const locator = shaderFrameCanvasAsset({ assetId: `shader-frame:${hex}`, height: 1, version: 1, width: 1 });
    if (!pool.some(({ id }) => id === locator.id)) assets[locator.id] = locator;
  }
  document = {
    ...document,
    assets,
    metadata: {
      ...document.metadata,
      futureAssetMap: Object.fromEntries(choice.metadataById.map((id) => [id, { enabled: true }])),
      futureSources: choice.metadataBySource.map((id) => `glyphfield-${id}`),
    },
  };

  const captures = new Map<string, ShaderFrameCapture>();
  const captureFor = (slot: number, materialId: string): ShaderFrameCapture => {
    const fresh = choice.captureFresh[slot]!;
    const snapshot = 'hex' in fresh
      ? { assetId: `shader-frame:${fresh.hex}`, height: 64, version: 1 as const, width: 64 }
      : { assetId: pool[fresh.index]!.id, height: pool[fresh.index]!.height, version: 1 as const, width: pool[fresh.index]!.width };
    return { frameSnapshot: snapshot, frameState: { engine: 'paper', frame: 100 + slot, materialId, timelineTimeMs: 400, version: 2 } };
  };
  shaderLayers.forEach((layer, index) => {
    if (choice.capturedShaders[index]) captures.set(`canvas-${layer.id as string}`, captureFor(index, layer.materialId as string));
  });
  Object.entries(layerShaders).forEach(([id, application], index) => {
    if (choice.capturedApplications[index]) captures.set(`content-${id}`, captureFor(3 + index, application.materialId as string));
  });
  return { captures, document, options: { activeArtboardId: 'active', timeline: choice.timeline }, pool };
}));

function isFrameCandidate(id: string, asset: CanvasAsset): boolean {
  return asset.id === id && /^shader-frame:[a-f0-9]{64}$/.test(id) && asset.kind === 'image' && asset.mimeType === 'image/png'
    && (asset.source === `glyphfield-${id}` || asset.source.startsWith('data:image/png;base64,'));
}

/** Frame PNGs a document still needs: named outside `assets`, by a non-frame asset, or by a needed frame. */
function neededFrameIds(document: CanvasDocument, assets: Record<string, CanvasAsset>): Set<string> {
  const candidates = new Set(Object.keys(assets).filter((id) => isFrameCandidate(id, assets[id]!)));
  const needed = new Set<string>();
  const seen = new Set<object>();
  const scan = (value: unknown): void => {
    if (typeof value === 'string') {
      const id = value.startsWith('glyphfield-') ? value.slice('glyphfield-'.length) : value;
      if (candidates.has(id)) needed.add(id);
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) { scan(key); scan(child); }
  };
  scan({ ...document, assets: undefined });
  for (const [id, asset] of Object.entries(assets)) if (!candidates.has(id)) scan(asset);
  // Iterating a Set also visits ids added during the loop, so this reaches every transitive dependency.
  for (const id of needed) scan(assets[id]);
  return needed;
}

function keptAssetIds(document: CanvasDocument, assets: Record<string, CanvasAsset>): string[] {
  const needed = neededFrameIds(document, assets);
  return Object.keys(assets).filter((id) => !isFrameCandidate(id, assets[id]!) || needed.has(id)).sort();
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('bug dbc5ed8-e: re-capturing frames drops superseded frame PNGs and nothing else', () => {
  it('applyShaderFrameCaptures keeps exactly the frame assets still referenced', () => {
    fc.assert(fc.property(fixtureArb, ({ captures, document, options }) => {
      const result = applyShaderFrameCaptures(document, captures, options);
      const before: Record<string, CanvasAsset> = { ...document.assets };
      for (const { frameSnapshot } of captures.values()) before[frameSnapshot.assetId] ??= shaderFrameCanvasAsset(frameSnapshot);
      expect(Object.keys(result.assets).sort()).toEqual(keptAssetIds(result, before));
      for (const [id, asset] of Object.entries(result.assets)) expect(asset).toEqual(before[id]);
    }), { numRuns: 60 });
  });

  it('prepareShaderFrameDocumentSource writes exactly the frame assets still referenced', async () => {
    // Abandoned runtime locators can only be embedded from IndexedDB; none is available.
    vi.stubGlobal('indexedDB', undefined);
    await fc.assert(fc.asyncProperty(fixtureArb, async ({ document }) => {
      const restored = parseCanvasDocument(await prepareShaderFrameDocumentSource(document));
      expect(Object.keys(restored.assets).sort()).toEqual(keptAssetIds(document, document.assets));
      for (const [id, asset] of Object.entries(restored.assets)) expect(asset.source).toBe(document.assets[id]!.source);
    }), { numRuns: 60 });
  });
});

function designLab(document: CanvasDocument): Json {
  return document.metadata.designLab as Json;
}

function artboards(document: CanvasDocument): Json[] {
  return (designLab(document).workspace as Json).artboards as Json[];
}

function captured(source: Json, capture: ShaderFrameCapture | undefined): Json {
  return capture ? { ...source, frameSnapshot: capture.frameSnapshot, frameState: capture.frameState } : source;
}

describe('bug eb50fc0-r: a capture lands on the artboard it was taken from, and only there', () => {
  it('patches each captured element, its application and the active artboard alike, leaving the rest', () => {
    fc.assert(fc.property(fixtureArb, ({ captures, document, options }) => {
      const before = structuredClone(document);
      const result = applyShaderFrameCaptures(document, captures, options);
      expect(document).toEqual(before);
      expect(result.revision).toBe(before.revision + 1);

      for (const [id, element] of Object.entries(before.elements)) {
        const capture = captures.get(`canvas-${id}`);
        const { data, ...rest } = result.elements[id]!;
        const { data: beforeData, ...beforeRest } = element;
        expect(rest).toEqual(beforeRest);
        expect(data).toEqual(captured(beforeData as Json, capture));
      }
      const layerShaders = designLab(result).layerShaders as Json;
      for (const [id, application] of Object.entries(designLab(before).layerShaders as Json)) {
        expect(layerShaders[id]).toEqual(captured(application as Json, captures.get(`content-${id}`)));
      }
      expect(designLab(result).timeline).toEqual({ ...designLab(before).timeline as Json, ...options.timeline });

      const [active, ...inactive] = artboards(result);
      const [activeBefore, ...inactiveBefore] = artboards(before);
      const snapshot = active!.snapshot as Json;
      const snapshotBefore = activeBefore!.snapshot as Json;
      expect((snapshot.shaderLayers as Json[])).toEqual((snapshotBefore.shaderLayers as Json[])
        .map((layer) => captured(layer, captures.get(`canvas-${layer.id as string}`))));
      expect(snapshot.layerShaders).toEqual(Object.fromEntries(Object.entries(snapshotBefore.layerShaders as Json)
        .map(([id, application]) => [id, captured(application as Json, captures.get(`content-${id}`))])));
      expect(snapshot.timeline).toEqual({ ...snapshotBefore.timeline as Json, ...options.timeline });
      expect(snapshot.futureSnapshotField).toBe('retain');
      expect(active!.futureArtboardField).toBe('retain');
      expect(inactive).toEqual(inactiveBefore);

      expect(result.assets['ordinary-image']).toEqual(before.assets['ordinary-image']);
      for (const { frameSnapshot } of captures.values()) expect(result.assets[frameSnapshot.assetId]).toBeDefined();
    }), { numRuns: 60 });
  });

  it('refuses a capture for another artboard, a changed recipe, a non-Design-Lab document or an invalid timeline', () => {
    const failureArb = fixtureArb.chain((fixture) => fc.record({
      badTimeline: fc.constantFrom<CaptureOptions['timeline']>(
        { frame: -1, paused: true }, { frame: 1.5, paused: true }, { frame: 1, paused: true, timeMs: -1 },
        { frame: 1, paused: true, timeMs: Number.NaN }, { frame: 1, paused: true, timeMs: Infinity },
        { frame: 1, paused: 'yes' as unknown as boolean },
      ),
      failure: fc.constantFrom('artboard', 'recipe', 'tool', 'timeline', 'foreign'),
      foreignKey: fc.constantFrom('canvas-removed-shader', 'content-removed-text', 'canvas-text-0'),
      pick: fc.nat(),
    }).map((change) => ({ ...fixture, ...change })));
    fc.assert(fc.property(failureArb, ({ badTimeline, captures, document, failure, foreignKey, options, pick }) => {
      const before = structuredClone(document);
      let run = () => applyShaderFrameCaptures(document, captures, options);
      if (failure === 'artboard') {
        // Encoding finished after the user switched artboards: the capture belongs to the old one.
        run = () => applyShaderFrameCaptures(document, captures, { ...options, activeArtboardId: 'inactive-elsewhere' });
      } else if (failure === 'recipe' && captures.size > 0) {
        const keys = [...captures.keys()];
        const key = keys[pick % keys.length]!;
        const capture = captures.get(key)!;
        const changed = new Map(captures);
        const materialId = MATERIALS.find((id) => id !== capture.frameState.materialId)!;
        changed.set(key, { ...capture, frameState: { ...capture.frameState, materialId } });
        run = () => applyShaderFrameCaptures(document, changed, options);
      } else if (failure === 'tool' || (failure === 'recipe' && captures.size === 0)) {
        run = () => applyShaderFrameCaptures({ ...document, metadata: { ...document.metadata, tool: 'animation-studio' } }, captures, options);
      } else if (failure === 'timeline') {
        run = () => applyShaderFrameCaptures(document, captures, { ...options, timeline: badTimeline });
      } else {
        const capture: ShaderFrameCapture = { frameSnapshot: { assetId: `shader-frame:${'e'.repeat(64)}`, height: 1, version: 1, width: 1 },
          frameState: { engine: 'paper', frame: 1, timelineTimeMs: 1, version: 2 } };
        run = () => applyShaderFrameCaptures(document, new Map([...captures, [foreignKey, capture]]), options);
      }
      expect(run).toThrow(TypeError);
      expect(document).toEqual(before);
    }), { numRuns: 60 });
  });
});
