import { afterEach, describe, expect, it, vi } from 'vitest';

import { fc } from './property';

const PUBLIC_ORIGIN = 'https://www.glyphfield.com';

/**
 * An https origin as a self-hoster sets it. Hosts are lowercase and ports are not 443,
 * because URL normalizes both; an origin has no path.
 */
const originArb = fc.tuple(
  fc.domain(),
  fc.option(fc.integer({ max: 65_535, min: 1 }).filter((port) => port !== 443), { nil: undefined }),
).map(([host, port]) => `https://${host.toLowerCase()}${port === undefined ? '' : `:${port}`}`);

/** Unset, empty, or an origin with or without its trailing slash. */
const envArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(''),
  originArb.chain((origin) => fc.constantFrom(origin, `${origin}/`)),
);

const pathArb = fc.array(fc.stringMatching(/^[a-z0-9-]{1,8}$/), { maxLength: 3 }).map((segments) => `/${segments.join('/')}`);

describe('bug 08be2d3-a: the site origin is the live www host unless a self-hoster sets a non-empty one', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('SITE_URL is the configured origin without its trailing slash, or the www host when unset or empty, and absoluteUrl builds on it', async () => {
    // Each run re-imports seo.ts and the Studio catalog it reads, so the run count stays low.
    await fc.assert(fc.asyncProperty(envArb, pathArb, async (env, pathname) => {
      vi.unstubAllEnvs();
      vi.resetModules();
      vi.stubEnv('NEXT_PUBLIC_STUDIO_URL', env);
      const seo = await import('../seo');
      const expected = (env || PUBLIC_ORIGIN).replace(/\/$/, '');
      expect(seo.SITE_URL).toBe(expected);
      expect(seo.absoluteUrl(pathname).startsWith(`${seo.SITE_URL}/`)).toBe(true);
    }), { numRuns: 25 });
  });
});
