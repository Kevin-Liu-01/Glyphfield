import { describe, expect, it } from 'vitest';

import type { CubicBezier } from '../animation';
import {
  normalizeKeyframes,
  poseFromFrame,
  resolveKeyframePose,
  sceneSettledTime,
  textAnimationIsActive,
  textAnimationUnits,
  textUnitProgress,
  TEXT_ANIMATION_PRESETS,
  type AnimationKeyframe,
  type AnimationPose,
  type TextAnimationSettings,
} from '../animationMotion';
import { fc } from './property';

const easingArb: fc.Arbitrary<CubicBezier> = fc.tuple(
  fc.double({ max: 1, min: 0, noNaN: true }),
  fc.double({ max: 2, min: -1, noNaN: true }),
  fc.double({ max: 1, min: 0, noNaN: true }),
  fc.double({ max: 2, min: -1, noNaN: true }),
);

const poseArb: fc.Arbitrary<AnimationPose> = fc.record({
  alignX: fc.double({ max: 1.5, min: -1.5, noNaN: true }),
  alignY: fc.double({ max: 1.5, min: -1.5, noNaN: true }),
  opacity: fc.double({ max: 1, min: 0, noNaN: true }),
  rotation: fc.integer({ max: 720, min: -720 }),
  scale: fc.double({ max: 8, min: 0.05, noNaN: true }),
});

/** Keyframes as the editor keeps them: sorted, at distinct times (upsert and retime never stack two on one time). */
const keyframesArb: fc.Arbitrary<AnimationKeyframe[]> = fc.uniqueArray(fc.integer({ max: 8_000, min: 0 }), { maxLength: 6, minLength: 1 })
  .chain((times) => fc.tuple(...[...times].sort((first, second) => first - second).map((atMs, index) => fc.record({
    easing: easingArb,
    pose: poseArb,
  }).map(({ easing, pose }) => ({ ...pose, atMs, easing, id: `key-${index}` })))));

const textAnimationArb: fc.Arbitrary<TextAnimationSettings> = fc.record({
  durationMs: fc.oneof(fc.integer({ max: 3_000, min: 0 }), fc.constantFrom(0, 1, 2, 640)),
  easing: easingArb,
  preset: fc.constantFrom(...TEXT_ANIMATION_PRESETS),
  // 0 is Auto; the Stagger slider goes to 300 ms.
  staggerMs: fc.oneof(fc.constant(0), fc.integer({ max: 300, min: 0 })),
});

const frameArb = fc.record({
  keyframes: fc.option(keyframesArb, { nil: undefined }),
  textAnimation: fc.option(textAnimationArb, { nil: undefined }),
});

const holdArb = fc.oneof(fc.integer({ max: 10_000, min: 0 }), fc.constantFrom(0, 1, 2));
const textArb = fc.string({ maxLength: 24, minLength: 1, unit: fc.constantFrom('A', 'g', 'é', ' ', 'W', '1') });
const BASE_POSE: AnimationPose = { alignX: 0, alignY: 0, opacity: 1, rotation: 0, scale: 1 };

describe('bug dc08f3c-a: selecting a scene parks the playhead on its composed pose', () => {
  it('the settled time lies in the hold, after the entrance and the last keyframe that fit in it', () => {
    fc.assert(fc.property(frameArb, holdArb, textArb, (frame, holdMs, text) => {
      const settled = sceneSettledTime(frame, holdMs);
      const lastHoldMs = Math.max(0, holdMs - 1);
      expect(settled).toBeGreaterThanOrEqual(0);
      expect(settled).toBeLessThanOrEqual(lastHoldMs);

      const entrance = frame.textAnimation;
      if (entrance && textAnimationIsActive(entrance) && entrance.durationMs <= lastHoldMs) {
        // renderFrame draws the whole set line once the entrance's elapsed time reaches durationMs.
        expect(settled).toBeGreaterThanOrEqual(entrance.durationMs);
        if (entrance.staggerMs === 0 && entrance.durationMs >= 2) {
          const units = textAnimationUnits(text, entrance.preset);
          units.forEach((_, index) => expect(textUnitProgress(entrance, index, units.length, settled)).toBeCloseTo(1, 4));
        }
      }

      const keyframes = frame.keyframes;
      const last = keyframes?.[keyframes.length - 1];
      if (keyframes && last && last.atMs <= lastHoldMs) {
        expect(settled).toBeGreaterThanOrEqual(last.atMs);
        expect(resolveKeyframePose(BASE_POSE, keyframes, settled)).toEqual(poseFromFrame(last));
      }
    }));
  });

  // Bug on main: source keyframes [{atMs: 500, opacity: 0}, {atMs: 500, opacity: 1}] with hold 2000 settle at 500,
  // where resolveKeyframePose returns the first keyframe (opacity 0); from 501 on the layer shows the last (opacity 1).
  it.fails('when every keyframe shares one time, the settled time shows the last keyframe\'s pose', () => {
    const keyframes = normalizeKeyframes([
      { ...BASE_POSE, atMs: 500, id: 'hidden', opacity: 0 },
      { ...BASE_POSE, atMs: 500, id: 'shown', opacity: 1 },
    ])!;
    const settled = sceneSettledTime({ keyframes }, 2_000);
    expect(resolveKeyframePose(BASE_POSE, keyframes, settled)).toEqual(poseFromFrame(keyframes[1]!));
  });
});
