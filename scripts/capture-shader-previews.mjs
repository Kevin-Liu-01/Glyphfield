#!/usr/bin/env node
/**
 * Recapture authentic library thumbnails from /shader-preview, one material at a time.
 * Image effects render over the effect source picture through the Effect layer processor,
 * at twice the picker's thumbnail size.
 * Usage: node scripts/capture-shader-previews.mjs --materials=id,id [--base=http://localhost:3012] [--out=public/shader-previews]
 *        node scripts/capture-shader-previews.mjs --image-effects [--base=...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv.find((arg) => arg.startsWith('--base='))?.slice(7) ?? process.env.GLYPHFIELD_SHADER_BASE_URL ?? 'http://localhost:3012';
const outDir = process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) ?? 'public/shader-previews';
const index = JSON.parse(readFileSync(new URL('../src/lib/shaderEffectsIndex.generated.json', import.meta.url), 'utf8'));
const imageEffectIds = new Set(index.filter((effect) => effect.requiresChild && !effect.infrastructure).map((effect) => effect.id));
const ids = process.argv.includes('--image-effects')
  ? [...imageEffectIds]
  : process.argv.find((arg) => arg.startsWith('--materials='))?.slice(12).split(',').filter(Boolean) ?? [];
if (!ids.length) throw new Error('Pass --materials=id,id or --image-effects');

const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ deviceScaleFactor: 1, viewport: { height: 400, width: 640 } });
let failures = 0;

async function captureMaterial(id) {
  await page.goto(`${base}/shader-preview?diagnostics=1&materialId=${encodeURIComponent(id)}`);
  await page.waitForFunction(() => Boolean(window.glyphfieldShaderPreview), null, { timeout: 30_000 });
  return page.evaluate(async () => {
    await window.glyphfieldShaderPreview.ready(25_000);
    const canvas = document.querySelector('canvas[data-live-material-runtime-ready]') ?? document.querySelector('canvas[data-live-material-ready="true"]');
    if (!canvas) throw new Error('No ready canvas');
    return canvas.toDataURL('image/webp', 0.86);
  });
}

async function captureImageEffect(id) {
  await page.goto(`${base}/shader-preview?imageEffect=${encodeURIComponent(id)}`);
  await page.waitForFunction(() => Boolean(window.glyphfieldImageEffectPreview), null, { timeout: 30_000 });
  return page.evaluate(async () => {
    await window.glyphfieldImageEffectPreview.ready();
    return document.querySelector('canvas[data-image-effect]').toDataURL('image/webp', 0.9);
  });
}

try {
  for (const id of ids) {
    try {
      const image = imageEffectIds.has(id) ? await captureImageEffect(id) : await captureMaterial(id);
      writeFileSync(`${outDir}/${id}.webp`, Buffer.from(image.split(',')[1], 'base64'));
      console.log(`captured ${id}`);
    } catch (error) {
      failures += 1;
      console.error(`FAIL ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
} finally {
  await browser.close();
}
if (failures) process.exitCode = 1;
