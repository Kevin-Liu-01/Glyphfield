import { describe, expect, it } from 'vitest';

import { SEAMLESS_POLAR_GLSL } from '../liveMaterialPolar';

describe('live material polar math', () => {
  it('quantizes editable frequencies into closed radial cycles', () => {
    expect(SEAMLESS_POLAR_GLSL).toContain('floor(abs(frequency) + 0.5)');
  });

});
