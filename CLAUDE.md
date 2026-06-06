# CLAUDE.md

Guidance for Claude Code when working in this repo.

## Who you're talking to

Shahid is a **Business Analyst, not a developer**. Keep replies short, plain, and jargon-light: lead with the answer and what it means, spell out any unavoidable technical term in a few words, and include only meaningful elements — no long technical walls. Memory: `user_shahid_business_analyst`, `feedback_concise_responses`.

## What this repo is

A standalone React + Vite + TypeScript SPA (`cutera-admin-spa`). It is the **frontend layer only** for the Cutera admin CRM. The backend is a separate Laravel app.

- Frontend dev: `http://localhost:5173/` (`npm run dev`)
- Backend: `http://backend.test/` (Laravel, Herd)
- Dev proxy: Vite forwards `/api/*` to `VITE_API_PROXY_TARGET` (set in `.env.local`). Browser sees a single origin — no CORS in dev.

## Where we are — crm2 + crm3 COEXIST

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

## Environment

`.env.local` (gitignored) overrides `.env.example`:

- `VITE_API_PROXY_TARGET` — dev proxy upstream (default `http://localhost:8000`; set to `http://backend.test` for Herd).
- `VITE_API_BASE_URL` — prefix for fetches when SPA and API are on different origins in prod. Leave unset for same-origin.
- `VITE_AUTH_MODE` — `cookie` | `bearer` | `passport`.

Restart `npm run dev` after changing env — Vite only reads `.env.*` on startup.

## Coding guidelines (mandatory; full charter in `GUIDELINES.md` — read before writing code)

**Prime directive: produce optimal, professional-grade code — the simplest, leanest, most
maintainable correct solution. "It works" is not the bar.**

All coding standards — the standing disciplines, reusability, security, efficiency & simplicity,
deprecated/legacy handling, the framework conventions (Components / Styling / Forms / State /
Routing / List pages / Tables / Drawers), API access, TypeScript, Permissions, and the
Do/Don't quick list — live in `GUIDELINES.md`. The machine-checkable subset is enforced both on
Stop (`.claude/hooks/guidelines-guard.sh`) and in CI for both repos (frontend pipeline + backend
`scripts/guidelines-check.sh`); waive via `.claude/guidelines-ack` or a `Guidelines-exempt:`
commit trailer. The non-negotiables, kept inline for salience:

- **Stay in scope.** Smallest change that does the job; match the surrounding idiom; no
  drive-by edits or unrelated churn; clean up your own leftovers but NEVER sweep the repo's
  live `@deprecated`/legacy code (crm2-gated). Flag extra work, don't do it.
- **Verify before claiming.** Never report "done/works" without test + build passing; never
  cite a symbol/endpoint/file you haven't confirmed exists; never state a stale memory as fact.
- **Write current, not remembered.** Use the *installed* stack version's current idiom (check
  `package.json` / `composer.json`) — no patterns from training-memory, no superseded APIs, no
  `useEffect` where derived state works. Keeps the code (and these guidelines) fresh.
- **Reusability + use the platform.** Find the existing unit before writing a new one — in our
  repo OR the stack (PHP 8.4 / Laravel 12 / React 19 / installed libs); reuse or extend it,
  don't hand-roll what the framework already ships; never force two unlike things to share
  code. Memory: `feedback_reusable_over_duplication`.
- **API boundary.** Every network call goes through `src/lib/api.ts` — never `fetch` from a
  component. Relative `/api/...` paths only; never hardcode an origin.
- **UI single sources.** Date columns via `<DateTimeCell>`; list pages via the shared list
  shell (square corners); side drawers close on outside-click by default.
- **Security (audit-hardened — full rules in `GUIDELINES.md` Part B: code/API/DB/server/web).**
  Scope every query on a client id to `account_id` (no unscoped `findOrFail` = IDOR); validate
  FKs with `Rule::exists()->where('account_id')` (never bare `exists:`); authorize every endpoint
  (no GET mutates); strict amount + mass-assignment validation; rate-limit auth/search/payment;
  keep the security headers + CSP; no secrets/PII leaks; permissions gate UI only (server is the
  authority). Treat patient/staff data as HIPAA-grade PII.
- **Database.** Read the table before changing it; money is `DECIMAL`, never float; index every
  FK and `WHERE`/`ORDER`/`JOIN` column; eager-load (no N+1); additive-only vs the shared crm2 DB.
- **TypeScript.** Strict; no `any` without a comment; type API responses explicitly.

**Tests — the test-sync system (mandatory; full charter in `TESTING.md`)**

The promise: **no stale tests, ever.** Whatever we finalise ships with a test —
written if missing, updated if present. This is enforced, not optional. It applies to
EVERY change — features, bug fixes, **merge conflict resolutions, AND routine
improvements/refactors on `shahid`** ("nothing obviously breaks" is not an exemption).

- **Definition of Done.** A change is done only when: behavior is pinned by a test
  that fails **if your exact edit is reverted** — passing pre-existing or a teammate's
  tests is NOT pinned (incidental green ≠ done; write the test that goes red); that test
  is written/updated and green **before you commit / push / report**, never after the
  Stop hook catches you (the hook + deploy gates are backstops, not your trigger); bug
  fixes wrote the failing test *first* (red→green); `npm test` + `npm run typecheck` +
  `npm run build` pass; critical/invariant modules carry their test in the same change
  (no waiver); DB/permission/shared-endpoint changes pass `coexistence-check.sh`; no
  `.only`, no orphaned tests. Backend runs the full suite via
  `php -d memory_limit=-1 vendor/bin/pest` (`php artisan test` OOMs at 128M).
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
- Branch model (detail in `project_backend_integration_branch`): **frontend repo** flows `shahid`/`gulraiz` → `frontend` — **there is no `crm3` or `main` branch; `frontend` is the only integration + release branch** (like the backend repo's single `backend`). **backend repo** integrates + deploys via `origin/backend`. Memory: `project_backend_integration_branch`.
- Teammate Gulraiz works on `gulraiz`; check `..origin/backend` (backend) / `..origin/frontend` (frontend) for overlap before merging. Cross-feature pulls use default merge; feature → integration uses `--no-ff`. Memory: `project_team_branch_workflow`, `project_merge_strategy`.
- **Backend deploy** = `local shahid` → `origin shahid` → merge into `local backend` (push `origin backend`) → git-push `local backend` to the live server over SSH, then migrate + clear caches. `local backend` is the hub (Bitbucket is not a pass-through to the server). Every git/SSH step needs per-action approval. Full steps: `project_deploy_pipelines`.
- **Sync/integrate runs AUTONOMOUSLY (user directive 2026-06-04):** run the full sync → `frontend` integration end-to-end, NOTIFYING progress, NOT asking per step; STOP only for go-live/deploy and genuine risk (conflict, failing `npm test`/`build`, network failure, ambiguous/destructive). Test at EVERY merge. See `project_team_branch_workflow`.
- **Frontend deploy** = `local shahid` → `origin shahid` → integrate-forward to `frontend` (run `npm test` + `npm run build` after the merge — must pass) → deploy from a clean `local frontend` via the gated `bash scripts/deploy-crm3.sh`. The script does all gating/tar/scp/`.htaccess`-preserve/verify — don't reproduce its steps here. Detail: the script + `project_deploy_pipelines`.
- **Golden rule:** never build or deploy from `shahid` — prod runs only code that went `shahid` → `frontend` (CI-verified) and was deployed from a clean `local frontend` == `origin frontend`. `scripts/deploy-crm3.sh` enforces this and stamps the build commit into `dist/version.json` (so "what's live on crm3?" is a one-second check). Memory: `project_deploy_pipelines`.
- **DB migrations** = always Laravel migration files in the backend repo (never ad-hoc `ALTER`/prod row edits). Author + run locally, `../backend/scripts/coexistence-check.sh` must PASS (additive only), commit so it travels to prod (deploy runs the same files via `migrate --force`). **Invariant: the local `crm` DB is always ≥ prod, never behind.** Full flow: `project_local_vs_production_db`, `feedback_crm3_must_not_break_crm2`, `project_deploy_pipelines`.
- Never run git history/remote actions (commit, push, pull, force-push, reset --hard) without explicit per-action approval. Memory: `feedback_no_git_without_permission`.
- Always refer to branches as `local shahid` / `origin shahid` in prose — never bare names. Memory: `feedback_branch_naming_local_vs_origin`.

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
| Any Blade-related code, `/admin/*` URLs, legacy controllers, `@deprecated` flags | `project_blade_crm2_coexistence`, `project_blade_cutover_blockers`, `feedback_no_new_legacy_dependencies` — **note: `@deprecated` sweep is POST-cutover** |

Cross-cutting rules that apply to **every** task — not feature-specific:
- `feedback_prod_ssh_access_step_by_step` — read-only SSH is pre-authorized (default yes); WRITE/mutating SSH actions need EXPLICIT per-action approval each time; if unsure, treat as write. Deploy via the pipeline (git push), never SSH. See `project_deploy_pipelines`.
- `feedback_crm3_must_not_break_crm2` — crm3 changes stay additive vs the shared DB; never break crm2's legacy perms/columns/response shapes. Run `../backend/scripts/coexistence-check.sh` before shipping DB/perm-touching changes.
- `feedback_tests_in_sync_always` — every fix ships with the matching test in the same turn
- `feedback_modern_secure_coding`, `feedback_reusable_over_duplication`, `feedback_no_git_without_permission`
- `feedback_my_recurring_mistakes` — areas where I've regressed before; check before editing similar code

If you're about to make a change and you don't see the area listed here, that's fine — but don't *avoid* checking memory just because the table doesn't list the path. The table is a floor, not a ceiling.
