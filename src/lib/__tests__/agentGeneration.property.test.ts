import { describe, expect, it } from 'vitest';

import * as agentGeneration from '../agentGeneration';
import { AgentGenerationError, planAgentGeneration } from '../agentGeneration';
import { fc } from './property';

const KINDS = ['background', 'design-sequence', 'element-brief', 'template'] as const;

// The fix added the allow-list; its parent has no such export, so only the second
// property, which needs the list itself, waits for it.
const requestFields = (agentGeneration as Partial<typeof agentGeneration>).AGENT_GENERATION_REQUEST_FIELDS;

/** Top-level names that no generation kind accepts, plus any `x-…` name. */
const UNKNOWN_NAMES = ['dimensions', 'width', 'height', 'size', 'prompt', 'seed', 'theme', 'Kind', 'settings ', 'constructor', 'toString', 'hasOwnProperty'];
const unknownKeyArb = fc.oneof(
  fc.constantFrom(...UNKNOWN_NAMES),
  fc.string({ maxLength: 6, minLength: 1 }).map((suffix) => `x-${suffix}`),
);

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe('bug 88583ec-a: generation requests reject unknown top-level fields', () => {
  it('a request with any unknown field fails on the lexicographically first one', () => {
    const requestArb = fc.record({
      extras: fc.uniqueArray(fc.tuple(unknownKeyArb, fc.jsonValue({ maxDepth: 1 })), { maxLength: 4, minLength: 1, selector: ([key]) => key }),
      kind: fc.option(fc.constantFrom(...KINDS), { nil: undefined }),
    });
    fc.assert(fc.property(requestArb, ({ extras, kind }) => {
      const request = Object.fromEntries([...(kind ? [['kind', kind] as const] : []), ...extras]);
      const error = thrown(() => planAgentGeneration(request));
      expect(error).toBeInstanceOf(AgentGenerationError);
      expect(error).toMatchObject({ code: 'unknown_field', field: `request.${extras.map(([key]) => key).sort()[0]}` });
    }));
  });

  it.runIf(requestFields !== undefined)('a request with only allowed top-level fields never fails on a top-level field', () => {
    const fields = requestFields!;
    // The first property's unknown names really are unknown to every kind.
    Object.values(fields).flat().forEach((field) => {
      expect(UNKNOWN_NAMES).not.toContain(field);
      expect(field.startsWith('x-')).toBe(false);
    });
    const requestArb = fc.constantFrom(...KINDS).chain((kind) => fc.record({
      kind: fc.constant(kind),
      values: fc.subarray(fields[kind].filter((field) => field !== 'kind')).chain((keys) => fc.tuple(...keys.map((key) => fc.jsonValue({ maxDepth: 1 }).map((value) => [key, value] as const)))),
    }));
    fc.assert(fc.property(requestArb, ({ kind, values }) => {
      const error = thrown(() => planAgentGeneration(Object.fromEntries([['kind', kind], ...values])));
      // Nested objects keep their own allow-lists (identity.<key> can still be unknown).
      if (error instanceof AgentGenerationError && error.code === 'unknown_field') expect(error.field).not.toMatch(/^request\./);
    }), { numRuns: 50 });
  });
});

describe('bug 88583ec-b: bad background dimensions fail as invalid_dimensions', () => {
  it('a width or height that is not an integer in 64–4096 is reported on that field', () => {
    const validArb = fc.integer({ max: 2_000, min: 64 });
    const invalidArb = fc.oneof(
      fc.integer({ max: 63, min: -100_000 }),
      fc.integer({ max: 100_000, min: 4_097 }),
      fc.double({ max: 4_096, min: 64, noInteger: true, noNaN: true }),
      fc.constantFrom<unknown>(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, '1200', true, {}, []),
    );
    const dimensionsArb = fc.oneof(
      fc.record({ height: fc.oneof(validArb, invalidArb), width: invalidArb, widthValid: fc.constant(false) }),
      fc.record({ height: invalidArb, width: validArb, widthValid: fc.constant(true) }),
    );
    fc.assert(fc.property(dimensionsArb, ({ height, width, widthValid }) => {
      const error = thrown(() => planAgentGeneration({ kind: 'background', settings: { height, width } }));
      expect(error).toBeInstanceOf(AgentGenerationError);
      expect(error).toMatchObject({ code: 'invalid_dimensions', field: widthValid ? 'settings.height' : 'settings.width' });
    }));
  });
});
