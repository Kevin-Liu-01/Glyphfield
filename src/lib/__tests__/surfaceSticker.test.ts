import { describe, expect, it } from 'vitest';

import {
  normalizeStickerFinish,
  stickerFinishPalette,
  stickerFinishSwatch,
  STICKER_FINISH_PRESETS,
} from '../surfaceSticker';

describe('surface stickers', () => {
  it('offers a broad set of production-inspired static finishes', () => {
    expect(STICKER_FINISH_PRESETS).toHaveLength(13);
    expect(STICKER_FINISH_PRESETS.map(({ id }) => id)).toEqual(expect.arrayContaining([
      'holo-vinyl',
      'prismatic',
      'mirror-chrome',
      'retroreflective',
      'epoxy-dome',
      'embossed-foil',
      'precision-metal-inset',
    ]));
  });

  it('clamps editable finish values', () => {
    expect(normalizeStickerFinish({ bands: 80, bevelWidth: 90, borderColor: 'invalid', curl: -4, cutTolerance: 40, depth: 200, edgeWidth: -3, ink: 500, insetDepth: 140, intensity: -10, peelAmount: 140, seamWidth: -4, texture: 140 })).toMatchObject({
      bands: 20,
      bevelWidth: 32,
      borderColor: '#F7F7F2',
      curl: 2,
      cutTolerance: 12,
      depth: 100,
      edgeWidth: 2,
      ink: 200,
      insetDepth: 100,
      intensity: 0,
      peelAmount: 100,
      seamWidth: 0,
      texture: 100,
    });
  });

  it('shares every finish visual across live stickers and canvas exports', () => {
    expect(stickerFinishSwatch({ presetId: 'mirror-chrome' })).toBe(
      STICKER_FINISH_PRESETS.find(({ id }) => id === 'mirror-chrome')?.swatch
    );
    expect(stickerFinishPalette({ presetId: 'embossed-foil' })).toEqual([
      '#5E441E',
      '#F6DC91',
      '#9D772E',
      '#FFF0B1',
      '#60451F',
    ]);
    expect(stickerFinishPalette({ hueShift: 50, presetId: 'custom' })[0]).toBe('hsl(180 88% 76%)');
  });

});
