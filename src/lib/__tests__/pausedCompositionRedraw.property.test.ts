// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createLiveMaterialPreviewSignal,
  registerLiveMaterialRuntime,
  requestLiveMaterialRedraw,
  type LiveMaterialRuntime,
} from '../liveMaterialPreview';
import { observePausedCompositionReadiness } from '../pausedCompositionRedraw';
import { fc } from './property';

type Readiness = 'absent' | 'true' | 'false' | 'error';

let frames: Map<number, FrameRequestCallback>;
let inFrame = false;
beforeEach(() => {
  frames = new Map();
  let nextId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++nextId, callback);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
});
afterEach(() => vi.unstubAllGlobals());

/** Runs the callbacks queued before this frame, as a browser paint does. */
function flushFrame() {
  const queued = [...frames.values()];
  frames.clear();
  inFrame = true;
  try {
    queued.forEach((callback) => callback(16));
  } finally {
    inFrame = false;
  }
}
function settleFrames() {
  for (let budget = 20; frames.size > 0; budget -= 1) {
    expect(budget).toBeGreaterThan(0);
    flushFrame();
  }
}
async function flushMutations() {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
}

function setReadiness(node: HTMLElement, readiness: Readiness) {
  if (readiness === 'absent') node.removeAttribute('data-live-material-ready');
  else node.setAttribute('data-live-material-ready', readiness);
}

/** Surfaces with a readiness each, and loading skeletons at the root or inside a surface. */
function build(readiness: readonly Readiness[], skeletons: readonly number[]) {
  const root = document.body.appendChild(document.createElement('div'));
  const surfaces = readiness.map((state) => {
    const surface = root.appendChild(document.createElement('div'));
    surface.appendChild(document.createElement('canvas'));
    setReadiness(surface, state);
    return surface;
  });
  skeletons.forEach((place) => {
    const host = place === 0 ? root : surfaces[(place - 1) % surfaces.length]!;
    host.appendChild(document.createElement('span')).setAttribute('data-shader-skeleton', 'loading');
  });
  return { root, surfaces };
}

const skeletonsArb = fc.array(fc.nat({ max: 3 }), { maxLength: 3 });

describe('bug 1775fb3-a: a ready renderer redraws beside its loading skeleton', () => {
  const resolvedArb = fc.array(fc.constantFrom<Readiness>('true', 'absent'), { maxLength: 3, minLength: 1 })
    .map((states): Readiness[] => ['true', ...states]);
  const unresolvedArb = fc.array(fc.constantFrom<Readiness>('true', 'false', 'error', 'absent'), { maxLength: 3 })
    .chain((states) => fc.constantFrom<Readiness>('false', 'error').map((blocking) => [...states, blocking]));

  it('draws a composition with a ready surface, no loading or failed surface, and any skeletons', () => {
    fc.assert(fc.property(resolvedArb, skeletonsArb, (readiness, skeletons) => {
      const { root } = build(readiness, skeletons);
      const draw = vi.fn();
      const watcher = observePausedCompositionReadiness(root, draw);
      try {
        settleFrames();
        expect(draw).toHaveBeenCalled();
      } finally {
        watcher.disconnect();
        root.remove();
      }
    }));
  });

  it('settles a request over exactly three drawn frames', () => {
    fc.assert(fc.property(resolvedArb, skeletonsArb, (readiness, skeletons) => {
      const { root } = build(readiness, skeletons);
      const draw = vi.fn();
      const watcher = observePausedCompositionReadiness(root, draw);
      try {
        settleFrames();
        draw.mockClear();
        watcher.request();
        settleFrames();
        expect(draw).toHaveBeenCalledTimes(3);
      } finally {
        watcher.disconnect();
        root.remove();
      }
    }));
  });

  it('never draws while any surface is loading or failed', () => {
    fc.assert(fc.property(unresolvedArb, skeletonsArb, (readiness, skeletons) => {
      const { root } = build(readiness, skeletons);
      const draw = vi.fn();
      const watcher = observePausedCompositionReadiness(root, draw);
      try {
        settleFrames();
        watcher.request();
        settleFrames();
        expect(draw).not.toHaveBeenCalled();
      } finally {
        watcher.disconnect();
        root.remove();
      }
    }));
  });
});

describe('bug eb50fc0-p: paused converters redraw once ready, and previews are coalesced', () => {
  const opArb = fc.oneof(
    { arbitrary: fc.record({ kind: fc.constant('set' as const), readiness: fc.constantFrom<Readiness>('absent', 'true', 'false', 'error'), surface: fc.nat() }), weight: 3 },
    { arbitrary: fc.record({ kind: fc.constant('skeleton' as const), present: fc.boolean() }), weight: 1 },
    { arbitrary: fc.constantFrom({ kind: 'request' as const }, { kind: 'load' as const }, { kind: 'visibility' as const }), weight: 2 },
    { arbitrary: fc.constant({ kind: 'frame' as const }), weight: 4 },
    { arbitrary: fc.constant({ kind: 'disconnect' as const }), weight: 1 },
  );

  it('draws only on a frame where the composition is resolved, at most once a frame, and never after disconnect', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.constantFrom<Readiness>('absent', 'true', 'false', 'error'), { maxLength: 3, minLength: 1 }),
      skeletonsArb, fc.array(opArb, { maxLength: 24, minLength: 1 }),
      async (readiness, skeletons, ops) => {
        const { root, surfaces } = build(readiness, skeletons);
        let disconnected = false;
        let drawsThisFrame = 0;
        const draw = vi.fn(() => {
          expect(inFrame).toBe(true);
          expect(disconnected).toBe(false);
          expect(root.querySelector('[data-live-material-ready="false"], [data-live-material-ready="error"]')).toBeNull();
          const ready = root.querySelector('[data-live-material-ready="true"]') !== null;
          expect(ready || root.querySelector('[data-shader-skeleton]') === null).toBe(true);
          drawsThisFrame += 1;
        });
        const watcher = observePausedCompositionReadiness(root, draw);
        try {
          for (const op of ops) {
            if (op.kind === 'set') setReadiness(surfaces[op.surface % surfaces.length]!, op.readiness);
            else if (op.kind === 'skeleton') {
              const existing = root.querySelector('[data-shader-skeleton]');
              if (op.present && !existing) root.appendChild(document.createElement('span')).setAttribute('data-shader-skeleton', 'loading');
              if (!op.present) existing?.remove();
            } else if (op.kind === 'request') watcher.request();
            else if (op.kind === 'load') surfaces[0]!.dispatchEvent(new Event('load'));
            else if (op.kind === 'visibility') document.dispatchEvent(new Event('visibilitychange'));
            else if (op.kind === 'disconnect') {
              watcher.disconnect();
              disconnected = true;
            } else {
              drawsThisFrame = 0;
              flushFrame();
              expect(drawsThisFrame).toBeLessThanOrEqual(1);
            }
            await flushMutations();
            expect(frames.size).toBeLessThanOrEqual(1);
            if (disconnected) expect(frames.size).toBe(0);
          }
        } finally {
          watcher.disconnect();
          root.remove();
        }
      },
    ), { numRuns: 60 });
  });

  it('raises the preview revision exactly once, two frames after the first of a burst of publishes', () => {
    fc.assert(fc.property(
      fc.integer({ max: 4, min: 1 }), fc.integer({ max: 4, min: 0 }), fc.integer({ max: 3, min: 0 }),
      fc.constantFrom('liveMaterialPreviewRevision' as const, 'shaderFramePreviewRevision' as const),
      (firstFrameCalls, secondFrameCalls, idleFrames, attribute) => {
        const surface = document.createElement('div');
        const signal = createLiveMaterialPreviewSignal(surface, attribute);
        try {
          for (let call = 0; call < firstFrameCalls; call += 1) signal.publish();
          flushFrame();
          expect(surface.dataset[attribute]).toBeUndefined();
          // Pointer and time previews keep publishing while the first redraw is pending.
          for (let call = 0; call < secondFrameCalls; call += 1) signal.publish();
          flushFrame();
          expect(surface.dataset[attribute]).toBe('1');
          for (let frame = 0; frame < idleFrames; frame += 1) flushFrame();
          expect(surface.dataset[attribute]).toBe('1');
          expect(frames.size).toBe(0);
        } finally {
          signal.dispose();
        }
      },
    ));
  });
});

describe('bug 1775fb3-b: a late shader runtime registration redraws paused effects', () => {
  const runtime = (redraw: boolean): LiveMaterialRuntime => ({
    freeze: () => undefined,
    readFrame: () => undefined,
    resume: () => undefined,
    ...(redraw ? { redraw: vi.fn() } : {}),
  });

  /** A paused composition: ready surfaces holding canvases, loose canvases, and canvases outside it. */
  const treeArb = fc.record({
    loose: fc.nat({ max: 2 }),
    outside: fc.nat({ max: 2 }),
    surfaces: fc.array(fc.nat({ max: 3 }), { maxLength: 3, minLength: 1 }),
  }).filter(({ loose, surfaces }) => loose + surfaces.reduce((sum, count) => sum + count, 0) > 0);

  function buildCanvases({ loose, outside, surfaces }: { loose: number; outside: number; surfaces: number[] }) {
    const root = document.createElement('div');
    const elsewhere = document.createElement('div');
    document.body.append(root, elsewhere);
    const canvas = (parent: HTMLElement) => parent.appendChild(document.createElement('canvas'));
    const inside: HTMLCanvasElement[] = [];
    for (const count of surfaces) {
      const surface = root.appendChild(document.createElement('div'));
      surface.dataset.liveMaterialReady = 'true';
      for (let index = 0; index < count; index += 1) inside.push(canvas(surface));
    }
    for (let index = 0; index < loose; index += 1) inside.push(canvas(root));
    const away = Array.from({ length: outside }, () => canvas(elsewhere));
    return { away, cleanup: () => { root.remove(); elsewhere.remove(); }, inside, root };
  }

  it('flags the canvas and redraws a settled paused composition after a late registration', async () => {
    await fc.assert(fc.asyncProperty(treeArb, fc.nat(), async (tree, pick) => {
      const dom = buildCanvases(tree);
      const draw = vi.fn();
      const watcher = observePausedCompositionReadiness(dom.root, draw);
      try {
        settleFrames();
        draw.mockClear();
        const canvas = dom.inside[pick % dom.inside.length]!;
        const unregister = registerLiveMaterialRuntime(canvas, runtime(true));
        expect(canvas.dataset.liveMaterialRuntimeReady).toBe('true');
        await flushMutations();
        settleFrames();
        expect(draw).toHaveBeenCalled();
        unregister();
      } finally {
        watcher.disconnect();
        dom.cleanup();
      }
    }), { numRuns: 50 });
  });

  const opArb = fc.oneof(
    fc.record({ canvas: fc.nat(), kind: fc.constant('register' as const), runtime: fc.nat() }),
    fc.record({ handle: fc.nat(), kind: fc.constant('unregister' as const) }),
    fc.record({ kind: fc.constant('redraw' as const), target: fc.option(fc.nat()) }),
  );

  type RegistryOp = typeof opArb extends fc.Arbitrary<infer Op> ? Op : never;

  /** The registry as documented: one runtime per canvas, and a stale release is a no-op. */
  function registryModel(canvases: readonly HTMLCanvasElement[], runtimes: readonly LiveMaterialRuntime[], root: HTMLElement) {
    const current = new Map<HTMLCanvasElement, LiveMaterialRuntime>();
    const handles: Array<{ canvas: HTMLCanvasElement; release: () => void; runtime: LiveMaterialRuntime }> = [];
    const expectedRedraws = new Map<LiveMaterialRuntime, number>();
    return {
      apply(op: RegistryOp) {
        if (op.kind === 'register') {
          const canvas = canvases[op.canvas % canvases.length]!;
          const registered = runtimes[op.runtime % runtimes.length]!;
          handles.push({ canvas, release: registerLiveMaterialRuntime(canvas, registered), runtime: registered });
          current.set(canvas, registered);
        } else if (op.kind === 'unregister' && handles.length > 0) {
          const handle = handles[op.handle % handles.length]!;
          handle.release();
          if (current.get(handle.canvas) === handle.runtime) current.delete(handle.canvas);
        } else if (op.kind === 'redraw') {
          const target = op.target === null ? root : canvases[op.target % canvases.length]!;
          const inScope = canvases.filter((canvas) => target === canvas || target.contains(canvas));
          const redrawn = inScope.map((canvas) => current.get(canvas)).filter((registered) => registered?.redraw);
          redrawn.forEach((registered) => expectedRedraws.set(registered!, (expectedRedraws.get(registered!) ?? 0) + 1));
          expect(requestLiveMaterialRedraw(target)).toBe(redrawn.length > 0);
        }
      },
      check() {
        for (const canvas of canvases) {
          expect(canvas.dataset.liveMaterialRuntimeReady).toBe(current.has(canvas) ? 'true' : undefined);
        }
        for (const registered of runtimes) {
          if (registered.redraw) expect(registered.redraw).toHaveBeenCalledTimes(expectedRedraws.get(registered) ?? 0);
        }
      },
      releaseAll: () => handles.forEach(({ release }) => release()),
    };
  }

  it('keeps the ready flag while the latest runtime is registered, and redraws exactly the registered runtimes that can', () => {
    fc.assert(fc.property(
      treeArb, fc.array(fc.boolean(), { maxLength: 3, minLength: 1 }), fc.array(opArb, { maxLength: 16, minLength: 1 }),
      (tree, canRedraw, ops) => {
        const dom = buildCanvases(tree);
        const model = registryModel([...dom.inside, ...dom.away], canRedraw.map(runtime), dom.root);
        try {
          for (const op of ops) {
            model.apply(op);
            model.check();
          }
        } finally {
          model.releaseAll();
          dom.cleanup();
        }
      },
    ));
  });
});
