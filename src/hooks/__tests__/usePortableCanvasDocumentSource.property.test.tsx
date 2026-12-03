// @vitest-environment happy-dom

import { act, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';

const download = vi.hoisted(() => ({ imageUrlToDataUrl: vi.fn() }));
const shaderFrames = vi.hoisted(() => ({ resolveShaderFrameAssetSource: vi.fn() }));

vi.mock('@/lib/download', () => download);
vi.mock('@/lib/shaderFrameAssets', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/shaderFrameAssets')>(),
  ...shaderFrames,
}));

import { usePortableCanvasDocumentSource } from '@/hooks/usePortableCanvasDocumentSource';
import { parseCanvasDocument, type CanvasDocument } from '@/lib/canvasDocument';
import { createStudioCanvasDocument } from '@/lib/studioCanvasDocument';

type PortableValue = {
  document: CanvasDocument | null;
  error: Error | null;
  source: string | null;
  status: 'error' | 'preparing' | 'ready';
};

const SHADER_FRAME_PREFIX = 'glyphfield-shader-frame:';

let latest: PortableValue | null = null;

/** Read through a call so control flow does not narrow the module variable. */
function readLatest(): PortableValue | null {
  return latest;
}

function PortableHarness({ document }: { document: CanvasDocument | null }) {
  const value = usePortableCanvasDocumentSource(document);
  useLayoutEffect(() => { latest = value; });
  return null;
}

function documentWithAssets(name: string, sources: readonly string[]): CanvasDocument {
  return createStudioCanvasDocument({
    background: '#111216',
    brandId: 'gt',
    createdAt: '2026-09-01T00:00:00.000Z',
    height: 540,
    id: `gt:${name}`,
    layers: sources.map((source, index) => ({
      asset: { name: `Artwork ${index}`, source },
      bounds: { height: 120, rotation: 0, width: 200, x: 24 * index, y: 32 },
      id: `artwork-${index}`,
      kind: 'image' as const,
      name: `Artwork ${index}`,
    })),
    revision: 3,
    state: {},
    title: name,
    toolId: 'portable-property',
    updatedAt: '2026-09-01T00:00:00.000Z',
    width: 960,
  });
}

function dataUrl(text: string): string {
  return `data:image/png;base64,${btoa(text)}`;
}

function embeddedSources(value: PortableValue): string[] {
  return Object.values(parseCanvasDocument(value.source!).assets).map(({ source }) => source);
}

async function microtasks() {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

async function settle(action: () => void = () => undefined) {
  await act(async () => {
    action();
    await microtasks();
  });
  await act(microtasks);
}

function nullResult(value: PortableValue | null) {
  return value && { document: value.document, error: value.error, source: value.source, status: value.status };
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  latest = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const remoteSourceArb = fc.constantFrom('/uploads/a.png', '/uploads/b.png', 'blob:local-1', 'https://cdn.example/c.webp');

type NullStep =
  | { index: number; type: 'render' }
  | { type: 'null' }
  | { type: 'resolveAll' }
  | { type: 'resolve' | 'reject'; which: number };

const renderStepArb: fc.Arbitrary<NullStep> = fc.integer({ max: 1, min: 0 }).map((index) => ({ index, type: 'render' as const }));
const settleStepArb: fc.Arbitrary<NullStep> = fc.oneof(
  { arbitrary: fc.constant({ type: 'resolveAll' as const }), weight: 2 },
  { arbitrary: fc.record({ type: fc.constantFrom('resolve' as const, 'reject' as const), which: fc.nat({ max: 4 }) }), weight: 3 },
);

/**
 * Cycles of: show a document, settle some of its embedding, switch to null,
 * settle more (late) while disabled. Then show a document again.
 */
const nullStepsArb: fc.Arbitrary<NullStep[]> = fc.tuple(
  fc.array(fc.tuple(
    renderStepArb,
    fc.array(fc.oneof(settleStepArb, renderStepArb), { maxLength: 2 }),
    fc.array(settleStepArb, { maxLength: 2 }),
  ), { maxLength: 3, minLength: 1 }),
  renderStepArb,
  fc.array(settleStepArb, { maxLength: 2 }),
).map(([cycles, last, after]) => [
  ...cycles.flatMap(([show, before, late]) => [show, ...before, { type: 'null' as const }, ...late]),
  last,
  ...after,
]);

type ResolverCall = { madeEpoch: number; reject: (error: Error) => void; resolve: () => void; settledEpoch: number | null };

/**
 * Controllable network embedding. Each switch to null starts a new epoch; a
 * call that settles in a later epoch than the one it started in is late.
 * Every call answers with its own data URL, so a published source names the calls it used.
 */
class EmbeddingCalls {
  readonly calls: ResolverCall[] = [];
  epoch = 0;

  load = (source: string) => new Promise<string>((resolve, reject) => {
    const index = this.calls.length;
    this.calls.push({
      madeEpoch: this.epoch,
      reject: (error) => reject(error),
      resolve: () => resolve(dataUrl(`call-${index}:${source}`)),
      settledEpoch: null,
    });
  });

  async settle(step: Extract<NullStep, { type: 'resolve' | 'reject' | 'resolveAll' }>) {
    const open = this.calls.filter((call) => call.settledEpoch === null);
    const chosen = step.type === 'resolveAll' ? open : [open[step.which % Math.max(1, open.length)]].filter((call) => call !== undefined);
    for (const call of chosen) {
      call.settledEpoch = this.epoch;
      await settle(() => step.type === 'reject' ? call.reject(new Error('asset unavailable')) : call.resolve());
    }
  }

  /** The resolver call that produced an embedded data URL. */
  callFor(source: string): ResolverCall {
    return this.calls[Number(/^call-(\d+):/.exec(atob(source.slice(source.indexOf(',') + 1)))?.[1])]!;
  }
}

function expectNoLateEmbedding(embeddings: EmbeddingCalls) {
  const value = readLatest();
  if (value?.status !== 'ready') return;
  for (const source of embeddedSources(value)) {
    const call = embeddings.callFor(source);
    expect(call.settledEpoch).toBe(call.madeEpoch);
  }
}

describe('bug 3fe722c-c: a null document is ready and empty, and late embeddings are discarded', () => {
  it('returns exactly the empty ready source for null and never publishes an embedding started before the switch', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.array(remoteSourceArb, { maxLength: 2, minLength: 1 }), { maxLength: 2, minLength: 2 }),
      nullStepsArb,
      async (assetLists, steps) => {
        const documents = assetLists.map((sources, index) => documentWithAssets(`doc-${index}`, sources));
        const embeddings = new EmbeddingCalls();
        download.imageUrlToDataUrl.mockReset().mockImplementation(embeddings.load);
        shaderFrames.resolveShaderFrameAssetSource.mockReset();
        const container = document.createElement('div');
        const root = createRoot(container);
        let input: CanvasDocument | null = null;
        latest = null;
        try {
          // A presentation-only editor mounts with no document.
          await settle(() => root.render(<PortableHarness document={null} />));
          for (const step of steps) {
            const callsBefore = embeddings.calls.length;
            if (step.type === 'render' || step.type === 'null') {
              input = step.type === 'null' ? null : documents[step.index]!;
              if (input === null) embeddings.epoch += 1;
              await settle(() => root.render(<PortableHarness document={input} />));
            } else {
              await embeddings.settle(step);
            }
            if (input === null) {
              expect(nullResult(readLatest())).toEqual({ document: null, error: null, source: null, status: 'ready' });
              expect(embeddings.calls.length).toBe(callsBefore);
              expect(shaderFrames.resolveShaderFrameAssetSource).not.toHaveBeenCalled();
            } else {
              expectNoLateEmbedding(embeddings);
            }
          }
        } finally {
          await settle(() => root.unmount());
          for (const call of embeddings.calls) if (call.settledEpoch === null) call.resolve();
        }
      },
    ), { numRuns: 25 });
  });
});

const frameSourceArb = fc.stringMatching(/^[0-9a-f]{64}$/).map((hash) => `${SHADER_FRAME_PREFIX}${hash}`);

describe('bug eb50fc0-v: captured shader frames embed from frame storage, never the network fetcher', () => {
  it('resolves every frame source locally and fails the whole source when any frame is missing', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.record({
        missing: fc.boolean(),
        source: fc.oneof({ arbitrary: frameSourceArb, weight: 2 }, { arbitrary: remoteSourceArb, weight: 1 }),
      }), { maxLength: 4, minLength: 1 }).filter((assets) => assets.some(({ source }) => source.startsWith(SHADER_FRAME_PREFIX))),
      async (assets) => {
        const missing = new Set(assets.filter(({ missing, source }) => missing && source.startsWith(SHADER_FRAME_PREFIX)).map(({ source }) => source));
        download.imageUrlToDataUrl.mockReset().mockImplementation(async (source: string) => dataUrl(`network:${source}`));
        shaderFrames.resolveShaderFrameAssetSource.mockReset().mockImplementation(async (source: string) => {
          if (missing.has(source)) throw new Error('Captured shader frame missing');
          return dataUrl(`frame:${source}`);
        });
        const container = document.createElement('div');
        const root = createRoot(container);
        latest = null;
        try {
          await settle(() => root.render(<PortableHarness document={documentWithAssets('frames', assets.map(({ source }) => source))} />));
          await settle();
          const frameSources = new Set(assets.map(({ source }) => source).filter((source) => source.startsWith(SHADER_FRAME_PREFIX)));
          for (const [source] of download.imageUrlToDataUrl.mock.calls as Array<[string]>) {
            expect(source.startsWith(SHADER_FRAME_PREFIX)).toBe(false);
          }
          const resolvedFrames = new Set((shaderFrames.resolveShaderFrameAssetSource.mock.calls as Array<[string]>).map(([source]) => source));
          if (missing.size) {
            expect(readLatest()?.status).toBe('error');
            expect(readLatest()?.source).toBeNull();
            expect([...resolvedFrames].some((source) => missing.has(source))).toBe(true);
          } else {
            expect(resolvedFrames).toEqual(frameSources);
            expect(readLatest()?.status).toBe('ready');
            const embedded = embeddedSources(readLatest()!);
            for (const source of frameSources) expect(embedded).toContain(dataUrl(`frame:${source}`));
          }
        } finally {
          await settle(() => root.unmount());
        }
      },
    ), { numRuns: 25 });
  });
});
