/**
 * Runs one Shaders.com image effect (a component that needs a child image) over pixels the
 * host supplies, such as the composition beneath a Design Lab Effect layer. Browser only.
 * Each call copies the source canvas straight into the effect's GPU texture and renders one
 * frame, so a call costs about as much as drawing the canvas once.
 */
import { getWebGPUSupport } from 'shaders/core';
import { DEFAULT_LIVE_MATERIAL_SETTINGS } from './liveMaterials';
import { SHADER_EFFECTS, getShaderEffect, type ShaderEffect, type ShaderEffectProps } from './shaderEffects';
import type { ShaderEffectPalette } from './shaderEffectsProps';
import { CANVAS_SOURCE, createShaderEffectsRenderer } from './shaderEffectsRenderer';

/** Effects that transform an image; these belong in Effect layers, not the material library. */
export const SHADER_IMAGE_EFFECTS: readonly ShaderEffect[] = SHADER_EFFECTS.filter((effect) => effect.requiresChild);

export function isShaderImageEffect(id: string): boolean {
  return getShaderEffect(id)?.requiresChild === true;
}

export type ShaderEffectProcessor = {
  /**
   * Renders the effect over `source` at its pixel size. `palette` seeds the
   * effect's colour props, as a shader layer's colours do. Returns the
   * processor's own canvas: copy it before the next call.
   */
  process: (source: HTMLCanvasElement, effectProps: ShaderEffectProps, timeSeconds?: number, palette?: ShaderEffectPalette) => Promise<HTMLCanvasElement>;
  dispose: () => void;
};

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export async function createShaderEffectProcessor(effectId: string): Promise<ShaderEffectProcessor> {
  if (!isShaderImageEffect(effectId)) throw new Error(`${effectId} is not an image effect.`);
  const { supported } = await getWebGPUSupport();
  if (!supported) throw new Error('This effect needs a browser and device with WebGPU.');
  const gpu = document.createElement('canvas');
  const output = document.createElement('canvas');
  const outputContext = output.getContext('2d');
  if (!outputContext) throw new Error('Canvas rendering is unavailable. Try a smaller canvas or another browser.');
  let adapter: Awaited<ReturnType<typeof createShaderEffectsRenderer>> | null = null;
  let size = '';
  let lastTime = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let disposed = false;

  async function render(source: HTMLCanvasElement, effectProps: ShaderEffectProps, timeSeconds: number, palette?: ShaderEffectPalette) {
    if (disposed) throw new Error('The effect processor was disposed.');
    const width = Math.max(1, source.width);
    const height = Math.max(1, source.height);
    const settings = { ...DEFAULT_LIVE_MATERIAL_SETTINGS, ...palette, effectProps };
    if (!adapter) {
      const created = await createShaderEffectsRenderer(gpu, effectId, settings, CANVAS_SOURCE, width / height);
      if (disposed) {
        created.dispose();
        throw new Error('The effect processor was disposed.');
      }
      adapter = created;
    }
    const { setSource } = adapter;
    if (!setSource) throw new Error(`${effectId} cannot read the layers beneath it.`);
    const nextSize = `${width}x${height}`;
    if (nextSize !== size) {
      size = nextSize;
      // Resolution scale 1/dpr makes the backing store exactly the source's pixel size.
      adapter.renderer.setResolutionScale(1 / Math.min(window.devicePixelRatio || 1, 2));
      adapter.renderer.resize(width, height);
      await nextFrame();
      adapter.renderer.stopAnimation();
    }
    adapter.update(settings, 1, width / height);
    setSource(source);
    // The frame copies `source` into its texture, renders and submits. The copy
    // below is queued after that work, so nothing waits for the GPU here.
    await adapter.renderer.renderSyntheticFrame(Math.max(0, timeSeconds - lastTime), { waitForGpu: false });
    lastTime = Math.max(lastTime, timeSeconds);
    if (adapter.renderer.getFailureReason()) throw new Error('WebGPU could not render this effect.');
    if (output.width !== gpu.width || output.height !== gpu.height) { output.width = gpu.width; output.height = gpu.height; }
    outputContext!.clearRect(0, 0, output.width, output.height);
    outputContext!.drawImage(gpu, 0, 0);
    return output;
  }

  return {
    // Calls are serialised: one upstream renderer, one source texture.
    process: (source, effectProps, timeSeconds = 0, palette) => {
      const result = queue.then(() => render(source, effectProps, timeSeconds, palette));
      queue = result.catch(() => undefined);
      return result;
    },
    dispose: () => {
      disposed = true;
      adapter?.dispose();
    },
  };
}
