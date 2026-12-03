// @vitest-environment happy-dom

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DesignLabRangeControl from '@/components/DesignLabRangeControl';
import { fc } from '@/lib/__tests__/property';

const POINTER_ID = 7;
const INITIAL_VALUE = 50;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

type Finisher = 'input-pointerup' | 'window-pointerup' | 'input-pointercancel' | 'window-pointercancel' | 'lostpointercapture' | 'input-blur' | 'window-blur';
type DragStep = { type: 'input'; value: number } | { ms: number; type: 'wait' };
type Gesture =
  | { type: 'keyboard'; values: number[] }
  | { finisher: Finisher; steps: DragStep[]; type: 'drag' };

const valueArb = fc.integer({ max: 100, min: 0 });
const inputStepArb = valueArb.map((value): DragStep => ({ type: 'input', value }));
// Waits straddle the 16 ms preview throttle.
const waitStepArb = fc.integer({ max: 40, min: 1 }).map((ms): DragStep => ({ ms, type: 'wait' }));

const dragArb: fc.Arbitrary<Gesture> = fc.record({
  finisher: fc.constantFrom<Finisher>('input-pointerup', 'window-pointerup', 'input-pointercancel', 'window-pointercancel', 'lostpointercapture', 'input-blur', 'window-blur'),
  steps: fc.tuple(inputStepArb, fc.array(fc.oneof(inputStepArb, waitStepArb), { maxLength: 6 })).map(([first, rest]) => [first, ...rest]),
  type: fc.constant('drag' as const),
});
const keyboardArb: fc.Arbitrary<Gesture> = fc.record({
  type: fc.constant('keyboard' as const),
  values: fc.array(valueArb, { maxLength: 4, minLength: 1 }),
});

const scenarioArb = fc.record({
  gestures: fc.array(fc.oneof(keyboardArb, dragArb), { maxLength: 4, minLength: 1 }),
  // An optional last drag the control unmounts in the middle of.
  unmountDuring: fc.option(fc.array(fc.oneof(inputStepArb, waitStepArb), { maxLength: 4, minLength: 1 }), { nil: undefined }),
});

function render(root: Root, commits: number[], previews: number[]) {
  function Harness() {
    const [value, setValue] = useState(INITIAL_VALUE);
    return (
      <DesignLabRangeControl
        label='Text size'
        max={100}
        min={0}
        onChange={(next) => { commits.push(next); setValue(next); }}
        onPreview={(next) => { previews.push(next); }}
        step={1}
        value={value}
      />
    );
  }
  return act(async () => root.render(<Harness />));
}

/** A browser-made value change: the native setter (not React's tracked one), then input. */
function userInput(input: HTMLInputElement, value: number) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function pointer(target: EventTarget, type: string) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, isPrimary: true, pointerId: POINTER_ID }));
}

function finish(input: HTMLInputElement, finisher: Finisher) {
  if (finisher === 'input-pointerup') pointer(input, 'pointerup');
  if (finisher === 'window-pointerup') pointer(window, 'pointerup');
  if (finisher === 'input-pointercancel') pointer(input, 'pointercancel');
  if (finisher === 'window-pointercancel') pointer(window, 'pointercancel');
  if (finisher === 'lostpointercapture') pointer(input, 'lostpointercapture');
  if (finisher === 'input-blur') input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  if (finisher === 'window-blur') window.dispatchEvent(new Event('blur'));
}

async function runSteps(input: HTMLInputElement, steps: readonly DragStep[]) {
  for (const step of steps) {
    await act(async () => {
      if (step.type === 'input') userInput(input, step.value);
      else vi.advanceTimersByTime(step.ms);
    });
  }
}

describe('bug 9a2eb9a-b: a range edit commits its last value exactly once', () => {
  it('commits keyboard input at once, a drag once on release wherever it ends, and nothing after unmount', async () => {
    await fc.assert(fc.asyncProperty(scenarioArb, async ({ gestures, unmountDuring }) => {
      const commits: number[] = [];
      const previews: number[] = [];
      const container = document.createElement('div');
      document.body.append(container);
      const root = createRoot(container);
      let mounted = true;
      try {
        await render(root, commits, previews);
        const input = container.querySelector<HTMLInputElement>('input[aria-label="Text size"]')!;

        for (const gesture of gestures) {
          if (gesture.type === 'keyboard') {
            for (const value of gesture.values) {
              const before = commits.length;
              // Keyboard and assistive input has no release: it commits before anyone can read the source.
              await act(async () => userInput(input, value));
              expect(commits.slice(before)).toEqual([value]);
            }
            continue;
          }
          const before = commits.length;
          await act(async () => pointer(input, 'pointerdown'));
          await runSteps(input, gesture.steps);
          // A drag is one transaction: no commit until it ends.
          expect(commits.slice(before)).toEqual([]);
          const last = gesture.steps.filter((step) => step.type === 'input').at(-1)!.value;
          await act(async () => finish(input, gesture.finisher));
          await act(async () => vi.advanceTimersByTime(100));
          expect(commits.slice(before)).toEqual([last]);
        }

        if (unmountDuring) {
          await act(async () => pointer(input, 'pointerdown'));
          await runSteps(input, unmountDuring);
          const settled = { commits: commits.length, previews: previews.length };
          await act(async () => root.unmount());
          mounted = false;
          await act(async () => vi.advanceTimersByTime(100));
          await act(async () => pointer(window, 'pointerup'));
          expect({ commits: commits.length, previews: previews.length }).toEqual(settled);
        }
      } finally {
        if (mounted) await act(async () => root.unmount());
        container.remove();
      }
    }), { numRuns: 25 });
  });
});
