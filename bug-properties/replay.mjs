#!/usr/bin/env node
// Replays every lane C proof recorded in bug-properties/results/*.md: each
// property must fail where its bug existed (on the fix's parent, or with its
// saved mutant applied). Uses prove.sh in a pool of scratch worktrees.
//
//   node bug-properties/replay.mjs <slot> [<slot> ...] [--only id,id]
//
// Slots are worktree names under .claude/worktrees (create them with
// `wt add <name>`). Prints one line per row and a summary; exits 1 if any
// proof no longer fails where it should.
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const args = process.argv.slice(2);
const onlyIndex = args.indexOf('--only');
const only = onlyIndex >= 0 ? new Set(args[onlyIndex + 1].split(',')) : null;
const slots = args.filter((arg, index) => !arg.startsWith('--') && index !== onlyIndex + 1);
if (slots.length === 0) {
  console.error('usage: node bug-properties/replay.mjs <slot> [<slot> ...] [--only id,id]');
  process.exit(2);
}

// Helper files a parent commit lacks but the test needs to compute its expectation.
const SUPPORT = {
  '08be2d3-e': 'src/lib/__tests__/docsSourceFixture.ts',
  // canvasExport.property.test.ts also holds lane D's blocks, which import artboardSizes.
  'ef1e719-a': 'src/lib/gifPalette.ts src/lib/artboardSizes.ts',
  'ef1e719-c': 'src/lib/gifPalette.ts src/lib/artboardSizes.ts',
};
// Proofs that prove.sh cannot replay; their patch header says how to run them.
const MANUAL = new Set(['3fe722c-r']);

function testFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.property\.test\.tsx?$/.test(entry.name)) found.push(path.slice(root.length + 1));
    }
  };
  walk(join(root, 'src'));
  return found;
}

const allTests = testFiles();
function resolveTest(cell) {
  const name = (cell.match(/[\w./-]+\.property\.test\.tsx?/) ?? [])[0];
  if (!name) return null;
  if (name.includes('/')) return existsSync(join(root, name)) ? name : null;
  const matches = allTests.filter((path) => path.endsWith(`/${name}`));
  return matches.length === 1 ? matches[0] : null;
}

const rows = [];
for (const file of readdirSync(join(here, 'results')).filter((name) => name.endsWith('.md'))) {
  for (const line of readFileSync(join(here, 'results', file), 'utf8').split('\n')) {
    const cells = line.split(' | ');
    const id = (line.match(/^\|\s*`?([0-9a-f]{7}(?:-[a-z]+)?)`?\s*\|/) ?? [])[1];
    if (!id || (only && !only.has(id))) continue;
    const where = cells[3] ?? '';
    const method = /\(parent\)/.test(where) ? 'parent' : /\(mutant\)/.test(where) ? 'mutant' : null;
    rows.push({ file, id, method, test: resolveTest(cells[1] ?? '') });
  }
}

const prove = join(here, 'prove.sh');
function run(slot, row) {
  const pattern = `bug ${row.id}:`;
  const argv = row.method === 'parent'
    ? [slot, 'parent', row.id.slice(0, 7), row.test, pattern]
    : [slot, 'mutant', row.id, row.test, pattern];
  const env = { ...process.env, SUPPORT: SUPPORT[row.id] ?? '' };
  return new Promise((resolve) => {
    execFile(prove, argv, { cwd: root, env, maxBuffer: 1 << 24 }, (error, stdout, stderr) => {
      resolve(((stdout || '') + (stderr || '')).split('\n').find((text) => text.startsWith('RESULT')) ?? `RESULT ERROR ${error?.message ?? 'no output'}`);
    });
  });
}

const queue = rows.filter((row) => row.method && row.test && !MANUAL.has(row.id));
const skipped = rows.filter((row) => !queue.includes(row));
const outcomes = [];
await Promise.all(slots.map(async (slot) => {
  for (let row = queue.shift(); row; row = queue.shift()) {
    const result = await run(slot, row);
    const ok = result.startsWith('RESULT PROPERTY-FAIL');
    outcomes.push({ ...row, ok, result });
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${row.id.padEnd(10)} ${row.method.padEnd(6)} ${result.replace(/^RESULT /, '').slice(0, 220)}`);
  }
}));
for (const row of skipped) console.log(`skip ${row.id.padEnd(10)} ${row.method ?? 'not proven'}${row.test ? '' : ' (test file not resolved)'}${MANUAL.has(row.id) ? ' (manual replay)' : ''}`);
const failed = outcomes.filter((outcome) => !outcome.ok);
console.log(`\n${outcomes.length - failed.length}/${outcomes.length} proofs still fail where their bug existed; ${skipped.length} skipped.`);
process.exit(failed.length ? 1 : 0);
