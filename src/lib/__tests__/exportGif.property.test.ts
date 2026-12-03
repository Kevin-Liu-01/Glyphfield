// @vitest-environment happy-dom

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { exportGif, type GifExportConfig } from '../exportGif';
import type { StudioSource } from '../renderFrame';
import { fc } from './property';

/** Every getImageData call returns different pixels, so each frame quantizes to its own palette. */
let readbacks = 0;

function fakeContext(canvas: HTMLCanvasElement) {
  const gradient = { addColorStop: () => undefined };
  const noop = () => undefined;
  return {
    arc: noop, beginPath: noop, canvas, clip: noop,
    createLinearGradient: () => gradient, createRadialGradient: () => gradient,
    drawImage: noop, fill: noop, fillRect: noop, fillStyle: '', fillText: noop, filter: 'none', font: '',
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      readbacks += 1;
      const data = new Uint8ClampedArray(width * height * 4);
      for (let pixel = 0; pixel < width * height; pixel += 1) {
        data.set([(readbacks * 53 + pixel * 29) % 256, (readbacks * 97 + pixel * 13) % 256, (readbacks * 31 + pixel * 71) % 256, 255], pixel * 4);
      }
      return { data, height, width };
    },
    globalAlpha: 1, lineWidth: 1,
    measureText: (text: string) => ({ width: Math.max(1, text.length * 6) }),
    rect: noop, restore: noop, roundRect: noop, rotate: noop, save: noop, scale: noop,
    stroke: noop, strokeRect: noop, strokeStyle: '', textAlign: 'start', textBaseline: 'alphabetic', translate: noop,
  };
}

function decodeColorTables(bytes: Uint8Array) {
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
  const localColorTables: boolean[] = [];
  while (cursor < bytes.length) {
    const block = bytes[cursor++];
    if (block === 0x3b) break;
    if (block === 0x21) {
      cursor += 1;
      skipSubBlocks();
    } else if (block === 0x2c) {
      const imageFlags = bytes[cursor + 8]!;
      cursor += 9;
      localColorTables.push((imageFlags & 0x80) !== 0);
      if (imageFlags & 0x80) cursor += 3 * 2 ** ((imageFlags & 7) + 1);
      cursor += 1;
      skipSubBlocks();
    } else {
      throw new Error(`Unexpected GIF block 0x${block?.toString(16)} at ${cursor - 1}`);
    }
  }
  return { globalColorTable, localColorTables };
}

const VALID_HEX = /^#?(?:[\da-f]{3}|[\da-f]{6})$/i;

function rgb(value: string): number[] {
  const raw = value.trim().replace(/^#/, '');
  const expanded = raw.length === 3 ? [...raw].map((character) => character + character).join('') : raw;
  return [0, 2, 4].map((offset) => Number.parseInt(expanded.slice(offset, offset + 2), 16));
}

const hexDigit = fc.constantFrom(...'0123456789abcdefABCDEF');
const hexArb = fc.oneof(
  fc.array(hexDigit, { maxLength: 6, minLength: 6 }).map((digits) => `#${digits.join('')}`),
  fc.array(hexDigit, { maxLength: 3, minLength: 3 }).map((digits) => `#${digits.join('')}`),
);
const foregroundArb = fc.option(fc.oneof({ arbitrary: hexArb, weight: 4 }, { arbitrary: fc.constantFrom('white', 'oklch(0.7 0.1 200)', '#12345', ''), weight: 1 }), { nil: undefined });

const sourcesArb: fc.Arbitrary<StudioSource[]> = fc.array(fc.record({ foreground: foregroundArb, text: fc.constantFrom('A', 'Hi', 'Brand', 'We') }), { maxLength: 3, minLength: 1 })
  .map((sources) => sources.map(({ foreground, text }, index) => ({ id: `scene-${index}`, kind: 'text' as const, text, ...(foreground === undefined ? {} : { foreground }) })));

const configArb: fc.Arbitrary<GifExportConfig> = fc.record({
  colors: fc.constantFrom(32 as const, 64 as const, 128 as const, 256 as const),
  foreground: hexArb,
  fps: fc.integer({ max: 12, min: 4 }),
  height: fc.integer({ max: 4, min: 2 }),
  holdMs: fc.integer({ max: 400, min: 60 }),
  loop: fc.boolean(),
  transitionMs: fc.integer({ max: 300, min: 0 }),
  width: fc.integer({ max: 5, min: 2 }),
}).map((settings) => ({
  alignX: 0, alignY: 0, background: '#111111', backgroundAngle: 0, backgroundSecondary: '#555555', backgroundStyle: 'solid',
  backgroundTransition: 'crossfade', bezier: [0.4, 0, 0.2, 1], blur: 0, fit: 'contain', fontSize: 24, fontWeight: 600,
  packageId: 'morph-fade', scale: 1, ...settings,
}));

describe('bug ef1e719-b: Animation Studio GIFs use one global palette that keeps text colors', () => {
  beforeAll(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return fakeContext(this) as unknown as CanvasRenderingContext2D;
    });
    // A manual frame queue: each requested frame runs on the next microtask, never on a timer.
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      queueMicrotask(() => callback(0));
      return 1;
    });
  });

  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('writes one global color table, no local tables, and every valid foreground color exactly', async () => {
    await fc.assert(fc.asyncProperty(sourcesArb, configArb, async (sources, config) => {
      const blob = await exportGif({ config, sources });
      const { globalColorTable, localColorTables } = decodeColorTables(new Uint8Array(await blob.arrayBuffer()));

      expect(globalColorTable).not.toBeNull();
      expect(localColorTables.length).toBeGreaterThan(0);
      expect(localColorTables.filter(Boolean)).toEqual([]);
      const foregrounds = [config.foreground, ...sources.map((source) => source.foreground ?? '')].filter((value) => VALID_HEX.test(value.trim()));
      for (const foreground of foregrounds) expect(globalColorTable).toContainEqual(rgb(foreground));
    }), { numRuns: 30 });
  });
});
