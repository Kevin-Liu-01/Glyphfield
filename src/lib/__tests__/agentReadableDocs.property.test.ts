import type { Root } from 'fumadocs-core/page-tree';
import { describe, expect, it, vi } from 'vitest';

type DocsPage = {
  data: { description: string; getText: () => Promise<string>; info: { path: string }; title: string };
  slugs: string[];
  url: string;
};

/** The docs source the mock serves; each run swaps in its own pages and sidebar. */
const docs = vi.hoisted(() => ({ pages: [] as DocsPage[], tree: { children: [], name: 'Docs' } as Root }));

vi.mock('@/lib/docsSource', async () => {
  const { docsSourceMock } = await import('./docsSourceFixture');
  return {
    ...docsSourceMock,
    docsSource: {
      getPage: (slugs: string[] = []) => docs.pages.find((page) => page.slugs.join('/') === slugs.join('/')),
      getPageTree: () => docs.tree,
      getPages: () => docs.pages,
    },
  };
});

import { GET } from '@/app/llms-full.txt/route';
import { absoluteUrl } from '../seo';
import { fc } from './property';

const SLUGS = ['', 'agents', 'agents/connect', 'agents/skills', 'getting-started', 'studio', 'studio/design-lab', 'studio/design-lab/layers', 'reference/shortcuts'] as const;

const pageArb = fc.record({
  description: fc.constantFrom('', 'Define one brand system.', 'Edit Design Lab layers.'),
  slug: fc.constantFrom(...SLUGS),
  title: fc.constantFrom('Documentation', 'Connect an agent', 'Layers and editing'),
}).map(({ description, slug, title }): DocsPage => {
  const slugs = slug ? slug.split('/') : [];
  return {
    data: { description, getText: async () => `## ${title}\n\nBody text for ${title}.`, info: { path: `${slug || 'index'}.mdx` }, title },
    slugs,
    url: slug ? `/docs/${slug}` : '/docs',
  };
});

/** Pages with distinct URLs, some of them in the sidebar in any order. */
const scenarioArb = fc.uniqueArray(pageArb, { maxLength: SLUGS.length, minLength: 1, selector: ({ url }) => url }).chain((pages) => fc.record({
  pages: fc.constant(pages),
  sidebar: fc.shuffledSubarray(pages.map(({ data, url }) => ({ name: data.title, type: 'page' as const, url }))),
}));

describe('bug 08be2d3-e: llms-full.txt gives every page absolute canonical and Markdown URLs', () => {
  it('each page has an absolute Canonical page line and an absolute .md Markdown line, and no line is relative', async () => {
    await fc.assert(fc.asyncProperty(scenarioArb, async ({ pages, sidebar }) => {
      docs.pages = pages;
      docs.tree = { children: sidebar, name: 'Docs' };
      const text = await (await GET()).text();
      const lines = text.split('\n');
      for (const { url } of pages) {
        expect(lines).toContain(`Canonical page: ${absoluteUrl(url)}`);
        expect(lines).toContain(`Markdown: ${absoluteUrl(`${url}.md`)}`);
      }
      expect(lines.filter((line) => line.startsWith('Canonical page: '))).toHaveLength(pages.length);
      expect(lines.some((line) => line.startsWith('Canonical page: /'))).toBe(false);
    }));
  });
});
