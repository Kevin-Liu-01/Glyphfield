
export type StickerFinishId =
  | 'holo-vinyl'
  | 'prismatic'
  | 'mirror-chrome'
  | 'brushed-metal'
  | 'pearl-laminate'
  | 'glitter-flake'
  | 'retroreflective'
  | 'clear-frost'
  | 'soft-touch'
  | 'spot-gloss'
  | 'epoxy-dome'
  | 'embossed-foil'
  | 'precision-metal-inset';

export type StickerFinishSettings = {
  bands: number;
  bevelWidth: number;
  borderColor: string;
  curl: number;
  cutTolerance: number;
  depth: number;
  edgeWidth: number;
  glintAngle: number;
  hueShift: number;
  ink: number;
  insetDepth: number;
  intensity: number;
  overlay: 'none' | 'triangles' | 'squares' | 'stripes';
  pattern: 'linear' | 'radial' | 'patches';
  peelAmount: number;
  peelDirection: 'top-left' | 'top' | 'top-right' | 'right' | 'bottom-right' | 'bottom' | 'bottom-left' | 'left';
  presetId: StickerFinishId | 'custom';
  relief: number;
  seamWidth: number;
  shadow: number;
  texture: number;
};

export type StickerShaderSource = {
  license: 'MIT';
  name: 'HoloSticker';
  url: string;
};

const HOLO_STICKER_CONTROLS = {
  bands: 9,
  curl: 9,
  cutTolerance: 3,
  hueShift: 0,
  ink: 100,
  overlay: 'none',
  pattern: 'linear',
  peelAmount: 24,
  peelDirection: 'top-right',
  relief: 22,
  shadow: 42,
} as const;

const DEFAULT_EDGE_ARCHITECTURE = {
  ...HOLO_STICKER_CONTROLS,
  bevelWidth: 8,
  borderColor: '#F7F7F2',
  insetDepth: 24,
  seamWidth: 2,
} as const;

export const STICKER_FINISH_PRESETS: readonly {
  description: string;
  id: StickerFinishId;
  label: string;
  settings: StickerFinishSettings;
  source?: StickerShaderSource;
  swatch: string;
}[] = [
  {
    description: 'Rainbow spectral laminate, clear die-cut rim, and a sharp traveling highlight.',
    id: 'holo-vinyl',
    label: 'Holo vinyl',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 46, edgeWidth: 15, glintAngle: 28, intensity: 76, presetId: 'holo-vinyl', texture: 22 },
    source: { license: 'MIT', name: 'HoloSticker', url: 'https://github.com/jal-co/holosticker' },
    swatch: 'linear-gradient(130deg,#ffb7d5 0%,#fff3a4 22%,#9fffd9 44%,#89c8ff 66%,#d9a7ff 84%,#fff 100%)',
  },
  {
    description: 'Geometric rainbow facets modeled after prismatic reflective film.',
    id: 'prismatic',
    label: 'Prismatic',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 38, edgeWidth: 14, glintAngle: 52, intensity: 82, presetId: 'prismatic', texture: 34 },
    source: { license: 'MIT', name: 'HoloSticker', url: 'https://github.com/jal-co/holosticker' },
    swatch: 'conic-gradient(from 35deg,#ff6b9d,#ffe66d,#70ffcc,#59a9ff,#bd75ff,#ff6b9d)',
  },
  {
    description: 'High-contrast silver mirror with a crisp studio-light band.',
    id: 'mirror-chrome',
    label: 'Mirror chrome',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 54, edgeWidth: 13, glintAngle: 112, intensity: 88, presetId: 'mirror-chrome', texture: 4 },
    swatch: 'linear-gradient(150deg,#25272b 0%,#f9fafb 22%,#777d86 41%,#fff 54%,#34373c 78%,#dfe3e8)',
  },
  {
    description: 'Directional metallic grain with a satin aluminum reflection.',
    id: 'brushed-metal',
    label: 'Brushed metal',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 44, edgeWidth: 13, glintAngle: 8, intensity: 64, presetId: 'brushed-metal', texture: 58 },
    swatch: 'repeating-linear-gradient(92deg,#777 0 1px,#d9d9d9 1px 3px,#999 3px 4px)',
  },
  {
    description: 'Milky opal interference with a soft blue-to-rose color shift.',
    id: 'pearl-laminate',
    label: 'Pearl laminate',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 34, edgeWidth: 16, glintAngle: 36, intensity: 58, presetId: 'pearl-laminate', texture: 14 },
    swatch: 'radial-gradient(circle at 28% 26%,#fff 0%,#bde8ff 30%,#f7c8dd 62%,#fff5cf 100%)',
  },
  {
    description: 'Fine reflective particles suspended in a clear glossy laminate.',
    id: 'glitter-flake',
    label: 'Glitter flake',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 42, edgeWidth: 15, glintAngle: 64, intensity: 78, presetId: 'glitter-flake', texture: 88 },
    source: { license: 'MIT', name: 'HoloSticker', url: 'https://github.com/jal-co/holosticker' },
    swatch: 'radial-gradient(circle at 25% 32%,#fff 0 3%,transparent 4%),radial-gradient(circle at 70% 62%,#fff 0 2%,transparent 3%),linear-gradient(135deg,#724cff,#ff81bd,#55e6d2)',
  },
  {
    description: 'Microprismatic high-visibility film with a concentrated flash response.',
    id: 'retroreflective',
    label: 'Retroreflective',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 30, edgeWidth: 12, glintAngle: 92, intensity: 92, presetId: 'retroreflective', texture: 72 },
    swatch: 'radial-gradient(circle,#fff 0 9%,#aeb7c3 10% 24%,transparent 25%) 0 0/12px 12px,#697381',
  },
  {
    description: 'Translucent frosted vinyl with softened color and a pale clear edge.',
    id: 'clear-frost',
    label: 'Clear frost',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 26, edgeWidth: 18, glintAngle: 22, intensity: 34, presetId: 'clear-frost', texture: 52 },
    swatch: 'linear-gradient(135deg,rgba(255,255,255,.9),rgba(182,211,220,.58)),radial-gradient(circle,#fff 0 1px,transparent 1px)',
  },
  {
    description: 'Diffuse low-glare laminate with a dry, velvety surface response.',
    id: 'soft-touch',
    label: 'Soft touch',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 24, edgeWidth: 14, glintAngle: 40, intensity: 18, presetId: 'soft-touch', texture: 38 },
    swatch: 'linear-gradient(145deg,#27292d,#8d9299 48%,#34363a)',
  },
  {
    description: 'Selective high-gloss varnish that leaves the printed surface visible underneath.',
    id: 'spot-gloss',
    label: 'Spot gloss',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 28, edgeWidth: 13, glintAngle: 120, intensity: 68, presetId: 'spot-gloss', texture: 3 },
    swatch: 'linear-gradient(115deg,#30343a 0 38%,#fff 45%,#474c55 53% 100%)',
  },
  {
    description: 'A thick clear resin dome with rounded edge light and amplified depth.',
    id: 'epoxy-dome',
    label: 'Epoxy dome',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 82, edgeWidth: 19, glintAngle: 24, intensity: 86, presetId: 'epoxy-dome', texture: 2 },
    swatch: 'radial-gradient(circle at 28% 20%,#fff 0 7%,transparent 18%),linear-gradient(145deg,#98b9d4,#263f5c)',
  },
  {
    description: 'Pressed metallic foil with a restrained raised edge and tactile paper tooth.',
    id: 'embossed-foil',
    label: 'Embossed foil',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, depth: 68, edgeWidth: 12, glintAngle: 136, intensity: 72, presetId: 'embossed-foil', texture: 48 },
    swatch: 'linear-gradient(140deg,#5e441e,#f6dc91 30%,#9d772e 50%,#fff0b1 68%,#60451f)',
  },
  {
    description: 'A polished structural metal perimeter, microscopic seam, and recessed satin insert inspired by precision-manufactured emblems.',
    id: 'precision-metal-inset',
    label: 'Precision metal inset',
    settings: { ...DEFAULT_EDGE_ARCHITECTURE, bevelWidth: 18, borderColor: '#F4F2EC', depth: 78, edgeWidth: 10, glintAngle: 18, insetDepth: 72, intensity: 88, presetId: 'precision-metal-inset', seamWidth: 3, texture: 46 },
    swatch: 'linear-gradient(145deg,#111317 0 7%,#f8fafb 15%,#696e75 25%,#e9ecef 34%,#22262b 42% 70%,#aeb3b9 78%,#fff 88%,#4e535a 100%)',
  },
] as const;

export const DEFAULT_STICKER_FINISH: StickerFinishSettings = {
  ...STICKER_FINISH_PRESETS[0].settings,
};

export function stickerFinishSwatch(value?: Partial<StickerFinishSettings>): string {
  const finish = normalizeStickerFinish(value);
  return STICKER_FINISH_PRESETS.find(({ id }) => id === finish.presetId)?.swatch
    ?? STICKER_FINISH_PRESETS[0].swatch;
}

export function stickerFinishPalette(value?: Partial<StickerFinishSettings>): string[] {
  const finish = normalizeStickerFinish(value);
  if (finish.presetId === 'embossed-foil') return ['#5E441E', '#F6DC91', '#9D772E', '#FFF0B1', '#60451F'];
  if (finish.presetId === 'epoxy-dome') return ['#DDF1FF', '#98B9D4', '#263F5C', '#EAF7FF'];
  if (['mirror-chrome', 'brushed-metal', 'precision-metal-inset'].includes(finish.presetId)) {
    return ['#25272B', '#F9FAFB', '#777D86', '#FFFFFF', '#34373C', '#DFE3E8'];
  }
  if (['clear-frost', 'soft-touch', 'spot-gloss'].includes(finish.presetId)) {
    return ['#F7FAFC', '#AAB3BC', '#FFFFFF', '#66707A'];
  }
  const hue = finish.hueShift * 3.6;
  return [0, 58, 118, 188, 258, 324, 360].map((offset) => `hsl(${hue + offset} 88% 76%)`);
}

export function drawStickerFinishOverlay(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  bounds: { height: number; width: number; x: number; y: number },
  value?: Partial<StickerFinishSettings>,
  opacity = 1
): void {
  const finish = normalizeStickerFinish(value);
  if (finish.intensity <= 0 || opacity <= 0) return;
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const overlay = document.createElement('canvas');
  overlay.width = width;
  overlay.height = height;
  const overlayContext = overlay.getContext('2d');
  if (!overlayContext) return;

  overlayContext.drawImage(source, 0, 0, width, height);
  overlayContext.globalCompositeOperation = 'source-atop';
  const angle = finish.glintAngle * Math.PI / 180;
  const halfSpan = Math.abs(Math.cos(angle)) * width / 2 + Math.abs(Math.sin(angle)) * height / 2;
  const centerX = width / 2;
  const centerY = height / 2;
  const optical = overlayContext.createLinearGradient(
    centerX - Math.cos(angle) * halfSpan,
    centerY - Math.sin(angle) * halfSpan,
    centerX + Math.cos(angle) * halfSpan,
    centerY + Math.sin(angle) * halfSpan
  );
  const palette = stickerFinishPalette(finish);
  palette.forEach((color, index) => optical.addColorStop(index / Math.max(1, palette.length - 1), color));
  overlayContext.globalAlpha = Math.min(0.76, finish.intensity / 132);
  overlayContext.fillStyle = optical;
  overlayContext.fillRect(0, 0, width, height);

  const glint = overlayContext.createLinearGradient(0, height, width, 0);
  glint.addColorStop(0.34, 'rgba(255,255,255,0)');
  glint.addColorStop(0.5, 'rgba(255,255,255,0.96)');
  glint.addColorStop(0.66, 'rgba(255,255,255,0)');
  overlayContext.globalAlpha = finish.intensity / 190;
  overlayContext.fillStyle = glint;
  overlayContext.fillRect(0, 0, width, height);

  if (finish.texture > 0) {
    const texture = document.createElement('canvas');
    texture.width = 24;
    texture.height = 24;
    const textureContext = texture.getContext('2d');
    if (textureContext) {
      textureContext.fillStyle = 'rgba(255,255,255,0.78)';
      textureContext.fillRect(3, 4, 1, 1);
      textureContext.fillRect(17, 7, 1, 1);
      textureContext.fillRect(9, 18, 1, 1);
      textureContext.fillRect(22, 21, 1, 1);
      const pattern = overlayContext.createPattern(texture, 'repeat');
      if (pattern) {
        overlayContext.globalAlpha = finish.texture / 360;
        overlayContext.fillStyle = pattern;
        overlayContext.fillRect(0, 0, width, height);
      }
    }
  }

  overlayContext.globalAlpha = 1;
  overlayContext.globalCompositeOperation = 'source-over';
  context.save();
  context.globalAlpha = Math.max(0, Math.min(1, opacity));
  context.globalCompositeOperation = 'screen';
  context.drawImage(overlay, bounds.x, bounds.y, bounds.width, bounds.height);
  context.restore();
}

export function normalizeStickerFinish(value?: Partial<StickerFinishSettings>): StickerFinishSettings {
  const source = value ?? {};
  const presetCandidate = source.presetId;
  const presetId: StickerFinishSettings['presetId'] = presetCandidate === 'custom' || STICKER_FINISH_PRESETS.some(({ id }) => id === presetCandidate)
    ? presetCandidate as StickerFinishSettings['presetId']
    : DEFAULT_STICKER_FINISH.presetId;
  const clamp = (candidate: number | undefined, fallback: number, min: number, max: number) =>
    typeof candidate === 'number' && Number.isFinite(candidate)
      ? Math.max(min, Math.min(max, candidate))
      : fallback;

  return {
    bands: clamp(source.bands, DEFAULT_STICKER_FINISH.bands, 1, 20),
    bevelWidth: clamp(source.bevelWidth, DEFAULT_STICKER_FINISH.bevelWidth, 2, 32),
    borderColor: typeof source.borderColor === 'string' && /^#[0-9a-f]{6}$/i.test(source.borderColor)
      ? source.borderColor.toUpperCase()
      : DEFAULT_STICKER_FINISH.borderColor,
    curl: clamp(source.curl, DEFAULT_STICKER_FINISH.curl, 2, 25),
    cutTolerance: clamp(source.cutTolerance, DEFAULT_STICKER_FINISH.cutTolerance, 0, 12),
    depth: clamp(source.depth, DEFAULT_STICKER_FINISH.depth, 0, 100),
    edgeWidth: clamp(source.edgeWidth, DEFAULT_STICKER_FINISH.edgeWidth, 2, 32),
    glintAngle: clamp(source.glintAngle, DEFAULT_STICKER_FINISH.glintAngle, 0, 180),
    hueShift: clamp(source.hueShift, DEFAULT_STICKER_FINISH.hueShift, 0, 100),
    ink: clamp(source.ink, DEFAULT_STICKER_FINISH.ink, 0, 200),
    insetDepth: clamp(source.insetDepth, DEFAULT_STICKER_FINISH.insetDepth, 0, 100),
    intensity: clamp(source.intensity, DEFAULT_STICKER_FINISH.intensity, 0, 100),
    overlay: ['none', 'triangles', 'squares', 'stripes'].includes(source.overlay ?? '')
      ? source.overlay as StickerFinishSettings['overlay']
      : DEFAULT_STICKER_FINISH.overlay,
    pattern: ['linear', 'radial', 'patches'].includes(source.pattern ?? '')
      ? source.pattern as StickerFinishSettings['pattern']
      : DEFAULT_STICKER_FINISH.pattern,
    peelAmount: clamp(source.peelAmount, DEFAULT_STICKER_FINISH.peelAmount, 0, 100),
    peelDirection: ['top-left', 'top', 'top-right', 'right', 'bottom-right', 'bottom', 'bottom-left', 'left'].includes(source.peelDirection ?? '')
      ? source.peelDirection as StickerFinishSettings['peelDirection']
      : DEFAULT_STICKER_FINISH.peelDirection,
    presetId,
    relief: clamp(source.relief, DEFAULT_STICKER_FINISH.relief, 0, 100),
    seamWidth: clamp(source.seamWidth, DEFAULT_STICKER_FINISH.seamWidth, 0, 12),
    shadow: clamp(source.shadow, DEFAULT_STICKER_FINISH.shadow, 0, 100),
    texture: clamp(source.texture, DEFAULT_STICKER_FINISH.texture, 0, 100),
  };
}

