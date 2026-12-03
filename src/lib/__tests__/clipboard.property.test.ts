import { describe, expect, it, vi } from 'vitest';

import { copyTextToClipboard } from '../clipboard';
import { fc } from './property';

type WriteTextMode = 'missing-api' | 'missing-method' | 'resolves' | 'rejects-error' | 'rejects-value' | 'throws';
type FallbackMode = 'no-document' | 'no-body' | 'no-exec' | 'copies' | 'denied' | 'throws';

function clipboardFor(mode: WriteTextMode, calls: string[]) {
  switch (mode) {
    case 'missing-api': return null;
    case 'missing-method': return {} as Pick<Clipboard, 'writeText'>;
    case 'resolves': return { writeText: vi.fn(async (text: string) => { calls.push(text); }) };
    case 'rejects-error': return { writeText: vi.fn(async () => { throw new DOMException('Write permission denied.', 'NotAllowedError'); }) };
    case 'rejects-value': return { writeText: vi.fn(() => Promise.reject('denied')) };
    case 'throws': return { writeText: vi.fn(() => { throw new Error('Clipboard is unavailable here.'); }) };
  }
}

function fallbackDocument(mode: FallbackMode) {
  const textareas: Array<{ removed: number; value: string }> = [];
  const copiedValues: string[] = [];
  const body = { append: vi.fn() };
  const document = {
    activeElement: null,
    body: mode === 'no-body' ? null : body,
    createElement: vi.fn(() => {
      const textarea = {
        focus: vi.fn(),
        remove: vi.fn(() => { textarea.removed += 1; }),
        removed: 0,
        select: vi.fn(),
        setAttribute: vi.fn(),
        style: {},
        value: '',
      };
      textareas.push(textarea);
      return textarea;
    }),
    execCommand: mode === 'no-exec' ? undefined : vi.fn((command: string) => {
      expect(command).toBe('copy');
      // The value the browser copies is whatever the selected textarea holds now.
      copiedValues.push(textareas.at(-1)!.value);
      if (mode === 'throws') throw new Error('execCommand failed');
      return mode === 'copies';
    }),
    getSelection: vi.fn(() => null),
  };
  return { copiedValues, document: mode === 'no-document' ? undefined : document as unknown as Document, textareas };
}

const writeTextModeArb = fc.constantFrom<WriteTextMode>('missing-api', 'missing-method', 'resolves', 'rejects-error', 'rejects-value', 'throws');
const fallbackModeArb = fc.constantFrom<FallbackMode>('no-document', 'no-body', 'no-exec', 'copies', 'denied', 'throws');

describe('bug 70d3688-a: copying falls back to the copy command and never claims a copy it did not make', () => {
  it('resolves exactly when the Clipboard API or the copy command copied the exact text', async () => {
    await fc.assert(fc.asyncProperty(fc.string({ maxLength: 40, unit: 'grapheme' }), writeTextModeArb, fallbackModeArb, async (text, writeMode, fallbackMode) => {
      const written: string[] = [];
      const clipboard = clipboardFor(writeMode, written);
      const fallback = fallbackDocument(fallbackMode);
      // `document: undefined` must not reach a real global document in this Node environment.
      const outcome = await copyTextToClipboard(text, { clipboard, document: fallback.document ?? ({ body: null } as unknown as Document) })
        .then(() => 'resolved' as const, (error: unknown) => ({ error }));

      if (writeMode === 'resolves') {
        expect(outcome).toBe('resolved');
        expect(written).toEqual([text]);
        expect(fallback.textareas).toHaveLength(0);
        return;
      }

      const fallbackRuns = fallbackMode === 'copies' || fallbackMode === 'denied' || fallbackMode === 'throws';
      if (fallbackRuns) {
        expect(fallback.copiedValues).toEqual([text]);
        expect(fallback.textareas).toHaveLength(1);
        // The temporary textarea never outlives the copy, even when the command throws.
        expect(fallback.textareas[0]!.removed).toBe(1);
      } else {
        expect(fallback.textareas).toHaveLength(0);
      }

      if (fallbackMode === 'copies') expect(outcome).toBe('resolved');
      else expect(outcome).not.toBe('resolved');
    }));
  });
});
