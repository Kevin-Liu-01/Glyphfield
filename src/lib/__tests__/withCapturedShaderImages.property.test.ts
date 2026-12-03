// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadCanvasImage } from '../canvasDrawing';
import type { ShaderFrameImageCapture } from '../captureShaderFrames';
import { acquireShaderFrameAssetUrl } from '../shaderFrameAssets';
import { preloadShaderFramePresentation } from '../shaderFramePresentation';
import { withCapturedShaderImages, type CapturedShaderImage } from '../withCapturedShaderImages';
import { fc } from './property';

vi.mock('../canvasDrawing', () => ({ loadCanvasImage: vi.fn() }));
vi.mock('../shaderFrameAssets', () => ({ acquireShaderFrameAssetUrl: vi.fn() }));
vi.mock('../shaderFramePresentation', async (actual) => ({
  ...await actual<typeof import('../shaderFramePresentation')>(),
  preloadShaderFramePresentation: vi.fn(),
}));

type FailureKind = 'acquire' | 'compose-thenable' | 'compose-throws' | 'decode' | 'load' | 'none' | 'preload' | 'size';
type Scenario = {
  captures: Array<{ height: number; transient: boolean; width: number }>;
  failure: { at: number; dx: number; kind: FailureKind };
};

const scenarioArb: fc.Arbitrary<Scenario> = fc.record({
  captures: fc.array(fc.record({ height: fc.integer({ max: 4_096, min: 1 }), transient: fc.boolean(), width: fc.integer({ max: 4_096, min: 1 }) }), { maxLength: 4 }),
  failure: fc.record({
    at: fc.nat({ max: 3 }),
    dx: fc.integer({ max: 2, min: -2 }).filter((dx) => dx !== 0),
    kind: fc.constantFrom<FailureKind>('none', 'acquire', 'load', 'decode', 'preload', 'size', 'compose-throws', 'compose-thenable'),
  }),
});

const presentation = { filter: 'brightness(1.2)', grainOpacity: 0.1, grainTileSize: 160 };
const frameState = { engine: 'paper' as const, frame: 1, timelineTimeMs: 0, version: 2 as const };

/**
 * Fake storage leases, image loading and decoding, with one failure injected
 * at capture `at`. Leases record when they are released relative to compose.
 */
function harness({ captures, failure }: Scenario) {
  const hydrating = ['acquire', 'load', 'decode', 'preload', 'size'].includes(failure.kind);
  const at = hydrating && captures.length ? failure.at % captures.length : -1;
  const kind: FailureKind = hydrating && at < 0 ? 'none' : failure.kind;
  const leases: Array<{ release: ReturnType<typeof vi.fn>; url: string }> = [];
  const revoked: string[] = [];
  const created: string[] = [];
  const expected = new Map<string, { height: number; width: number }>();
  const input = new Map<string, ShaderFrameImageCapture>();
  const indexOfUrl = new Map<string, number>();
  captures.forEach(({ height, transient, width }, index) => {
    const key = `capture-${index}`;
    expected.set(key, { height, width });
    input.set(key, transient
      ? { frameBlob: new Blob([`pixels ${index}`], { type: 'image/png' }), frameState, height, presentation, width }
      : { frameSnapshot: { assetId: `shader-frame:${index.toString(16).padStart(64, '0')}`, height, presentation, version: 1, width }, frameState });
  });
  vi.mocked(acquireShaderFrameAssetUrl).mockImplementation(async (assetId) => {
    const index = Number.parseInt(assetId.slice('shader-frame:'.length), 16);
    if (kind === 'acquire' && index === at) throw new Error('The captured shader frame is missing.');
    const lease = { release: vi.fn(), url: `blob:saved-${index}` };
    leases.push(lease);
    indexOfUrl.set(lease.url, index);
    return lease;
  });
  // Transient pixels get an owned object URL instead of a storage lease.
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const index = [...input.values()].findIndex((capture) => capture.frameBlob === blob);
    if (kind === 'acquire' && index === at) throw new DOMException('Out of memory', 'NotReadableError');
    const url = `blob:transient-${index}`;
    created.push(url);
    indexOfUrl.set(url, index);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => { revoked.push(url); });
  vi.mocked(loadCanvasImage).mockImplementation(async (url) => {
    const index = indexOfUrl.get(url)!;
    if (kind === 'load' && index === at) throw new Error('Image failed to load.');
    const { height, width } = captures[index]!;
    const image = document.createElement('img');
    // A wrong-size PNG is wider (dx > 0) or taller (dx < 0) than its snapshot says.
    const wrong = kind === 'size' && index === at;
    Object.defineProperties(image, {
      naturalHeight: { value: wrong && failure.dx < 0 ? height - failure.dx : height },
      naturalWidth: { value: wrong && failure.dx > 0 ? width + failure.dx : width },
    });
    image.decode = vi.fn(async () => { if (kind === 'decode' && index === at) throw new Error('Decode failed.'); });
    return image;
  });
  let preloads = 0;
  vi.mocked(preloadShaderFramePresentation).mockImplementation(async () => {
    const index = preloads++;
    if (kind === 'preload' && index === at) throw new Error('Grain failed.');
  });
  const released = () => [...leases.map(({ release }) => release.mock.calls.length), ...created.map((url) => revoked.filter((item) => item === url).length)];
  return { expected, hydrationFails: kind !== 'none' && hydrating, input, kind, released };
}

afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks(); });

describe('bug eb50fc0-o: still export composes only from captured PNGs of the saved size', () => {
  it('composes once with every exact-size image, or rejects without composing; every lease is released once', async () => {
    await fc.assert(fc.asyncProperty(scenarioArb, async (scenario) => {
      const { expected, hydrationFails, input, kind, released } = harness(scenario);
      const composeError = new Error('Converter failed.');
      const compose = vi.fn((images: ReadonlyMap<string, CapturedShaderImage>) => {
        // Composition runs while every lease is still owned.
        expect(released().every((count) => count === 0)).toBe(true);
        expect([...images.keys()]).toEqual([...expected.keys()]);
        for (const [key, { image }] of images) {
          expect([image.naturalWidth, image.naturalHeight]).toEqual([expected.get(key)!.width, expected.get(key)!.height]);
        }
        if (kind === 'compose-throws') throw composeError;
        if (kind === 'compose-thenable') return Promise.resolve('too late') as unknown as string;
        return 'composed';
      });
      const outcome = await withCapturedShaderImages(input, compose).then((value) => ({ value }), (error: unknown) => ({ error }));

      expect(compose).toHaveBeenCalledTimes(hydrationFails ? 0 : 1);
      if (hydrationFails) expect(outcome).toHaveProperty('error');
      else if (kind === 'compose-throws') expect(outcome).toEqual({ error: composeError });
      else if (kind === 'compose-thenable') expect((outcome as { error: Error }).error).toBeInstanceOf(TypeError);
      else expect(outcome).toEqual({ value: 'composed' });
      expect(released().every((count) => count === 1)).toBe(true);
    }));
  });
});
