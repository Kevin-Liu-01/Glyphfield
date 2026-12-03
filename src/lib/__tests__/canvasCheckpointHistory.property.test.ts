import { describe, expect, it } from 'vitest';

import {
  type CanvasCheckpointHistory,
  checkpointCanvasHistory,
  redoCanvasCheckpointHistory,
  undoCanvasCheckpointHistory,
} from '../canvasCheckpointHistory';
import { fc } from './property';

// Invariants HI-08, HI-09 and HI-22 in invariants/INVARIANTS.md.

type Entry = { signature: string };
type Command = { kind: 'checkpoint' } | { kind: 'edit'; value: string } | { kind: 'redo' } | { kind: 'undo' };

const command: fc.Arbitrary<Command> = fc.oneof(
  { arbitrary: fc.constantFrom('a', 'b', 'c', 'd', 'e').map((value) => ({ kind: 'edit' as const, value })), weight: 4 },
  { arbitrary: fc.constant({ kind: 'checkpoint' as const }), weight: 2 },
  { arbitrary: fc.constant({ kind: 'undo' as const }), weight: 3 },
  { arbitrary: fc.constant({ kind: 'redo' as const }), weight: 1 },
);

/** The model: a list of saved states, a cursor into it, and the live editor state. */
type Model = { cursor: number; live: string; timeline: string[] };

function modelStep({ cursor, live, timeline }: Model, step: Command): Model {
  if (step.kind === 'edit') return { cursor, live: step.value, timeline };
  if (step.kind === 'checkpoint') {
    if (live === timeline[cursor]) return { cursor, live, timeline };
    const next = [...timeline.slice(0, cursor + 1), live].slice(-40);
    return { cursor: next.length - 1, live, timeline: next };
  }
  if (step.kind === 'undo') {
    // An unsaved live edit is undone first, and becomes the redo target.
    if (live !== timeline[cursor]) return { cursor, live: timeline[cursor]!, timeline: [...timeline.slice(0, cursor + 1), live] };
    return cursor > 0 ? { cursor: cursor - 1, live: timeline[cursor - 1]!, timeline } : { cursor, live, timeline };
  }
  const canRedo = live === timeline[cursor] && cursor < timeline.length - 1;
  return canRedo ? { cursor: cursor + 1, live: timeline[cursor + 1]!, timeline } : { cursor, live, timeline };
}

function historyStep(history: CanvasCheckpointHistory<Entry>, live: string, step: Command) {
  if (step.kind === 'edit') return { history, restored: null };
  if (step.kind === 'checkpoint') return { history: checkpointCanvasHistory(history, { signature: live }), restored: null };
  const result = step.kind === 'undo' ? undoCanvasCheckpointHistory(history, { signature: live }) : redoCanvasCheckpointHistory(history, live);
  return result ? { history: result.history, restored: result.restored.signature } : { history, restored: null };
}

describe('INV HI-08: checkpoint history is a cursor over a list of states', () => {
  it('matches the cursor model for any command sequence, with at most 39 past entries', () => {
    fc.assert(fc.property(fc.array(command, { maxLength: 120 }), (commands) => {
      let history: CanvasCheckpointHistory<Entry> = checkpointCanvasHistory({ future: [], past: [], present: null }, { signature: 'a' });
      let model: Model = { cursor: 0, live: 'a', timeline: ['a'] };
      for (const step of commands) {
        const result = historyStep(history, model.live, step);
        model = modelStep(model, step);
        history = result.history;
        if (result.restored !== null) expect(result.restored).toBe(model.live);
        const real = [...history.past.map(({ signature }) => signature), history.present!.signature, ...history.future.map(({ signature }) => signature)];
        expect(history.present!.signature).toBe(model.timeline[model.cursor]);
        expect(real).toEqual(model.timeline.slice(Math.max(0, model.cursor - history.past.length)));
        expect(history.past.length).toBeLessThanOrEqual(39);
      }
    }), { numRuns: 300 });
  });
});

describe('INV HI-09: re-checkpointing an unchanged state adds no entry', () => {
  it('returns the same history object', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom('a', 'b', 'c'), { maxLength: 10, minLength: 1 }), (signatures) => {
      let history: CanvasCheckpointHistory<Entry> = { future: [], past: [], present: null };
      for (const signature of signatures) history = checkpointCanvasHistory(history, { signature });
      expect(checkpointCanvasHistory(history, { signature: signatures.at(-1)! })).toBe(history);
    }));
  });
});

// Lane C: fixed bugs as properties (bug-properties/RESULTS.md).

type EntryLaneC = { label: string; signature: string };

const MAX_PAST = 39;

/** Distinct signatures for every committed entry, plus one more for the live edit. */
const scenarioArb = fc.record({
  futureLength: fc.integer({ max: 5, min: 0 }),
  pastLength: fc.integer({ max: 45, min: 0 }),
}).chain(({ futureLength, pastLength }) => fc.uniqueArray(
  fc.string({ maxLength: 6, minLength: 1 }),
  { maxLength: pastLength + futureLength + 2, minLength: pastLength + futureLength + 2 },
).map((signatures) => {
  const entries = signatures.map((signature, index): EntryLaneC => ({ label: `edit ${index}`, signature }));
  const history: CanvasCheckpointHistory<EntryLaneC> = {
    future: entries.slice(pastLength + 1, pastLength + 1 + futureLength),
    past: entries.slice(0, pastLength),
    present: entries[pastLength]!,
  };
  return { history, live: entries.at(-1)! };
}));

describe('bug 07c79dc-c: undo of a live edit replaces the redo stack with that edit', () => {
  it('restores the present, undoes the live edit and leaves exactly [live] to redo', () => {
    fc.assert(fc.property(scenarioArb, ({ history, live }) => {
      const before = structuredClone(history);
      const present = history.present!;
      const undo = undoCanvasCheckpointHistory(history, live)!;

      expect(undo).not.toBeNull();
      expect(undo.restored).toBe(present);
      expect(undo.undone).toBe(live);
      expect(undo.history.present).toBe(present);
      expect(undo.history.past).toEqual(before.past);
      expect(undo.history.future).toHaveLength(1);
      expect(undo.history.future[0]).toBe(live);
      expect(history).toEqual(before);

      // The live edit is the only redo, so redo brings it back and nothing obsolete follows it.
      const redo = redoCanvasCheckpointHistory(undo.history, present.signature)!;
      expect(redo).not.toBeNull();
      expect(redo.restored).toBe(live);
      expect(redo.history.present).toBe(live);
      expect(redo.history.future).toEqual([]);
      expect(redo.history.past).toEqual([...before.past, present].slice(-MAX_PAST));
    }));
  });
});

describe('bug 07c79dc-d: redo is unavailable while an uncommitted live edit differs from the present', () => {
  const withFutureArb = scenarioArb.filter(({ history }) => history.future.length > 0);

  it('returns null for a live signature that is not the present one', () => {
    fc.assert(fc.property(withFutureArb, ({ history, live }) => {
      const before = structuredClone(history);
      expect(redoCanvasCheckpointHistory(history, live.signature)).toBeNull();
      expect(history).toEqual(before);
    }));
  });

  it('restores future[0] and caps past at 39 entries when the live signature is the present one', () => {
    fc.assert(fc.property(withFutureArb, ({ history }) => {
      const before = structuredClone(history);
      const redo = redoCanvasCheckpointHistory(history, history.present!.signature)!;
      expect(redo).not.toBeNull();
      expect(redo.restored).toBe(history.future[0]);
      expect(redo.history.present).toBe(history.future[0]);
      expect(redo.history.future).toEqual(before.future.slice(1));
      expect(redo.history.past).toEqual([...before.past, before.present].slice(-MAX_PAST));
      expect(redo.history.past.length).toBeLessThanOrEqual(MAX_PAST);
      expect(history).toEqual(before);
    }));
  });
});
