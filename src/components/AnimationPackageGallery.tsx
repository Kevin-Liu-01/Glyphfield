'use client';

import { T } from 'gt-next';
import { memo, useEffect, useMemo, useRef, useState } from 'react';

import { useMountEffect } from '@/hooks/useMountEffect';
import { resolveTimeline } from '@/lib/animation';
import {
  renderFrame,
  type AnimationPackageId,
  type RenderConfig,
  type StudioSource,
} from '@/lib/renderFrame';
import type { StudioSettings } from '@/lib/studio';

type AnimationPackageOption = {
  description: string;
  id: AnimationPackageId;
  label: string;
  textOnly?: boolean;
};

export const ANIMATION_PACKAGES: readonly AnimationPackageOption[] = [
  { id: 'morph-fade', label: 'Morph fade', description: 'The frames blur and fade into each other.' },
  { id: 'type-delete', label: 'Type / delete', description: 'Deletes the text one character at a time, then types the next frame.', textOnly: true },
  { id: 'crossfade', label: 'Crossfade', description: 'One frame fades into the next.' },
  { id: 'scale-fade', label: 'Scale fade', description: 'Both frames shrink a little as they fade.' },
  { id: 'slide-fade', label: 'Slide fade', description: 'The frames slide left as they fade.' },
  { id: 'rise-fade', label: 'Rise fade', description: 'The frames rise as they fade.' },
  { id: 'zoom-through', label: 'Zoom through', description: 'Both frames grow as they fade.' },
  { id: 'blur-swipe', label: 'Blur swipe', description: 'The frames swipe right with a motion blur.' },
  { id: 'flip-fade', label: 'Flip fade', description: 'The old frame narrows to a line and the new one widens from it.' },
  { id: 'spring-pop', label: 'Spring pop', description: 'The new frame pops in and overshoots slightly.' },
  { id: 'rotate-fade', label: 'Rotate fade', description: 'The frames turn slightly as they fade.' },
  { id: 'drift-fade', label: 'Drift fade', description: 'The frames drift diagonally as they fade.' },
];

export function animationPackagePresentation(packageId: AnimationPackageId): AnimationPackageOption {
  return ANIMATION_PACKAGES.find(({ id }) => id === packageId) ?? {
    description: 'A transition between two frames.',
    id: packageId,
    label: packageId.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' '),
  };
}

const PREVIEW_WIDTH = 220;
const PREVIEW_HEIGHT = 124;
const PREVIEW_HOLD_MS = 420;
const PREVIEW_TRANSITION_MS = 620;
const PREVIEW_FRAME_INTERVAL = 1000 / 14;

type PreviewSubscriber = (timestamp: number) => void;
const previewSubscribers = new Set<PreviewSubscriber>();
let previewAnimationFrame = 0;
let previousPreviewFrame = 0;

function tickPreviews(timestamp: number) {
  if (timestamp - previousPreviewFrame >= PREVIEW_FRAME_INTERVAL) {
    previousPreviewFrame = timestamp;
    previewSubscribers.forEach((subscriber) => subscriber(timestamp));
  }
  previewAnimationFrame = previewSubscribers.size > 0
    ? requestAnimationFrame(tickPreviews)
    : 0;
}

function subscribeToPreviewFrames(subscriber: PreviewSubscriber) {
  previewSubscribers.add(subscriber);
  if (previewAnimationFrame === 0) {
    previewAnimationFrame = requestAnimationFrame(tickPreviews);
  }
  return () => {
    previewSubscribers.delete(subscriber);
    if (previewSubscribers.size === 0 && previewAnimationFrame !== 0) {
      cancelAnimationFrame(previewAnimationFrame);
      previewAnimationFrame = 0;
    }
  };
}

export const AnimationPackagePreview = memo(function AnimationPackagePreview({
  animate,
  packageId,
  settings,
}: {
  animate: boolean;
  packageId: AnimationPackageId;
  settings: StudioSettings;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewActiveRef = useRef(false);
  const [visible, setVisible] = useState(false);

  const sources = useMemo<readonly StudioSource[]>(() => [
    {
      foreground: settings.foreground,
      fontSize: 42,
      fontWeight: 650,
      id: 'preview-form',
      kind: 'text',
      text: 'FORM',
    },
    {
      foreground: settings.foreground,
      fontSize: 42,
      fontWeight: 650,
      id: 'preview-flow',
      kind: 'text',
      text: 'FLOW',
    },
  ], [settings.foreground]);
  const config = useMemo<RenderConfig>(() => ({
    alignX: 0,
    alignY: 0,
    background: settings.background,
    backgroundAngle: settings.backgroundAngle,
    backgroundSecondary: settings.backgroundSecondary,
    backgroundStyle: settings.backgroundStyle === 'solid' ? 'solid' : 'gradient',
    backgroundTransition: settings.backgroundTransition,
    bezier: settings.bezier,
    blur: Math.max(7, Math.min(18, settings.blur)),
    fit: 'contain',
    fontSize: 42,
    fontWeight: 650,
    foreground: settings.foreground,
    height: PREVIEW_HEIGHT,
    packageId,
    scale: 1,
    width: PREVIEW_WIDTH,
  }), [packageId, settings]);

  useMountEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const workspaces = [
      container.closest<HTMLElement>('.studio-workspace-panel'),
      container.closest<HTMLElement>('.studio-workspace-layer'),
      container.closest<HTMLElement>('.studio-project-workspace-layer'),
    ].filter((workspace): workspace is HTMLElement => workspace !== null);
    let intersecting = false;
    const syncVisibility = () => {
      const nextVisible = intersecting
        && document.visibilityState !== 'hidden'
        && workspaces.every((workspace) => !workspace.hidden && workspace.dataset.active !== 'false');
      previewActiveRef.current = nextVisible;
      setVisible((current) => current === nextVisible ? current : nextVisible);
    };
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry?.isIntersecting ?? false;
      syncVisibility();
    }, { rootMargin: '120px' });
    observer.observe(container);
    const workspaceObserver = workspaces.length > 0
      ? new MutationObserver(syncVisibility)
      : null;
    workspaces.forEach((workspace) => workspaceObserver?.observe(workspace, {
      attributeFilter: ['data-active', 'hidden'], attributes: true,
    }));
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      previewActiveRef.current = false;
      observer.disconnect();
      workspaceObserver?.disconnect();
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  });

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d', { alpha: false });
    if (!canvas || !context) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draw = (timestamp: number) => {
      if (!previewActiveRef.current) return;
      context.clearRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
      renderFrame(
        context,
        sources,
        config,
        resolveTimeline(reducedMotion ? PREVIEW_HOLD_MS + PREVIEW_TRANSITION_MS * 0.55 : timestamp, {
          holdMs: PREVIEW_HOLD_MS,
          itemCount: sources.length,
          transitionMs: PREVIEW_TRANSITION_MS,
        })
      );
    };

    draw(performance.now());
    if (reducedMotion || !animate) return;
    return subscribeToPreviewFrames(draw);
  }, [animate, config, sources, visible]);

  return (
    <div
      className='animation-package-preview relative overflow-hidden bg-black'
      data-preview-motion={animate ? 'running' : 'static'}
      ref={containerRef}
    >
      <canvas
        aria-hidden='true'
        className='block size-full'
        height={PREVIEW_HEIGHT}
        ref={canvasRef}
        width={PREVIEW_WIDTH}
      />
      {!visible ? <span aria-hidden='true' className='absolute inset-0 animate-pulse bg-muted' /> : null}
    </div>
  );
}, (previous, next) => (
  previous.animate === next.animate
  && previous.packageId === next.packageId
  && previous.settings.background === next.settings.background
  && previous.settings.backgroundAngle === next.settings.backgroundAngle
  && previous.settings.backgroundSecondary === next.settings.backgroundSecondary
  && previous.settings.backgroundStyle === next.settings.backgroundStyle
  && previous.settings.backgroundTransition === next.settings.backgroundTransition
  && previous.settings.bezier.length === next.settings.bezier.length
  && previous.settings.bezier.every((value, index) => value === next.settings.bezier[index])
  && previous.settings.blur === next.settings.blur
  && previous.settings.foreground === next.settings.foreground
));

export default function AnimationPackageGallery({
  animatePreviews = true,
  compact = false,
  hasImageSources,
  layout = 'grid',
  onSelect,
  selectedId,
  settings,
}: {
  animatePreviews?: boolean;
  compact?: boolean;
  hasImageSources: boolean;
  layout?: 'grid' | 'sidebar';
  onSelect: (id: AnimationPackageId) => void;
  selectedId: AnimationPackageId;
  settings: StudioSettings;
}) {
  return (
    <div className={`animation-package-gallery animation-package-gallery-${layout} ${compact ? 'is-compact' : ''}`}>
      {ANIMATION_PACKAGES.map((option) => {
        const disabled = Boolean(option.textOnly && hasImageSources);
        const selected = selectedId === option.id;
        return (
          <button
            aria-label={`Use ${option.label} animation`}
            aria-pressed={selected}
            className='animation-package-card min-w-0 overflow-hidden border border-border bg-background text-left transition-colors hover:border-foreground disabled:cursor-not-allowed disabled:opacity-40 aria-pressed:border-foreground aria-pressed:ring-1 aria-pressed:ring-foreground'
            disabled={disabled}
            key={option.id}
            onClick={() => onSelect(option.id)}
            title={disabled ? 'This transition works only when every frame is text.' : option.description}
            type='button'
          >
            <AnimationPackagePreview
              animate={animatePreviews}
              packageId={option.id}
              settings={settings}
            />
            <span className={`block ${compact ? 'p-1.5' : 'p-2.5'}`}>
              <span className='flex min-w-0 items-center gap-2'>
                <span className={`min-w-0 flex-1 truncate font-semibold ${compact ? 'text-[9px]' : 'text-[11px]'}`}><T>{option.label}</T></span>
                {selected ? <span aria-hidden='true' className='size-1.5 shrink-0 bg-foreground' /> : null}
              </span>
              {compact ? null : (
                <span className='mt-1 block text-[10px] leading-4 text-muted-foreground'><T>{option.description}</T></span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
