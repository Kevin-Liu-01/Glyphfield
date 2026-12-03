import { describe, expect, it } from 'vitest';

import { SURFACE_MATERIAL_IDS } from '../backgroundSvg';
import {
  SURFACE_LAB_CLOTH_PRESETS,
  SURFACE_LAB_SHEET_PRESETS,
  SURFACE_LAB_SHADER_PRESETS,
  SURFACE_LAB_STICKER_PRESETS,
} from '../surfaceLab';
import { STICKER_FINISH_PRESETS } from '../surfaceSticker';
import { shaderLabMaterials } from '../shaderLab';

describe('Surface Lab preset system', () => {

  it('exposes the exact Shader Lab catalog as a live Surface outcome', () => {
    expect(SURFACE_LAB_SHADER_PRESETS.map(({ liveMaterialId }) => liveMaterialId)).toEqual(
      shaderLabMaterials('', 'all').map(({ id }) => id)
    );
    expect(SURFACE_LAB_SHADER_PRESETS.every(({ mode, previewUrl }) => mode === 'shader' && previewUrl?.endsWith('.webp'))).toBe(true);
  });

  it('uses physically based thin-film iridescence as a first-class material', () => {
    expect(SURFACE_MATERIAL_IDS).toContain('iridescent-film');
    expect(SURFACE_LAB_SHEET_PRESETS[0]).toMatchObject({
      id: 'thin-film-opal',
      mode: 'sheet',
      settings: { surfaceMaterial: 'iridescent-film' },
      source: { name: 'Khronos iridescence' },
    });
  });

  it('maps the HoloCloth finish family to live cloth settings with MIT provenance', () => {
    expect(SURFACE_LAB_CLOTH_PRESETS.map(({ id }) => id)).toEqual([
      'cloth-holo',
      'cloth-chrome',
      'cloth-black',
    ]);
    for (const preset of SURFACE_LAB_CLOTH_PRESETS) {
      expect(preset).toMatchObject({
        mode: 'cloth',
        settings: { surfaceMaterial: 'holo-cloth' },
        source: { license: 'MIT', name: 'HoloCloth' },
      });
    }
  });

  it('exposes every production sticker finish without losing its settings', () => {
    expect(SURFACE_LAB_STICKER_PRESETS.map(({ stickerFinishId }) => stickerFinishId)).toEqual(
      STICKER_FINISH_PRESETS.map(({ id }) => id)
    );
    expect(SURFACE_LAB_STICKER_PRESETS.map(({ stickerFinish }) => stickerFinish)).toEqual(
      STICKER_FINISH_PRESETS.map(({ settings }) => settings)
    );
  });

  it('only references supported physical material identifiers', () => {
    for (const preset of [...SURFACE_LAB_SHEET_PRESETS, ...SURFACE_LAB_CLOTH_PRESETS]) {
      if (preset.settings?.surfaceMaterial) {
        expect(SURFACE_MATERIAL_IDS).toContain(preset.settings.surfaceMaterial);
      }
    }
  });
});
