import { describe, expect, it } from 'vitest';

import type { BrandIdentity } from '../brandIdentity';
import { bookPageDefinitions } from '../brandBookModel';
import { brandIdentityArb, brandLineArb, brandLineOrBlankArb } from './arbitraries/brandIdentity';
import { fc } from './property';

function pageCopy(identity: BrandIdentity, pageId: string): Record<string, string> {
  const page = Object.values(bookPageDefinitions(identity)).flat().find(({ id }) => id === pageId);
  expect(page, pageId).toBeDefined();
  return page!.copy;
}

const paddingArb = fc.constantFrom('', ' ', '  ', '\t', ' \n');

describe('bug cdc1b89-a: stationery and event pages print the identity\'s sample person and event', () => {
  it('uses the trimmed sample person and event name', () => {
    fc.assert(
      fc.property(brandIdentityArb(), paddingArb, paddingArb, paddingArb, (generated, before, after, roleAfter) => {
        const identity = structuredClone(generated);
        const person = identity.samples!.person!;
        const event = identity.samples!.event!;
        fc.pre(person.name.trim().length > 0 && event.name.trim().length > 0);
        identity.samples = {
          ...identity.samples,
          event: { ...event, name: `${before}${event.name}${after}` },
          person: { name: `${before}${person.name}${after}`, role: `${person.role}${roleAfter}` },
        };
        expect(pageCopy(identity, 'applications-print')).toEqual({ name: person.name.trim(), role: person.role.trim() });
        expect(pageCopy(identity, 'applications-event')).toEqual({ event: event.name.trim(), name: person.name.trim() });
      }),
    );
  });
});

describe('bug eb48aab-a: the messaging hierarchy never repeats the tagline', () => {
  it('steps past a promise or phrase that repeats the tagline', () => {
    const line = brandLineArb(3);
    fc.assert(
      fc.property(
        brandIdentityArb(),
        line,
        // Each candidate may be absent, blank, the tagline itself or another line.
        fc.constantFrom('absent', 'blank', 'tagline', 'other'),
        fc.constantFrom('absent', 'blank', 'tagline', 'other'),
        fc.constantFrom('blank', 'tagline', 'other'),
        line,
        line,
        line,
        fc.array(fc.oneof(fc.constant('<tagline>'), fc.constant('<promise>'), brandLineOrBlankArb(3)), { maxLength: 4 }),
        fc.option(line, { nil: undefined }),
        (generated, tagline, promiseKind, conceptKind, positioningKind, promiseLine, conceptLine, positioningLine, phraseSeeds, mission) => {
          const identity = structuredClone(generated);
          const pick = (kind: string, other: string) => (kind === 'absent' ? undefined : kind === 'blank' ? ' ' : kind === 'tagline' ? tagline : other);
          identity.tagline = tagline;
          identity.strategy = { ...identity.strategy, concept: pick(conceptKind, conceptLine), promise: pick(promiseKind, promiseLine) } as BrandIdentity['strategy'];
          identity.positioning = pick(positioningKind, positioningLine)!;
          identity.mission = mission as string;
          identity.voice = { ...identity.voice, phrases: phraseSeeds.map((seed) => (seed === '<tagline>' ? tagline : seed === '<promise>' ? promiseLine : seed)) };

          const copy = pageCopy(identity, 'voice-messaging');
          expect(copy.tagline).toBe(tagline);
          // The promise is the first non-blank candidate that is not the tagline.
          const candidates = [identity.strategy?.promise, identity.strategy?.concept, identity.positioning].filter((value): value is string => Boolean(value?.trim()));
          expect(copy.promise).toBe(candidates.find((value) => value !== tagline) ?? '');
          if (copy.promise) expect(copy.promise).not.toBe(copy.tagline);
          // The phrase is the first that repeats neither, else the mission.
          const phrase = identity.voice.phrases.find((value) => value !== tagline && value !== copy.promise);
          expect(copy.phrase).toBe(phrase ?? mission ?? '');
        },
      ),
    );
  });
});
