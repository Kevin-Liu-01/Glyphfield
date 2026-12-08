'use client';

import { useState } from 'react';
import { T, useGT } from 'gt-next';

import { Panel } from '@/components/BrandIdentityFields';
import { Button } from '@/components/ui/Button';
import { Copy } from '@/components/ui/SolidIcons';
import {
  brandAgentSetupPrompt,
  brandProjectUrl,
  brandSetupMode,
  type BrandSetupMode,
} from '@/lib/brandAgentSetup';
import type { BrandHealthReport } from '@/lib/brandHealth';
import type { BrandIdentity } from '@/lib/brandIdentity';
import { STUDIO_TOOL_ACTION_CONTRACTS } from '@/lib/studioAgentCapabilities';

import styles from './BrandIdentityStudio.module.css';

const IDENTITY_ACTIONS = Object.entries(STUDIO_TOOL_ACTION_CONTRACTS.identity);

export default function BrandIdentityAgentPanel({
  identity,
  onCopy,
  onFillManually,
  origin,
  report,
}: {
  identity: BrandIdentity;
  onCopy: (text: string, confirmation: string) => void;
  /** Opens the first edit section, for filling the brand in by hand. */
  onFillManually: () => void;
  origin: string;
  report: BrandHealthReport;
}) {
  const gt = useGT();
  const [mode, setMode] = useState<BrandSetupMode>(() => brandSetupMode(identity));
  const prompt = brandAgentSetupPrompt({ identity, mode, origin, report });
  const resources = [
    { label: gt('This project'), value: brandProjectUrl(identity, origin) },
    { label: gt('Workflow guide'), value: `${origin}/docs/agents/brand-setup.md` },
    { label: gt('Identity schema'), value: `${origin}/api/brand/validate` },
    { label: gt('Agent skill'), value: 'skills/glyphfield-brand/SKILL.md' },
  ];

  return (
    <div className={styles.sectionStack}>
      <section className={styles.agentIntro}>
        <h2><T>Set up this brand with your coding agent.</T></h2>
        <p><T>Give this prompt to Claude Code, Codex or Cursor. The agent reads your website, repository or design files and fills in every section here. It adds your logo and font files, runs the health audit and exports the brand kit.</T></p>
        <p><T>Every Glyphfield tool reads this identity: its logos for light and dark surfaces, its colors with their roles and contrast pairs, its fonts, its voice and its strategy. By hand, you would look up each hex value, font license and logo variant yourself. The agent copies them from what the brand already publishes and notes where each value came from. The health audit then checks 11 sections before you keep the result.</T></p>
        <ol className={styles.agentSteps}>
          <li><T>Open this project in a browser your agent can control, for example through Playwright.</T></li>
          <li><T>Paste the prompt into your agent and give it your website, repository or brand folder.</T></li>
          <li><T>Check the audit score and the cited sources, then keep the identity.</T></li>
        </ol>
        <div className={styles.agentIntroActions}>
          <Button onClick={() => onCopy(prompt, gt('Agent prompt copied.'))} size='sm' type='button'>
            <Copy aria-hidden='true' /><T>Copy prompt</T>
          </Button>
          <Button onClick={onFillManually} size='sm' type='button' variant='outline'><T>Fill it in yourself</T></Button>
        </div>
      </section>

      <Panel
        description={<T>Any agent that can automate a browser can use this prompt. It needs no passwords because the project is stored in this browser.</T>}
        title={<T>Prompt</T>}
      >
        <div aria-label={gt('Setup mode')} className={styles.segmented} role='group'>
          <button aria-pressed={mode === 'new'} onClick={() => setMode('new')} type='button'><T>New brand</T></button>
          <button aria-pressed={mode === 'improve'} onClick={() => setMode('improve')} type='button'><T>Improve this brand</T></button>
        </div>
        <pre aria-label={gt('Agent setup prompt')} className={`studio-scroll-area ${styles.promptBlock}`} tabIndex={0}>{prompt}</pre>
      </Panel>

      <div className={styles.twoColumn}>
        <Panel title={<T>Resources</T>}>
          <dl className={styles.resourceList}>
            {resources.map((resource) => (
              <div key={resource.label}>
                <dt>{resource.label}</dt>
                <dd>
                  <code>{resource.value}</code>
                  <Button aria-label={gt('Copy {label}', { label: resource.label })} onClick={() => onCopy(resource.value, gt('Copied.'))} size='icon-xs' type='button' variant='ghost'>
                    <Copy aria-hidden='true' />
                  </Button>
                </dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel description={<T>Your agent calls each action with window.glyphfield.studio.invoke(action, input). Glyphfield validates the input before it changes anything.</T>} title={<T>What your agent can call</T>}>
          <dl className={styles.actionList}>
            {IDENTITY_ACTIONS.map(([action, contract]) => (
              <div key={action}>
                <dt><code>{action}</code></dt>
                <dd>{contract.description}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </div>
    </div>
  );
}
