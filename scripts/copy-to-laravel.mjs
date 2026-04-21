#!/usr/bin/env node
import { cp, rm, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, '..');

const laravelPath = process.env.CUTERA_LARAVEL_PATH
  ? resolve(process.env.CUTERA_LARAVEL_PATH)
  : resolve(projectRoot, '..', 'cutera-upgradation');

const dist = resolve(projectRoot, 'dist');
const target = resolve(laravelPath, 'public', 'admin-v2');

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

if (!(await exists(dist))) {
  console.error(`[deploy] dist/ not found at ${dist}. Run 'npm run build' first.`);
  process.exit(1);
}

if (!(await exists(laravelPath))) {
  console.error(
    `[deploy] Laravel path not found: ${laravelPath}. Set CUTERA_LARAVEL_PATH or place the SPA repo as a sibling of cutera-upgradation/.`,
  );
  process.exit(1);
}

console.log(`[deploy] Clearing ${target}`);
await rm(target, { recursive: true, force: true });

console.log(`[deploy] Copying ${dist} → ${target}`);
await cp(dist, target, { recursive: true });

console.log('[deploy] Done.');
