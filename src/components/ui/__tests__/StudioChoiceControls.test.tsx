import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import StudioCheckbox from '@/components/ui/StudioCheckbox';

describe('Studio choice controls', () => {
  it('keeps native checkbox semantics inside the branded indicator', () => {
    const markup = renderToStaticMarkup(
      <label>
        Loop
        <StudioCheckbox aria-label='Loop' checked readOnly />
      </label>
    );

    expect(markup).toContain('data-studio-checkbox="true"');
    expect(markup).toContain('type="checkbox"');
    expect(markup).toContain('studio-checkbox-indicator');
    expect(markup).toContain('checked=""');
  });
});
