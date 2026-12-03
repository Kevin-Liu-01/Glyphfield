// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';
import { useTimelineFollow } from '../useTimelineFollow';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const AXIS_INSET = 10;
const GRACE_MS = 1_500;

type FollowConfig = {
  contentWidth: number;
  disabled: boolean;
  initialLeft: number;
  isPlaying: boolean;
  totalMs: number;
  width: number;
};

type FollowStep =
  | { timeMs: number; type: 'tick' | 'seek' }
  | { type: 'wheel' }
  | { type: 'keydown' }
  | { type: 'pointerdown' }
  | { type: 'pointerup' }
  | { type: 'scroll' }
  | { milliseconds: number; type: 'clock' };

/** Mostly the playing, enabled, overflowing timelines the follow logic acts on. */
const configArb: fc.Arbitrary<FollowConfig> = fc.record({
  contentWidth: fc.integer({ max: 6_000, min: 0 }),
  disabled: fc.oneof({ arbitrary: fc.constant(false), weight: 4 }, { arbitrary: fc.constant(true), weight: 1 }),
  initialLeft: fc.double({ max: 1, min: 0, noNaN: true }),
  isPlaying: fc.oneof({ arbitrary: fc.constant(true), weight: 4 }, { arbitrary: fc.constant(false), weight: 1 }),
  totalMs: fc.oneof({ arbitrary: fc.integer({ max: 120_000, min: 1 }), weight: 6 }, { arbitrary: fc.constant(0), weight: 1 }),
  width: fc.oneof({ arbitrary: fc.integer({ max: 2_000, min: 1 }), weight: 8 }, { arbitrary: fc.constant(0), weight: 1 }),
});

const stepsArb = (totalMs: number): fc.Arbitrary<FollowStep[]> => fc.array(fc.oneof(
  { arbitrary: fc.record({ timeMs: fc.integer({ max: Math.max(0, totalMs), min: 0 }), type: fc.constantFrom('tick', 'seek') }), weight: 8 },
  { arbitrary: fc.constantFrom<FollowStep>({ type: 'wheel' }, { type: 'keydown' }, { type: 'pointerdown' }, { type: 'pointerup' }, { type: 'scroll' }), weight: 2 },
  { arbitrary: fc.integer({ max: 3_000, min: 0 }).map((milliseconds) => ({ milliseconds, type: 'clock' as const })), weight: 2 },
), { maxLength: 16 });

/** A mounted timeline whose layout is stubbed before the hook's mount effect reads it. */
function mountTimeline(config: FollowConfig) {
  const maxLeft = Math.max(0, config.contentWidth - config.width);
  const view = { left: config.initialLeft * maxLeft, writes: 0 };
  const props = { currentMsRef: { current: 0 }, disabled: config.disabled, isPlaying: config.isPlaying, totalMs: config.totalMs };
  let follow!: ReturnType<typeof useTimelineFollow>['follow'];
  function Harness() {
    const controller = useTimelineFollow(props);
    follow = controller.follow;
    return (
      <div ref={(node) => {
        controller.scrollRef.current = node;
        if (!node) return;
        Object.defineProperty(node, 'clientWidth', { configurable: true, value: config.width });
        Object.defineProperty(node, 'scrollLeft', {
          configurable: true,
          get: () => view.left,
          set: (value: number) => { view.writes += 1; view.left = value; },
        });
      }}>
        <div ref={(node) => {
          controller.contentRef.current = node;
          if (node) Object.defineProperty(node, 'clientWidth', { configurable: true, value: config.contentWidth });
        }} />
      </div>
    );
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<Harness />));
  const viewport = host.firstElementChild as HTMLDivElement;
  return {
    content: viewport.firstElementChild as HTMLDivElement,
    follow: (timeMs: number, explicitSeek: boolean) => {
      props.currentMsRef.current = timeMs;
      act(() => follow(timeMs, explicitSeek));
    },
    maxLeft,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
    view,
    viewport,
  };
}

/** The user-input state that decides whether following may write. */
class FollowGate {
  held = false;
  resumeAfter = 0;

  constructor(private readonly config: FollowConfig, private readonly now: () => number) {}

  yieldToUser() {
    this.resumeAfter = this.now() + GRACE_MS;
  }

  release() {
    if (this.held) this.yieldToUser();
    this.held = false;
  }

  /** Whether follow(t, explicitSeek) may act; acting clears the grace period. */
  allows(explicitSeek: boolean): boolean {
    const allowed = !this.config.disabled && !this.held
      && (explicitSeek || (this.config.isPlaying && this.now() >= this.resumeAfter));
    if (allowed) this.resumeAfter = 0;
    return allowed;
  }
}

function expectPlayheadInBand(config: FollowConfig, timeMs: number, left: number, maxLeft: number) {
  const { contentWidth, totalMs, width } = config;
  const x = AXIS_INSET + Math.min(1, timeMs / totalMs) * Math.max(0, contentWidth - AXIS_INSET * 2);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(left).toBeLessThanOrEqual(maxLeft);
  // The band may only be left where the scroll range clamps it (writes under 0.5 px are skipped).
  if (left > 0.5) expect(x).toBeGreaterThanOrEqual(left + width * 0.2 - 0.5);
  if (left < maxLeft - 0.5) expect(x).toBeLessThanOrEqual(left + width * 0.8 + 0.5);
}

describe('bug 3fe722c-e: the storyboard keeps the playhead in view during playback', () => {
  let clock = 0;

  beforeEach(() => {
    clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    // Geometry is read on mount; no resize notifications are needed.
    vi.stubGlobal('ResizeObserver', undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('follows playback inside the 20–80% band and writes nothing when following must not happen', () => {
    fc.assert(fc.property(
      configArb.chain((config) => fc.tuple(fc.constant(config), stepsArb(config.totalMs))),
      ([config, steps]) => {
        clock = 0;
        const timeline = mountTimeline(config);
        const gate = new FollowGate(config, () => clock);
        const scrollable = config.width > 0 && config.contentWidth > config.width && config.totalMs > 0;
        try {
          for (const step of steps) {
            if (step.type === 'clock') {
              clock += step.milliseconds;
            } else if (step.type === 'wheel' || step.type === 'keydown') {
              act(() => { timeline.viewport.dispatchEvent(step.type === 'wheel' ? new WheelEvent('wheel', { deltaX: -40 }) : new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
              gate.yieldToUser();
            } else if (step.type === 'scroll') {
              // The user drags the native scrollbar elsewhere: an external move yields.
              const moved = timeline.view.left > timeline.maxLeft / 2 ? 0 : timeline.maxLeft;
              if (Math.abs(moved - timeline.view.left) > 1) gate.yieldToUser();
              timeline.view.left = moved;
              act(() => { timeline.viewport.dispatchEvent(new Event('scroll')); });
            } else if (step.type === 'pointerdown') {
              act(() => { timeline.content.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 3 })); });
              gate.held = true;
            } else if (step.type === 'pointerup') {
              act(() => { window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3 })); });
              gate.release();
            } else {
              const before = timeline.view.writes;
              timeline.follow(step.timeMs, step.type === 'seek');
              if (gate.allows(step.type === 'seek') && scrollable) expectPlayheadInBand(config, step.timeMs, timeline.view.left, timeline.maxLeft);
              else expect(timeline.view.writes).toBe(before);
            }
          }
        } finally {
          timeline.unmount();
        }
      },
    ), { numRuns: 25 });
  });
});
