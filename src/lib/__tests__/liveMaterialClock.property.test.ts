import { describe, expect, it } from 'vitest';

import { createLiveMaterialClock, liveMaterialFramePointer, shouldAdvanceLiveFluid } from '../liveMaterialClock';
import type { LiveMaterialFrameState } from '../liveMaterialPreview';
import { fc } from './property';

type Engine = LiveMaterialFrameState['engine'];
type Clock = ReturnType<typeof createLiveMaterialClock>;
type Draw = Parameters<Clock['draw']>[0];

const ENGINES: readonly Engine[] = ['paper', 'webgl', 'canvas2d', 'shadergradient', 'fluid', 'webgpu'];
const ADDRESSABLE_ENGINES = ENGINES.filter((engine) => engine !== 'fluid');
const MATERIAL = 'holo-cloth-silk';

const engineArb = fc.constantFrom(...ENGINES);
const addressableEngineArb = fc.constantFrom(...ADDRESSABLE_ENGINES);
const rateArb = fc.double({ max: 4, min: 0.01, noNaN: true });
const startArb = fc.double({ max: 1e6, min: 0, noNaN: true });
/** Frame gaps from 0 to 400 ms, so slow frames past the old 64 ms cap are common. */
const gapsArb = (minLength = 1) => fc.array(fc.double({ max: 400, min: 0, noNaN: true }), { maxLength: 10, minLength });

/** The fields of an anchor saved for this clock: the clock's engine is added by the property. */
const anchorFieldsArb = fc.record({
  frame: fc.double({ max: 1e6, min: -1e6, noNaN: true }),
  owned: fc.boolean(),
  timelineTimeMs: fc.double({ max: 1e6, min: 0, noNaN: true }),
});

function anchorFor(engine: Engine, { frame, owned, timelineTimeMs }: { frame: number; owned: boolean; timelineTimeMs: number }): LiveMaterialFrameState {
  return { engine, frame, timelineTimeMs, version: 2, ...(owned ? { materialId: MATERIAL } : {}) };
}

function running(now: number, rate: number, frameState?: LiveMaterialFrameState): Draw {
  return { active: true, captureTimeMs: null, frameState, now, paused: false, rate };
}

function expectClose(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)));
}

/** Runs unanchored live draws from `start`, one per gap, and returns the last timestamp. */
function playFor(clock: Clock, start: number, gaps: readonly number[], rate: number): number {
  let now = start;
  clock.draw(running(now, rate));
  for (const gap of gaps) {
    now += gap;
    clock.draw(running(now, rate));
  }
  return now;
}

describe('bug dbc5ed8-a: only Fluid caps a slow frame at 64 ms', () => {
  it('advances a live clock by rate times the elapsed time, capping each step at 64 ms for Fluid only', () => {
    fc.assert(fc.property(engineArb, rateArb, startArb, gapsArb(), (engine, rate, start, gaps) => {
      const clock = createLiveMaterialClock(engine);
      let now = start;
      expect(clock.draw(running(now, rate))).toBe(0);
      let expected = 0;
      for (const gap of gaps) {
        const previous = now;
        now += gap;
        const elapsed = now - previous;
        expected += (engine === 'fluid' ? Math.min(64, elapsed) : elapsed) * rate;
        expectClose(clock.draw(running(now, rate)), expected);
      }
    }));
  });
});

const captureTimeArb = fc.double({ max: 1e6, min: -1e3, noNaN: true });

describe('bug eb50fc0-d: a native clock restores, seeks and freezes from its saved anchor', () => {
  it('seeks a capture to the matching anchor, or to absolute time without one', () => {
    fc.assert(fc.property(
      addressableEngineArb, fc.option(anchorFieldsArb), fc.double({ max: 4, min: 0, noNaN: true }),
      startArb, gapsArb(0), captureTimeArb, fc.boolean(),
      (engine, anchorFields, rate, start, gaps, captureTimeMs, paused) => {
        const clock = createLiveMaterialClock(engine, MATERIAL);
        const now = playFor(clock, start, gaps, rate);
        const anchor = anchorFields ? anchorFor(engine, anchorFields) : undefined;
        const frame = clock.draw({ active: true, captureTimeMs, frameState: anchor, now: now + 1, paused, rate });
        const expected = anchor
          ? anchor.frame + (captureTimeMs - anchor.timelineTimeMs) * rate
          : Math.max(0, captureTimeMs) * rate;
        expectClose(frame, expected);
      },
    ));
  });

  it('applies a new anchor once, then plays on from it', () => {
    fc.assert(fc.property(
      addressableEngineArb, anchorFieldsArb, rateArb, startArb, gapsArb(0), gapsArb(),
      (engine, anchorFields, rate, start, before, after) => {
        const clock = createLiveMaterialClock(engine, MATERIAL);
        let now = playFor(clock, start, before, rate) + 1;
        const anchor = anchorFor(engine, anchorFields);
        // A structurally equal copy on every draw: the anchor is recognised by value.
        expect(clock.draw(running(now, rate, { ...anchor }))).toBe(anchor.frame);
        let expected = anchor.frame;
        for (const gap of after) {
          const previous = now;
          now += gap;
          expected += (now - previous) * rate;
          expectClose(clock.draw(running(now, rate, { ...anchor })), expected);
        }
      },
    ));
  });

  it('holds the frame through hidden, paused and zero-rate draws, and adds no hidden or paused time', () => {
    const idleArb = fc.record({ gap: fc.double({ max: 5_000, min: 0, noNaN: true }), kind: fc.constantFrom('hidden', 'paused', 'zero-rate') });
    fc.assert(fc.property(
      addressableEngineArb, rateArb, startArb, gapsArb(0), fc.array(idleArb, { maxLength: 8, minLength: 1 }),
      fc.double({ max: 400, min: 0, noNaN: true }),
      (engine, rate, start, warmup, idle, resumeGap) => {
        const clock = createLiveMaterialClock(engine, MATERIAL);
        let now = playFor(clock, start, warmup, rate);
        const held = clock.frame;
        for (const { gap, kind } of idle) {
          now += gap;
          const draw = { ...running(now, rate), active: kind !== 'hidden', paused: kind === 'paused', rate: kind === 'zero-rate' ? 0 : rate };
          expect(clock.draw(draw)).toBe(held);
        }
        const previous = now;
        now += resumeGap;
        const resumed = clock.draw(running(now, rate));
        if (idle.at(-1)!.kind === 'zero-rate') expectClose(resumed, held + (now - previous) * rate);
        else expect(resumed).toBe(held);
      },
    ));
  });

  it('keeps a frozen frame through any draw, and resumes without counting the frozen interval', () => {
    const frozenDrawArb = fc.record({
      active: fc.boolean(),
      captureTimeMs: fc.option(captureTimeArb),
      gap: fc.double({ max: 5_000, min: 0, noNaN: true }),
      paused: fc.boolean(),
    });
    fc.assert(fc.property(
      addressableEngineArb, rateArb, startArb, gapsArb(0), fc.array(frozenDrawArb, { maxLength: 6 }),
      fc.double({ max: 5_000, min: 0, noNaN: true }), fc.double({ max: 400, min: 0, noNaN: true }),
      (engine, rate, start, warmup, frozenDraws, resumeGap, nextGap) => {
        const clock = createLiveMaterialClock(engine, MATERIAL);
        let now = playFor(clock, start, warmup, rate);
        const held = clock.frame;
        clock.freeze();
        for (const { active, captureTimeMs, gap, paused } of frozenDraws) {
          now += gap;
          expect(clock.draw({ active, captureTimeMs, now, paused, rate })).toBe(held);
        }
        clock.resume();
        now += resumeGap;
        expect(clock.draw(running(now, rate))).toBe(held);
        const previous = now;
        now += nextGap;
        expectClose(clock.draw(running(now, rate)), held + (now - previous) * rate);
      },
    ));
  });

  it('ignores an anchor saved by another engine or material', () => {
    const foreignArb = fc.record({
      engine: engineArb,
      fields: anchorFieldsArb,
      reason: fc.constantFrom('engine', 'material', 'version'),
    });
    const drawArb = fc.record({
      active: fc.boolean(),
      captureTimeMs: fc.option(captureTimeArb),
      gap: fc.double({ max: 400, min: 0, noNaN: true }),
      paused: fc.boolean(),
    });
    fc.assert(fc.property(
      addressableEngineArb, foreignArb, rateArb, startArb, fc.array(drawArb, { maxLength: 8, minLength: 1 }),
      (engine, { engine: other, fields, reason }, rate, start, draws) => {
        const foreign = reason === 'engine'
          ? anchorFor(other === engine ? 'fluid' : other, fields)
          : reason === 'material'
            ? { ...anchorFor(engine, fields), materialId: 'shaders-drift' }
            : { ...anchorFor(engine, fields), version: 3 as unknown as 2 };
        const subject = createLiveMaterialClock(engine, MATERIAL);
        const control = createLiveMaterialClock(engine, MATERIAL);
        let now = start;
        for (const { gap, ...draw } of draws) {
          now += gap;
          expect(subject.draw({ ...draw, frameState: foreign, now, rate })).toBe(control.draw({ ...draw, now, rate }));
        }
      },
    ));
  });
});

/** Saved-state-like values: valid WebGL anchors with any pointer, and corrupt or foreign ones. */
const pointerArb = fc.record({
  x: fc.oneof(fc.double(), fc.double({ max: 1.5, min: -0.5, noNaN: true })),
  y: fc.oneof(fc.double(), fc.double({ max: 1.5, min: -0.5, noNaN: true })),
});
const savedStateArb = fc.record({
  engine: fc.oneof({ arbitrary: fc.constant('webgl'), weight: 3 }, { arbitrary: fc.constantFrom('paper', 'fluid', 'webgl2'), weight: 1 }),
  frame: fc.oneof({ arbitrary: fc.double({ max: 1e6, min: -1e6, noNaN: true }), weight: 4 }, { arbitrary: fc.constantFrom(Number.NaN, Infinity), weight: 1 }),
  materialId: fc.constantFrom(MATERIAL, 'shaders-drift', ''),
  pointer: fc.oneof({ arbitrary: pointerArb, weight: 4 }, { arbitrary: fc.constant(null), weight: 1 }),
  timelineTimeMs: fc.oneof({ arbitrary: fc.double({ max: 1e6, min: -10, noNaN: true }), weight: 4 }, { arbitrary: fc.constant(Number.NaN), weight: 1 }),
  version: fc.oneof({ arbitrary: fc.constant(2), weight: 4 }, { arbitrary: fc.constantFrom(1, 3), weight: 1 }),
}, { requiredKeys: ['engine', 'frame', 'timelineTimeMs', 'version'] });

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

describe('bug eb50fc0-e: a reopened WebGL shader restores its saved pointer', () => {
  it('returns the clamped saved pointer of a valid, matching WebGL anchor, and nothing otherwise', () => {
    fc.assert(fc.property(
      fc.oneof(savedStateArb, fc.constant(undefined)), fc.constantFrom(MATERIAL, 'shaders-drift'),
      (state, materialId) => {
        const saved = state as unknown as LiveMaterialFrameState | undefined;
        const valid = state !== undefined && state.engine === 'webgl' && state.version === 2
          && Number.isFinite(state.frame) && Number.isFinite(state.timelineTimeMs);
        const owned = valid && (!state.materialId || state.materialId === materialId);
        const pointer = state?.pointer;
        const expected = owned && pointer && Number.isFinite(pointer.x) && Number.isFinite(pointer.y)
          ? { x: clamp01(pointer.x), y: clamp01(pointer.y) }
          : undefined;
        expect(liveMaterialFramePointer(saved, materialId)).toEqual(expected);
      },
    ));
  });
});

describe('bug eb50fc0-f: Fluid steps only on real live intervals', () => {
  it('steps exactly on a first render or a live, unpaused, positive-rate, positive-delta frame', () => {
    fc.assert(fc.property(
      fc.boolean(), fc.option(fc.double()), fc.boolean(), fc.double(), fc.double(),
      (didRender, controlledTimeMs, paused, rate, deltaMs) => {
        expect(shouldAdvanceLiveFluid(didRender, controlledTimeMs, paused, rate, deltaMs))
          .toBe(!didRender || (controlledTimeMs === null && !paused && rate > 0 && deltaMs > 0));
      },
    ));
  });

  it('never seeks a Fluid clock to a capture time, and never steps it more than 64 ms of motion', () => {
    const drawArb = fc.record({
      active: fc.boolean(),
      captureTimeMs: fc.option(captureTimeArb),
      gap: fc.double({ max: 400, min: 0, noNaN: true }),
      paused: fc.boolean(),
      rate: fc.double({ max: 4, min: 0, noNaN: true }),
    });
    fc.assert(fc.property(startArb, fc.array(drawArb, { maxLength: 12, minLength: 1 }), (start, draws) => {
      const clock = createLiveMaterialClock('fluid', 'pavel-fluid-energy');
      let now = start;
      clock.draw(running(now, 1));
      for (const { gap, ...draw } of draws) {
        now += gap;
        const before = clock.frame;
        const step = clock.draw({ ...draw, now }) - before;
        if (draw.captureTimeMs !== null) expect(step).toBe(0);
        expect(step).toBeGreaterThanOrEqual(0);
        // The slack covers rounding in (before + step) - before, nothing more.
        expect(step).toBeLessThanOrEqual(64 * draw.rate + 1e-9 * Math.max(1, Math.abs(before)));
      }
    }));
  });
});
