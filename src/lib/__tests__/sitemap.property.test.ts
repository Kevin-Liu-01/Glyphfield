import type { Node, Root } from 'fumadocs-core/page-tree';
import { describe, expect, it, vi } from 'vitest';

type DocsPage = {
  data: { description: string; getText: () => Promise<string>; info: { path: string }; title: string };
  slugs: string[];
  url: string;
};

/** The docs source the mock serves; each run swaps in its own page tree and page list. */
const docs = vi.hoisted(() => ({ pages: [] as DocsPage[], tree: { children: [], name: 'Docs' } as Root }));

vi.mock('@/lib/gitLastModified', () => ({ gitLastModified: () => undefined }));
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

import sitemap from '@/app/sitemap';
import { docsNavigationEntries } from '../docsSeo';
import { absoluteUrl } from '../seo';
import { fc } from './property';

const SLUGS = ['', 'agents', 'agents/connect', 'agents/skills', 'getting-started', 'studio', 'studio/design-lab', 'studio/design-lab/layers', 'skills', 'reference'] as const;
const slugUrl = (slug: string) => (slug ? `/docs/${slug}` : '/docs');

const pageNodeArb = fc.record({
  name: fc.constantFrom('Page', 'Guide', 'Layers'),
  type: fc.constant('page' as const),
  url: fc.constantFrom(...SLUGS).map(slugUrl),
});

const externalNodeArb = fc.record({
  external: fc.constant(true),
  name: fc.constant('GitHub'),
  type: fc.constant('page' as const),
  url: fc.constantFrom('https://github.com/Kevin-Liu-01/Glyphfield', 'https://www.glyphfield.com/docs/skills'),
});

const separatorArb = fc.record({ name: fc.constant('Section'), type: fc.constant('separator' as const) });

const { node: nodeArb } = fc.letrec<{ node: Node }>((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    pageNodeArb,
    externalNodeArb,
    separatorArb,
    fc.record({
      children: fc.array(tie('node'), { maxLength: 4 }),
      index: fc.option(pageNodeArb, { nil: undefined }),
      name: fc.constantFrom('Agents', 'Studio', 'Design Lab', ''),
      type: fc.constant('folder' as const),
    }, { requiredKeys: ['children', 'name', 'type'] }),
  ),
}));

/** Every internal URL appears once in the sidebar, as Fumadocs builds it from files. */
function uniqueUrls(children: readonly Node[]): Node[] {
  const seen = new Map<string, number>();
  const unique = (url: string) => {
    const count = seen.get(url) ?? 0;
    seen.set(url, count + 1);
    return count === 0 ? url : `${url}-${count}`;
  };
  const visit = (node: Node): Node => {
    if (node.type === 'page') return node.external ? node : { ...node, url: unique(node.url) };
    if (node.type === 'folder') {
      const index = node.index ? { ...node.index, url: unique(node.index.url) } : undefined;
      return { ...node, children: node.children.map(visit), ...(index ? { index } : {}) };
    }
    return node;
  };
  return children.map(visit);
}

const treeArb: fc.Arbitrary<Root> = fc.array(nodeArb, { maxLength: 6 }).map((children) => ({ children: uniqueUrls(children), name: 'Docs' }));

/** Sidebar URLs in depth-first order: pages, then each folder's index before its children. */
function depthFirstUrls(nodes: readonly Node[]): string[] {
  return nodes.flatMap((node) => {
    if (node.type === 'page') return node.external ? [] : [node.url];
    if (node.type === 'folder') return [...(node.index ? [node.index.url] : []), ...depthFirstUrls(node.children)];
    return [];
  });
}

function docsPage(url: string): DocsPage {
  const slugs = url.replace(/^\/docs\/?/, '').split('/').filter(Boolean);
  return {
    data: { description: `About ${url}`, getText: async () => `Body of ${url}`, info: { path: `${slugs.join('/') || 'index'}.mdx` }, title: url },
    slugs,
    url,
  };
}

/** The source's pages: some of the sidebar's, plus pages the sidebar hides (redirect stubs), in any order. */
const scenarioArb = treeArb.chain((tree) => {
  const sidebar = depthFirstUrls(tree.children);
  const hidden = SLUGS.map((slug) => `${slugUrl(slug)}/moved`);
  return fc.record({
    pages: fc.shuffledSubarray([...sidebar, ...hidden]).map((urls) => urls.map(docsPage)),
    tree: fc.constant(tree),
  });
});

describe('bug 08be2d3-c: the sitemap lists sidebar docs pages in sidebar order and leaves out hidden ones', () => {
  it('docsNavigationEntries lists internal page and folder index URLs depth first', () => {
    fc.assert(fc.property(treeArb, (tree) => {
      expect(docsNavigationEntries(tree).map(({ url }) => url)).toEqual(depthFirstUrls(tree.children));
    }));
  });

  it('the sitemap docs entries are the sidebar URLs that are pages, in sidebar order, with no hidden page', () => {
    fc.assert(fc.property(scenarioArb, ({ pages, tree }) => {
      docs.pages = pages;
      docs.tree = tree;
      const pageUrls = new Set(pages.map(({ url }) => url));
      const expected = depthFirstUrls(tree.children).filter((url) => pageUrls.has(url)).map((url) => absoluteUrl(url));
      // The first two entries are the home page and the Studio.
      expect(sitemap().slice(2).map(({ url }) => url)).toEqual(expected);
    }));
  });
});
