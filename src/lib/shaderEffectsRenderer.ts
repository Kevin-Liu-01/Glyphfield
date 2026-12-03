/** Browser-only adapter. Each upstream component is imported only when selected. */
import { createGpuUniformsMap, getNaturalSize, rootPassthrough, shaderRendererGPU, type GpuShaderDefinition } from 'shaders/core';
import { shaderEffectsLoaders } from './shaderEffectsLoaders.generated';
import { getShaderEffect, type ShaderEffect } from './shaderEffects';
import { shaderEffectRenderProps } from './shaderEffectsProps';
import { normalizeHexOrFallback } from './color';
import type { LiveMaterialSettings } from './liveMaterials';

/**
 * The picture filters show without an image of their own: the picker
 * thumbnails, and older documents that apply an image effect as a shader
 * layer, whose tones map through the active palette.
 */
export const SHADER_EFFECT_SOURCE_IMAGE = '/shader-effects-source.svg';

function paletteMapColors(settings: LiveMaterialSettings) {
  return { colorLow: normalizeHexOrFallback(settings.colorA, '#000000'), colorMid: normalizeHexOrFallback(settings.colorB, '#808080'), colorHigh: normalizeHexOrFallback(settings.colorC, '#FFFFFF') };
}

function samePalette(left: LiveMaterialSettings, right: LiveMaterialSettings): boolean {
  return left.colorA === right.colorA && left.colorB === right.colorB && left.colorC === right.colorC;
}

type GpuFragmentParams = Parameters<GpuShaderDefinition['fragment']>[0];
type GpuMediaTexture = ReturnType<GpuFragmentParams['createMediaTexture']>;

/** ImageTexture's mip chain, so sampling matches an image upstream loads itself. */
function mipLevels(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(width, height))) + 1;
}

/**
 * Upstream's ImageTexture fed from a canvas instead of a URL. Before each frame
 * renders, the latest canvas is copied into the texture the node samples
 * (copyExternalImageToTexture), so no image is encoded, fetched or decoded.
 * Sampling, fit and decode stay upstream's own; its URL loader sees no URL.
 */
function canvasImageTexture(image: GpuShaderDefinition) {
  let source: HTMLCanvasElement | null = null;
  let version = 0;
  const definition: GpuShaderDefinition = {
    ...image,
    fragment: (params: GpuFragmentParams) => image.fragment({
      ...params,
      getCpuValue: (prop) => prop === 'url' ? '' : params.getCpuValue(prop),
      // ImageTexture registers its one sampled texture here. Its own 1×1
      // placeholder stays unused; the node samples this slot instead.
      registerMediaTexture: () => {
        const make = (width: number, height: number): GpuMediaTexture => params.createMediaTexture({ height, label: 'ImageTexture', mipLevelCount: mipLevels(width, height), width });
        let texture = make(1, 1);
        let written = -1;
        // Only the composition that renders writes, right before its frame.
        params.onBeforeRender(() => {
          if (!source || written === version) return;
          written = version;
          if (texture.width !== source.width || texture.height !== source.height) {
            const previous = texture;
            texture = make(source.width, source.height);
            previous.destroy();
          }
          texture.write(source);
          texture.generateMipmaps();
        });
        params.onCleanup(() => texture.destroy());
        return params.registerMediaTexture(() => texture.texture);
      },
    }),
  };
  return {
    definition,
    /** The canvas the next frame samples. Its pixels are read when that frame renders. */
    setSource(canvas: HTMLCanvasElement) {
      source = canvas;
      version += 1;
    },
  };
}

/** Pass as `sourceImage` to feed an image effect from a canvas through `setSource`. */
export const CANVAS_SOURCE = Symbol('canvas source');

/** The image an effect or ImageTexture loads. Upstream decodes data/blob URLs and rasterises the SVG sample itself. */
function sourceImageUrl(effect: ShaderEffect, sourceImage: string | undefined): string | undefined {
  return effect.requiresChild || effect.component === 'ImageTexture' ? sourceImage || SHADER_EFFECT_SOURCE_IMAGE : undefined;
}

/**
 * Builds one upstream renderer. Renderers share upstream's page-wide default
 * GPU device; call only after the host has confirmed WebGPU support. With
 * `CANVAS_SOURCE`, an image effect samples the canvas last passed to
 * `setSource`, such as the layers beneath a Design Lab Effect layer.
 */
export async function createShaderEffectsRenderer(canvas: HTMLCanvasElement, id: string, settings: LiveMaterialSettings, sourceImage: string | typeof CANVAS_SOURCE | undefined, aspect: number) {
  const effect = getShaderEffect(id);
  if (!effect) throw new Error('Unknown Shaders.com material.');
  const load = shaderEffectsLoaders[effect.component as keyof typeof shaderEffectsLoaders];
  const definition = (await load()).default as GpuShaderDefinition;
  const canvasSource = sourceImage === CANVAS_SOURCE;
  const imageUrl = canvasSource ? undefined : sourceImageUrl(effect, sourceImage);
  const paletteMapped = effect.requiresChild && !sourceImage;
  const [image, paletteMap] = await Promise.all([
    effect.requiresChild ? shaderEffectsLoaders.ImageTexture() : undefined,
    paletteMapped ? shaderEffectsLoaders.GradientMap() : undefined,
  ]);
  const renderer = shaderRendererGPU();
  try {
    await renderer.initialize({ canvas, observeElement: false });
    renderer.stopAnimation();
    const failure = renderer.getFailureReason();
    if (failure) throw new Error(`WebGPU unavailable (${failure}).`);
    renderer.registerNode('root', rootPassthrough.fragment, null, null, {}, rootPassthrough);
    const register = (nodeId: string, def: GpuShaderDefinition, parent: string, values: Record<string, unknown>, order = 0) => {
      const defaults = Object.fromEntries(Object.entries(def.props).map(([key, prop]) => [key, prop.default]));
      renderer.registerNode(nodeId, def.fragment, parent, { blendMode: 'normal', opacity: 1, renderOrder: order }, createGpuUniformsMap(def, { ...defaults, ...values }, nodeId), def);
    };
    const props = shaderEffectRenderProps(id, settings, aspect);
    register('effect', definition, 'root', effect.component === 'ImageTexture' ? { ...props, url: imageUrl, objectFit: 'cover' } : props);
    // Filters without an image read a structured sample mapped onto the brand palette.
    if (paletteMap) register('palette-map', paletteMap.default as GpuShaderDefinition, 'effect', { palette: 'custom', speed: 0, ...paletteMapColors(settings) });
    const hostImage = image && canvasSource ? canvasImageTexture(image.default as GpuShaderDefinition) : undefined;
    if (image) register('source', hostImage?.definition ?? image.default as GpuShaderDefinition, paletteMap ? 'palette-map' : 'effect', { url: imageUrl ?? '', objectFit: 'cover' });
    if (effect.component === 'DisplacementMap') {
      const { default: noise } = await shaderEffectsLoaders.SimplexNoise();
      register('displacement', noise, 'root', { scale: 3 }, -1);
      renderer.updateNodeMetadata('displacement', { visible: false });
      renderer.updateUniformValue('effect', 'source', 'displacement');
    }
    renderer.stopAnimation();
    let previous = props;
    let previousSettings = settings;
    let previousAspect = aspect;
    let previousScale: number | undefined;
    return {
      renderer,
      setSource: hostImage?.setSource,
      assetsReady: () => !imageUrl || !!getNaturalSize(imageUrl),
      /** Applies changed uniforms only; settings arrive as new objects on every host render. */
      update(next: LiveMaterialSettings, scale: number, nextAspect: number) {
        const paletteChanged = !samePalette(next, previousSettings);
        if (next.effectProps !== previousSettings.effectProps || paletteChanged || nextAspect !== previousAspect) {
          const values = shaderEffectRenderProps(id, next, nextAspect);
          for (const [key, value] of Object.entries(values)) {
            if (definition.props[key] && JSON.stringify(previous[key]) !== JSON.stringify(value)) renderer.updateUniformValue('effect', key, value);
          }
          if (paletteMap && paletteChanged) Object.entries(paletteMapColors(next)).forEach(([key, value]) => renderer.updateUniformValue('palette-map', key, value));
          previous = values;
          previousSettings = next;
          previousAspect = nextAspect;
        }
        if (scale === previousScale) return;
        previousScale = scale;
        renderer.updateNodeMetadata('effect', { transform: { scale, offsetX: 0, offsetY: 0, rotation: 0, anchorX: 0.5, anchorY: 0.5, edges: props.surface === 'shape' ? 'transparent' : 'mirror' } });
      },
      dispose: () => renderer.cleanup(),
    };
  } catch (error) {
    renderer.cleanup();
    throw error;
  }
}
