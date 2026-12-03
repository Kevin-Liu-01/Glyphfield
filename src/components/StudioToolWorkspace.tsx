'use client';

import dynamic from 'next/dynamic';
import { Fragment, memo, type ReactNode } from 'react';
import type { BrandIdentity } from '@/lib/brandIdentity';
import type { StudioTool, StudioToolId } from '@/lib/studioCatalog';

// Tool editors suspend to the Studio workspace boundary (see StudioApp), which
// keeps the previous tool visible until the next one has loaded.
const BrandBook = dynamic(() => import('@/components/BrandBook'));
const BrandElementsStudio = dynamic(() => import('@/components/BrandElementsStudio'));
const ColorTool = dynamic(() => import('@/components/tools/ColorTool'));
const ComponentLibraryTool = dynamic(() => import('@/components/tools/ComponentLibraryTool'));
const DesignBoard = dynamic(() => import('@/components/DesignBoard'));
const OpenGraphTool = dynamic(() => import('@/components/tools/OpenGraphTool'));
const TemplateTool = dynamic(() => import('@/components/tools/TemplateTool'));
const TerminalTool = dynamic(() => import('@/components/tools/TerminalTool'));
const TypographyTool = dynamic(() => import('@/components/tools/TypographyTool'));

// Hover/focus and idle prefetch for the per-tool chunks above (see StudioApp).
const TOOL_MODULE_LOADERS: Partial<Record<StudioToolId, () => Promise<unknown>>> = {
  blog: () => import('@/components/tools/TemplateTool'),
  'brand-book': () => import('@/components/BrandBook'),
  'brand-elements': () => import('@/components/BrandElementsStudio'),
  buttons: () => import('@/components/tools/ComponentLibraryTool'),
  colors: () => import('@/components/tools/ColorTool'),
  'design-board': () => import('@/components/DesignBoard'),
  opengraph: () => import('@/components/tools/OpenGraphTool'),
  partnership: () => import('@/components/tools/TemplateTool'),
  slides: () => import('@/components/tools/TemplateTool'),
  terminal: () => import('@/components/tools/TerminalTool'),
  typography: () => import('@/components/tools/TypographyTool'),
};

export function preloadToolModule(toolId: StudioToolId) {
  return TOOL_MODULE_LOADERS[toolId]?.();
}

function StudioToolWorkspace({
  identity,
  onIdentityChange,
  tool,
}: {
  identity: BrandIdentity;
  onIdentityChange: (identity: BrandIdentity) => void;
  tool: StudioTool;
}) {
  const renderers: Partial<Record<StudioToolId, ReactNode>> = {
    blog: <TemplateTool identity={identity} kind='blog' tool={tool} />,
    'brand-book': <BrandBook identity={identity} tool={tool} />,
    'brand-elements': <BrandElementsStudio identity={identity} tool={tool} />,
    buttons: <ComponentLibraryTool identity={identity} tool={tool} />,
    colors: <ColorTool identity={identity} onIdentityChange={onIdentityChange} tool={tool} />,
    'design-board': <DesignBoard identity={identity} tool={tool} />,
    opengraph: <OpenGraphTool key={`${identity.id}:${tool.id}`} identity={identity} tool={tool} />,
    partnership: <TemplateTool identity={identity} kind='partnership' tool={tool} />,
    slides: <TemplateTool identity={identity} kind='slides' tool={tool} />,
    terminal: <TerminalTool identity={identity} tool={tool} />,
    typography: <TypographyTool identity={identity} onIdentityChange={onIdentityChange} tool={tool} />,
  };

  return (
    <Fragment key={`${identity.id}:${tool.id}`}>
      {renderers[tool.id]}
    </Fragment>
  );
}

export default memo(StudioToolWorkspace);
