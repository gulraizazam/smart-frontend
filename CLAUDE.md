# CLAUDE.md

Guidance for Claude Code when working in this repo.

## Who you're talking to

Shahid is a **Business Analyst, not a developer**. Keep replies short, plain, and jargon-light: lead with the answer and what it means, spell out any unavoidable technical term in a few words, and include only meaningful elements — no long technical walls. Memory: `user_shahid_business_analyst`, `feedback_concise_responses`.

## What this repo is

A standalone React + Vite + TypeScript SPA (`cutera-admin-spa`). It is the **frontend layer only** for the Cutera admin CRM. The backend is a separate Laravel app.

- Frontend dev: `http://localhost:5173/` (`npm run dev`)
- Backend: `http://backend.test/` (Laravel, Herd)
- Dev proxy: Vite forwards `/api/*` to `VITE_API_PROXY_TARGET` (set in `.env.local`). Browser sees a single origin — no CORS in dev.

## Where we are (as of 2026-06) — crm2 + crm3 COEXIST

The SPA (**crm3**) went live on prod (~2026-05-30) and now **coexists with the legacy Blade UI (crm2)** — both apps run on **one shared production DB**, and will keep doing so **until crm2 is deliberately disconnected**. There is no fixed retirement date; **do NOT assume Blade/crm2 is retired.** crm2 has no permission bridge — it reads the shared DB (legacy snake_case perms, columns, response shapes) directly. Implications, in priority order:

- **crm3 must NEVER break crm2.** Every crm3 change stays additive + backward-compatible vs what crm2 reads from the shared DB: never delete/rename a legacy permission, strip a legacy role grant, drop/rename a shared column, or change a shared response shape. A local mirror exists to prove it — after any DB/permission/shared-endpoint change, run `bash ../backend/scripts/coexistence-check.sh` (must PASS); setup in `../backend/docs/LOCAL-COEXISTENCE.md`. Breaking a crm2 contract is a deliberate "disconnect crm2" decision — surface it, never do it silently. Memory: `feedback_crm3_must_not_break_crm2`, `project_local_coexistence_mirror`.
- **Production-safety-first.** Backend edits must be additive and backward-compatible. Don't break a shared contract (route, column, response shape) that crm2 still depends on. Memory: `feedback_production_safety_first`.
- **No NEW legacy dependencies — but don't rip out LIVE legacy either.** Build crm3 features on the API, not legacy controllers; add no compat shims. But crm2's legacy/Blade code is *live* — do **not** sweep or remove `@deprecated`/legacy code while crm2 depends on it. Memory: `feedback_no_new_legacy_dependencies`.
- **Local DB ≠ prod DB.** Schema/permission changes hit the LOCAL dev DB only; prod is separate + live. Memory: `project_local_vs_production_db`.
- **The `@deprecated` / Blade-removal sweep is gated on crm2 being disconnected** — not now, while crm2 is live. Flag it, don't do it.

> Local coexistence mirror (mirrors prod): crm2 = `../crm2` (git worktree on branch `production`) at `crm2.test`; crm3 = this SPA + `../backend` (`shahid`) at `backend.test`; both on the local `crm` DB (:3307). See `../backend/docs/LOCAL-COEXISTENCE.md`.

## Repo separation and cross-repo work

Three distinct things — keep them straight:

**1. Code organization (still split).** This repo (`frontend`) contains **only frontend code**. Backend code lives in the sibling Laravel repo at `/Users/shah4moon/Documents/cutera/backend`.

- Nothing server-side belongs in *this* tree: no Laravel, PHP, Blade, Eloquent models, DB migrations, queue workers, mail templates, or server-rendered views.
- Don't symlink, copy, or hardcode paths between the two repos.
- Each repo has its own git history; backend edits land in the backend repo's working tree, not this one.

**2. Working session (may span both).** From this Claude session, edits to the sibling Laravel repo and ad-hoc `mysql` / `php artisan` against the local dev DB are allowed — the user has opted in. Conventions when doing so:

- Schema changes go through Laravel migrations in the backend repo. No ad-hoc `ALTER TABLE` against the dev DB as a substitute for a migration.
- Backend changes follow that repo's conventions, not this one's.
- Don't pull backend files into this repo to "make it easier" — the separation in (1) still holds.

**3. Runtime contract (unchanged, API-only).** The SPA talks to Laravel **only** through the HTTP API. This is the security boundary and is not negotiable regardless of who is editing what.

- **Every** interaction with domain data goes through the Laravel HTTP API. If a feature needs data the API doesn't expose, add the endpoint in the backend repo — don't work around it in the SPA.
- No direct DB access from the browser, no client-side trust of role checks for security.
- Auth is owned by the backend (Sanctum cookie by default, bearer/passport modes for legacy/mobile). The SPA never mints tokens or trusts client-side role checks as a security boundary — those are UX hints, the server is the authority.

When in doubt: code that runs on the server lives in the backend repo, even when Claude is editing it from this session.

## Stack

- React 19 + TypeScript 5.7, Vite 6
- Routing: `react-router` v7 (data router style — see `src/routes/`)
- Server state: `@tanstack/react-query`
- Client state: `@reduxjs/toolkit` + `react-redux` (only where genuinely cross-cutting — most state should be React Query or local)
- Forms: `react-hook-form` + `zod` (via `@hookform/resolvers`)
- UI: Radix primitives + Tailwind CSS v4 (`@tailwindcss/vite`), `lucide-react` icons, `class-variance-authority` + `tailwind-merge` (`cn` helper)
- Tables: `@tanstack/react-table`
- DnD: `@dnd-kit/*`
- Rich text: `@tiptap/*`
- Charts: `recharts`
- Tests: Vitest + Testing Library (unit), Playwright (e2e)

## Project layout

```
src/
  main.tsx              app entry, router + providers
  routes/               one file per route, wired in the router
  components/
    shell/              app chrome (sidebar, header, layout)
    ui/                 generic primitives (buttons, inputs, dialogs…)
    <feature>/          feature-scoped components (leads/, patients/, hr/…)
  lib/
    api.ts              fetch wrapper, envelope unwrap, auth modes
    auth.tsx            AuthProvider + session hooks
    require-auth.tsx    route guard
    query-client.ts     React Query config
    permissions.ts      permission gate helpers (UX hints, not security)
    toast.ts, cn.ts, format.ts, page-frecency.ts
  store/                Redux slices (only for truly shared client state)
  styles/               global CSS, Tailwind entry
  test/                 Vitest setup
tests/                  Playwright specs
```

Path alias: `@/*` → `src/*`.

## API access

**All** network calls go through `src/lib/api.ts`. Do not call `fetch` directly from components.

- The Laravel API returns a uniform envelope `{ success, data, errors, message }`. `api.ts` unwraps it and returns `T`, or throws `ApiError` with status + field errors on failure.
- `ApiError.errors` mirrors Laravel's validation shape — feed it straight into RHF's `setError` for field-level messages.
- A 401 emits a global `auth:expired` event; `auth.tsx` handles sign-out. Don't swallow 401s locally.
- Auth mode is build-time via `VITE_AUTH_MODE` (`cookie` default, `bearer` legacy, `passport` for mobile). Cookie mode requires `credentials: 'include'` and the CSRF dance — already handled by `api.ts`; don't reimplement.
- Use React Query for reads (`useQuery`) and writes (`useMutation`). Invalidate the minimal set of query keys on success; don't blow away the whole cache.
- Query keys: `[feature, 'list', params]` / `[feature, 'detail', id]`. Keep them stable and serializable.

Never hardcode `http://backend.test` in source. Use relative `/api/...` paths so the Vite proxy (dev) and same-origin deploy (prod) both work. Override origins via `VITE_API_BASE_URL` only.

## Environment

`.env.local` (gitignored) overrides `.env.example`:

- `VITE_API_PROXY_TARGET` — dev proxy upstream (default `http://localhost:8000`; set to `http://backend.test` for Herd).
- `VITE_API_BASE_URL` — prefix for fetches when SPA and API are on different origins in prod. Leave unset for same-origin.
- `VITE_AUTH_MODE` — `cookie` | `bearer` | `passport`.

Restart `npm run dev` after changing env — Vite only reads `.env.*` on startup.

## Conventions

**Components**

- Function components only. Hooks at the top; no conditional hook calls.
- Co-locate feature components under `src/components/<feature>/`. Lift to `components/ui/` only when reused across features.
- Prefer composition over props explosion. If a component takes more than ~6 props, it's probably two components.
- Accessibility: prefer Radix primitives over hand-rolling dialogs, menus, tabs. Label every interactive control.

**Styling**

- Tailwind utility classes. No ad-hoc CSS files per component.
- Merge classes with `cn()` from `src/lib/cn.ts`. Variants via `class-variance-authority`.
- Dark mode / tokens follow the existing shell — don't invent new color scales.

**Forms**

- `useForm` + `zodResolver`. The Zod schema is the source of truth for shape and validation.
- On submit, map `ApiError.errors` into `setError` so server-side validation surfaces inline.
- Disable the submit button while `isSubmitting`; surface top-level errors via the shared toast (`src/lib/toast.ts`).

**State**

- Default to React Query for anything that came from the server.
- Local UI state in `useState` / `useReducer`.
- Redux only for state that is (a) shared across unrelated routes and (b) not server-owned (e.g. filter UI that spans pages). Most features should not need a slice.
- Never duplicate server state in Redux — React Query is the cache.

**Routing**

- One file per route in `src/routes/`. Keep route files thin: fetch via hooks, delegate UI to components.
- Guard authenticated routes with `require-auth.tsx`.

**List pages**

- Reuse the shared list-page shell: page-flow scrolling, `<Card>` surface, **square corners**, primitive header/filters/table from `components/ui/`. Do not hand-roll a panel.
- The Cash Movements workspace (`/cashflow/movements`) is the exception: a *settled* contained master-detail surface — don't refactor its scroll model to match plain list pages. Memory: `feedback_consistent_list_shell`, `project_cashflow_movements_unified`.

**Tables / dates**

- Every table date column renders via `<DateTimeCell>` from `components/ui/date-time-cell.tsx`, which calls `formatTableDate`. Canonical display is `"Apr 5, 26"`. Never hand-roll a date column or raw-print a backend date string. Memory: `feedback_one_date_cell_source_of_truth`.

**Drawers / dialogs**

- Side drawers (`DialogSheet` and friends) dismiss on outside-click by default. Only true data-entry form drawers (where a misclick would lose user input) opt out — and they do it at the call site, not by re-disabling the default. Memory: `feedback_drawers_close_on_outside_click`.

**Permissions**

- `src/lib/permissions.ts` gates UI (hide buttons, disable actions). This is UX, not security. The backend still enforces.

**TypeScript**

- Strict. No `any` without a comment explaining why. Prefer `unknown` + narrowing.
- Type API responses explicitly; don't rely on inferred `any` from `fetch`.

**Tests — the test-sync system (mandatory; full charter in `TESTING.md`)**

The promise: **no stale tests, ever.** Whatever we finalise ships with a test —
written if missing, updated if present. This is enforced, not optional.

- **Definition of Done.** A change is done only when: behavior is pinned by a test
  that can fail; bug fixes wrote the failing test *first* (red→green); `npm test` +
  `npm run typecheck` + `npm run build` pass; critical/invariant modules carry their
  test in the same change (no waiver); DB/permission/shared-endpoint changes pass
  `coexistence-check.sh`; no `.only`, no orphaned tests. Backend uses `php artisan test`.
- **The change→test map** (what test you owe for what change) lives in `TESTING.md` §3.
  Re-read it before writing tests; it's risk-tiered (the invariant map = mandatory regression test).
- **In-session gate.** `.claude/hooks/test-sync-guard.sh` runs on Stop and blocks finishing
  a turn if source *we touched this session* (frontend or `../backend`) has no matching test.
  Run `bash .claude/hooks/test-sync-guard.sh --check` to see what it sees.
- **Waivers are logged, never silent.** Genuinely test-exempt change (pure rename, config,
  type-only) → add `<token> -- <reason>` to `.claude/test-sync-ack` (in-session) or a
  `Test-exempt: <token>` commit trailer (CI). Critical modules have NO waiver. (`TESTING.md` §8.)
- **Anti-stale.** `npm run test:stale` (orphans + lingering skips), `npm run test:diff-cover`
  (changed lines covered), `npm run test:mutation` (Stryker on critical modules — proves tests
  have teeth). Backend mirrors these (Infection). CI runs them; they gate merge/deploy.
- Test **behavior, not implementation**; deterministic only (fake timers, mock network at the
  `api.ts` boundary / MSW — never real HTTP). E2E: Playwright in `tests/` against a real backend.

## Scripts

- `npm run dev` — Vite dev server on `:5173`
- `npm run build` — typecheck + production build to `dist/`
- `npm run typecheck` — `tsc -b --noEmit`
- `npm test` / `npm run test:watch` / `npm run test:coverage`

## Branches and team workflow

- The user (Shahid) works on `local shahid` in both repos; default to leaving `local shahid` checked out at the end of every task. Memory: `feedback_default_to_shahid_branch`.
- Branch model (detail in `project_backend_integration_branch`): **frontend repo** flows `shahid`/`gulraiz` → `frontend` (integration/verify) → `crm3` (deploy) — **`main` was DELETED, there is no `main`**. **backend repo** integrates + deploys via `origin/backend`. Memory: `project_backend_integration_branch`.
- Teammate Gulraiz works on `gulraiz`; check `..origin/backend` (backend) / `..origin/frontend` (frontend) for overlap before merging. Cross-feature pulls use default merge; feature → integration uses `--no-ff`. Memory: `project_team_branch_workflow`, `project_merge_strategy`.
- **Backend deploy flow (canonical — always follow this order).** `backend` is the release branch that mirrors what's live on the server. To take backend work from dev to prod: (1) code on `local shahid`; (2) push `local shahid` → `origin shahid` (cloud backup + team visibility); (3) merge `shahid` into `local backend`, then push `local backend` → `origin backend` (keeps the cloud release copy in sync); (4) deploy by git-pushing `local backend` → the live server over SSH (the server can't pull from Bitbucket), then run migrations + clear caches on the server. `local backend` is the hub — it pushes to BOTH `origin backend` (Bitbucket, team/backup) and the live server (deploy); Bitbucket is NOT a pass-through to the server. Every git/SSH step still needs per-action approval. Memory: `project_deploy_pipelines`.
- **Sync/integrate runs AUTONOMOUSLY (user directive 2026-06-04):** run the full sync → `frontend` → `crm3` integration end-to-end, NOTIFYING progress, NOT asking per step; STOP only for go-live/deploy and genuine risk (conflict, failing `npm test`/`build`, network failure, ambiguous/destructive). Test at EVERY merge. See `project_team_branch_workflow`.
- **Frontend deploy flow.** Frontend repo branches: `shahid`/`gulraiz` (dev) → `frontend` (integration/verify) → `crm3` (deploy); **`main` was DELETED**. (1) code on `local shahid`; (2) push `local shahid` → `origin shahid`; (3) integrate forward `shahid` → `frontend` → `crm3`, **running `npm test` + `npm run build` after EACH merge (must pass) before pushing each to `origin`** — test at EVERY merge (the gulraiz sync AND each integrate-forward), not just once; (4) **deploy = build-and-copy, NOT a git push** (the crm3 SPA on the server is static files, no git): `npm run build` (committed `.env.production` → `https://api.cutera.pk`), `tar` `dist/` **excluding `.htaccess`**, scp up, extract into `~/domains/crm3.cutera.pk/spa` **preserving the server's `.htaccess`** (SPA routing + "under construction" Basic-Auth gate), verify crm3 serves the new hash + `crm2.cutera.pk/login`=200. (As of 2026-06-03 `frontend`/`crm3` are caught up to `shahid` — both cutover-done, so the `shahid`→`frontend`→`crm3` path is viable; live prod is still the manual `shahid` build until Gulraiz's CI deploy is wired.) Memory: `project_deploy_pipelines`, `project_backend_integration_branch`.
- **Golden rule + hardening targets (frontend) — enforce the flow, don't just document it.** NEVER build or deploy straight from `shahid`: prod must only run code that went `shahid` → `frontend` (CI-verified) → `crm3`. Deploying out-of-band is exactly what caused the 2026-06-03 drift (prod ran cutover code its own deploy branch lacked, so a normal `crm3` deploy would have *regressed* it). Two open improvements to make the rule mechanical, not convention: (1) **finish the CI deploy** so prod can ONLY change by pushing `crm3` — set the Bitbucket repo vars (`FTP_HOST`/`FTP_USER`/`FTP_PASSWORD`/`SERVER_DIR`/`API_BASE_URL`) and drop the `--dry-run` in `bitbucket-pipelines.yml`; removes the manual-upload bypass. (2) **Stamp the build with its commit** — inject `VITE_COMMIT` at build and surface it in the SPA, so "what's live on crm3?" is a one-second check instead of reverse-engineering the bundle (as we had to on 2026-06-03). Memory: `project_deploy_pipelines`, `project_backend_integration_branch`.
- **Database migrations (canonical flow + hard invariant).** Schema/permission changes are ALWAYS Laravel migration files in the backend repo — never ad-hoc `ALTER TABLE` or hand-inserted rows on prod. Flow: (1) author the migration locally; (2) run it on the local `crm` DB (MariaDB :3307) via `php artisan migrate`; (3) coexistence-test locally — `../backend/scripts/coexistence-check.sh` must PASS (additive only; never drop/rename a legacy permission/column/response shape crm2 reads); (4) commit so it travels with the code (shahid → backend → origin → server); (5) on deploy, `php artisan migrate --force` on prod runs the SAME files local already ran. **INVARIANT: the local `crm` DB is always ≥ prod and must NEVER be behind** — a migration only reaches prod if it is in `origin` AND was run + coexistence-tested locally first; no ad-hoc prod schema/permission changes, ever. Before any backend deploy, pull `origin backend` into local and `migrate` locally so local has everything headed to / already on prod (this catches drift early). Memory: `project_local_vs_production_db`, `feedback_crm3_must_not_break_crm2`, `project_deploy_pipelines`.
- Never run git history/remote actions (commit, push, pull, force-push, reset --hard) without explicit per-action approval. Memory: `feedback_no_git_without_permission`.
- **SSH server access: READ-only is pre-authorized; WRITE needs explicit per-action approval.** Read-only actions (diagnostics, log tails, `grep`/`cat`/`ls`, SELECT queries, reading config) — just do them when they help and say what you ran. WRITE/mutating actions (config/`.env` edits, `config:clear`, `migrate`, deploys, restarts) — propose the exact command + what it does, then wait for an explicit yes for *that* action; never assume from a prior yes or a general "go ahead". If unsure whether it's read or write, treat it as write. Deploy code via the pipeline (git push), never SSH. Memory: `feedback_prod_ssh_access_step_by_step`, `project_deploy_pipelines`.
- Always refer to branches as `local shahid` / `origin shahid` in prose — never bare names. Memory: `feedback_branch_naming_local_vs_origin`.

## Do / Don't

Do:
- Treat the API as the only runtime contract. If it's missing something, add the endpoint in the sibling backend repo — don't work around it in the SPA.
- Keep route files thin; push logic into hooks and feature components.
- Use the existing `api.ts`, `auth.tsx`, `toast.ts`, `cn.ts`, `permissions.ts` — don't duplicate their concerns.
- Write relative `/api/...` URLs.
- Author DB schema changes as Laravel migrations in the backend repo, not as ad-hoc SQL.

Don't:
- Don't add backend code, DB access, or server templates to this repo.
- Don't call `fetch` directly from components.
- Don't hardcode backend origins in source.
- Don't store auth tokens in `localStorage` (use `sessionStorage` for bearer/passport, or cookies for Sanctum — already handled).
- Don't rely on client-side permission checks for security.
- Don't introduce a new state library, UI kit, or data-fetching lib without a clear reason — the stack above is the stack.

## Invariant map — re-read before editing

Several feature areas have hard rules pinned in memory (`~/.claude/projects/-Users-shah4moon-Documents-cutera-frontend/memory/`). Re-read the listed memory files before changing code in the corresponding paths — these are areas where regressions have already happened or where the rule isn't obvious from the code alone.

| Touching… | Re-read first |
|---|---|
| `src/components/plans/**`, `src/components/bundles/**`, plan/bundle pricing in backend (`app/Services/Plan/**`, `Bundles::calculatePrices`) | `project_bundle_calculate_prices_contract`, `project_plans_perf_followups`, `project_sold_by_eligibility_rule` |
| `src/components/discounts/**`, configurable-discount UI in `plan-create-dialog`, `PlanDiscountService` | `project_configurable_discount_spa_status` |
| Patient creation paths anywhere (consultation, treatment, appointment, order, drag-drop) | `project_patient_creation_rule` (only consultation may create) |
| Patient list / patient header / at-risk / LTV / outstanding / active plans / last/next visit | `project_patient_lifecycle_metric` (single source of truth — don't reimplement) |
| Membership creation, `memberships:expire` cron, `MembershipObserver`, referrals | `project_membership_referral_lifecycle` |
| Feedback create/edit (treatment feedback) | `project_feedback_uniqueness` (DB unique on appointment_id since 2026-04-23) |
| Tax / price math, `tax_treatment_type_id`, settings-driven pricing | `project_tax_centralization` |
| Sold-by / reassign on plan rows (`getAppointmentInfo`, `getSoldByData`) | `project_sold_by_eligibility_rule` |
| Sales / revenue / cash-flow numbers (terminology, ledger vs invoices) | `project_sales_vs_revenue` |
| `/cashflow/movements`, transfers, staff advances/returns, staff↔staff handovers | `project_cashflow_movements_unified` (unified surface — 4 storage tables, one UI) |
| Staff utilization computation | `project_utilization_rules` |
| `App\Support\OperatingDays` — "is the clinic open on X?" anywhere | `project_operating_days_helper` |
| Any Blade-related code, `/admin/*` URLs, legacy controllers, `@deprecated` flags | `project_blade_retirement_imminent`, `project_blade_cutover_blockers`, `feedback_no_new_legacy_dependencies` — **note: `@deprecated` sweep is POST-cutover** |

Cross-cutting rules that apply to **every** task — not feature-specific:
- `feedback_prod_ssh_access_step_by_step` — read-only SSH is pre-authorized (default yes); WRITE/mutating SSH actions need EXPLICIT per-action approval each time; if unsure, treat as write. Deploy via the pipeline (git push), never SSH. See `project_deploy_pipelines`.
- `feedback_crm3_must_not_break_crm2` — crm3 changes stay additive vs the shared DB; never break crm2's legacy perms/columns/response shapes. Run `../backend/scripts/coexistence-check.sh` before shipping DB/perm-touching changes.
- `feedback_tests_in_sync_always` — every fix ships with the matching test in the same turn
- `feedback_modern_secure_coding`, `feedback_reusable_over_duplication`, `feedback_no_git_without_permission`
- `feedback_my_recurring_mistakes` — areas where I've regressed before; check before editing similar code

If you're about to make a change and you don't see the area listed here, that's fine — but don't *avoid* checking memory just because the table doesn't list the path. The table is a floor, not a ceiling.
