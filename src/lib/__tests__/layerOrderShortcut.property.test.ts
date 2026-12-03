import { describe, expect, it } from 'vitest';

import { layerOrderShortcut } from '../layerOrderShortcut';
import { fc } from './property';

/** Typed characters, including the braces Shift produces and the brackets other layouts type elsewhere. */
const typedKeyArb = fc.oneof(
  fc.constantFrom('}', '{', ']', '[', '”', '“', '‘', '’', 'ü', '+', 'Dead'),
  fc.string({ maxLength: 3 }),
);

const otherCodeArb = fc.oneof(
  fc.constantFrom('Digit5', 'Digit6', 'Digit8', 'Digit9', 'KeyA', 'Quote', 'Backslash', ''),
  fc.string({ maxLength: 12 }),
).filter((code) => code !== 'BracketLeft' && code !== 'BracketRight');

describe('bug 8407294-a: bracket chords reorder by physical key even when Shift types braces', () => {
  it('BracketRight is forward, or front with Shift, whatever character it types', () => {
    fc.assert(fc.property(typedKeyArb, fc.boolean(), (key, shiftKey) => {
      expect(layerOrderShortcut({ code: 'BracketRight', key, shiftKey })).toBe(shiftKey ? 'front' : 'forward');
    }));
  });

  it('BracketLeft is backward, or back with Shift, whatever character it types', () => {
    // A BracketLeft key that types ] matches no known layout; the resolver reads the ] first there.
    fc.assert(fc.property(typedKeyArb.filter((key) => key !== ']'), fc.boolean(), (key, shiftKey) => {
      expect(layerOrderShortcut({ code: 'BracketLeft', key, shiftKey })).toBe(shiftKey ? 'back' : 'backward');
    }));
  });

  it('a ] or [ typed from another key maps the same way, and any other key maps to nothing', () => {
    fc.assert(fc.property(otherCodeArb, typedKeyArb, fc.boolean(), (code, key, shiftKey) => {
      const expected = key === ']' ? (shiftKey ? 'front' : 'forward') : key === '[' ? (shiftKey ? 'back' : 'backward') : null;
      expect(layerOrderShortcut({ code, key, shiftKey })).toBe(expected);
    }));
  });
});
