import { describe, expect, it } from 'vitest';

import { brandElementContent } from '../brandElementContent';
import { BRAND_ELEMENTS, createBrandElementSettings, type BrandElementSettings } from '../brandElements';
import { brandEmailHtml } from '../brandEmailHtml';
import { brandHexArb, brandIdentityArb, brandLineArb, brandLineOrBlankArb } from './arbitraries/brandIdentity';
import { fc } from './property';

const element = (id: string) => BRAND_ELEMENTS.find((candidate) => candidate.id === id)!;

/** Copy, colour and toggle changes a person can make in the element's settings. */
const settingsPatchArb: fc.Arbitrary<Partial<BrandElementSettings>> = fc.record({
  accentColor: brandHexArb,
  backgroundColor: brandHexArb,
  body: brandLineOrBlankArb(16),
  cta: brandLineOrBlankArb(3),
  fontRole: fc.constantFrom('Display', 'Body', 'Accent', 'Code'),
  foregroundColor: brandHexArb,
  headline: brandLineArb(10),
  showLogo: fc.boolean(),
  showWebsite: fc.boolean(),
}, { requiredKeys: [] });

function emailHtml(id: string, identity: Parameters<typeof createBrandElementSettings>[1], patch: Partial<BrandElementSettings>) {
  const settings = { ...createBrandElementSettings(element(id), identity), ...patch };
  return { html: brandEmailHtml({ assetOrigin: 'https://brand.example.com', element: element(id), headerImage: 'data:image/png;base64,AAAA', identity, settings }), settings };
}

function decodeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

/** The email body cell: the row between the header and the footer. */
function bodyCell(html: string): string {
  const start = html.indexOf('<tr><td style="padding:32px 40px 8px;">');
  expect(start).toBeGreaterThanOrEqual(0);
  return html.slice(start + '<tr><td style="padding:32px 40px 8px;">'.length);
}

describe('bug 422be73-c: emails lead with their content: no newsletter kicker, invitation values before labels', () => {
  it('starts the newsletter body with the headline <h1>', () => {
    fc.assert(fc.property(brandIdentityArb(), settingsPatchArb, (identity, patch) => {
      const { html, settings } = emailHtml('newsletter-email', identity, patch);
      const body = bodyCell(html);
      expect(body.startsWith('<h1 ')).toBe(true);
      const headline = /^<h1 [^>]*>(.*?)<\/h1>/.exec(body)?.[1];
      expect(decodeXml(headline ?? '')).toBe(settings.headline);
    }), { numRuns: 60 });
  });

  it('puts each invitation fact\'s value before its label', () => {
    fc.assert(fc.property(brandIdentityArb(), settingsPatchArb, (identity, patch) => {
      const { html } = emailHtml('event-invitation-email', identity, patch);
      const { event } = brandElementContent(identity);
      const facts = [...bodyCell(html).matchAll(/<td valign="top" style="padding:0 16px 0 0;[^"]*">(.*?)<\/td>/g)].map(([, cell]) => (
        [...cell!.matchAll(/<span[^>]*>(.*?)<\/span>/g)].map(([, text]) => decodeXml(text!))
      ));
      expect(facts).toEqual([[event.date, 'Date'], [event.time, 'Time'], [event.location, 'Where']]);
    }), { numRuns: 60 });
  });
});
