import { describe, expect, it } from 'vitest';

import { imageLibraryErrorMessage } from '../imageAssets';
import { fc } from './property';

const QUOTA_MESSAGE = 'Browser storage is full. Delete unused assets from the library below, then retry.';
const FALLBACK_MESSAGE = 'The image library could not be updated.';
const QUOTA_NAMES = ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'] as const;

/** The inventory's quota wording: "quota (has been )?exceeded" or "exceeded…quota", any case. */
function mentionsQuota(message: string): boolean {
  return /quota (has been )?exceeded/i.test(message) || /exceeded.*quota/i.test(message);
}

function randomCase(text: string, flips: readonly boolean[]): string {
  return [...text].map((character, index) => (flips[index % Math.max(1, flips.length)] ? character.toUpperCase() : character.toLowerCase())).join('');
}

const quotaPhraseArb = fc.tuple(
  fc.constantFrom('quota exceeded', 'quota has been exceeded', 'exceeded the quota', 'exceeded quota', 'exceeded its storage quota'),
  fc.array(fc.boolean(), { maxLength: 8, minLength: 1 }),
).map(([phrase, flips]) => randomCase(phrase, flips));

const messageArb = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.tuple(fc.string({ maxLength: 12 }), quotaPhraseArb, fc.string({ maxLength: 12 })).map(([before, phrase, after]) => before + phrase + after),
  // Near misses: the words without the order or spacing the rule needs.
  fc.constantFrom('', 'quota', 'exceeded', 'quota\nexceeded', 'exceeded\nquota', 'quotaexceeded', 'storage full'),
);

const errorArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.tuple(fc.oneof(fc.constantFrom(...QUOTA_NAMES, 'AbortError', 'NotFoundError', 'QuotaExceeded', 'quotaexceedederror'), fc.string({ maxLength: 12 })), messageArb)
    .map(([name, message]) => new DOMException(message, name)),
  messageArb.map((message) => new Error(message)),
  messageArb.map((message) => new TypeError(message)),
  // Not Error instances: thrown strings, plain objects that look like errors, and nothing at all.
  messageArb,
  messageArb.map((message) => ({ message, name: 'QuotaExceededError' })),
  fc.constantFrom(null, undefined, 0, false),
);

describe('bug d382fe8: a full image library reads as a recoverable storage message', () => {
  it('maps every quota error to the storage-full text and every other error to its own message or the fallback', () => {
    fc.assert(fc.property(errorArb, (error) => {
      const name = error instanceof DOMException ? error.name : '';
      const message = error instanceof Error ? error.message : '';
      const quota = (QUOTA_NAMES as readonly string[]).includes(name) || mentionsQuota(message);
      const expected = quota ? QUOTA_MESSAGE : message || FALLBACK_MESSAGE;
      expect(imageLibraryErrorMessage(error)).toBe(expected);
    }));
  });

  it('never shows the raw text of a browser quota exception', () => {
    fc.assert(fc.property(fc.constantFrom(...QUOTA_NAMES), messageArb, (name, message) => {
      expect(imageLibraryErrorMessage(new DOMException(message, name))).toBe(QUOTA_MESSAGE);
    }));
  });
});
