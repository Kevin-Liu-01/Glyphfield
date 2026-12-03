import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLiveMaterialFrameLoop } from '../liveMaterialFrameLoop';
import { fc } from './property';

describe('bug 7f99591-k: a paused renderer sleeps until it is invalidated', () => {
  let frames: Map<number, FrameRequestCallback>;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    frames = new Map();
    let nextId = 0;
    vi.stubGlobal('window', {
      clearTimeout: (id: number) => clearTimeout(id),
      setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++nextId, callback);
      return nextId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const opArb = fc.oneof(
    { arbitrary: fc.record({ animating: fc.boolean(), kind: fc.constant('animate' as const) }), weight: 2 },
    { arbitrary: fc.record({ kind: fc.constant('rate' as const), rate: fc.constantFrom(60, 59, 30, 24, 12, 1, 0, Number.NaN, 120) }), weight: 1 },
    { arbitrary: fc.constant({ kind: 'invalidate' as const }), weight: 2 },
    { arbitrary: fc.constant({ kind: 'paint' as const }), weight: 5 },
    { arbitrary: fc.record({ kind: fc.constant('wait' as const), ms: fc.integer({ max: 1_000, min: 1 }) }), weight: 2 },
    { arbitrary: fc.constant({ kind: 'dispose' as const }), weight: 1 },
  );

  it('draws only while animating or once per invalidation, with one frame pending at most, and never after dispose', () => {
    fc.assert(fc.property(fc.boolean(), fc.array(opArb, { maxLength: 40, minLength: 1 }), (startAnimating, ops) => {
      const model = { animating: startAnimating, asleep: true, disposed: false, rate: 60 };
      let draws = 0;
      const loop = createLiveMaterialFrameLoop({
        draw: () => {
          // Asleep means: since the loop last saw it was not animating, nobody invalidated it.
          expect(model.asleep).toBe(false);
          expect(model.disposed).toBe(false);
          draws += 1;
        },
        frameRate: () => model.rate,
        isAnimating: () => model.animating,
      });
      let invalidatedSincePaint = false;
      for (const op of ops) {
        if (op.kind === 'animate') model.animating = op.animating;
        else if (op.kind === 'rate') model.rate = op.rate;
        else if (op.kind === 'invalidate') {
          loop.invalidate();
          if (!model.disposed) {
            model.asleep = false;
            invalidatedSincePaint = true;
          }
        } else if (op.kind === 'wait') vi.advanceTimersByTime(op.ms);
        else if (op.kind === 'dispose') {
          loop.dispose();
          model.disposed = true;
        } else {
          vi.advanceTimersByTime(16);
          const ticked = frames.size > 0;
          const before = draws;
          const queued = [...frames.values()];
          frames.clear();
          queued.forEach((callback) => callback(performance.now()));
          // An invalidation always paints on the next frame.
          if (invalidatedSincePaint && !model.disposed) expect(draws - before).toBe(1);
          invalidatedSincePaint = false;
          if (ticked && !model.animating) model.asleep = true;
        }
        expect(frames.size).toBeLessThanOrEqual(1);
        if (model.disposed) expect(frames.size).toBe(0);
      }
      loop.dispose();
    }));
  });
});
