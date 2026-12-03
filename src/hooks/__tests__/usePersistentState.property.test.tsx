// @vitest-environment happy-dom

import { act, useLayoutEffect, type Dispatch, type SetStateAction } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';
import { readPersistentValue, schedulePersistentWrite, usePersistentState } from '@/hooks/usePersistentState';

/** Longer than the 120 ms quiet period plus the 1 s idle-callback timeout. */
const FLUSH_MS = 2_000;

let stored: Map<string, string>;
let runId = 0;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  stored = new Map();
  vi.spyOn(window.localStorage, 'getItem').mockImplementation((key) => stored.get(key) ?? null);
  vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => { stored.set(key, value); });
  vi.spyOn(window.localStorage, 'removeItem').mockImplementation((key) => { stored.delete(key); });
});

afterEach(() => {
  // Land every queued write so module state never leaks into the next test.
  window.dispatchEvent(new Event('pagehide'));
  vi.runOnlyPendingTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** JSON values that survive a stringify/parse round trip unchanged. */
const jsonArb: fc.Arbitrary<unknown> = fc.jsonValue({ maxDepth: 2 }).map((value) => JSON.parse(JSON.stringify(value)) as unknown);

type Value = unknown;
type Commit = { setValue: Dispatch<SetStateAction<Value>>; value: Value };

function Harness({ initial, onCommit, storageKey }: {
  initial: Value | (() => Value);
  onCommit: (commit: Commit) => void;
  storageKey: string;
}) {
  const [value, setValue] = usePersistentState<Value>(storageKey, initial);
  useLayoutEffect(() => { onCommit({ setValue, value }); });
  return null;
}

/**
 * An update: a new value, the current value itself, a functional update that
 * returns it, or (for primitives) an equal primitive. NaN checks Object.is.
 */
type Update =
  | { kind: 'value'; value: Value }
  | { kind: 'same' }
  | { kind: 'identity' }
  | { kind: 'copy' };

const updateArb: fc.Arbitrary<Update> = fc.oneof(
  { arbitrary: fc.oneof(jsonArb, fc.constantFrom<Value>(0, 1, 'a', true, Number.NaN)).map((value) => ({ kind: 'value' as const, value })), weight: 3 },
  { arbitrary: fc.constantFrom<Update>({ kind: 'same' }, { kind: 'identity' }, { kind: 'copy' }), weight: 2 },
);

describe('bug 3fe722c-a: a lazy default runs once and Object.is-equal updates neither commit nor write', () => {
  it('commits and writes exactly for real changes', async () => {
    await fc.assert(fc.asyncProperty(
      fc.oneof(jsonArb, fc.constantFrom<Value>(0, 'a', Number.NaN)),
      fc.boolean(),
      fc.option(jsonArb, { nil: undefined }),
      fc.array(updateArb, { maxLength: 8 }),
      async (defaultValue, lazy, storedValue, updates) => {
        const storageKey = `property-draft-${(runId += 1)}`;
        if (storedValue !== undefined) stored.set(storageKey, JSON.stringify(storedValue));
        const thunk = vi.fn(() => defaultValue);
        const commits: Commit[] = [];
        const container = document.createElement('div');
        const root = createRoot(container);
        try {
          await act(async () => root.render(
            <Harness initial={lazy ? thunk : defaultValue} onCommit={(commit) => commits.push(commit)} storageKey={storageKey} />,
          ));
          const hydrated = storedValue === undefined ? defaultValue : JSON.parse(JSON.stringify(storedValue)) as Value;
          // Nothing stored (or an Object.is-equal stored primitive): one commit. Otherwise one hydration commit.
          const expectedMountCommits = storedValue === undefined || Object.is(defaultValue, hydrated) ? 1 : 2;
          expect(commits).toHaveLength(expectedMountCommits);
          expect(commits.at(-1)!.value).toEqual(hydrated);
          vi.mocked(window.localStorage.setItem).mockClear();

          for (const update of updates) {
            const current = commits.at(-1)!;
            const before = commits.length;
            let next: Value;
            await act(async () => {
              if (update.kind === 'same') {
                next = current.value;
                current.setValue(current.value);
              } else if (update.kind === 'identity') {
                next = current.value;
                current.setValue((value: Value) => value);
              } else if (update.kind === 'copy') {
                next = typeof current.value === 'object' && current.value !== null ? structuredClone(current.value) : current.value;
                current.setValue(next);
              } else {
                next = update.value;
                current.setValue(update.value);
              }
            });
            await act(async () => { vi.advanceTimersByTime(FLUSH_MS); });
            const setItem = vi.mocked(window.localStorage.setItem);
            if (Object.is(current.value, next!)) {
              expect(commits).toHaveLength(before);
              expect(setItem).not.toHaveBeenCalled();
            } else {
              expect(commits).toHaveLength(before + 1);
              expect(commits.at(-1)!.value).toBe(next!);
              expect(setItem).toHaveBeenCalledExactlyOnceWith(storageKey, JSON.stringify(next!));
            }
            setItem.mockClear();
          }
          if (lazy) expect(thunk).toHaveBeenCalledOnce();
          else expect(thunk).not.toHaveBeenCalled();
        } finally {
          await act(async () => root.unmount());
        }
      },
    ), { numRuns: 25 });
  });
});

type WriteStep =
  | { key: number; type: 'write'; value: Value }
  | { milliseconds: number; type: 'advance' };

const KEYS = 3;

const writeStepArb: fc.Arbitrary<WriteStep> = fc.oneof(
  { arbitrary: fc.record({ key: fc.integer({ max: KEYS - 1, min: 0 }), type: fc.constant('write' as const), value: jsonArb }), weight: 3 },
  { arbitrary: fc.record({ milliseconds: fc.integer({ max: 1_500, min: 0 }), type: fc.constant('advance' as const) }), weight: 2 },
);

describe('bug 7f99591-d: a read returns the newest scheduled value for its key, flushed or not', () => {
  it('reads see the latest queued write per key before and after the debounce', () => {
    fc.assert(fc.property(
      fc.array(fc.option(jsonArb, { nil: undefined }), { maxLength: KEYS, minLength: KEYS }),
      fc.array(writeStepArb, { maxLength: 16 }),
      (initial, steps) => {
        const prefix = `property-read-${(runId += 1)}`;
        const keys = Array.from({ length: KEYS }, (_, index) => `${prefix}:${index}`);
        const fallback = { fallback: prefix };
        const model = new Map<string, Value>();
        initial.forEach((value, index) => {
          if (value === undefined) return;
          stored.set(keys[index]!, JSON.stringify(value));
          model.set(keys[index]!, value);
        });
        const expectReads = () => {
          for (const key of keys) {
            expect(readPersistentValue(key, fallback)).toEqual(model.has(key) ? model.get(key) : fallback);
          }
        };
        expectReads();
        for (const step of steps) {
          if (step.type === 'write') {
            schedulePersistentWrite(keys[step.key]!, step.value);
            model.set(keys[step.key]!, step.value);
          } else {
            vi.advanceTimersByTime(step.milliseconds);
          }
          expectReads();
        }
        vi.advanceTimersByTime(FLUSH_MS);
        expectReads();
      },
    ));
  });
});
