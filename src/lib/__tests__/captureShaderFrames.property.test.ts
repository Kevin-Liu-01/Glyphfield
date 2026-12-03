// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { beginShaderFrameCapture, type CapturedShaderFrame, type ShaderFrameCaptureRequest } from '../captureShaderFrames';
import { canvasToImageBlob } from '../canvasExport';
import { freezeLiveMaterialFrame } from '../liveMaterialPreview';
import { createShaderFrameAsset } from '../shaderFrameAssets';
import { fc } from './property';

vi.mock('../canvasExport', () => ({ canvasToImageBlob: vi.fn() }));
vi.mock('../liveMaterialPreview', async (original) => ({
  ...await original<typeof import('../liveMaterialPreview')>(), freezeLiveMaterialFrame: vi.fn(),
}));
vi.mock('../shaderFrameAssets', () => ({ createShaderFrameAsset: vi.fn(), validateShaderFramePng: vi.fn() }));

const frameState = { engine: 'paper' as const, frame: 1234.5, timelineTimeMs: 500, version: 2 as const };
// Each run re-spies createElement, so the spy must call the native method, not a previous spy.
const nativeCreateElement = Document.prototype.createElement;

type FailureKind = 'context-null' | 'context-throws' | 'draw-throws' | 'encode-rejects' | 'none' | 'not-ready' | 'store-rejects';
type Failure = { at: number; kind: FailureKind; security: boolean };
type Scenario = { existing: boolean[]; failure: Failure; hold: boolean };

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  existing: fc.array(fc.boolean(), { maxLength: 4, minLength: 1 }),
  failure: fc.record({
    at: fc.nat({ max: 3 }),
    kind: fc.constantFrom<FailureKind>('none', 'not-ready', 'context-null', 'context-throws', 'draw-throws', 'encode-rejects', 'store-rejects'),
    security: fc.boolean(),
  }),
  hold: fc.boolean(),
});

/** A live shader runtime whose displayed pixels advance with every rendered frame. */
type Runtime = { canvas: { height: number; pixels: number; width: number }; freezes: number; frozenPixels?: number; resumes: number };

/**
 * Fake runtimes, a fake 2D copy, a fake PNG encoder and a fake store. The
 * `failure` is injected at the `at`-th live request (modulo their number).
 */
function harness({ existing, failure }: Scenario) {
  const liveCount = existing.filter((value) => !value).length;
  const failAt = liveCount ? failure.at % liveCount : -1;
  const kind: FailureKind = liveCount ? failure.kind : 'none';
  const error = failure.security && kind !== 'store-rejects' && kind !== 'not-ready' && kind !== 'context-null'
    ? new DOMException('The operation is insecure.', 'SecurityError')
    : new Error(`injected ${kind}`);
  const runtimes = new Map<object, Runtime>();
  const scratch: HTMLCanvasElement[] = [];
  const copiedPixels = new WeakMap<object, number>();
  const drawn: object[] = [];
  const encoded: string[] = [];
  let frozenCount = 0;
  let contextCount = 0;
  let encodeCount = 0;
  let storeCount = 0;

  const requests: ShaderFrameCaptureRequest[] = existing.map((reuse, index) => {
    const root = document.createElement('div');
    if (reuse) {
      const saved: CapturedShaderFrame = { frameSnapshot: { assetId: `shader-frame:${'b'.repeat(64)}`, height: 10, version: 1, width: 20 }, frameState };
      return { existing: saved, key: `request-${index}`, recipeKey: 'recipe', root };
    }
    runtimes.set(root, { canvas: { height: 10 + index, pixels: 1_000 * (index + 1), width: 20 + index }, freezes: 0, resumes: 0 });
    return { key: `request-${index}`, recipeKey: 'recipe', root };
  });

  vi.mocked(freezeLiveMaterialFrame).mockImplementation((root) => {
    const runtime = runtimes.get(root as object);
    if (!runtime) return undefined;
    const position = frozenCount++;
    if (kind === 'not-ready' && position === failAt) return undefined;
    runtime.freezes += 1;
    runtime.frozenPixels = runtime.canvas.pixels;
    return {
      canvas: runtime.canvas as unknown as HTMLCanvasElement,
      resume: () => { runtime.resumes += 1; },
      state: frameState,
    };
  });
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
    const element = nativeCreateElement.call(document, tag, options);
    if (tag === 'canvas') scratch.push(element as HTMLCanvasElement);
    return element;
  }) as typeof document.createElement);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const position = contextCount++;
    if (kind === 'context-null' && position === failAt) return null;
    if (kind === 'context-throws' && position === failAt) throw error;
    return {
      drawImage: (source: { pixels: number }) => {
        if (kind === 'draw-throws' && position === failAt) throw error;
        drawn.push(source);
        copiedPixels.set(this, source.pixels);
      },
    } as unknown as CanvasRenderingContext2D;
  } as typeof HTMLCanvasElement.prototype.getContext);
  vi.mocked(canvasToImageBlob).mockImplementation(async (canvas) => {
    const position = encodeCount++;
    if (kind === 'encode-rejects' && position === failAt) throw error;
    // Encode whatever pixels the canvas holds now: a copy keeps capture-time pixels, a live canvas does not.
    const pixels = copiedPixels.get(canvas) ?? (canvas as unknown as { pixels: number }).pixels;
    encoded.push(String(pixels));
    return new Blob([String(pixels)], { type: 'image/png' });
  });
  vi.mocked(createShaderFrameAsset).mockImplementation(async (_blob, dimensions) => {
    const position = storeCount++;
    if (kind === 'store-rejects' && position === failAt) throw error;
    return { assetId: `shader-frame:${'a'.repeat(64)}`, height: dimensions.height, version: 1, width: dimensions.width };
  });

  const synchronous = kind === 'not-ready' || kind === 'context-null' || kind === 'context-throws' || kind === 'draw-throws';
  return { drawn, encoded, error, kind, liveCount, requests, runtimes, scratch, synchronous };
}

function expectActionableSecurityError(thrown: unknown, cause: unknown) {
  expect(thrown).toBeInstanceOf(Error);
  expect((thrown as Error).name).toBe('SecurityError');
  expect((thrown as Error).cause).toBe(cause);
  expect((thrown as Error).message).toMatch(/browser blocked access to these shader pixels/i);
}

async function settle<T>(promise: Promise<T>) {
  return promise.then((value) => ({ value }), (error: unknown) => ({ error }));
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('bug dbc5ed8-f: failed captures free their scratch canvases and explain SecurityError', () => {
  it('ends every scratch canvas at 0x0, resumes every frozen renderer once and wraps SecurityError', async () => {
    await fc.assert(fc.asyncProperty(scenarioArb, async (scenario) => {
      const { error, kind, requests, runtimes, scratch, synchronous } = harness(scenario);
      let thrown: unknown;
      let operation: ReturnType<typeof beginShaderFrameCapture> | undefined;
      try {
        operation = beginShaderFrameCapture(requests, 500, { hold: scenario.hold });
      } catch (caught) {
        thrown = caught;
      }
      if (operation) {
        const outcome = await settle(operation.result);
        if ('error' in outcome) thrown = outcome.error;
        operation.resume();
      }
      expect(thrown !== undefined).toBe(kind !== 'none');
      expect(operation === undefined).toBe(synchronous);
      for (const canvas of scratch) expect([canvas.width, canvas.height]).toEqual([0, 0]);
      for (const runtime of runtimes.values()) expect(runtime.resumes).toBe(runtime.freezes);
      if (kind === 'none' || kind === 'not-ready' || kind === 'context-null') return;
      if (error.name === 'SecurityError') expectActionableSecurityError(thrown, error);
      else expect(thrown).toBe(error);
    }));
  });
});

describe('bug eb50fc0-k: capture copies every displayed frame before it yields', () => {
  it('copies all live frames before returning, resumes them by policy, and encodes the captured pixels', async () => {
    const noFailureArb = scenarioArb.map((scenario) => ({ ...scenario, failure: { ...scenario.failure, kind: 'none' as const } }));
    await fc.assert(fc.asyncProperty(noFailureArb, async (scenario) => {
      const { drawn, encoded, requests, runtimes } = harness(scenario);
      const operation = beginShaderFrameCapture(requests, 500, { hold: scenario.hold });
      // Returned synchronously: every live request was frozen and copied, and no existing one was touched.
      expect(drawn).toEqual([...runtimes.values()].map(({ canvas }) => canvas));
      for (const runtime of runtimes.values()) {
        expect(runtime.freezes).toBe(1);
        expect(runtime.resumes).toBe(scenario.hold ? 0 : 1);
        // The renderer draws its next frame while PNG encoding is still pending.
        runtime.canvas.pixels += 1;
      }
      const frames = await operation.result;
      expect(encoded).toEqual([...runtimes.values()].map(({ frozenPixels }) => String(frozenPixels)));
      requests.forEach((request) => {
        if (request.existing) expect(frames.get(request.key)).toBe(request.existing);
        else expect(frames.get(request.key)?.frameState).toEqual(frameState);
      });
      operation.resume();
      operation.resume();
      for (const runtime of runtimes.values()) expect(runtime.resumes).toBe(1);
    }));
  });

  it('throws synchronously after resuming each frozen renderer, or rejects after resuming them when encoding fails', async () => {
    const failureArb = scenarioArb.filter(({ existing, failure }) => existing.some((value) => !value)
      && failure.kind !== 'none' && failure.kind !== 'store-rejects');
    await fc.assert(fc.asyncProperty(failureArb, async (scenario) => {
      const { runtimes, requests, synchronous } = harness(scenario);
      let operation: ReturnType<typeof beginShaderFrameCapture> | undefined;
      let thrown = false;
      try {
        operation = beginShaderFrameCapture(requests, 500, { hold: scenario.hold });
      } catch {
        thrown = true;
      }
      // A loading renderer or a failed copy never yields a partial capture.
      expect(thrown).toBe(synchronous);
      if (thrown) {
        for (const runtime of runtimes.values()) expect(runtime.resumes).toBe(runtime.freezes);
        return;
      }
      const outcome = await settle(operation!.result);
      expect(outcome).toHaveProperty('error');
      for (const runtime of runtimes.values()) expect(runtime.resumes).toBe(1);
    }));
  });
});
