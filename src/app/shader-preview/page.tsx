import ImageEffectPreviewCapture from '@/components/ImageEffectPreviewCapture';
import ShaderPreviewCapture from '@/components/ShaderPreviewCapture';
import { isDesignLabImageEffectId } from '@/lib/designLabImageEffects';

import type { Metadata } from 'next';

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: 'Shader preview capture',
};

export default async function ShaderPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ diagnostics?: string; imageEffect?: string; live?: string; materialId?: string }>;
}) {
  const { diagnostics, imageEffect, live, materialId = 'holo-cloth-silk' } = await searchParams;
  if (isDesignLabImageEffectId(imageEffect)) return <ImageEffectPreviewCapture effectId={imageEffect} />;
  return <ShaderPreviewCapture diagnostics={diagnostics === '1'} livePlayback={live === '1'} materialId={materialId} />;
}
