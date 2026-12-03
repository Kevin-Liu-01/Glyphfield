import { describe, expect, it } from 'vitest';

import { sourceEditorShortcut } from '../sourceEditor';
import { fc } from './property';

/** What Option+Shift+F types differs by platform and layout: Ï on macOS US, F elsewhere. */
const typedKeyArb = fc.oneof(
  fc.constantFrom('Ï', 'F', 'f', 'ƒ', 'Dead', 'Escape', 'Enter', 's'),
  fc.string({ maxLength: 3 }),
);

const codeArb = fc.oneof(fc.constantFrom('KeyF', 'KeyS', 'Escape', ''), fc.string({ maxLength: 8 }));

describe('bug 8407294-b: Option+Shift+F formats JSON whatever character it types', () => {
  it('Option+Shift on the F key is format for every typed character', () => {
    fc.assert(fc.property(typedKeyArb, (key) => {
      expect(sourceEditorShortcut({ altKey: true, code: 'KeyF', controlKey: false, key, metaKey: false, shiftKey: true })).toBe('format');
    }));
  });

  it('without Option nothing is format', () => {
    fc.assert(fc.property(codeArb, typedKeyArb, fc.boolean(), fc.boolean(), fc.boolean(), (code, key, controlKey, metaKey, shiftKey) => {
      expect(sourceEditorShortcut({ altKey: false, code, controlKey, key, metaKey, shiftKey })).not.toBe('format');
    }));
  });
});
