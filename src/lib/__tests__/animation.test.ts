import { describe, expect, it } from 'vitest';

import {
  advancePlaybackTime,
  animationTimelineChanged,
  cubicBezierAt,
  resolveAnimationPreviewResolution,
  resolveBezierControlPoint,
  resolveAnchor,
  resolveTimeline,
  shouldRenderAnimationPreview,
} from '../animation';

describe('animation playback decisions', () => {
  it('advances, loops, and stops the playhead deterministically', () => {
    expect(advancePlaybackTime({
      currentTimeMs: 900,
      durationMs: 1_000,
      elapsedMs: 100,
      loop: true,
      playbackRate: 2,
    })).toEqual({ stopped: false, timeMs: 100 });
    expect(advancePlaybackTime({
      currentTimeMs: 900,
      durationMs: 1_000,
      elapsedMs: 100,
      loop: false,
      playbackRate: 2,
    })).toEqual({ stopped: true, timeMs: 1_000 });
    expect(advancePlaybackTime({
      currentTimeMs: 400,
      durationMs: 0,
      elapsedMs: 100,
      loop: false,
      playbackRate: 1,
    })).toEqual({ stopped: false, timeMs: 400 });
  });

  it('syncs only changed timeline indices', () => {
    expect(animationTimelineChanged({ index: 1, nextIndex: 2 }, { index: 0, nextIndex: 1 })).toBe(true);
    expect(animationTimelineChanged({ index: 1, nextIndex: 2 }, { index: 1, nextIndex: 2 })).toBe(false);
  });

  it('skips hidden and premature frames while preserving animated content', () => {
    const base = {
      compositedBackgroundIsAnimated: false,
      contentIsAnimated: false,
      currentSourceId: 'a',
      frameIsDue: true,
      pageVisible: true,
      previewDirty: false,
      previousSourceId: 'a',
    };
    expect(shouldRenderAnimationPreview(base)).toBe(false);
    expect(shouldRenderAnimationPreview({ ...base, contentIsAnimated: true })).toBe(true);
    expect(shouldRenderAnimationPreview({ ...base, compositedBackgroundIsAnimated: true })).toBe(true);
    expect(shouldRenderAnimationPreview({ ...base, pageVisible: false, previewDirty: true })).toBe(false);
    expect(shouldRenderAnimationPreview({ ...base, frameIsDue: false, previewDirty: true })).toBe(false);
  });

  it('budgets interactive preview pixels to the visible canvas without changing export dimensions', () => {
    expect(resolveAnimationPreviewResolution({
      devicePixelRatio: 2,
      logicalHeight: 1_080,
      logicalWidth: 1_920,
      maxPixelCount: 1_000_000,
      viewportHeight: 450,
      viewportWidth: 800,
    })).toEqual({ height: 750, width: 1_333 });

    expect(resolveAnimationPreviewResolution({
      devicePixelRatio: 1,
      logicalHeight: 300,
      logicalWidth: 1_000,
      maxPixelCount: 360_000,
      viewportHeight: 141,
      viewportWidth: 471,
    })).toEqual({ height: 141, width: 470 });
  });
});

describe('cubicBezierAt', () => {
  it('preserves exact endpoints and accelerates the material curve', () => {
    const curve = [0.4, 0, 0.2, 1] as const;

    expect(cubicBezierAt(0, curve)).toBe(0);
    expect(cubicBezierAt(1, curve)).toBe(1);
    expect(cubicBezierAt(0.5, curve)).toBeGreaterThan(0.7);
  });
});

describe('resolveBezierControlPoint', () => {
  it.each([
    { expected: [0, 0], pointer: [0.1, 0.9] },
    { expected: [0.5, 0.5], pointer: [0.5, 0.5] },
    { expected: [1, 1], pointer: [0.9, 0.1] },
    { expected: [0, 2], pointer: [-0.5, -1] },
    { expected: [1, -1], pointer: [1.5, 2] },
  ])('maps and clamps $pointer to $expected', ({ expected, pointer }) => {
    expect(resolveBezierControlPoint(pointer[0], pointer[1])).toEqual(expected);
  });
});

describe('resolveTimeline', () => {
  it('keeps hold and transition phases on one deterministic playhead', () => {
    const timing = { itemCount: 3, holdMs: 1250, transitionMs: 240 };

    expect(resolveTimeline(0, timing)).toMatchObject({ index: 0, phase: 'hold' });
    expect(resolveTimeline(1249, timing)).toMatchObject({ index: 0, phase: 'hold' });
    expect(resolveTimeline(1250, timing)).toMatchObject({
      index: 0,
      nextIndex: 1,
      phase: 'transition',
    });
    expect(resolveTimeline(1490, timing)).toMatchObject({ index: 1, phase: 'hold' });
  });

  it('does not reserve transition time for a single state', () => {
    const timing = { itemCount: 1, holdMs: 1250, transitionMs: 240 };

    expect(resolveTimeline(1249, timing)).toMatchObject({ phase: 'hold' });
  });
});

describe('resolveAnchor', () => {
  it('uses the true canvas center without a post-transition correction', () => {
    expect(resolveAnchor(1000, 300, 0, 0)).toEqual({ x: 500, y: 150 });
    expect(resolveAnchor(1000, 300, 1, -1)).toEqual({ x: 1000, y: 0 });
  });
});
