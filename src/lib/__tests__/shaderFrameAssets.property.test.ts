import { createHash, webcrypto } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { indexedDB as fakeIndexedDB, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createCanvasDocument,
  createCanvasElement,
  insertCanvasElement,
  type CanvasAsset,
  type CanvasDocument,
} from '../canvasDocument';
import {
  clearShaderFrameAssetCache,
  createShaderFrameAsset,
  importShaderFrameAssets,
  readShaderFrameAsset,
} from '../shaderFrameAssets';
import { fc } from './property';

const DATABASE = 'glyphfield-shader-frames';
const MAX_PIXELS = 16_777_216;

type PngSpec = { colorType: number; height: number; tail: Uint8Array; width: number };

/** IHDR-valid dimensions up to the 16,777,216-pixel limit, including the exact limit. */
const dimensionsArb = fc.oneof(
  fc.integer({ max: 8_192, min: 1 }).chain((width) => fc.record({
    height: fc.integer({ max: Math.min(8_192, Math.floor(MAX_PIXELS / width)), min: 1 }),
    width: fc.constant(width),
  })),
  fc.constant({ height: 4_096, width: 4_096 }),
);

const pngSpecArb: fc.Arbitrary<PngSpec> = fc.record({
  colorType: fc.constantFrom(0, 2, 6),
  dimensions: dimensionsArb,
  tail: fc.uint8Array({ maxLength: 48 }),
}).map(({ colorType, dimensions, tail }) => ({ colorType, tail, ...dimensions }));

/** A PNG signature, a CRC-correct IHDR chunk, then arbitrary chunk bytes (the store never decodes pixels). */
function pngBytes({ colorType, height, tail, width }: PngSpec): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(33 + tail.length);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  bytes.set([8, colorType, 0, 0, 0], 24);
  view.setUint32(29, crc32(bytes.subarray(12, 29)));
  bytes.set(tail, 33);
  return bytes;
}

const assetIdOf = (bytes: Uint8Array) => `shader-frame:${createHash('sha256').update(bytes).digest('hex')}`;
const pngBlob = (bytes: Uint8Array<ArrayBuffer>) => new Blob([bytes], { type: 'image/png' });

function portableAsset(bytes: Uint8Array, id = assetIdOf(bytes)): CanvasAsset {
  return {
    byteLength: bytes.length,
    id,
    kind: 'image',
    mimeType: 'image/png',
    name: 'Captured shader frame',
    source: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`,
  };
}

async function blobBytes(blob: Blob): Promise<number[]> {
  return [...new Uint8Array(await blob.arrayBuffer())];
}

function openTestDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = fakeIndexedDB.open(DATABASE, 1);
    request.addEventListener('upgradeneeded', () => request.result.createObjectStore('frames', { keyPath: 'id' }));
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

async function storedRecord(id: string): Promise<Record<string, unknown> | undefined> {
  const database = await openTestDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction('frames', 'readonly').objectStore('frames').get(id);
      request.addEventListener('success', () => resolve(request.result as Record<string, unknown> | undefined));
      request.addEventListener('error', () => reject(request.error));
    });
  } finally { database.close(); }
}

async function writeRecord(record: Record<string, unknown>, put: IDBObjectStore['put']): Promise<void> {
  const database = await openTestDatabase();
  try {
    const transaction = database.transaction('frames', 'readwrite');
    const completed = new Promise<void>((resolve, reject) => {
      transaction.addEventListener('complete', () => resolve());
      transaction.addEventListener('error', () => reject(transaction.error));
    });
    put.call(transaction.objectStore('frames'), record);
    await completed;
  } finally { database.close(); }
}

async function deleteDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = fakeIndexedDB.deleteDatabase(DATABASE);
    request.addEventListener('success', () => resolve());
    request.addEventListener('error', () => reject(request.error));
  });
}

beforeEach(async () => {
  clearShaderFrameAssetCache();
  await deleteDatabase();
  vi.stubGlobal('indexedDB', fakeIndexedDB);
  vi.stubGlobal('crypto', webcrypto);
});

afterEach(() => {
  clearShaderFrameAssetCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('bug dbc5ed8-d: frames persist as PNG bytes that Safari IndexedDB accepts', () => {
  it('stores pngBytes and no Blob, and reads identical bytes after the memory cache is cleared', async () => {
    const nativePut = IDBObjectStore.prototype.put;
    // Safari's IndexedDB rejects Blob-valued fields: "Error preparing Blob/File data".
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (Object.values(value as object).some((field) => field instanceof Blob)) {
        throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError');
      }
      return nativePut.call(this, value, key);
    });
    await fc.assert(fc.asyncProperty(pngSpecArb, async (spec) => {
      const bytes = pngBytes(spec);
      const snapshot = await createShaderFrameAsset(pngBlob(bytes), { height: spec.height, width: spec.width });
      expect(snapshot).toEqual({ assetId: assetIdOf(bytes), height: spec.height, version: 1, width: spec.width });

      const record = await storedRecord(snapshot.assetId);
      expect(record).toBeDefined();
      expect(record).not.toHaveProperty('blob');
      expect(Object.values(record!).some((field) => field instanceof Blob)).toBe(false);
      expect([...new Uint8Array(record!.pngBytes as ArrayBuffer)]).toEqual([...bytes]);

      clearShaderFrameAssetCache();
      const restored = await readShaderFrameAsset(snapshot.assetId);
      expect(restored.type).toBe('image/png');
      expect(await blobBytes(restored)).toEqual([...bytes]);
    }), { numRuns: 25 });
  });

  it('still reads records saved by older versions as a Blob', async () => {
    const nativePut = IDBObjectStore.prototype.put;
    await fc.assert(fc.asyncProperty(pngSpecArb, fc.uint8Array({ maxLength: 32, minLength: 32 }), async (spec, digest) => {
      const bytes = pngBytes(spec);
      const id = `shader-frame:${Buffer.from(digest).toString('hex')}`;
      await writeRecord({ blob: pngBlob(bytes), height: spec.height, id, width: spec.width }, nativePut);
      clearShaderFrameAssetCache();
      const restored = await readShaderFrameAsset(id);
      expect(restored.type).toBe('image/png');
      expect(await blobBytes(restored)).toEqual([...bytes]);
    }), { numRuns: 25 });
  });
});

type Corruption =
  | 'none' | 'kind' | 'mime' | 'remote-source' | 'jpeg-data-url' | 'signature'
  | 'zero-dimension' | 'too-many-pixels' | 'truncated' | 'hash';

const corruptionArb = fc.constantFrom<Corruption>(
  'none', 'kind', 'mime', 'remote-source', 'jpeg-data-url', 'signature', 'zero-dimension', 'too-many-pixels', 'truncated', 'hash',
);

/** One integrity rule broken at a time; the asset id is re-hashed so only that rule can reject it. */
function corruptedAsset(spec: PngSpec, corruption: Corruption, flip: number): CanvasAsset {
  const bytes = pngBytes(spec);
  const asset = portableAsset(bytes);
  switch (corruption) {
    case 'none': return asset;
    case 'kind': return { ...asset, kind: 'binary' };
    case 'mime': return { ...asset, mimeType: 'image/jpeg' };
    case 'remote-source': return { ...asset, source: `https://example.com/${asset.id.slice(13, 21)}.png` };
    case 'jpeg-data-url': return { ...asset, source: asset.source.replace('data:image/png', 'data:image/jpeg') };
    case 'signature': {
      const broken = bytes.slice();
      broken[flip % 16] ^= 0xff;
      return portableAsset(broken);
    }
    case 'zero-dimension': {
      const broken = bytes.slice();
      new DataView(broken.buffer).setUint32(flip % 2 === 0 ? 16 : 20, 0);
      return portableAsset(broken);
    }
    case 'too-many-pixels': {
      const broken = bytes.slice();
      const view = new DataView(broken.buffer);
      view.setUint32(16, 4_097 + (flip % 1_000));
      view.setUint32(20, 4_096 + (flip % 7));
      return portableAsset(broken);
    }
    case 'truncated': return portableAsset(bytes.slice(0, 16 + (flip % 17)));
    case 'hash': {
      const other = createHash('sha256').update(bytes).update(Uint8Array.of(flip)).digest('hex');
      return { ...asset, id: `shader-frame:${other}` };
    }
  }
}

function frameDocument(snapshot: { assetId: string; height: number; width: number }, asset: CanvasAsset): CanvasDocument {
  let document = createCanvasDocument('frame-document', 'gt', 'Frame', 100, 100, ['assets', 'layers']);
  const layer = createCanvasElement('shader-layer', 'Shader', 'shader', { height: 100, rotation: 0, width: 100, x: 0, y: 0 });
  document = insertCanvasElement(document, document.pageIds[0]!, { ...layer, data: { frameSnapshot: { ...snapshot, version: 1 } } });
  return { ...document, assets: { [asset.id]: asset } };
}

describe('bug eb50fc0-b: imported frame pixels pass every integrity check or are refused', () => {
  it('imports an asset iff it is an embedded PNG with a valid IHDR and a matching sha256 id', async () => {
    // Ten integrity rules; fake-indexeddb is fast enough for the default run count here.
    await fc.assert(fc.asyncProperty(pngSpecArb, corruptionArb, fc.nat(), async (spec, corruption, flip) => {
      const asset = corruptedAsset(spec, corruption, flip);
      const imported = importShaderFrameAssets([asset]);
      if (corruption !== 'none') {
        await expect(imported).rejects.toThrow();
        return;
      }
      await expect(imported).resolves.toBeUndefined();
      clearShaderFrameAssetCache();
      expect(await blobBytes(await readShaderFrameAsset(asset.id))).toEqual([...pngBytes(spec)]);
    }));
  });

  it('imports a document frame only when its IHDR matches the snapshot dimensions', async () => {
    const mismatchArb = fc.oneof(fc.constant([0, 0]), fc.tuple(fc.integer({ max: 3, min: -3 }), fc.integer({ max: 3, min: -3 })));
    await fc.assert(fc.asyncProperty(pngSpecArb, mismatchArb, async (spec, [dx, dy]) => {
      const bytes = pngBytes(spec);
      const asset = portableAsset(bytes);
      const width = Math.max(1, spec.width + dx);
      const height = Math.max(1, spec.height + dy);
      const imported = importShaderFrameAssets(frameDocument({ assetId: asset.id, height, width }, asset));
      if (width !== spec.width || height !== spec.height) {
        await expect(imported).rejects.toThrow(TypeError);
        return;
      }
      await expect(imported).resolves.toBeUndefined();
      clearShaderFrameAssetCache();
      expect(await blobBytes(await readShaderFrameAsset(asset.id))).toEqual([...bytes]);
    }), { numRuns: 25 });
  });
});
