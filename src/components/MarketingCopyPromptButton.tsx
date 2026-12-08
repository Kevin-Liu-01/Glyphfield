'use client';

import { Check, Copy } from '@/components/ui/SolidIcons';
import { T } from 'gt-next';
import { useRef, useState } from 'react';

import { copyTextToClipboard } from '@/lib/clipboard';

const AGENT_STUDIO_PROMPT =
  'Use Glyphfield Studio to make the brand file I ask for. Start at /studio and read /llms.txt and /docs/agents. Read the active brand identity before you edit, and use its logos, fonts, colors, assets, motion and export settings. Keep the target aspect ratio, export at the highest quality, and reply with a short summary of the changes and the file path.';

export default function MarketingCopyPromptButton() {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function copyPrompt() {
    try {
      await copyTextToClipboard(AGENT_STUDIO_PROMPT);
      setCopyFailed(false);
      setCopied(true);

      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  return (
    <button
      className='marketing-v5-secondary-link marketing-v5-copy-prompt'
      onClick={copyPrompt}
      type='button'
    >
      {copied ? <Check aria-hidden='true' /> : <Copy aria-hidden='true' />}
      <span aria-live='polite'>{copied ? <T>Copied</T> : copyFailed ? <T>Try Again</T> : <T>Copy Prompt</T>}</span>
    </button>
  );
}
