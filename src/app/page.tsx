import './landing.css';
import './landing-posters.css';

import Image from 'next/image';
import Link from 'next/link';
import { T } from 'gt-next';
import { getGT } from 'gt-next/server';
import {
  ArrowRight,
  Bot,
  BookOpen,
  Braces,
  Component,
  Film,
  Layers3,
  MoveDiagonal2,
  Palette,
  ScanLine,
  Sparkles,
} from '@/components/ui/SolidIcons';

import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import MarketingArcField from '@/components/MarketingArcField';
import MarketingAnimationDemo from '@/components/MarketingAnimationDemo';
import MarketingCopyPromptButton from '@/components/MarketingCopyPromptButton';
import GitHubStarButton from '@/components/GitHubStarButton';
import MitLogo from '@/components/MitLogo';
import MarketingMotion from '@/components/MarketingMotion';
import MarketingShaderMark from '@/components/MarketingShaderMark';
import MarketingShaderText from '@/components/MarketingShaderText';
import MarketingStudioSearch from '@/components/MarketingStudioSearch';
import MarketingStudioLink from '@/components/MarketingStudioLink';
import IntentLink from '@/components/IntentLink';
import {
  DeferredAgentControlLab,
  DeferredApplicationsDemo,
  DeferredIdentityDemo,
  DeferredMaterialDemo,
  DeferredMotionDemo,
  DeferredOpenSourceWorkbench,
} from '@/components/MarketingDeferredDemos';
import { MarketingThemeShell, MarketingThemeToggle } from '@/components/MarketingTheme';
import { GLYPHFIELD_AGENT_SKILLS } from '@/lib/agentApi';
import { DEFAULT_LIVE_MATERIAL_SETTINGS, LIVE_MATERIAL_OPTIONS } from '@/lib/liveMaterials';
import { PRODUCT_BRAND } from '@/lib/productBrand';
import { HOME_DESCRIPTION, HOME_FAQS, HOME_TITLE, homeJsonLd, serializeJsonLd } from '@/lib/seo';
import { SHADER_LIBRARY_SCENES } from '@/lib/shaderLab';
import { STUDIO_TOOLS } from '@/lib/studioCatalog';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
  openGraph: {
    description: HOME_DESCRIPTION,
    locale: 'en_US',
    siteName: PRODUCT_BRAND.name,
    title: HOME_TITLE,
    type: 'website',
    url: '/',
  },
};

const BRAND_LOGOS = [
  { darkSurfaceSrc: '/brands/gt/logos/mark-white.svg', id: 'gt', lightSurfaceSrc: '/brands/gt/logos/mark-black.svg', name: 'General Translation' },
  { darkSurfaceSrc: '/brands/ramp/logos/mark-white.svg', id: 'ramp', lightSurfaceSrc: '/brands/ramp/logos/mark-slate.svg', name: 'Ramp' },
  { darkSurfaceSrc: '/brands/mintlify/logos/mark-light.svg', id: 'mintlify', lightSurfaceSrc: '/brands/mintlify/logos/mark.svg', name: 'Mintlify' },
  { darkSurfaceSrc: '/brands/tailwind/logos/mark.svg', id: 'tailwind', lightSurfaceSrc: '/brands/tailwind/logos/mark.svg', name: 'Tailwind CSS' },
  { darkSurfaceSrc: '/brands/viteplus/logos/mark.svg', id: 'viteplus', lightSurfaceSrc: '/brands/viteplus/logos/mark.svg', name: 'Vite+' },
  { darkSurfaceSrc: '/brands/stripe/logos/wordmark-white.svg', id: 'stripe', lightSurfaceSrc: '/brands/stripe/logos/wordmark-blurple.svg', name: 'Stripe' },
  { darkSurfaceSrc: '/brands/cloudflare/logos/mark-white.svg', id: 'cloudflare', lightSurfaceSrc: '/brands/cloudflare/logos/mark.svg', name: 'Cloudflare' },
] as const;

const GLYPH_FIELD_ROWS = [
  'GLYPHFIELD GLYPHFIELD',
  'GLYPH',
  'GLYPH',
  'GLYPH      FIELDGLYPH',
  'GLYPH           FIELD',
  'GLYPHFIELD GLYPHFIELD',
] as const;

const OPEN_SOURCE_FIELD_SETTINGS = {
  ...DEFAULT_LIVE_MATERIAL_SETTINGS,
  amplitude: 4.5,
  brightness: 1.18,
  colorA: '#0A0A0B',
  colorB: '#FFFFFF',
  colorC: '#9A86FF',
  density: 1.18,
  detail: 5.4,
  frequency: 4.8,
  grain: 20,
  speed: 0.12,
  strength: 0.56,
};

const OPEN_SOURCE_PANEL_DITHERING_WARP_SETTINGS = {
  ...DEFAULT_LIVE_MATERIAL_SETTINGS,
  amplitude: 3.4,
  brightness: 0.96,
  colorA: '#401B45',
  colorB: '#FF9B75',
  colorC: '#FFD08F',
  grain: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: -12,
  speed: 0.26,
};

const AGENT_STAT_SHADER_SETTINGS = [
  {
    materialId: 'paper-dithering-sine-wave',
    settings: {
      ...DEFAULT_LIVE_MATERIAL_SETTINGS,
      amplitude: 2.2,
      brightness: 0.94,
      colorA: '#173E6B',
      colorB: '#B7EBFF',
      colorC: '#B7E5FF',
      grain: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: -3,
      speed: 0.36,
    },
  },
  {
    materialId: 'paper-dithering-warp',
    settings: {
      ...DEFAULT_LIVE_MATERIAL_SETTINGS,
      amplitude: 3,
      brightness: 0.92,
      colorA: '#4C206D',
      colorB: '#E8B4FF',
      colorC: '#F1C0FF',
      grain: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 8,
      speed: 0.28,
    },
  },
  {
    materialId: 'paper-dithering-ripple',
    settings: {
      ...DEFAULT_LIVE_MATERIAL_SETTINGS,
      amplitude: 2.8,
      brightness: 0.94,
      colorA: '#174C3E',
      colorB: '#C6F29A',
      colorC: '#D9F2A9',
      grain: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 4,
      speed: 0.32,
    },
  },
] as const;

const FOOTER_DITHERING_SWIRL_SETTINGS = {
  ...DEFAULT_LIVE_MATERIAL_SETTINGS,
  amplitude: 5.2,
  brightness: 1.02,
  colorA: '#201046',
  colorB: '#C8C0FF',
  colorC: '#7BFFD9',
  density: 1.1,
  detail: 4.4,
  frequency: 6.8,
  grain: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: -8,
  speed: 0.32,
  strength: 0.48,
};

const FEATURES = [
  {
    description: 'Logos, fonts, colors, voice and layout rules are saved once and shared by every tool.',
    darkImage: '/screenshots/studio-gt-moodboard-dark-2026.png',
    icon: Palette,
    label: 'Brand identity',
    lightImage: '/screenshots/studio-gt-moodboard-light-2026.png',
  },
  {
    description: 'Make moodboards, emails, decks, product screens, editorial graphics and print pieces.',
    darkImage: '/screenshots/studio-gt-brand-book-dark-2026.png',
    icon: Layers3,
    label: 'Brand elements',
    lightImage: '/screenshots/studio-gt-brand-book-light-2026.png',
  },
  {
    description: 'Animate text, logos, images and live backgrounds with keyframes and easing curves.',
    darkImage: '/screenshots/studio-gt-animation-dark-2026.png',
    icon: Film,
    label: 'Animation',
    lightImage: '/screenshots/studio-gt-animation-light-2026.png',
  },
  {
    description: 'Put live shaders, grain, dither and gradients behind any mark or image.',
    darkImage: '/screenshots/studio-gt-design-lab-dark-2026.png',
    icon: Sparkles,
    label: 'Shader library',
    lightImage: '/screenshots/studio-gt-design-lab-light-2026.png',
  },
  {
    description: 'Arrange text, images, stickers and shaders on artboards, then export PNG, JPG, GIF or MP4.',
    darkImage: '/screenshots/studio-gt-design-lab-dark-2026.png',
    icon: ScanLine,
    label: 'Design Lab',
    lightImage: '/screenshots/studio-gt-design-lab-light-2026.png',
  },
  {
    description: 'Coding agents read the same brands and tools, generate SVG over HTTP and drive the Studio in a browser.',
    darkImage: '/screenshots/studio-gt-components-dark-2026.png',
    icon: Bot,
    label: 'Agent API',
    lightImage: '/screenshots/studio-gt-components-light-2026.png',
  },
] as const;

export default async function HomePage() {
  const gt = await getGT();

  return (
    <MarketingThemeShell>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(homeJsonLd()) }}
        type='application/ld+json'
      />
      <MarketingMotion />
      <a className='marketing-skip-link' href='#main'>
        <T>Skip to content</T>
      </a>

      <header className='marketing-v5-header'>
        <span className='marketing-v5-header-triangles' aria-hidden='true'><i /><i /></span>
        <Link className='marketing-v5-brand' href='/' aria-label={gt('Glyphfield home')}>
          <Image alt='' aria-hidden='true' height={30} priority src={PRODUCT_BRAND.markPath} width={30} />
          <span>{PRODUCT_BRAND.name}</span>
        </Link>
        <nav className='marketing-v5-nav' aria-label={gt('Main navigation')}>
          <a href='#studio'><T>Studio</T></a>
          <a href='#agents'><T>Agents</T></a>
          <a href='#open-source'><T>Open source</T></a>
        </nav>
        <div className='marketing-v5-header-actions'>
          <MarketingStudioSearch />
          <MarketingThemeToggle />
          <GitHubStarButton className='marketing-v5-header-icon-link' />
          <IntentLink
            aria-label={gt('Open documentation')}
            className='marketing-v5-header-icon-link'
            href='/docs'
            title={gt('Docs')}
          >
            <BookOpen aria-hidden='true' />
          </IntentLink>
          <MarketingStudioLink className='marketing-v5-primary-link'>
            <T>Open Studio</T>
            <ArrowRight aria-hidden='true' />
          </MarketingStudioLink>
        </div>
      </header>

      <div id='main'>
        <section className='marketing-v5-hero marketing-v7-corner-frame' aria-labelledby='hero-title'>
          <FrameTriangles />
          <div className='marketing-v5-hero-copy' data-motion-reveal>
            <MarketingShaderMark
              materialId={SHADER_LIBRARY_SCENES.heroMark.materialId}
              settings={SHADER_LIBRARY_SCENES.heroMark.settings}
            />
            <h1 id='hero-title'>
              <T>Start every design</T>{' '}
              <MarketingShaderText text={gt('from your brand.')} />
            </h1>
            <p data-motion-item>
              <T>
                Glyphfield is a design studio that runs in your browser. Set your logos, fonts and
                colors once, and every tool uses them to make graphics, animations, slides and code.
              </T>
            </p>
            <div className='marketing-v5-actions' data-motion-item>
              <MarketingStudioLink
                className='marketing-v5-primary-link marketing-v5-primary-link--large marketing-v5-primary-link--iridescent'
              >
                <T>Open Glyphfield</T>
                <ArrowRight aria-hidden='true' />
              </MarketingStudioLink>
              <IntentLink className='marketing-v5-secondary-link' href='/docs/getting-started'>
                <T>Docs</T>
              </IntentLink>
              <MarketingCopyPromptButton />
            </div>
            <p className='marketing-v5-hero-license' data-motion-item>
              <MitLogo />
              <T>Free and open source under the MIT License.</T>
            </p>
          </div>

          <div className='marketing-v5-hero-field' data-motion-reveal>
            <MarketingArcField
              className='marketing-v5-hero-grain-gradient'
              eager
              materialId={SHADER_LIBRARY_SCENES.heroField.materialId}
              maxPixelCount={900_000}
              persistAfterReady
              poster
              renderScale={1}
              settings={SHADER_LIBRARY_SCENES.heroField.settings}
            />
            <div className='marketing-v5-product-window marketing-v5-animation-demo marketing-v5-hero-studio' data-motion-item>
              <MarketingAnimationDemo eager />
            </div>
          </div>
        </section>

        <LogoRail gt={gt} />
        <SectionSpacer />

        <section className='marketing-v5-capabilities marketing-v7-corner-frame' data-motion-reveal id='studio'>
          <FrameTriangles />
          <SectionHeading title={gt('Each tool makes a finished file.')}>
            <T>
              Every tool starts from the active brand, keeps its output at the right size and shows
              only the controls that output needs.
            </T>
          </SectionHeading>
          <div className='marketing-v5-capability-grid'>
            {FEATURES.map(({ darkImage, description, icon: Icon, label, lightImage }) => (
              <article data-motion-item key={label}>
                <Icon aria-hidden='true' />
                <div className='marketing-v5-capability-copy'>
                  <h3>{gt(label)}</h3>
                  <p>{gt(description)}</p>
                </div>
                <div className='marketing-v5-capability-preview' aria-hidden='true'>
                  <Image alt='' className='marketing-v5-theme-shot marketing-v5-theme-shot--light' fill sizes='(max-width: 760px) 54vw, (max-width: 1100px) 38vw, 18vw' src={lightImage} />
                  <Image alt='' className='marketing-v5-theme-shot marketing-v5-theme-shot--dark' fill sizes='(max-width: 760px) 54vw, (max-width: 1100px) 38vw, 18vw' src={darkImage} />
                </div>
              </article>
            ))}
          </div>
        </section>

        <ThemeGallery />

        <section className='marketing-v5-product-grid marketing-v7-corner-frame' data-motion-reveal>
          <FrameTriangles />
          <SwissGrid />
          <article className='marketing-v5-product-card marketing-v5-product-card--wide' data-motion-item>
            <h2><T>The brand book comes from the identity.</T></h2>
            <p>
              <T>Its logo, type and color pages read the identity, so a color change reaches every page.</T>
            </p>
            <DeferredApplicationsDemo className='marketing-v5-product-card-image marketing-v5-product-card-image--artifacts' />
          </article>
          <article className='marketing-v5-product-card marketing-v5-product-card--dark' data-motion-item>
            <h2 className='marketing-v5-product-card-title--motion'>
              <span><T>Design the mark</T></span>{' '}
              <span><T>and its motion together.</T></span>
            </h2>
            <p><T>Add text, a shader background and timing to the logo, then export the sequence as GIF or MP4.</T></p>
            <DeferredMotionDemo className='marketing-v5-product-card-image marketing-v5-product-card-image--animation' />
          </article>
        </section>

        <SectionSpacer />

        <section className='marketing-v5-agents marketing-v7-corner-frame' data-motion-reveal id='agents'>
          <FrameTriangles />
          <SwissGrid />
          <div className='marketing-v5-agents-copy' data-motion-item>
            <h2 className='marketing-v5-agent-title'>
              <span><T>Agents can run</T></span>{' '}
              <span><T>every tool.</T></span>
            </h2>
            <p>
              <T>
                Each tool registers a scripting API in the page, so Claude Code, Codex or Cursor can
                read and change every control and export the files.
              </T>
            </p>
            <div className='marketing-v5-agent-stats' aria-label={gt('Agent API catalogs')}>
              <div>
                <MarketingArcField
                  className='marketing-v5-agent-stat-shader'
                  materialId={AGENT_STAT_SHADER_SETTINGS[0].materialId}
                  paperShaderOverrides={{ size: 2.6 }}
                  settings={AGENT_STAT_SHADER_SETTINGS[0].settings}
                />
                <strong>{STUDIO_TOOLS.length}</strong>
                <span className='marketing-v5-agent-stat-label'>
                  <Component aria-hidden='true' />
                  <T>Tools</T>
                </span>
                <code>/api/labs</code>
              </div>
              <div>
                <MarketingArcField
                  className='marketing-v5-agent-stat-shader'
                  materialId={AGENT_STAT_SHADER_SETTINGS[1].materialId}
                  settings={AGENT_STAT_SHADER_SETTINGS[1].settings}
                />
                <strong>{LIVE_MATERIAL_OPTIONS.length}</strong>
                <span className='marketing-v5-agent-stat-label'>
                  <Sparkles aria-hidden='true' />
                  <T>Shaders</T>
                </span>
                <code>/api/materials</code>
              </div>
              <div>
                <MarketingArcField
                  className='marketing-v5-agent-stat-shader'
                  materialId={AGENT_STAT_SHADER_SETTINGS[2].materialId}
                  settings={AGENT_STAT_SHADER_SETTINGS[2].settings}
                />
                <strong>{GLYPHFIELD_AGENT_SKILLS.length}</strong>
                <span className='marketing-v5-agent-stat-label'>
                  <Braces aria-hidden='true' />
                  <T>Agent skills</T>
                </span>
                <code>/api/agent</code>
              </div>
            </div>
            <div className='marketing-v5-agent-links'>
              <IntentLink className='marketing-v5-primary-link marketing-v5-primary-link--inverse' href='/docs/agents/connect'>
                <T>Connect an Agent</T><ArrowRight aria-hidden='true' />
              </IntentLink>
              <Link href='/api/agent'><T>Manifest</T> ↗</Link>
              <Link href='/openapi.json'>OpenAPI ↗</Link>
            </div>
          </div>
          <DeferredAgentControlLab className='marketing-v5-agent-integration' data-motion-item />
        </section>

        <section
          aria-labelledby='frequently-asked-questions'
          className='marketing-v10-faq marketing-v7-corner-frame'
          data-motion-reveal
        >
          <FrameTriangles />
          <SwissGrid />
          <header data-motion-item>
            <div className='marketing-v13-faq-heading'>
              <h2 id='frequently-asked-questions'><T>Frequently asked questions</T></h2>
              <StudioSelectionFrame
                className='marketing-v13-faq-selection'
                label='TEXT 05'
                meta='W 288  /  AUTO HEIGHT'
              />
            </div>
          </header>
          <dl>
            {HOME_FAQS.map(({ answer, question }) => (
              <div data-motion-item key={question}>
                <dt>{gt(question)}</dt>
                <dd>{gt(answer)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <SectionSpacer />

        <section className='marketing-v7-open-source marketing-v7-corner-frame' data-motion-reveal id='open-source'>
          <FrameTriangles dark />
          <SwissGrid dark />
          <MarketingArcField
            className='marketing-v8-open-source-glyph-field'
            materialId='glyphfield-glyph-field'
            settings={OPEN_SOURCE_FIELD_SETTINGS}
          />
          <div className='marketing-v8-open-source-letterform' aria-hidden='true'>
            {GLYPH_FIELD_ROWS.map((row, index) => <span key={`${index}-${row}`}>{row}</span>)}
          </div>
          <div className='marketing-v7-open-source-copy' data-motion-item>
            <h2><T>The whole Studio is open source.</T></h2>
            <p>
              <T>
                Read the code, fork the Studio or add your own tool. Glyphfield is MIT licensed, and
                its project file format is documented.
              </T>
            </p>
            <div className='marketing-v7-social-links'>
              <GitHubStarButton
                className='marketing-v7-github-star-button'
                label={<T>View on GitHub</T>}
              />
              <a href='https://x.com/intent/post?text=Glyphfield%20is%20an%20open-source%20brand%20studio.&url=https%3A%2F%2Fgithub.com%2FKevin-Liu-01%2FGlyphfield' rel='noreferrer' target='_blank'>
                <XSocialIcon />
                <T>Share on X</T>
                <ArrowRight aria-hidden='true' />
              </a>
            </div>
          </div>
          <DeferredOpenSourceWorkbench
            className='marketing-v14-open-source-workbench-shell'
            data-motion-item
            markPath={PRODUCT_BRAND.markPath}
            materialId='paper-dithering-warp'
            settings={OPEN_SOURCE_PANEL_DITHERING_WARP_SETTINGS}
          />
        </section>

        <SectionSpacer dark />

        <footer className='marketing-v5-footer marketing-v7-corner-frame marketing-v12-footer' data-motion-footer>
          <FrameTriangles dark />
          <MarketingArcField
            className='marketing-v12-footer-shader'
            materialId='paper-dithering-swirl'
            maxPixelCount={360_000}
            paperShaderOverrides={{ size: 2.8, type: '4x4' }}
            renderScale={0.72}
            settings={FOOTER_DITHERING_SWIRL_SETTINGS}
          />
          <div className='marketing-v5-footer-top' data-motion-reveal>
            <div data-motion-item>
              <h2><T>Set up your brand in the Studio.</T></h2>
            </div>
            <MarketingStudioLink className='marketing-v5-primary-link marketing-v5-primary-link--inverse'>
              <T>Open Glyphfield</T><ArrowRight aria-hidden='true' />
            </MarketingStudioLink>
          </div>
          <div className='marketing-v5-footer-wordmark' data-footer-wordmark>GLYPHFIELD</div>
          <div className='marketing-v5-footer-bottom'>
            <span><T>© 2026 Kevin Liu · MIT licensed</T></span>
            <div>
              <MarketingStudioLink><T>Studio</T> ↗</MarketingStudioLink>
              <IntentLink href='/docs'><T>Docs</T> ↗</IntentLink>
              <Link href='/api/catalog'><T>Agent API</T> ↗</Link>
              <a href={PRODUCT_BRAND.repository.url} rel='noreferrer' target='_blank'><T>GitHub</T> ↗</a>
              <a href='https://x.com/intent/post?text=Glyphfield%20is%20an%20open-source%20brand%20studio.&url=https%3A%2F%2Fgithub.com%2FKevin-Liu-01%2FGlyphfield' rel='noreferrer' target='_blank'>X ↗</a>
              <a href='/llms.txt'>llms.txt ↗</a>
            </div>
          </div>
        </footer>
      </div>
    </MarketingThemeShell>
  );
}

function SectionSpacer({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`marketing-v5-spacer${dark ? ' marketing-v5-spacer--dark' : ''}`} aria-hidden='true' />
  );
}

function LogoRail({ gt }: { gt: Awaited<ReturnType<typeof getGT>> }) {
  return (
    <section className='marketing-v5-logo-rail marketing-v7-corner-frame' aria-labelledby='example-identities'>
      <FrameTriangles />
      <Link className='marketing-v5-logo-rail-heading' href='/studio?folder=examples' prefetch={false}>
        <span id='example-identities'><T>Example brands</T></span>
        <ArrowRight aria-hidden='true' />
      </Link>
      <ul>
        {BRAND_LOGOS.map(({ darkSurfaceSrc, id, lightSurfaceSrc, name }) => (
          <li key={id}>
            <Link
              aria-label={gt(`Open ${name} in the Studio`)}
              data-brand-id={id}
              data-testid={`brand-launch-${id}`}
              href={`/studio?project=${id}`}
              prefetch={false}
              title={gt(`Open ${name} in the Studio`)}
            >
              <span className='marketing-v5-logo-rail-mark' data-brand-id={id}>
                <Image
                  alt=''
                  aria-hidden='true'
                  className='marketing-v5-logo-rail-mark-light-surface'
                  height={64}
                  src={lightSurfaceSrc}
                  width={64}
                />
                <Image
                  alt=''
                  aria-hidden='true'
                  className='marketing-v5-logo-rail-mark-dark-surface'
                  height={64}
                  src={darkSurfaceSrc}
                  width={64}
                />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SectionHeading({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div className='marketing-v5-section-heading'>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}

function FrameTriangles({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`marketing-v6-triangles${dark ? ' marketing-v6-triangles--dark' : ''}`} aria-hidden='true'>
      <i /><i /><i /><i />
    </span>
  );
}

function SwissGrid({ dark = false }: { dark?: boolean }) {
  return (
    <span
      aria-hidden='true'
      className={`marketing-v13-swiss-grid${dark ? ' marketing-v13-swiss-grid--dark' : ''}`}
    >
      {Array.from({ length: 11 }, (_, index) => <i key={`column-${index + 1}`} />)}
      <b /><b /><b />
    </span>
  );
}

function StudioSelectionFrame({
  className = '',
  dark = false,
  label,
  meta,
}: {
  className?: string;
  dark?: boolean;
  label: string;
  meta: string;
}) {
  return (
    <span
      aria-hidden='true'
      className={`marketing-v13-selection-frame${dark ? ' marketing-v13-selection-frame--dark' : ''} ${className}`.trim()}
    >
      <span className='marketing-v13-selection-label'>{label}</span>
      <span className='marketing-v13-selection-rotation'><i /></span>
      {Array.from({ length: 7 }, (_, index) => (
        <i className='marketing-v13-selection-handle' key={`handle-${index + 1}`} />
      ))}
      <span className='marketing-v13-selection-corner'><MoveDiagonal2 /></span>
      <small>{meta}</small>
    </span>
  );
}

function XSocialIcon() {
  return (
    <svg aria-hidden='true' viewBox='0 0 24 24'>
      <path d='M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817-5.966 6.817H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117L17.083 19.77Z' />
    </svg>
  );
}

function ThemeGallery() {
  return (
    <section className='marketing-v5-theme-gallery marketing-v7-corner-frame' data-motion-reveal id='themes'>
      <FrameTriangles />
      <SwissGrid />
      <div className='marketing-v5-theme-gallery-copy' data-motion-item>
        <div className='marketing-v13-theme-heading'>
          <h2 className='marketing-v5-theme-gallery-title'>
            <span><T>The identity is data</T></span>{' '}
            <span><T>every tool can read.</T></span>
          </h2>
          <StudioSelectionFrame
            className='marketing-v13-theme-selection'
            label='TEXT / DISPLAY'
            meta='X 048  Y 056  W 612'
          />
        </div>
        <div className='marketing-v13-theme-notes'>
          <p>
            <T>
              Open the JSON view to see the record behind General Translation&apos;s brand. The board
              beside it uses the same colors and type.
            </T>
          </p>
        </div>
      </div>
      <div className='marketing-v5-theme-gallery-grid'>
        <DeferredIdentityDemo data-motion-item />
        <DeferredMaterialDemo data-motion-item />
      </div>
    </section>
  );
}
