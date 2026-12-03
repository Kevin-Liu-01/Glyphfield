import { describe, expect, it } from 'vitest';

import { resolveDesignLabShortcut, type DesignLabShortcutKey } from '../designLabShortcuts';
import { fc } from './property';

/** Any typed character: Shift and layouts change `key`, so the chord must not depend on it. */
const typedKeyArb = fc.oneof(
  fc.constantFrom('a', 'A', 'd', 'D', 'g', 'G', ']', '[', '}', '{', 'å', '∂', '©', 'Dead', 'Unidentified'),
  fc.string({ maxLength: 3 }),
);

/** ⌘ on macOS, Ctrl elsewhere, or both: at least one is held, Option is not. */
const commandArb = fc.constantFrom(
  { ctrlKey: false, metaKey: true },
  { ctrlKey: true, metaKey: false },
  { ctrlKey: true, metaKey: true },
);

const listedCode = fc.constantFrom('BracketRight', 'BracketLeft', 'KeyA', 'KeyD', 'KeyG');

function expectedCommand(code: string, shiftKey: boolean) {
  if (code === 'BracketRight' || code === 'BracketLeft') {
    return { direction: code === 'BracketRight' ? 'forward' : 'backward', kind: 'order', toEdge: shiftKey };
  }
  if (code === 'KeyG') return { kind: shiftKey ? 'ungroup' : 'group' };
  if (shiftKey) return undefined;
  return code === 'KeyA' ? { kind: 'select-all' } : { kind: 'duplicate' };
}

describe('bug 3fe1fcc-a: the listed Design Lab chords resolve wherever Design Lab has focus', () => {
  it('⌘ or Ctrl with a bracket, A, D or G resolves by physical key, whatever the typed character', () => {
    fc.assert(fc.property(commandArb, listedCode, typedKeyArb, fc.boolean(), (command, code, key, shiftKey) => {
      const event: DesignLabShortcutKey = { ...command, altKey: false, code, key, shiftKey };
      const expected = expectedCommand(code, shiftKey);
      // Shift+⌘A and Shift+⌘D are not listed; the invariant says nothing about them.
      if (expected) expect(resolveDesignLabShortcut(event)).toEqual(expected);
    }));
  });

  it('Backspace or Delete with no modifier deletes, from any physical key and with or without Shift', () => {
    fc.assert(fc.property(fc.constantFrom('Backspace', 'Delete'), fc.string({ maxLength: 12 }), fc.boolean(), (key, code, shiftKey) => {
      const event: DesignLabShortcutKey = { altKey: false, code, ctrlKey: false, key, metaKey: false, shiftKey };
      expect(resolveDesignLabShortcut(event)).toEqual({ kind: 'delete' });
    }));
  });
});
