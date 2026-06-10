// Entry-payload budget gate — run after `vite build` (wired into `npm run build`).
//
// The login page must stay light: clinic connections run over a slow
// international path, so every KB in the entry graph is paid before the
// user can sign in. This failed once before — manualChunks pinned recharts
// (434KB) + tiptap (366KB) into the entry's modulepreload graph even though
// only lazy routes use them (2026-06-10, /login took 7-8s in production).
//
// Fails the build when the JS the browser must fetch for first paint
// (entry <script> + every modulepreload) exceeds the budget.
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(import.meta.dirname, '../dist');
// Entry JS today is ~836KB raw. The budget leaves headroom for organic
// growth but trips long before a heavy library sneaks back in.
const BUDGET_BYTES = 1_000_000;

const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);

let total = 0;
const lines = [];
for (const ref of refs) {
  const size = fs.statSync(path.join(DIST, ref)).size;
  total += size;
  lines.push(`  ${(size / 1024).toFixed(0).padStart(5)} KB  ${ref}`);
}

console.log(`entry-budget: ${refs.length} JS file(s) on first paint, ${(total / 1024).toFixed(0)} KB total (budget ${(BUDGET_BYTES / 1024).toFixed(0)} KB)`);
console.log(lines.join('\n'));

if (total > BUDGET_BYTES) {
  console.error(
    `\nentry-budget: FAIL — index.html pulls ${(total / 1024).toFixed(0)} KB of JS before first paint.` +
      '\nA heavy library is probably reachable from the entry graph again: check for' +
      '\n  - route components imported statically in src/main.tsx (must use lazy())' +
      '\n  - manualChunks entries in vite.config.ts (they preload into the entry)',
  );
  process.exit(1);
}
console.log('entry-budget: OK');
