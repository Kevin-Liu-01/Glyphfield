import type { CompositionEffectSettings } from './compositionEffects';

/** A converter's settings, plus the settings object of a Shaders.com image effect when the layer uses one. */
type EffectSettings = CompositionEffectSettings & { effectProps?: unknown };
type EffectPresentation = { opacity: number; settings: EffectSettings };
type EffectPreview = { opacity?: number; settings?: Partial<EffectSettings> };

/** An image effect's settings are an object and a preview holds its own copy, so those compare by content. */
function sameSetting(preview: unknown, committed: unknown): boolean {
  if (preview === committed) return true;
  return typeof preview === 'object' && preview !== null && JSON.stringify(preview) === JSON.stringify(committed);
}

/** A checkpoint must not attach transient converter pixels to a committed recipe. */
export function assertCompositionEffectCaptureReady(
  layers: readonly (EffectPresentation & { id: string })[],
  visibleIds: ReadonlySet<string>,
  previews: ReadonlyMap<string, EffectPreview>
): void {
  const editing = layers.some((layer) => {
    if (!visibleIds.has(layer.id)) return false;
    const preview = previews.get(layer.id);
    if (!preview) return false;
    return (preview.opacity !== undefined && preview.opacity !== layer.opacity)
      || Object.entries(preview.settings ?? {}).some(([key, value]) => (
        !sameSetting(value, layer.settings[key as keyof EffectSettings])
      ));
  });
  if (editing) throw new Error('Finish editing the converter control before capturing its updated appearance.');
}

/** Live previews may be transient; capture always resolves the saved recipe. */
export function resolveCompositionEffectPreview(
  layer: EffectPresentation,
  preview: EffectPreview | undefined,
  capturing = false
): EffectPresentation {
  if (capturing || !preview) return layer;
  return {
    opacity: preview.opacity ?? layer.opacity,
    settings: preview.settings ? { ...layer.settings, ...preview.settings } : layer.settings,
  };
}
