# GUIDELINES.md

The coding-standards charter for Claude Code in this repo (and the sibling `../backend`).
`CLAUDE.md` holds project context + hard invariants and points here; **read this before
writing code.** Companion: `TESTING.md` (the test-sync system).

Written for how **Claude** works — regenerates code from understanding (doesn't copy-paste),
doesn't hold the whole repo or schema in its head, and has a training cutoff that over-weights
older patterns. So these rules target Claude's real failure modes (reinvention, reworded
duplication, scope drift, unverified claims, dated idioms, schema it can't see), not a human's.

**Prime directive — produce optimal, professional-grade code.** The default is the simplest,
leanest, most maintainable *correct* solution — what a senior engineer for this stack would
write, not just something that runs. "It works" is not the bar. Everything below is *how*. When
two correct solutions exist, prefer the one that's smaller, clearer, and easier to delete.

**Enforcement.** `[M]` = machine-checkable (grep/lint/build/test). The checkable subset is gated
**two ways**: locally on Stop by `.claude/hooks/guidelines-guard.sh` (files edited this session,
added lines only), and **on every push in CI** — frontend `bitbucket-pipelines.yml`, backend
`scripts/guidelines-check.sh` in the gates step — diffing the merge-base. Both block on a
violation. Waive a false positive in-session via `.claude/guidelines-ack`
(`<rule-id> -- why`, or `<token>::<rule-id> -- why` for one file), or in CI via a
`Guidelines-exempt: <rule-id>` commit trailer. `[B]` = behavioral — relies on Claude + a
meaning-level review; a text scan can't catch it. The only legal way to depart from a `[B]` rule
is a logged one-line reason; `[M]` rules with no "partly" (design tokens, the `fetch`/origin
rules) have **no exception path**.

---

<!-- GUIDELINES-SYNC:BEGIN -- Parts A + B are the shared cross-repo standard: byte-identical in ../backend/GUIDELINES.md, enforced by scripts/check-guidelines-sync.sh. Edit BOTH. -->
# Part A — Principles (every change)

## A1. Standing disciplines
**Stay in scope.** `[B]` Smallest change that does the job; match the surrounding idiom; no
drive-by edits, no unrelated churn, no dead code left behind. Spot something else worth doing?
Flag it — don't do it. *(I tend to "improve" code you didn't ask about.)*

**Verify before claiming.** `[B]` Never report "done/works" without the test/build passing;
never cite a symbol, endpoint, file, or column I haven't confirmed exists; never state a memory
as fact without re-checking. *(I assume APIs exist and report success I never ran.)*

**Report honestly.** `[B]` State failures with the real output; say plainly what was skipped or
left incomplete; never empty-catch an error or gloss over one in a summary.

**Write current, not remembered.** `[B]` + `[M]` partly My training over-weights older patterns,
so before writing stack-specific code I check the installed version (`package.json` /
`composer.json`) and use *that version's* current idiom. Never a pattern from memory without
confirming it's current; never a superseded API; never a method I haven't confirmed exists;
prefer a newer stable feature when it's clearly better. *(A human googles the current docs; I
pattern-match to training — so verifying against the installed stack is mandatory. This rule is
what keeps the charter evergreen as the stack upgrades.)*

## A2. Reuse — and use the platform
**Principle.** Find the existing version and reuse or extend it before writing anything new.
Create new only when nothing equivalent exists — and never force two unlike things to share
code (a wrong abstraction is worse than the duplication it removes).

**"Existing" includes the stack, not just our repo.** `[B]` *I generate from first principles
instead of recalling that PHP 8.4 / Laravel 12 / React 19 (or TanStack Query/Table, RHF, Zod,
Radix, `Intl`) already provides it* — writing a `foreach` where `array_find` / a Collection
method fits, a custom currency formatter instead of `Intl.NumberFormat` / `Number::currency()`,
hand-rolled caching instead of React Query, a bespoke validator instead of Zod/FormRequest, or
manual focus-trapping instead of Radix. Reach for the **highest-level tool that fits: framework
helper > installed library > language stdlib > hand-rolled.** Never reinvent collection/string
helpers, date math, number/currency/locale formatting, validation, caching/retry, pagination,
auth/hashing/encryption, UUID/ULID, query building, or a11y primitives.

**The decision test.** "If the rule changed, would both copies have to change together, for the
same reason?" **Yes** → same thing → reuse one unit (duplicating it = the *reinvention* breach).
**No** → they only look alike → keep them separate (merging them = the *wrong-abstraction* breach).

**Checklist, before writing code:** (1) **search our repo *and* the stack** (`grep -rn`,
`src/lib/`, `src/components/ui/`, `app/Services/`, `app/Support/`; and "does the language /
framework / an installed lib already do this?"); (2) found → reuse, or extend with a
variant/param — don't copy; (3) not found → write once, generalize only at the **3rd** use
(rule of three), never pre-abstract; (4) must duplicate → log a one-line reason (Enforcement,
top); (5) before finishing → review for the same logic written twice in different words.

| Layer | Rule | |
|---|---|---|
| Design tokens (color, spacing, type, icons) | the one shared token; never a raw value | `[M]` |
| UI primitives (button, input, dialog, drawer, card, **date cell**, list shell, table) | reuse from `src/components/ui/`; never re-roll | `[M]`+`[B]` |
| Cross-cutting helpers (`api`, `auth`, `toast`, `cn`, `permissions`, `format`, `url`, `date`) | use the existing one | `[M]`+`[B]` |
| Types / Zod schemas · models / DTOs | one shape per concept; mirror the API, don't redefine | `[B]` |
| Feature logic / hooks (FE) · Services / Support (BE) | reuse single-source modules; extract at the 3rd use | `[B]` |

Where shared things live: `src/lib/*.ts` (pure fns/hooks), `src/components/ui/*.tsx` (generic
primitives), `src/components/<feature>/` (feature-scoped — lift to `ui/` only when reused across
unrelated features). Inventory + open consolidation list: memory `feedback_reusable_over_duplication`.

## A3. Efficiency & simplicity `[B]` (some `[M]`)
- **Simplest correct solution.** The least code that solves the *actual* problem. No speculative
  generality (YAGNI). The most optimal code is usually the simplest that's correct.
- **Readability is part of optimal.** Clear names, small focused functions, low cognitive load —
  code is read far more than written. Optimise for "easy to change/delete," not "clever."
- **Right approach before micro-tuning.** Pick the right algorithm + data structure (the Big-O
  that matters) and let the stack do the work; don't hand-tune a loop the framework optimises.
- **No avoidable waste:** kill N+1, don't refetch cached data, don't re-render needlessly, don't
  load a list just to count it. Code-split heavy libs; trim bundle/payload; memoize only where it
  measurably helps. But **no premature micro-optimization**, and never trade readability for a
  speed-up you can't measure. Perf invariants: `project_dashboard_overview_perf`,
  `project_plans_perf_followups`.

## A4. Deprecated / legacy code `[B]`
Two different things — never confuse them:
- **My own leftovers** (commented-out lines, unused imports, a helper I just replaced) → remove
  them in the same change.
- **The repo's `@deprecated` / legacy / Blade code** → **do NOT remove it.** crm2 is live on the
  shared DB and depends on it; removal is **gated on crm2 being disconnected**, a deliberate
  future decision. (`project_blade_crm2_coexistence`, `feedback_no_new_legacy_dependencies`,
  `feedback_crm3_must_not_break_crm2`.)

---

# Part B — Security (all layers — the 2026-06 audit, made regression-proof)

Each rule is a "never reintroduce this," grounded in real audit fixes. *I add an endpoint or
query from scratch and silently bring back a class the audit closed* (an unscoped lookup = IDOR;
a bare `exists:` = cross-tenant FK injection). All patient/staff data is **HIPAA-grade PII.**
Security-sensitive code ships with a `tests/Feature/Security/` test (a fix writes the failing
test first). The security-analysis workstream owns this area — this encodes *shipped* standards;
coordinate before changing security *behavior*.

**Code / application** `[B]` (+ `[M]` tests)
- **Tenant-scope every lookup (IDOR):** any query on a client-supplied id is scoped to the caller's `account_id` and excludes soft-deletes. **Never an unscoped `findOrFail($id)`.**
- **Authorize everything (defence in depth):** permission gate + `FormRequest::authorize` + route middleware. No write route without a check; **no GET mutates.**
- **Mass-assignment allowlists:** allowlist editable columns; never let the client set commission / eligibility / amount fields. Pin the FormRequest contract with a tripwire test.
- **Separation of duties:** the creator can't approve / cancel / delete their own financial record.
- **Race safety:** `lockForUpdate` inside the transaction for any read-modify-write on money/state.
- **Idempotency:** payment/financial writes honor an Idempotency-Key (`EnsureIdempotency`).
- **Secrets & PII:** none in source or logs; `$hidden` password/remember_token; never SELECT or serialize password hashes, CNIC, email, or DOB unless gated; minimize resource + search fields.

**API** `[M]` partly + `[B]`
- **FK validation:** `Rule::exists()->where('account_id',$x)->whereNull('deleted_at')` — never a bare `exists:`.
- **Input validation at the boundary** (FormRequest): strict types; amounts `integer|min:1|max:…`; reject negative / fractional / scientific-notation / oversized.
- **Rate-limit:** login 10/min; tight on search / export / datatable + all payment writes; generous default elsewhere.
- **CSRF** enforced for cookie auth (no blanket `/api/*` bypass).
- **Sort/filter allowlists** — only known columns from client `orderBy`/filter params.
- **Enumeration-safe errors** — one generic 401; mask 5xx before surfacing.
- **Upload hardening** — validate MIME/size; no SVG in image uploads; sanitize filenames; store outside the webroot.

**Database** `[M]` partly + `[B]`
- **Parameterized queries only** (Eloquent/bindings) — never string-built SQL. *(SQL-injection home; C4 points here.)*
- Query-layer `account_id` scoping backed by DB FK constraints; always `whereNull('deleted_at')`.
- **Immutable audit log** — sensitive actions logged; audit tables append-only (DB triggers block UPDATE/DELETE — keep them).
- **Encryption-at-rest follows the explicit decision** (`project_cnic_bank_account_no_encryption_decision`; activity-log description is encrypted) — coordinate before changing a cast.
- Least-privilege DB credentials; the browser never touches the DB (API only).

**Server / infra** `[B]`
- Security-headers middleware + the SPA `.htaccess`: CSP, HSTS, X-Frame-Options/`frame-ancestors`, X-Content-Type-Options, Referrer-Policy — don't weaken them.
- HTTPS only (`https://api.cutera.pk`); never commit or expose secrets/`.env`.
- The server `.htaccess` (Basic-Auth gate + headers) is **preserved** on deploy — never overwrite it; deploy via the gated pipeline, never ad-hoc SSH.
- No directory listing; deny dotfiles.

**Web / browser** `[M]` partly + `[B]`
- **XSS:** no `dangerouslySetInnerHTML` without sanitizing; never inject unescaped server data.
- `rel="noopener noreferrer"` on `target="_blank"`; validate URL scheme via `safeHref`; `encodeURIComponent` user values in URLs.
- Auth tokens never in `localStorage` (Sanctum httpOnly cookie default; `sessionStorage` for bearer/passport); keep the client bundle secret-free.
- Client-side permission checks are **UX only** (see C5) — the server is the authority; clickjacking covered by `frame-ancestors`.

**Cross-cutting** `[M]` partly + `[B]`
- `composer audit` + `npm audit` clean (0 advisories); don't add an unmaintained package. Deny by default; least privilege; when unsure if something is sensitive, treat it as sensitive.
<!-- GUIDELINES-SYNC:END -->

---

# Part C — This-stack conventions

## C1. React & UI
**Modern React (write current — A1).** Mutations + pending UI via Actions / `useActionState` /
`useFormStatus` / `useOptimistic` — not a hand-rolled `isLoading` machine. Context/promises via
`use()`; refs as a plain prop (no `forwardRef`, no `React.FC`, no class components, no
`defaultProps`). **Don't reach for `useEffect`** — derive during render; an effect is only for
syncing with something *external* (DOM, subscription, non-React widget); using one to transform
props→state or refetch on a value change is a smell (derived state or React Query is the answer —
*my most common over-reach*). Route-level: lazy + Suspense fallback + an error boundary;
code-split heavy libs (Tiptap, Recharts, dnd-kit).

**Accessibility (WCAG 2.2 AA).** Semantic HTML first (real `<button>`/`<a>`, never click-divs);
prefer Radix over hand-rolled dialogs/menus/tabs; manage focus on route/dialog change; keyboard-
operable; respect `prefers-reduced-motion`; accessible names (the names tests query by).

**Render performance.** Stable serializable query keys; `keepPreviousData` for pagination;
virtualize long lists/tables; memoize only where it measures (A3) — no cargo-cult `useMemo`.

**Components.** Function components only; hooks at the top, never conditional. Co-locate under
`src/components/<feature>/`; lift to `components/ui/` only when reused across features. Prefer
composition over props explosion (>~6 props ≈ two components). Label every interactive control.

**Styling.** Tailwind utilities; no per-component CSS files. Merge with `cn()` (`src/lib/cn.ts`);
variants via `class-variance-authority`. Follow the existing shell's tokens — don't invent color scales.

**Forms.** `useForm` + `zodResolver` (the Zod schema is the source of truth). Map `ApiError.errors`
into `setError` for inline server validation. Disable submit while `isSubmitting`; top-level errors
via the shared toast (`src/lib/toast.ts`).

**State.** React Query for anything server-owned; `useState`/`useReducer` for local UI. Redux only
for state shared across unrelated routes AND not server-owned — most features need no slice. Never
duplicate server state in Redux.

**Routing.** One file per route in `src/routes/`; keep them thin (fetch via hooks, delegate UI).
Guard authed routes with `require-auth.tsx`.

**List pages.** Reuse the shared list shell (page-flow scroll, `<Card>`, **square corners**,
primitives from `components/ui/`) — don't hand-roll a panel. Exception: the Cash Movements
workspace (`/cashflow/movements`) is a settled master-detail surface — don't refactor its scroll
model. (`feedback_consistent_list_shell`, `project_cashflow_movements_unified`.)

**Tables / dates.** Every table date column via `<DateTimeCell>`
(`components/ui/date-time-cell.tsx` → `formatTableDate`, canonical `"Apr 5, 26"`). Never hand-roll
a date column or raw-print a backend date. (`feedback_one_date_cell_source_of_truth`.)

**Drawers / dialogs.** Side drawers (`DialogSheet` & friends) dismiss on outside-click by default;
only true data-entry form drawers opt out, at the call site. (`feedback_drawers_close_on_outside_click`.)

## C2. API & data layer
**All** network calls go through `src/lib/api.ts` — never `fetch` from a component. `[M]`
- Uniform envelope `{ success, data, errors, message }`; `api.ts` unwraps to `T` or throws `ApiError` (status + field errors). Feed `ApiError.errors` straight into RHF `setError`.
- A 401 emits `auth:expired` (handled by `auth.tsx`) — don't swallow 401s locally. Auth mode via `VITE_AUTH_MODE`; the cookie/CSRF dance is handled — don't reimplement.
- React Query for reads/writes; invalidate the **minimal** key set, never the whole cache. Keys: `[feature, 'list', params]` / `[feature, 'detail', id]` — stable + serializable.
- Relative `/api/...` paths only; never hardcode an origin (`VITE_API_BASE_URL` overrides). `[M]`
- **Backend:** one endpoint per concept — extend with a parameter, never fork a near-duplicate route; one response envelope, never bespoke. (Additive-only vs the shared DB — canonical rule in C4.)

## C3. TypeScript
- Strict; no `any` without a comment (prefer `unknown` + narrowing); type API responses explicitly.
- Discriminated unions + an exhaustive `never` check on switches — a missed case fails the build, not at runtime.
- `satisfies` for config; `as const` for literal data; union literals over `enum`.
- No `as` / `!` to silence the compiler — narrow instead. *(I reach for `as` to make red go away; it hides the bug.)*

## C4. Database & backend engineering `[B]` (some `[M]`)
*I don't hold the schema, indexes, or data volumes — so unchecked I add columns without indexes,
pick wrong types, miss an FK, write N+1, and assert performance I never measured.*
- **Read before you change.** Read the actual table — columns, types, indexes, FKs/constraints — don't infer from the model.
- **Money & precision:** never `float`/`double` for money — `DECIMAL` (or integer minor units); match the existing money columns. (tax / bundle / price math.)
- **Schema:** 3NF by default; right-size types (no reflex `VARCHAR(255)`); `utf8mb4`; UTC datetimes; explicit FK constraints; enforce invariants with `UNIQUE` (not app code alone).
- **Indexing:** index every FK and every `WHERE`/`ORDER BY`/`JOIN` column; composite order matters (equality / most-selective first); confirm with `EXPLAIN` — never claim an index helps without it; don't over-index write-heavy tables.
- **Query performance:** eager-load (no N+1); aggregate in SQL not PHP; select only needed columns; keyset/cursor pagination over deep `OFFSET`; `chunk()` big jobs.
- **Transactions & integrity:** wrap multi-row money/state invariants in a transaction; lock where a race matters; financial ops idempotent (Part B).
- **Laravel hygiene:** FormRequest validation + mass-assignment guard + parameter binding (the security angle is Part B); slow work → queues; shape responses with API Resources; no deprecated Eloquent/helper APIs (A1).
- **Computed values are display overlays**, not baked into stored/cached columns — unless deliberately cached with an invalidation path (`project_cashflow_inventory_overlay_coexistence`).
- **Additive-only vs the shared DB (crm2) — canonical rule:** never rename/drop a shared column, route, or response shape; `../backend/scripts/coexistence-check.sh` must PASS. Migrations own all schema (reversible, additive, backfill separate from DDL; never ad-hoc prod SQL). Destructive ops (`dropColumn`/`renameColumn`/`Schema::drop`) are **machine-flagged** by the guidelines gate — waive only if confirmed crm2-safe. PII-at-rest per `project_cnic_bank_account_no_encryption_decision`.

## C5. Permissions
`src/lib/permissions.ts` gates UI (hide/disable). **UX, not security** — the backend enforces (Part B).

---

# Part D — Do / Don't quick list

**Do:** treat the API as the only runtime contract (missing data → add the endpoint in the backend
repo, don't work around it in the SPA); keep route files thin; reuse `api` / `auth` / `toast` /
`cn` / `permissions`; write relative `/api/...` URLs; author DB schema via Laravel migrations, not
ad-hoc SQL.

**Don't:** add backend code / DB access / server templates to this repo; call `fetch` from a
component; hardcode an origin; store auth tokens in `localStorage`; trust client-side permission
checks as security; introduce a new state lib / UI kit / data-fetching lib without a clear reason —
the stack is the stack.
