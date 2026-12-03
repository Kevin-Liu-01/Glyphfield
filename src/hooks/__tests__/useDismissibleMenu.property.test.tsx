// @vitest-environment happy-dom

import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { fc } from '@/lib/__tests__/property';
import { useDismissibleMenu } from '../useDismissibleMenu';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function Harness({ onDismiss }: { onDismiss: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useDismissibleMenu(rootRef, onDismiss);
  return <div ref={rootRef}><input aria-label='Draft name' /></div>;
}

type KeyPress = {
  /** Where the event starts. It bubbles to document either way. */
  from: 'document' | 'inner' | 'outside';
  key: string;
  /** An inner control handled the key first, as a draft editor cancelling on Escape does. */
  handled: boolean;
};

const keyPressArb: fc.Arbitrary<KeyPress> = fc.record({
  from: fc.constantFrom('document', 'inner', 'outside'),
  handled: fc.boolean(),
  key: fc.oneof(
    { arbitrary: fc.constant('Escape'), weight: 4 },
    { arbitrary: fc.constantFrom('Esc', 'escape', 'Enter', 'Tab', ' ', 'a', 'ArrowDown'), weight: 2 },
    { arbitrary: fc.string({ maxLength: 3 }), weight: 1 },
  ),
});

describe('bug 84b89d2-e: Escape dismisses only when no inner control handled it', () => {
  it('runs onDismiss exactly for unhandled Escape keydowns on document', () => {
    fc.assert(fc.property(fc.array(keyPressArb, { maxLength: 12 }), (presses) => {
      const onDismiss = vi.fn();
      const container = document.createElement('div');
      const outside = document.createElement('button');
      document.body.append(container, outside);
      const root = createRoot(container);
      act(() => root.render(<Harness onDismiss={onDismiss} />));
      const inner = container.querySelector('input')!;
      // The inner control's own handler runs before the event reaches document.
      const handleInner = (event: Event) => {
        if ((event as KeyboardEvent & { handledByControl?: boolean }).handledByControl) event.preventDefault();
      };
      inner.addEventListener('keydown', handleInner);
      outside.addEventListener('keydown', handleInner);
      // A key handled with document as its target is cancelled by a capture listener first.
      window.addEventListener('keydown', handleInner, true);
      try {
        let expected = 0;
        for (const press of presses) {
          const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: press.key });
          if (press.handled) Object.assign(event, { handledByControl: true });
          const target = press.from === 'document' ? document : press.from === 'inner' ? inner : outside;
          act(() => { target.dispatchEvent(event); });
          if (press.key === 'Escape' && !press.handled) expected += 1;
          expect(onDismiss).toHaveBeenCalledTimes(expected);
        }
      } finally {
        window.removeEventListener('keydown', handleInner, true);
        act(() => root.unmount());
        container.remove();
        outside.remove();
      }
    }), { numRuns: 25 });
  });
});
