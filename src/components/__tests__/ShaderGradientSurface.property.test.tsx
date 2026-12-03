// @vitest-environment happy-dom

// The three ShaderGradient clock rows (4de277e, c07aea8-b, eb50fc0-h) were written
// against resolveShaderGradientMotionClock, which no renderer calls any more. They
// now test what feeds the vendor sphere at HEAD: the uSpeed prop and the uTime
// uniform that ShaderGradientSurface's frame callback writes from its native clock.

import { act, Children, isValidElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ShaderGradientSurface from '@/components/ShaderGradientSurface';
import { DEFAULT_LIVE_MATERIAL_SETTINGS, shaderGradientPathRadius } from '@/lib/liveMaterials';
import { fc } from '@/lib/__tests__/property';

type FrameState = { gl: { info: { render: { frame: number } } }; scene: { environment?: unknown; getObjectByName: () => unknown } };

const observed = vi.hoisted(() => ({
  canvas: null as HTMLCanvasElement | null,
  frame: undefined as ((state: FrameState) => void) | undefined,
  props: {} as Record<string, unknown>,
}));
vi.mock('@shadergradient/react', () => ({
  ShaderGradient: (props: Record<string, unknown>) => { observed.props = props; return null; },
  // ambientLight is an R3F element; react-dom must not see it.
  ShaderGradientCanvas: ({ children }: { children: ReactNode }) => <div>{Children.toArray(children)
    .filter((child) => !isValidElement(child) || child.type !== 'ambientLight')}</div>,
}));
vi.mock('@react-three/fiber', () => ({
  useFrame: (callback: (state: FrameState) => void) => { observed.frame = callback; },
  useThree: () => ({
    gl: { domElement: observed.canvas ??= document.createElement('canvas') },
    invalidate: () => undefined,
    setDpr: () => undefined,
    setFrameloop: () => undefined,
    size: { height: 360, width: 640 },
  }),
}));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(performance, 'now').mockReturnValue(1_000);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  observed.canvas = null;
  observed.frame = undefined;
});

type SphereProps = { captureTimeMs: number | null; loopDurationMs: number; paused: boolean; speed: number };

/** Mounts the sphere adapter; `render` re-renders it, `uniformAfterFrame` runs one R3F frame. */
async function mountSphere() {
  const root: Root = createRoot(document.createElement('div'));
  const uniform = { value: Number.NaN };
  const state: FrameState = {
    gl: { info: { render: { frame: 1 } } },
    scene: { getObjectByName: () => ({ material: { userData: { uTime: uniform } } }) },
  };
  return {
    async render({ captureTimeMs, loopDurationMs, paused, speed }: SphereProps) {
      await act(async () => root.render(<ShaderGradientSurface
        captureTimeMs={captureTimeMs}
        className=''
        loopDurationMs={loopDurationMs}
        patternScale={1}
        paused={paused}
        renderScale={1}
        settings={{ ...DEFAULT_LIVE_MATERIAL_SETTINGS, speed }}
      />));
      return observed.props;
    },
    async uniformAfterFrame() {
      uniform.value = Number.NaN;
      await act(async () => observed.frame?.(state));
      return uniform.value;
    },
    unmount: () => act(async () => root.unmount()),
  };
}

const anySpeed = fc.oneof(fc.double(), fc.double({ max: 3, min: -1, noNaN: true }));
const positiveSpeed = fc.double({ max: 3, min: 0, minExcluded: true, noNaN: true });
const loopArb = fc.integer({ max: 10_000, min: 400 });

describe('bug eb50fc0-h: pausing keeps the sphere path radius', () => {
  it('gives the sphere the same uSpeed paused, captured or playing, and a positive one at positive speed', async () => {
    await fc.assert(fc.asyncProperty(
      anySpeed, fc.option(fc.integer({ max: 20_000, min: 0 })), loopArb,
      async (speed, captureTimeMs, loopDurationMs) => {
        const sphere = await mountSphere();
        try {
          const playing = (await sphere.render({ captureTimeMs: null, loopDurationMs, paused: false, speed })).uSpeed;
          const paused = (await sphere.render({ captureTimeMs, loopDurationMs, paused: true, speed })).uSpeed;
          expect(paused).toBe(playing);
          if (Number.isFinite(speed) && speed > 0) expect(playing).toBeGreaterThan(0);
        } finally {
          await sphere.unmount();
        }
      },
    ), { numRuns: 25 });
  });
});

describe('bug 4de277e: every captured frame of the sphere moves', () => {
  it('keeps animate off and a positive uSpeed, and grows uSpeed times uTime across increasing capture times', async () => {
    await fc.assert(fc.asyncProperty(
      positiveSpeed, fc.boolean(), loopArb.chain((loopDurationMs) => fc.tuple(
        fc.constant(loopDurationMs),
        fc.uniqueArray(fc.integer({ max: loopDurationMs - 1, min: 0 }), { maxLength: 6, minLength: 2 }),
      )),
      async (speed, paused, [loopDurationMs, times]) => {
        const sphere = await mountSphere();
        try {
          const phases: number[] = [];
          for (const captureTimeMs of [...times].sort((a, b) => a - b)) {
            const props = await sphere.render({ captureTimeMs, loopDurationMs, paused, speed });
            expect(props.animate).toBe('off');
            expect(props.uSpeed).toBeGreaterThan(0);
            phases.push((props.uSpeed as number) * await sphere.uniformAfterFrame());
          }
          phases.slice(1).forEach((phase, index) => expect(phase).toBeGreaterThan(phases[index]!));
        } finally {
          await sphere.unmount();
        }
      },
    ), { numRuns: 25 });
  });
});

describe('bug c07aea8-b: a captured sphere loop closes at its duration at every speed', () => {
  it('sets uTime to the capture time modulo the loop, independent of speed, and keeps the path radius', async () => {
    await fc.assert(fc.asyncProperty(
      anySpeed, fc.integer({ max: 60_000, min: 0 }), loopArb,
      async (speed, captureTimeMs, loopDurationMs) => {
        const sphere = await mountSphere();
        try {
          const props = await sphere.render({ captureTimeMs, loopDurationMs, paused: false, speed });
          expect(props.uSpeed).toBe(shaderGradientPathRadius(speed));
          expect(props.loopDuration).toBe(loopDurationMs / 1_000);
          expect(await sphere.uniformAfterFrame()).toBe((captureTimeMs % loopDurationMs) / 1_000);
          await sphere.render({ captureTimeMs: captureTimeMs + loopDurationMs, loopDurationMs, paused: false, speed });
          expect(await sphere.uniformAfterFrame()).toBe((captureTimeMs % loopDurationMs) / 1_000);
        } finally {
          await sphere.unmount();
        }
      },
    ), { numRuns: 25 });
  });
});
