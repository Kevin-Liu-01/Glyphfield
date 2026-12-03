import { describe, expect, it } from 'vitest';

import { parseAnimationKeyframeSet, parseAnimationSceneUpdate } from '../animationAutomation';
import { normalizeKeyframes, type AnimationPose } from '../animationMotion';
import { fc } from './property';

const POSE_CHANNELS = ['alignX', 'alignY', 'opacity', 'rotation', 'scale'] as const;
const NEUTRAL_POSE: AnimationPose = { alignX: 0, alignY: 0, opacity: 1, rotation: 0, scale: 1 };

/** Finite channel values: in range, near the limits, and far outside them. */
const channelValueArb = fc.oneof(
  fc.double({ max: 2, min: -2, noNaN: true }),
  fc.integer({ max: 1_000, min: -1_000 }),
  fc.constantFrom(-1.5, 1.5, 0, 1, 0.05, 8, -720, 720, 1e9, -1e9),
  fc.double({ noDefaultInfinity: true, noNaN: true }),
);

const poseArb = fc.record(
  Object.fromEntries(POSE_CHANNELS.map((channel) => [channel, channelValueArb])) as Record<keyof AnimationPose, fc.Arbitrary<number>>,
  { requiredKeys: [] },
).filter((pose) => Object.keys(pose).length > 0);

/** The value a saved keyframe keeps for this channel once the source loads. */
function savedChannel(channel: keyof AnimationPose, value: number): number {
  const [keyframe] = normalizeKeyframes([{ ...NEUTRAL_POSE, atMs: 0, [channel]: value }])!;
  return keyframe![channel];
}

function savedPose(pose: Partial<AnimationPose>): Partial<AnimationPose> {
  return Object.fromEntries(Object.entries(pose).map(([channel, value]) => [channel, savedChannel(channel as keyof AnimationPose, value)]));
}

describe('bug 84f7669: Browser API pose channels clamp like saved keyframes', () => {
  it('animation.scene.update stores each channel as a saved keyframe would keep it', () => {
    fc.assert(fc.property(poseArb, (pose) => {
      expect(parseAnimationSceneUpdate({ pose, sceneId: 'scene' }).pose).toEqual(savedPose(pose));
    }));
  });

  it('animation.keyframe.set stores each channel as a saved keyframe would keep it', () => {
    fc.assert(fc.property(poseArb, fc.nat({ max: 60_000 }), (pose, atMs) => {
      expect(parseAnimationKeyframeSet({ atMs, pose, sceneId: 'scene' }).pose).toEqual(savedPose(pose));
    }));
  });
});
