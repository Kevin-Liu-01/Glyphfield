#!/usr/bin/env npx tsx
/**
 * Agent-Docs Mesh shim: runs the canonical kit in kevin-wiki with kevin-wiki's
 * own tsx, so this repo needs no node_modules for it.
 * Override: KEVIN_WIKI_ROOT=/path/to/kevin-wiki
 *
 * `agent-docs init` writes this file and rewrites it when it differs from the
 * kit's template, so change the template in kevin-wiki
 * (scripts/agent-docs/render/templates/shim.ts), not this copy.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const { KEVIN_WIKI_ROOT } = process.env;
const wikiRoot = KEVIN_WIKI_ROOT || join(homedir(), "repos/Kevin-Wiki");
const kit = join(wikiRoot, "scripts/agent-docs/index.ts");
const tsx = join(wikiRoot, "node_modules/.bin/tsx");

if (!existsSync(kit)) {
  console.error(`agent-docs: no kit at ${kit}. Set KEVIN_WIKI_ROOT.`);
  process.exit(2);
}
if (!existsSync(tsx)) {
  console.error(`agent-docs: no tsx at ${tsx}. Run npm ci in ${wikiRoot}.`);
  process.exit(2);
}

const args = [kit, ...process.argv.slice(2)];
const r = spawnSync(tsx, args, { stdio: "inherit" });
process.exit(r.status ?? 1);
