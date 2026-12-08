export type StudioToolCategory =
  | 'Brand'
  | 'Motion'
  | 'Foundations'
  | 'Expressions'
  | 'Components';

export type StudioToolId =
  | 'brand-book'
  | 'brand-elements'
  | 'design-board'
  | 'animation'
  | 'lottie'
  | 'material'
  | 'surface'
  // These IDs remain valid draft scopes even though they are absent from STUDIO_TOOLS.
  | 'logo-shader'
  | 'identity'
  | 'opengraph'
  | 'logo'
  | 'backgrounds'
  | 'colors'
  | 'typography'
  | 'terminal'
  | 'partnership'
  | 'blog'
  | 'slides'
  | 'buttons';

export type StudioTool = {
  category: StudioToolCategory;
  description: string;
  id: StudioToolId;
  keywords: readonly string[];
  name: string;
  shortcut: string;
};

export const STUDIO_CATEGORIES: readonly StudioToolCategory[] = [
  'Brand',
  'Motion',
  'Foundations',
  'Expressions',
  'Components',
];

export const STUDIO_TOOLS: readonly StudioTool[] = [
  {
    category: 'Brand',
    description: 'Edit the brand every tool reads: logos, fonts, colors, voice, strategy and layout defaults.',
    id: 'identity',
    keywords: ['brand settings', 'identity', 'assets', 'asset library', 'fonts', 'font upload', 'colors', 'typography', 'logos', 'strategy', 'voice', 'foundations'],
    name: 'Brand identity',
    shortcut: 'I',
  },
  {
    category: 'Brand',
    description: 'Apply the brand to email, product, developer, social, editorial, event and print templates.',
    id: 'brand-elements',
    keywords: [
      'email',
      'cli',
      'ascii',
      'twitter',
      'x post',
      'slides',
      'deck',
      'lanyard',
      'business card',
      'web card',
      'logo background',
      'event badge',
      'sticker',
      'letterhead',
      'press kit',
    ],
    name: 'Brand elements',
    shortcut: 'E',
  },
  {
    category: 'Brand',
    description: 'Lay the brand out as an application showcase or a system board, then export a PNG.',
    id: 'design-board',
    keywords: ['brand board', 'design board', 'moodboard', 'style tile', 'identity', 'guidelines'],
    name: 'Moodboard',
    shortcut: 'D',
  },
  {
    category: 'Brand',
    description: 'Read and export a brand book built from the active identity.',
    id: 'brand-book',
    keywords: ['brand book', 'brand guide', 'guidelines', 'standards', 'manual', 'identity book', 'pdf', 'foundations', 'logo', 'typography', 'color', 'illustration', 'iconography', 'composition', 'showcase'],
    name: 'Brand book',
    shortcut: 'K',
  },
  {
    category: 'Motion',
    description: 'Animate text, logos and images with keyframes, transitions and audio, then export GIF or MP4.',
    id: 'animation',
    keywords: ['gif', 'morph', 'typing', 'crossfade', 'frames', 'cubic bezier'],
    name: 'Animation',
    shortcut: 'A',
  },
  {
    category: 'Motion',
    description: 'Import, recolor, trim and export Lottie JSON or .lottie animations.',
    id: 'lottie',
    keywords: ['lottie', 'dotlottie', 'vector animation', 'json animation', 'playback', 'trim', 'recolor'],
    name: 'Lottie',
    shortcut: 'L',
  },
  {
    category: 'Foundations',
    description: 'Place text, images, stickers, shaders and effects on artboards, then export PNG, JPG, GIF or MP4.',
    id: 'material',
    keywords: [
      'design lab',
      'infinite canvas',
      'loose layers',
      'frame selection',
      'composition',
      'playground',
      'typography',
      'rich text',
      'selected text formatting',
      'svg conversion',
      'layer editor',
      'sticker',
      'die cut',
      'outline',
      'surface lab',
      'dither',
      'grain',
      'texture',
      'material',
      'shader',
      'webgl',
      'shadergradient',
      'liquid glass',
      'liquid metal',
      'aurora',
      'plasma',
      'animated',
      'finish',
      'reflection',
      'shadow',
      'gif',
    ],
    name: 'Design Lab',
    shortcut: 'M',
  },
  {
    category: 'Expressions',
    description: 'Make social preview images with the brand fonts, logos and backgrounds.',
    id: 'opengraph',
    keywords: ['open graph', 'og image', 'social preview', 'font upload', 'logo upload'],
    name: 'OpenGraph',
    shortcut: 'O',
  },
  {
    category: 'Foundations',
    description: 'Edit color scales, light and dark roles and contrast pairs in OKLCH and HEX.',
    id: 'colors',
    keywords: ['palette', 'hex', 'oklch', 'tokens', 'primary', 'secondary', 'accent'],
    name: 'Color tokens',
    shortcut: 'C',
  },
  {
    category: 'Foundations',
    description: 'Set the type roles, the type scale and variable font axes, or load a font file.',
    id: 'typography',
    keywords: ['font selector', 'font upload', 'type scale', 'primary', 'secondary', 'accent', 'code'],
    name: 'Typography',
    shortcut: 'T',
  },
  {
    category: 'Expressions',
    description: 'Make syntax-highlighted code cards for TypeScript, Python and Bash.',
    id: 'terminal',
    keywords: ['code', 'syntax', 'cli', 'typescript', 'python', 'bash', 'language colors'],
    name: 'Terminal card',
    shortcut: '⌘',
  },
  {
    category: 'Expressions',
    description: 'Place the brand logo next to a partner logo at matching optical sizes.',
    id: 'partnership',
    keywords: ['partner', 'partnership lockup', 'co-brand', 'sponsor', 'logo upload'],
    name: 'Partnership lockup',
    shortcut: 'P',
  },
  {
    category: 'Expressions',
    description: 'Make blog cover images with the brand type and a background texture.',
    id: 'blog',
    keywords: ['blog cover', 'article', 'editorial', 'texture', 'background image'],
    name: 'Blog cover',
    shortcut: 'B',
  },
  {
    category: 'Expressions',
    description: 'Build 16:9 slide decks from reusable layouts.',
    id: 'slides',
    keywords: ['slide templates', 'deck', 'presentation', 'keynote', 'powerpoint', 'title', 'agenda', 'quote', 'metrics', 'timeline'],
    name: 'Slide templates',
    shortcut: 'S',
  },
  {
    category: 'Components',
    description: 'Render interface components from the brand tokens in light and dark mode, and copy their code.',
    id: 'buttons',
    keywords: ['component library', 'buttons', 'inputs', 'forms', 'navigation', 'modal', 'toast', 'table', 'pricing', 'cards'],
    name: 'Component library',
    shortcut: 'V',
  },
];

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function filterStudioTools(
  tools: readonly StudioTool[],
  query: string
): StudioTool[] {
  const normalizedQuery = normalize(query);

  if (!normalizedQuery) {
    return [...tools];
  }

  return tools.filter((tool) =>
    [tool.name, tool.category, tool.description, ...tool.keywords]
      .join(' ')
      .toLocaleLowerCase()
      .includes(normalizedQuery)
  );
}

const PROJECT_TAB_GAP = 6;
const PROJECT_TAB_TRAILING_SPACE = 40;
const PROJECT_TAB_SCROLL_CUE_THRESHOLD = 18;

function clampedTabWidth(minimum: number, preferred: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, preferred));
}

function requiredProjectTabWidth(tabCount: number, tabWidth: number) {
  return (
    tabCount * tabWidth +
    Math.max(0, tabCount - 1) * PROJECT_TAB_GAP +
    PROJECT_TAB_TRAILING_SPACE
  );
}

export function getProjectTabDensity(
  tabCount: number,
  availableWidth = 0,
  viewportWidth = 0
) {
  if (availableWidth <= 0 || viewportWidth <= 0) {
    if (tabCount >= 14) return 'scroll' as const;
    if (tabCount >= 10) return 'marks' as const;
    if (tabCount >= 6) return 'compact' as const;
    return 'full' as const;
  }

  const fullWidth = clampedTabWidth(150, viewportWidth * 0.14, 224);
  if (requiredProjectTabWidth(tabCount, fullWidth) <= availableWidth) {
    return 'full' as const;
  }

  const compactWidth = clampedTabWidth(92, viewportWidth * 0.08, 128);
  if (requiredProjectTabWidth(tabCount, compactWidth) <= availableWidth) {
    return 'compact' as const;
  }

  if (requiredProjectTabWidth(tabCount, 44) <= availableWidth) {
    return 'marks' as const;
  }

  return 'scroll' as const;
}

export function getProjectTabScrollCues(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number
) {
  const hiddenLeft = Math.max(0, scrollLeft);
  const hiddenRight = Math.max(0, scrollWidth - clientWidth - hiddenLeft);
  return {
    canScrollLeft: hiddenLeft > PROJECT_TAB_SCROLL_CUE_THRESHOLD,
    canScrollRight: hiddenRight > PROJECT_TAB_SCROLL_CUE_THRESHOLD,
  };
}

export type ProjectTabPlacement = 'before' | 'after';

export function reorderProjectTabs(
  tabIds: readonly string[],
  movedId: string,
  targetId: string,
  placement: ProjectTabPlacement
): string[] {
  if (
    movedId === targetId ||
    !tabIds.includes(movedId) ||
    !tabIds.includes(targetId)
  ) {
    return [...tabIds];
  }

  const remainingTabIds = tabIds.filter((tabId) => tabId !== movedId);
  const targetIndex = remainingTabIds.indexOf(targetId);
  const insertionIndex = targetIndex + (placement === 'after' ? 1 : 0);

  return [
    ...remainingTabIds.slice(0, insertionIndex),
    movedId,
    ...remainingTabIds.slice(insertionIndex),
  ];
}
