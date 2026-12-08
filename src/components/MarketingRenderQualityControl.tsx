'use client';

import StudioSelect from '@/components/ui/StudioSelect';
import { useLandingRenderQuality } from '@/hooks/useLandingRenderQuality';
import { landingRenderQualityStore, parseLandingRenderQualityMode } from '@/lib/landingRenderQuality';

const QUALITY_OPTIONS = [
  { label: 'Auto', value: 'auto' },
  { label: 'High', value: 'high' },
  { label: 'Low', value: 'low' },
] as const;

export default function MarketingRenderQualityControl({ className = '' }: { className?: string }) {
  const { mode, quality } = useLandingRenderQuality();
  return (
    <div className={`marketing-render-quality ${className}`} data-render-quality={quality}>
      <span>Demo quality</span>
      <StudioSelect
        ariaLabel='Landing demo render quality'
        onValueChange={(value) => landingRenderQualityStore.setMode(parseLandingRenderQualityMode(value))}
        options={QUALITY_OPTIONS}
        title='Applies to the demos on this page. Auto lowers the resolution when frames run slow and raises it again when they recover. High and Low keep one setting. Studio work and exports do not change.'
        value={mode}
      />
      <output aria-live='polite'>{quality === 'high' ? 'High resolution' : 'Lower GPU use'}</output>
    </div>
  );
}
