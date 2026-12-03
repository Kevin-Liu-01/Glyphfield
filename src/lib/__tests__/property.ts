/**
 * The one fast-check entry point for property tests. Import `fc` from here,
 * never from 'fast-check', so every property shares one seed policy:
 *
 * - The seed is fixed (20261203) so every run checks the same cases.
 *   `FC_SEED=<n>` replays another seed.
 * - `FC_NUM_RUNS=<n>` changes the default 100 runs per property. Expensive
 *   properties pass their own lower `numRuns`.
 * - A failure prints the seed, the shrink path and the counterexample, so it
 *   reproduces with `fc.assert(property, { seed, path })`.
 *
 * Only property test files load this module; there is no vitest setup file.
 */
import fc from 'fast-check';

const DEFAULT_SEED = 20261203;
const DEFAULT_NUM_RUNS = 100;

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

fc.configureGlobal({
  endOnFailure: true,
  numRuns: positiveInteger(process.env.FC_NUM_RUNS, DEFAULT_NUM_RUNS),
  seed: Number.isSafeInteger(Number(process.env.FC_SEED)) && process.env.FC_SEED ? Number(process.env.FC_SEED) : DEFAULT_SEED,
});

export { fc };
