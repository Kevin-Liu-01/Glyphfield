import { describe, expect, it, vi } from 'vitest';

import { normalizeStudioArtboardDimensions } from '../artboardSizes';
import {
  buildMotionFrames,
  encodeCanvasGif,
  type MotionFrame,
  type MotionLoopReport,
  resolveExportDimensions,
  resolveLoopedMotionFrame,
  resolveMotionFrame,
  resolveSeamlessLoopOverlapFrames,
} from '../canvasExport';
import { fc } from './property';
import { gifSampleFrameIndices } from '../gifPalette';

// Invariants XP-06, XP-11, XP-12 and XP-18 in invariants/INVARIANTS.md.

describe('INV XP-11: export dimensions are even and at least 2', () => {
  it('rounds every artboard aspect and width to even sizes inside the limits', () => {
    const side = fc.integer({ max: 4096, min: 120 });
    fc.assert(fc.property(side, side, fc.double({ max: 5_000, min: 0, noNaN: true }), (aspectWidth, aspectHeight, width) => {
      const size = resolveExportDimensions({ aspectHeight, aspectWidth, width });
      expect(size.width % 2 === 0 && size.height % 2 === 0).toBe(true);
      expect(size.width >= 320 && size.width <= 3840 && size.height >= 2).toBe(true);
    }), { numRuns: 500 });
  });
});

describe('INV XP-06: the seamless-loop overlap stays within its memory cap', () => {
  it('holds at most 96 MiB of frames unless a single frame is larger', () => {
    const fps = fc.constantFrom(12, 15, 24, 30, 60);
    const durationMs = fc.constantFrom(1200, 1600, 2400, 4000);
    const side = fc.integer({ max: 8192, min: 2 });
    fc.assert(fc.property(durationMs, fps, side, side, (duration, rate, width, height) => {
      const frames = resolveSeamlessLoopOverlapFrames({ durationMs: duration, fps: rate, height, width });
      expect(frames).toBeGreaterThanOrEqual(1);
      if (frames > 1) expect(frames * width * height * 4).toBeLessThanOrEqual(96 * 1024 * 1024);
    }));
  });
});

describe('INV XP-12: the motion frame table', () => {
  it('has at least two evenly spaced frames from 0, and leaves out t = duration', () => {
    fc.assert(fc.property(fc.double({ max: 10_000, min: 1, noNaN: true }), fc.double({ max: 120, min: 1, noNaN: true }), (durationMs, fps) => {
      const frames = buildMotionFrames(durationMs, fps);
      expect(frames.length).toBeGreaterThanOrEqual(2);
      frames.forEach((frame, index) => {
        expect(frame.index).toBe(index);
        expect(frame.timeMs).toBeCloseTo(index * 1_000 / fps, 9);
      });
      expect(frames.at(-1)!.timeMs).toBeLessThan(frames.length * 1_000 / fps);
    }));
  });
});

describe('INV XP-18: artboard dimensions', () => {
  it('normalizes to integers in 120..4096, idempotently', () => {
    const side = fc.oneof(fc.double(), fc.constant(undefined));
    fc.assert(fc.property(side, side, (width, height) => {
      const size = normalizeStudioArtboardDimensions({ height, width });
      for (const value of [size.width, size.height]) expect(Number.isInteger(value) && value >= 120 && value <= 4096).toBe(true);
      expect(normalizeStudioArtboardDimensions(size)).toEqual(size);
    }));
  });
});

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

/** Every pixel buffer the encoder hands to applyPalette, in write order: the frames it actually writes. */
const written = vi.hoisted(() => ({ frames: [] as Uint8ClampedArray[] }));

vi.mock('gifenc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('gifenc')>();
  return {
    ...actual,
    applyPalette: (pixels: Uint8Array | Uint8ClampedArray, palette: number[][], format?: 'rgb444' | 'rgb565' | 'rgba4444') => {
      written.frames.push(Uint8ClampedArray.from(pixels));
      return actual.applyPalette(pixels, palette, format);
    },
  };
});

// ---------------------------------------------------------------------------
// Shared generators and fakes
// ---------------------------------------------------------------------------

const fpsArb = fc.oneof(
  fc.constantFrom(8, 10, 12, 15, 24, 25, 30, 60),
  fc.double({ max: 120, min: 0.5, noDefaultInfinity: true, noNaN: true }),
);
const durationArb = fc.oneof(
  fc.integer({ max: 12_000, min: 1 }),
  fc.double({ max: 12_000, min: 1, noDefaultInfinity: true, noNaN: true }),
);

/** Deterministic RGBA for pixel `pixel` of source frame `frame`: distinct per frame, opaque. */
function framePixels(seed: number, frame: number, width: number, height: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[pixel * 4 + channel] = (seed * 131 + frame * 37 + pixel * 11 + channel * 71 + frame * pixel * 3) % 256;
    }
    pixels[pixel * 4 + 3] = 255;
  }
  return pixels;
}

function fakeCanvas(seed: number, width: number, height: number) {
  const rendered: number[] = [];
  let active = 0;
  const context = {
    getImageData: () => ({ data: framePixels(seed, active, width, height) }),
  } as unknown as CanvasRenderingContext2D;
  const canvas = { getContext: () => context, height, width } as unknown as HTMLCanvasElement;
  const renderFrame = (frame: MotionFrame) => {
    active = frame.index;
    rendered.push(frame.index);
  };
  return { canvas, rendered, renderFrame };
}

type DecodedGif = { frames: Array<{ localColorTable: boolean }>; globalColorTable: number[][] | null };

/** Walks the GIF block structure: logical screen, global table, extensions and image descriptors. */
function decodeGif(bytes: Uint8Array): DecodedGif {
  expect(new TextDecoder().decode(bytes.slice(0, 6))).toMatch(/^GIF8[79]a$/);
  const screenFlags = bytes[10]!;
  let cursor = 13;
  let globalColorTable: number[][] | null = null;
  if (screenFlags & 0x80) {
    const size = 2 ** ((screenFlags & 7) + 1);
    globalColorTable = Array.from({ length: size }, (_, index) => Array.from(bytes.slice(cursor + index * 3, cursor + index * 3 + 3)));
    cursor += size * 3;
  }
  const skipSubBlocks = () => {
    while (bytes[cursor] !== 0) cursor += bytes[cursor]! + 1;
    cursor += 1;
  };
  const frames: DecodedGif['frames'] = [];
  while (cursor < bytes.length) {
    const block = bytes[cursor++];
    if (block === 0x3b) break;
    if (block === 0x21) {
      cursor += 1;
      skipSubBlocks();
    } else if (block === 0x2c) {
      const imageFlags = bytes[cursor + 8]!;
      cursor += 9;
      const localColorTable = (imageFlags & 0x80) !== 0;
      if (localColorTable) cursor += 3 * 2 ** ((imageFlags & 7) + 1);
      cursor += 1; // LZW minimum code size
      skipSubBlocks();
      frames.push({ localColorTable });
    } else {
      throw new Error(`Unexpected GIF block 0x${block?.toString(16)} at ${cursor - 1}`);
    }
  }
  return { frames, globalColorTable };
}

function rgbFromHex(value: string): [number, number, number] {
  const raw = value.replace(/^#/, '');
  const expanded = raw.length === 3 ? [...raw].map((character) => character + character).join('') : raw;
  return [0, 2, 4].map((offset) => Number.parseInt(expanded.slice(offset, offset + 2), 16)) as [number, number, number];
}

const hexDigit = fc.constantFrom(...'0123456789abcdefABCDEF');
const validHexArb = fc.oneof(
  fc.array(hexDigit, { maxLength: 6, minLength: 6 }).map((digits) => `#${digits.join('')}`),
  fc.array(hexDigit, { maxLength: 3, minLength: 3 }).map((digits) => `#${digits.join('')}`),
);
const invalidColorArb = fc.constantFrom('', 'red', '#12345', 'oklch(0.7 0.1 200)', '#ggg', 'transparent');

/** Up to 16 distinct valid protected colors (by RGB), with invalid values mixed in that must be ignored. */
const protectedColorsArb = fc
  .tuple(fc.uniqueArray(validHexArb, { maxLength: 16, selector: (hex) => rgbFromHex(hex).join(':') }), fc.array(invalidColorArb, { maxLength: 3 }))
  .chain(([valid, invalid]) => fc.shuffledSubarray([...valid, ...invalid], { maxLength: valid.length + invalid.length, minLength: valid.length + invalid.length }));

/** Small canvases and short clips keep every run to a few dozen 2 × 2 to 4 × 3 frames. */
const shortClipArb = fc.record({
  durationMs: fc.integer({ max: 1_500, min: 60 }),
  fps: fc.integer({ max: 24, min: 4 }),
  height: fc.integer({ max: 3, min: 1 }),
  seed: fc.integer({ max: 10_000, min: 0 }),
  width: fc.integer({ max: 4, min: 1 }),
});

// ---------------------------------------------------------------------------
// bug c07aea8-a
// ---------------------------------------------------------------------------

describe('bug c07aea8-a: preview and playback frames come from the export frame table', () => {
  it('a scrubbed frame is the export table entry at the clamped, rounded index', () => {
    const frameArb = fc.oneof(
      fc.double({ max: 3_000, min: -100, noDefaultInfinity: true, noNaN: true }),
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
    );
    fc.assert(fc.property(durationArb, fpsArb, frameArb, (durationMs, fps, frame) => {
      const frames = buildMotionFrames(durationMs, fps);
      const expectedIndex = Number.isFinite(frame) ? Math.min(frames.length - 1, Math.max(0, Math.round(frame))) : 0;
      expect(resolveMotionFrame(durationMs, fps, frame)).toEqual(frames[expectedIndex]);
    }));
  });

  it('playback shows frame (start + j) mod N throughout the j-th frame duration, wrapping after exactly N frames', () => {
    const playbackArb = fc
      .tuple(durationArb, fpsArb)
      .chain(([durationMs, fps]) => {
        const count = buildMotionFrames(durationMs, fps).length;
        return fc.record({
          durationMs: fc.constant(durationMs),
          fps: fc.constant(fps),
          // Several loops, so a wrap at durationMs instead of N frame durations shows.
          frame: fc.integer({ max: count * 3, min: 0 }),
          // Strictly inside the frame's interval, away from rounding at its edges.
          into: fc.double({ max: 0.95, min: 0.05, noDefaultInfinity: true, noNaN: true }),
          startFrame: fc.integer({ max: count - 1, min: 0 }),
        });
      });
    fc.assert(fc.property(playbackArb, ({ durationMs, fps, frame, into, startFrame }) => {
      const frames = buildMotionFrames(durationMs, fps);
      const frameDurationMs = frames[0]!.durationMs;
      const result = resolveLoopedMotionFrame({ durationMs, elapsedMs: (frame + into) * frameDurationMs, fps, startFrame });
      expect(result).toEqual(frames[(startFrame + frame) % frames.length]);
    }));
  });

  it('non-finite or negative elapsed time stays on the start frame', () => {
    const elapsedArb = fc.constantFrom(Number.NaN, Number.NEGATIVE_INFINITY, -1, -1_000);
    fc.assert(fc.property(durationArb, fpsArb, fc.nat({ max: 400 }), elapsedArb, (durationMs, fps, startFrame, elapsedMs) => {
      const frames = buildMotionFrames(durationMs, fps);
      const start = Math.min(frames.length - 1, startFrame);
      expect(resolveLoopedMotionFrame({ durationMs, elapsedMs, fps, startFrame: start })).toEqual(frames[start]);
    }));
  });
});

// ---------------------------------------------------------------------------
// bug ef1e719-a
// ---------------------------------------------------------------------------

describe('bug ef1e719-a: a global GIF palette samples the whole motion and keeps authored colors', () => {
  it('samples frames across the clip before encoding, writes one global table, and reserves every protected color', async () => {
    await fc.assert(fc.asyncProperty(
      shortClipArb,
      protectedColorsArb,
      fc.constantFrom(32, 64, 128, 256),
      fc.constantFrom('rgb444' as const, 'rgb565' as const),
      async ({ durationMs, fps, height, seed, width }, protectedColors, colors, paletteFormat) => {
        const { canvas, rendered, renderFrame } = fakeCanvas(seed, width, height);
        written.frames.length = 0;
        const blob = await encodeCanvasGif({ canvas, colors, durationMs, fps, paletteFormat, paletteStrategy: 'global', protectedColors, renderFrame });
        const count = buildMotionFrames(durationMs, fps).length;
        const allFrames = Array.from({ length: count }, (_, index) => index);

        expect(rendered).toEqual([...gifSampleFrameIndices(count), ...allFrames]);
        const gif = decodeGif(new Uint8Array(await blob.arrayBuffer()));
        expect(gif.frames).toHaveLength(count);
        expect(gif.frames.some((frame) => frame.localColorTable)).toBe(false);
        expect(gif.globalColorTable).not.toBeNull();
        for (const color of protectedColors.filter((value) => /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))) {
          expect(gif.globalColorTable).toContainEqual(rgbFromHex(color));
        }
      },
    ), { numRuns: 40 });
  });
});

// ---------------------------------------------------------------------------
// bug ef1e719-c
// ---------------------------------------------------------------------------

describe('bug ef1e719-c: a seamless GIF wraps on a real source transition, not a duplicated first frame', () => {
  it('renders 0..N+k-1 once, writes N frames, and ends on the source frame just before the first written one', async () => {
    await fc.assert(fc.asyncProperty(
      shortClipArb,
      fc.constantFrom('global' as const, 'per-frame' as const),
      async ({ durationMs, fps, height, seed, width }, paletteStrategy) => {
        const { canvas, rendered, renderFrame } = fakeCanvas(seed, width, height);
        written.frames.length = 0;
        let report: MotionLoopReport | undefined;
        const blob = await encodeCanvasGif({
          canvas,
          durationMs,
          fps,
          loopMode: 'seamless',
          onLoopReport: (next) => { report = next; },
          paletteStrategy,
          renderFrame,
        });
        const count = buildMotionFrames(durationMs, fps).length;
        // A global palette first samples frames; the encoding pass is the run that starts at the last 0.
        const encodingPass = rendered.slice(rendered.lastIndexOf(0));
        const overlap = encodingPass.length - count;

        expect(encodingPass).toEqual(Array.from({ length: encodingPass.length }, (_, index) => index));
        expect(overlap).toBeGreaterThanOrEqual(1);
        expect(overlap).toBeLessThanOrEqual(Math.min(count - 1, 18));
        expect(decodeGif(new Uint8Array(await blob.arrayBuffer())).frames).toHaveLength(count);
        expect(written.frames).toHaveLength(count);
        // The wrap goes from the last written frame to the first: source k-1 to source k.
        expect(written.frames[0]).toEqual(framePixels(seed, overlap, width, height));
        expect(written.frames.at(-1)).toEqual(framePixels(seed, overlap - 1, width, height));
        expect(report).toEqual({
          closureMismatchPixels: 0,
          mode: 'seamless',
          outputFrames: count,
          overlapFrames: overlap,
          sourceFrames: count + overlap,
          verified: true,
        });
      },
    ), { numRuns: 40 });
  });
});
