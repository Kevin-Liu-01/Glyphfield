'use client';

// Picker thumbnails for Design Lab image effects: one effect at its default
// settings over the effect source picture, through the same processor and
// compositing as an Effect layer (the layers beneath, then the effect's
// output on top). scripts/capture-shader-previews.mjs saves the canvas.
import { useEffect, useRef } from 'react';

import { designLabImageEffectPalette } from '@/lib/designLabImageEffects';
import type { ShaderEffectProcessor } from '@/lib/shaderEffectProcessor';

/** Twice the picker's 80 × 60 thumbnail. */
const WIDTH = 160;
const HEIGHT = 120;
/** The library thumbnails' capture time. */
const CAPTURE_SECONDS = 1.6;
/** Ink, accent and paper, the brand colours an Effect layer's colour settings start from. */
const PALETTE = designLabImageEffectPalette(['#101820', '#FF5A1F', '#F4F1EA']);

declare global {
  interface Window {
    glyphfieldImageEffectPreview?: { ready: () => Promise<void> };
  }
}

function canvasContext(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D {
  const context = canvas?.getContext('2d');
  if (!context) throw new Error('Canvas rendering is unavailable. Try a smaller canvas or another browser.');
  return context;
}

export default function ImageEffectPreviewCapture({ effectId }: { effectId: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let disposed = false;
    let processor: ShaderEffectProcessor | undefined;
    const ready = (async () => {
      const [{ createShaderEffectProcessor }, { SHADER_EFFECT_SOURCE_IMAGE }] = await Promise.all([
        import('@/lib/shaderEffectProcessor'),
        import('@/lib/shaderEffectsRenderer'),
      ]);
      const image = new Image();
      image.src = SHADER_EFFECT_SOURCE_IMAGE;
      await image.decode();
      const source = document.createElement('canvas');
      source.width = WIDTH;
      source.height = HEIGHT;
      canvasContext(source).drawImage(image, 0, 0, WIDTH, HEIGHT);
      processor = await createShaderEffectProcessor(effectId);
      if (disposed) {
        processor.dispose();
        return;
      }
      // Effects with a compute pass (the blurs, Glow, Film Stock and a few
      // more) read the previous frame's pixels, so a canvas shows their
      // result from its second frame. Capture that frame.
      await processor.process(source, {}, CAPTURE_SECONDS, PALETTE);
      const output = await processor.process(source, {}, CAPTURE_SECONDS, PALETTE);
      const canvas = canvasRef.current;
      const context = canvasContext(canvas);
      context.drawImage(source, 0, 0);
      context.drawImage(output, 0, 0, WIDTH, HEIGHT);
      context.canvas.dataset.ready = 'true';
    })();
    window.glyphfieldImageEffectPreview = { ready: () => ready };
    return () => {
      disposed = true;
      processor?.dispose();
    };
  }, [effectId]);
  return (
    <main data-testid='image-effect-preview-capture'>
      <canvas data-image-effect={effectId} height={HEIGHT} ref={canvasRef} width={WIDTH} />
    </main>
  );
}
