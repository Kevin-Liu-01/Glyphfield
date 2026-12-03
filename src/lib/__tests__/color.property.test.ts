import { describe, expect, it } from 'vitest';

import {
  colorContrastRatio,
  formatOklch,
  gamutMapOklch,
  hexToHsv,
  hexToOklch,
  hsvToHex,
  mixHexColors,
  normalizeHex,
  oklchInSrgbGamut,
  oklchToHex,
  parseOklch,
  resolveReadableColor,
} from '../color';
import { hexColorArb, hexColors, oklchArb, typedHexArb } from './arbitraries/color';
import { fc } from './property';

// Invariants CO-01 to CO-08 in invariants/INVARIANTS.md. The 24-bit checks run
// every 257th color; INVARIANT_EXHAUSTIVE=1 runs all 16,777,216, which is the
// proof recorded there (about 8 minutes).

const STRIDE = 257;

describe('INV CO-01: normalizeHex', () => {
  it('returns upper-case #RRGGBB and is idempotent', () => {
    fc.assert(fc.property(typedHexArb, (typed) => {
      const hex = normalizeHex(typed);
      expect(hex).toMatch(/^#[0-9A-F]{6}$/);
      expect(normalizeHex(hex)).toBe(hex);
    }));
  });
});

describe('INV CO-02 and CO-03: hex round trips', () => {
  it('maps every color through HSV and OKLCH back to itself', () => {
    const failures: string[] = [];
    for (const hex of hexColors(STRIDE)) {
      const hsv = hexToHsv(hex);
      if (hsvToHex(hsv.hue, hsv.saturation, hsv.value) !== hex) failures.push(`hsv ${hex}`);
      if (oklchToHex(hexToOklch(hex)) !== hex) failures.push(`oklch ${hex}`);
    }
    expect(failures).toEqual([]);
  }, 900_000);
});

describe('INV CO-04 (open): the displayed OKLCH text maps back to its hex', () => {
  it.fails('round trips #0000E0', () => {
    expect(oklchToHex(parseOklch(formatOklch('#0000E0'))!)).toBe('#0000E0');
  });
});

describe('INV CO-05: contrast range', () => {
  it('is symmetric and in [1, 21]', () => {
    fc.assert(fc.property(hexColorArb, hexColorArb, (first, second) => {
      const ratio = colorContrastRatio(first, second);
      expect(ratio).toBe(colorContrastRatio(second, first));
      expect(ratio >= 1 && ratio <= 21).toBe(true);
    }));
    expect(colorContrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 10);
  });
});

describe('INV CO-06: readable fallback', () => {
  it('always finds black or white at 4.58:1 or better, so 4.5 is always met', () => {
    let worst = Infinity;
    for (const background of hexColors(STRIDE * 4)) {
      worst = Math.min(worst, Math.max(colorContrastRatio(background, '#FFFFFF'), colorContrastRatio(background, '#000000')));
      expect(resolveReadableColor(background, background, 4.5).ratio).toBeGreaterThanOrEqual(4.5);
    }
    expect(worst).toBeGreaterThanOrEqual(4.58);
  }, 900_000);
});

describe('INV CO-07: gamut mapping', () => {
  it('returns an in-gamut color with the same lightness and hue, as much chroma as fits', () => {
    fc.assert(fc.property(oklchArb, (color) => {
      const mapped = gamutMapOklch(color);
      expect(oklchInSrgbGamut(mapped)).toBe(true);
      expect(mapped.lightness).toBe(color.lightness);
      expect(mapped.hue).toBe(color.hue);
      expect(mapped.chroma).toBeLessThanOrEqual(color.chroma);
      if (mapped.chroma < color.chroma) {
        expect(oklchInSrgbGamut({ ...mapped, chroma: mapped.chroma + color.chroma * 2 ** -22 })).toBe(false);
      }
    }));
  });
});

describe('INV CO-08: mixing endpoints', () => {
  it('returns the start at 0 and the end at 1, for every pair of channel values', () => {
    for (let a = 0; a < 256; a += 1) {
      for (let b = 0; b < 256; b += 1) {
        const start = `#${a.toString(16).padStart(2, '0').repeat(3)}`.toUpperCase();
        const end = `#${b.toString(16).padStart(2, '0').repeat(3)}`.toUpperCase();
        if (mixHexColors(start, end, 0) !== start || mixHexColors(start, end, 1) !== end) throw new Error(`${start} ${end}`);
      }
    }
  });
});
