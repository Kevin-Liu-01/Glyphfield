// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shouldMountLiveMaterial, waitForLiveMaterialReady } from '../liveMaterialReadiness';
import { fc } from './property';

describe('bug 7f99591-o: a capture mounts offscreen shaders', () => {
  it('mounts exactly when enabled, in an active workspace, and capturing, kept active or visible', () => {
    fc.assert(fc.property(
      fc.boolean(), fc.option(fc.double()), fc.boolean(), fc.boolean(), fc.boolean(),
      (activeWhileMounted, captureTimeMs, enabled, renderVisible, workspaceActive) => {
        expect(shouldMountLiveMaterial({ activeWhileMounted, captureTimeMs, enabled, renderVisible, workspaceActive }))
          .toBe(enabled && workspaceActive && (captureTimeMs !== null || activeWhileMounted || renderVisible));
      },
    ));
  });
});

type Readiness = 'absent' | 'true' | 'false' | 'error';
type Outcome = 'pending' | 'resolved' | 'failed' | 'timed out';

describe('bug 7f99591-n: export waits for every shader to be ready', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  const readinessArb = fc.constantFrom<Readiness>('absent', 'true', 'false', 'error');
  /** Node 0 is the root. Every other node hangs under an earlier node. */
  const treeArb = fc.array(fc.record({ parent: fc.nat(), readiness: readinessArb }), { maxLength: 6 });
  const stepArb = fc.record({
    after: fc.integer({ max: 600, min: 0 }),
    change: fc.oneof(
      { arbitrary: readinessArb.map((readiness) => ({ kind: 'set' as const, readiness })), weight: 4 },
      { arbitrary: fc.constant({ kind: 'remove' as const }), weight: 1 },
    ),
    node: fc.nat(),
  });

  async function flushMicrotasks() {
    for (let turn = 0; turn < 6; turn += 1) await Promise.resolve();
  }
  function setReadiness(node: HTMLElement, readiness: Readiness) {
    if (readiness === 'absent') node.removeAttribute('data-live-material-ready');
    else node.setAttribute('data-live-material-ready', readiness);
  }

  it('fails on an error, resolves once nothing is loading, and otherwise times out', async () => {
    await fc.assert(fc.asyncProperty(
      readinessArb, treeArb, fc.array(stepArb, { maxLength: 8 }), fc.integer({ max: 2_000, min: 1 }),
      async (rootReadiness, children, steps, timeoutMs) => {
        const nodes = [document.createElement('div')];
        const parents = [-1];
        setReadiness(nodes[0]!, rootReadiness);
        children.forEach(({ parent, readiness }, index) => {
          const node = document.createElement('div');
          setReadiness(node, readiness);
          parents.push(parent % (index + 1));
          nodes[parents.at(-1)!]!.append(node);
          nodes.push(node);
        });
        const removed = new Set<number>();
        const attached = (index: number): boolean => index === 0 || (!removed.has(index) && attached(parents[index]!));
        const states = () => nodes.filter((_, index) => attached(index)).map((node) => node.getAttribute('data-live-material-ready'));
        const settled = (): Outcome => states().includes('error') ? 'failed' : states().includes('false') ? 'pending' : 'resolved';

        let outcome: Outcome = 'pending';
        waitForLiveMaterialReady(nodes[0]!, timeoutMs).then(
          () => { outcome = 'resolved'; },
          (error: Error) => { outcome = error.message.includes('still loading') ? 'timed out' : 'failed'; },
        );
        await flushMicrotasks();
        let expected = settled();
        expect(outcome).toBe(expected);

        let elapsed = 0;
        for (const { after, change, node } of steps) {
          vi.advanceTimersByTime(after);
          elapsed += after;
          if (expected === 'pending' && elapsed >= timeoutMs) expected = 'timed out';
          const target = node % nodes.length;
          if (change.kind === 'remove' && target > 0) {
            nodes[target]!.remove();
            removed.add(target);
          } else if (change.kind === 'set') {
            setReadiness(nodes[target]!, change.readiness);
          }
          await flushMicrotasks();
          if (expected === 'pending') expected = settled();
          expect(outcome).toBe(expected);
        }
        vi.advanceTimersByTime(timeoutMs);
        await flushMicrotasks();
        expect(outcome).toBe(expected === 'pending' ? 'timed out' : expected);
      },
    ), { numRuns: 60 });
  });
});
