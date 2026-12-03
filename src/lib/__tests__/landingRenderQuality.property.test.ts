import { describe, expect, it } from 'vitest';

import { createLandingRenderQualityStore } from '../landingRenderQuality';
import { fc } from './property';

const TARGET = 1_000 / 60;
const WARMUP_MS = 2_000;
const WINDOW_MS = 2_500;
const MIN_WINDOW_FRAMES = 24;

type Verdict = 'slow' | 'smooth' | 'steady';

/**
 * The documented Auto policy, as a reference model. Windows: 2.5 s and at least
 * 24 frames, after a 2 s warmup that restarts on every switch. A window is slow
 * when the average frame exceeds 1.15x the 60 Hz interval and at least 20% of
 * frames run over 1.35x; smooth when the average is at most 1.05x and at most 5%
 * run over; steady otherwise. Two slow windows in a row lower quality; then
 * `windowsToRestore` smooth windows in a row restore it. That count starts at 4
 * and doubles on every drop after a recovery, up to 24.
 */
function autoQualityModel() {
  let previous: number | null = null;
  let warmupStarted: number | null = null;
  let windowStarted: number | null = null;
  let frames = 0;
  let elapsed = 0;
  let lateFrames = 0;
  let slowWindows = 0;
  let smoothWindows = 0;
  let windowsToRestore = 4;
  let recovered = false;
  let reduced = false;

  const restartMeasurement = () => {
    previous = null;
    warmupStarted = null;
    windowStarted = null;
    frames = 0;
    elapsed = 0;
    lateFrames = 0;
    slowWindows = 0;
    smoothWindows = 0;
  };

  const window = (timestamp: number): Verdict | null => {
    const interval = previous === null ? 0 : timestamp - previous;
    previous = timestamp;
    warmupStarted ??= timestamp;
    if (timestamp - warmupStarted < WARMUP_MS || interval === 0) return null;
    windowStarted ??= timestamp;
    frames += 1;
    elapsed += interval;
    if (interval > TARGET * 1.35) lateFrames += 1;
    if (timestamp - windowStarted < WINDOW_MS || frames < MIN_WINDOW_FRAMES) return null;
    const average = elapsed / frames;
    const lateShare = lateFrames / frames;
    const verdict: Verdict = average > TARGET * 1.15 && lateShare >= 0.2 ? 'slow'
      : average <= TARGET * 1.05 && lateShare <= 0.05 ? 'smooth' : 'steady';
    windowStarted = timestamp;
    frames = 0;
    elapsed = 0;
    lateFrames = 0;
    return verdict;
  };

  return {
    frame(timestamp: number) {
      const verdict = window(timestamp);
      if (!verdict) return;
      slowWindows = verdict === 'slow' ? slowWindows + 1 : 0;
      smoothWindows = verdict === 'smooth' ? smoothWindows + 1 : 0;
      if (!reduced && slowWindows >= 2) {
        if (recovered) windowsToRestore = Math.min(24, windowsToRestore * 2);
        reduced = true;
        restartMeasurement();
      } else if (reduced && smoothWindows >= windowsToRestore) {
        recovered = true;
        reduced = false;
        restartMeasurement();
      }
    },
    get quality() { return reduced ? 'low' as const : 'high' as const; },
  };
}

function harness() {
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const store = createLandingRenderQualityStore(() => ({
    cancelFrame: (frameId) => { frames.delete(frameId); },
    isVisible: () => true,
    prefersReducedMotion: () => false,
    readMode: () => 'auto',
    requestFrame: (callback) => { frames.set(++id, callback); return id; },
    subscribeActivity: () => () => undefined,
    writeMode: () => undefined,
  }));
  return {
    frame(timestamp: number) {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(timestamp));
    },
    store,
  };
}

/** A stretch of frames at one cadence. Mixed windows appear where stretches meet. */
type Phase = { durationMs: number; interval: number };

const phaseArb: fc.Arbitrary<Phase> = fc.oneof(
  // Smooth: on-time 60 Hz frames (or faster).
  fc.record({ durationMs: fc.integer({ max: 70_000, min: 1_000 }), interval: fc.integer({ max: 17, min: 8 }) }),
  // Steady: between the bars, neither lowers nor raises quality.
  fc.record({ durationMs: fc.integer({ max: 20_000, min: 1_000 }), interval: fc.integer({ max: 22, min: 18 }) }),
  // Slow: sustained 17–43 fps.
  fc.record({ durationMs: fc.integer({ max: 12_000, min: 1_000 }), interval: fc.integer({ max: 60, min: 23 }) }),
);

/** Drop, recover, drop again: enough cycles to reach the 24-window cap. */
const relapseCyclesArb: fc.Arbitrary<Phase[]> = fc.array(
  fc.tuple(
    fc.record({ durationMs: fc.integer({ max: 9_000, min: 7_100 }), interval: fc.integer({ max: 60, min: 30 }) }),
    // Around each threshold: 4, 8, 16 and 24 windows need 12, 22, 42 and 62 s with warmup.
    fc.record({ durationMs: fc.integer({ max: 64_000, min: 8_000 }), interval: fc.integer({ max: 16, min: 12 }) }),
  ).map(([slow, smooth]) => [slow, smooth]),
  { maxLength: 6, minLength: 1 },
).map((cycles) => cycles.flat());

function runTrace(phases: readonly Phase[]) {
  const { frame, store } = harness();
  store.subscribe(() => undefined);
  const unregister = store.registerVisibleRenderer();
  const model = autoQualityModel();
  let now = 0;
  try {
    for (const { durationMs, interval } of phases) {
      for (let spent = 0; spent < durationMs; spent += interval) {
        now += interval;
        frame(now);
        model.frame(now);
        const snapshot = store.getSnapshot();
        // Compare cheaply on every frame; build the assertion only on a mismatch.
        if (snapshot.quality !== model.quality || snapshot.automaticallyReduced !== (model.quality === 'low')) {
          expect({ atMs: now, ...snapshot }).toEqual({ atMs: now, automaticallyReduced: model.quality === 'low', mode: 'auto', quality: model.quality });
        }
      }
    }
  } finally {
    unregister();
  }
}

describe('bug b5f94f5: Auto preview quality climbs back to High after frames recover', () => {
  it('follows the slow/smooth/steady window policy for any cadence trace', () => {
    fc.assert(fc.property(fc.array(phaseArb, { maxLength: 10, minLength: 1 }), runTrace), { numRuns: 40 });
  });

  it('needs 4, then 8, 16 and at most 24 smooth windows to recover after each relapse', () => {
    fc.assert(fc.property(relapseCyclesArb, runTrace), { numRuns: 25 });
  });
});
