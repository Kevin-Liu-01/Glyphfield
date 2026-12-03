// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';
import { useDeferredRuntime } from '@/hooks/useDeferredRuntime';

const DELAY_MS = 150;

type RuntimeProps = {
  deferWhileInteracting: boolean;
  enabled: boolean;
  resetWhenDisabled: boolean;
  urgent: boolean;
};

function RuntimeHarness({ useIdleCallback, ...props }: RuntimeProps & { useIdleCallback: boolean }) {
  const ready = useDeferredRuntime(props.enabled, DELAY_MS, {
    deferWhileInteracting: props.deferWhileInteracting,
    resetWhenDisabled: props.resetWhenDisabled,
    urgent: props.urgent,
    useIdleCallback,
  });
  return <output>{ready ? 'ready' : 'waiting'}</output>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // A property that exists but is undefined, as some embedded browsers ship it.
  vi.stubGlobal('requestIdleCallback', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount() {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
}

function unmount() {
  act(() => root.unmount());
  container.remove();
}

function shownReady(): boolean {
  return container.textContent === 'ready';
}

/**
 * The hook's admission contract, without pointers: the effect re-runs whenever
 * its dependencies change, a re-run cancels the pending delay and starts a new
 * one, the delay latches `ready`, and urgent admission needs no timer.
 */
class AdmissionModel {
  now = 0;
  ready = false;
  timerAt: number | null = null;
  props: RuntimeProps | null = null;
  private deps = '';

  private urgentAdmission(props: RuntimeProps) {
    return props.enabled && props.urgent && !props.deferWhileInteracting;
  }

  private settleEffects() {
    for (;;) {
      const props = this.props!;
      const deps = JSON.stringify([props.deferWhileInteracting, props.enabled, this.ready, props.resetWhenDisabled, this.urgentAdmission(props)]);
      if (deps === this.deps) return;
      this.deps = deps;
      this.timerAt = null;
      if (!props.enabled) {
        if (props.resetWhenDisabled && this.ready) this.ready = false;
        continue;
      }
      if (this.ready) continue;
      if (this.urgentAdmission(props)) {
        this.ready = true;
        continue;
      }
      this.timerAt = this.now + DELAY_MS;
    }
  }

  render(props: RuntimeProps) {
    this.props = props;
    this.settleEffects();
  }

  advance(milliseconds: number) {
    const end = this.now + milliseconds;
    if (this.timerAt !== null && this.timerAt <= end) {
      this.now = this.timerAt;
      this.timerAt = null;
      this.ready = true;
      this.settleEffects();
    }
    this.now = end;
  }

  shown(): boolean {
    return this.ready || this.urgentAdmission(this.props!);
  }
}

const runtimePropsArb: fc.Arbitrary<RuntimeProps> = fc.record({
  deferWhileInteracting: fc.boolean(),
  enabled: fc.oneof({ arbitrary: fc.constant(true), weight: 3 }, { arbitrary: fc.constant(false), weight: 1 }),
  resetWhenDisabled: fc.boolean(),
  urgent: fc.boolean(),
});

type AdmissionStep = { props: RuntimeProps; type: 'render' } | { milliseconds: number; type: 'advance' };

const admissionStepArb: fc.Arbitrary<AdmissionStep> = fc.oneof(
  { arbitrary: runtimePropsArb.map((props) => ({ props, type: 'render' as const })), weight: 3 },
  { arbitrary: fc.integer({ max: 400, min: 0 }).map((milliseconds) => ({ milliseconds, type: 'advance' as const })), weight: 2 },
);

describe('bug 3fe722c-d: urgent admission is immediate, latched and never bypasses interaction deferral', () => {
  it('matches the admission model for every render and timer sequence', () => {
    fc.assert(fc.property(
      runtimePropsArb,
      fc.array(admissionStepArb, { maxLength: 14 }),
      fc.boolean(),
      (initial, steps, useIdleCallback) => {
        const model = new AdmissionModel();
        mount();
        try {
          const render = (props: RuntimeProps) => {
            act(() => root.render(<RuntimeHarness {...props} useIdleCallback={useIdleCallback} />));
            model.render(props);
          };
          render(initial);
          expect(shownReady()).toBe(model.shown());
          for (const step of steps) {
            if (step.type === 'render') {
              const wasReady = shownReady();
              render(step.props);
              // Urgent admission needs no timer or idle callback.
              if (step.props.enabled && step.props.urgent && !step.props.deferWhileInteracting) expect(shownReady()).toBe(true);
              // Disabling with reset releases the runtime.
              if (!step.props.enabled && step.props.resetWhenDisabled) expect(shownReady()).toBe(false);
              // Readiness stays latched unless reset.
              if (wasReady && !(!step.props.enabled && step.props.resetWhenDisabled)) expect(shownReady()).toBe(true);
            } else {
              act(() => vi.advanceTimersByTime(step.milliseconds));
              model.advance(step.milliseconds);
            }
            expect(shownReady()).toBe(model.shown());
          }
        } finally {
          unmount();
        }
      },
    ), { numRuns: 25 });
  });

  it('keeps an editor that defers interaction waiting while a pointer is held, however urgent', () => {
    fc.assert(fc.property(
      fc.array(fc.oneof(
        fc.boolean().map((urgent) => ({ type: 'urgent' as const, urgent })),
        fc.integer({ max: 2_000, min: 0 }).map((milliseconds) => ({ milliseconds, type: 'advance' as const })),
      ), { maxLength: 10 }),
      (steps) => {
        mount();
        try {
          const render = (urgent: boolean) => act(() => root.render(
            <RuntimeHarness deferWhileInteracting enabled resetWhenDisabled={false} urgent={urgent} useIdleCallback={false} />,
          ));
          render(false);
          act(() => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1 })); });
          for (const step of steps) {
            if (step.type === 'urgent') render(step.urgent);
            else act(() => vi.advanceTimersByTime(step.milliseconds));
            expect(shownReady()).toBe(false);
          }
          act(() => { window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 })); });
        } finally {
          unmount();
        }
      },
    ), { numRuns: 25 });
  });
});

type GestureStep =
  | { pointerId: number; type: 'pointerdown' | 'pointerup' | 'pointercancel' }
  | { type: 'blur' }
  | { type: 'keydown' }
  | { milliseconds: number; type: 'advance' };

const gestureStepArb: fc.Arbitrary<GestureStep> = fc.oneof(
  { arbitrary: fc.record({ pointerId: fc.integer({ max: 3, min: 1 }), type: fc.constantFrom('pointerdown', 'pointerup', 'pointercancel') }), weight: 4 },
  { arbitrary: fc.constantFrom<GestureStep>({ type: 'blur' }, { type: 'keydown' }), weight: 1 },
  { arbitrary: fc.integer({ max: 2_000, min: 0 }).map((milliseconds) => ({ milliseconds, type: 'advance' as const })), weight: 4 },
);

/**
 * The gesture contract: held pointers block admission, the quiet period
 * restarts when the last pointer lifts (or on blur and key input with no
 * pointer held), and admission latches.
 */
class GestureModel {
  private readonly held = new Set<number>();
  private now = 0;
  private quietUntil: number | null = DELAY_MS;
  ready = false;

  apply(step: GestureStep) {
    if (step.type === 'advance') {
      this.now += step.milliseconds;
      if (!this.ready && this.quietUntil !== null && this.quietUntil <= this.now) this.ready = true;
      return;
    }
    if (this.ready) return;
    if (step.type === 'blur') {
      this.held.clear();
      this.quietUntil = this.now + DELAY_MS;
    } else if (step.type === 'keydown') {
      if (this.held.size === 0) this.quietUntil = this.now + DELAY_MS;
    } else if (step.type === 'pointerdown') {
      this.held.add(step.pointerId);
      this.quietUntil = null;
    } else if (this.held.delete(step.pointerId) && this.held.size === 0) {
      this.quietUntil = this.now + DELAY_MS;
    }
  }
}

function dispatchGesture(step: GestureStep) {
  act(() => {
    if (step.type === 'advance') vi.advanceTimersByTime(step.milliseconds);
    else if (step.type === 'blur') window.dispatchEvent(new Event('blur'));
    else if (step.type === 'keydown') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }));
    else window.dispatchEvent(new PointerEvent(step.type, { pointerId: step.pointerId }));
  });
}

describe('bug 07c79dc-a: a deferred runtime becomes ready only after a quiet period with no pointer held', () => {
  it('admits exactly when no pointer is down and the delay has passed since the last release or interaction', () => {
    fc.assert(fc.property(fc.array(gestureStepArb, { maxLength: 16 }), fc.boolean(), (steps, useIdleCallback) => {
      mount();
      try {
        act(() => root.render(
          <RuntimeHarness deferWhileInteracting enabled resetWhenDisabled={false} urgent={false} useIdleCallback={useIdleCallback} />,
        ));
        const model = new GestureModel();
        for (const step of steps) {
          dispatchGesture(step);
          model.apply(step);
          expect(shownReady()).toBe(model.ready);
        }
      } finally {
        unmount();
      }
    }), { numRuns: 25 });
  });
});
