# TESTING.md — the test-sync system (frontend SPA)

> One promise: **no stale tests, ever.** Whatever we finalise ships with a test
> that is written if missing and updated if present — automatically enforced, not
> left to memory. This file is the source of record for *how*. The backend repo
> has its own `TESTING.md` with the same principles and Laravel mechanics.

This is a senior-QA process, not a checklist. The guiding idea: a test is an
**executable specification of behaviour**. If the behaviour is real, a test
proves it; if the test can't fail when the behaviour breaks, it isn't a test —
it's decoration. Everything below exists to keep that true over time.

---

## 1. Definition of Done — what "finalised / approved" means

<!-- TESTING-SYNC:BEGIN -- shared cross-repo test contract: byte-identical in ../backend/TESTING.md, enforced by scripts/check-guidelines-sync.sh. Edit BOTH. -->
A change is **not** done — not mergeable, not deployable — until *all* of these hold:

1. **Pinned by a test that can fail.** At least one test asserts the new/changed behaviour and would go red if it regressed.
2. **Red-first for bug fixes.** The reproducing test is written first and *observed to fail*, then the fix makes it pass.
3. **Suite green.** The repo's full test suite passes (commands listed under Commands below).
4. **Critical modules carry their test in the same change.** Touching the invariant map (pricing, permissions, money, lifecycle) has **no waiver**.
5. **Coexistence holds.** Any DB / permission / shared-endpoint change → the coexistence check **PASSES** (never break crm2).
6. **Changed lines are covered.** The diff-coverage gate passes; critical modules clear the mutation bar.
7. **No focus/rot left behind.** No focused (`.only` / `->only()`) tests committed; every skip has a reason + tracking; deleted code took its tests with it.
<!-- TESTING-SYNC:END -->

This repo's specifics: §3 (change→test map), §5 (suite shape), §9 (exact commands —
`npm test` / `npm run typecheck` / `npm run build` / `coexistence-check.sh`).
"Approve it" = these are true. The gates below make that mechanical.

---

## 2. How it's enforced — five layers, each covering the one before's blind spot

| Layer | What it does | When | Can it be bypassed? |
|---|---|---|---|
| 1. Definition of Done | The human contract above | Every change | It's the standard |
| 2. Change→test map (§3) | Tells you exactly what test you owe | While writing | — |
| 3. In-session gate | Blocks finishing a turn if code we touched lacks a matching test (`.claude/hooks/test-sync-guard.sh`, scoped to this session's edits) | Each turn | Only via a logged waiver (§8) |
| 4. CI gate | `npm test` + diff-coverage + stale-sweep; refuses to merge/deploy untested logic | Every push | Only via a commit-trailer waiver (§8) |
| 5. Anti-stale sweep + mutation | Finds orphan tests, lingering skips, and tests that pass while asserting nothing | CI + on demand | — |

Layer 3 is the fast warning; **layer 4 is the real lock** (prod can only change
through it). Layer 5 is what turns "tests exist" into "tests are *good*".

---

## 3. The change→test map — what to write when

Deterministic. Find your change on the left; write what's on the right.

<!-- TESTING-SYNC:BEGIN -- shared cross-repo test contract: byte-identical in ../backend/TESTING.md, enforced by scripts/check-guidelines-sync.sh. Edit BOTH. -->
**Extend before create — the anti-bloat rule.** If a test file for the subject already exists, new or changed behaviour goes into **that file** — *update* the existing case when behaviour changed (the old expectation is now wrong), *add* a focused new case when behaviour is new (never overload one test with two behaviours). A brand-new test file needs a reason: a genuinely new subject or behaviour area with no existing home — so before creating one, search for the tests already covering that subject and extend them. **Never two test files pinning the same behaviour** — duplicate pins double the maintenance and rot in parallel.
<!-- TESTING-SYNC:END -->

### Frontend (SPA)

| You changed… | You owe… | Lives in |
|---|---|---|
| A function in `src/lib/**` | Unit test: happy path + edges + error | `*.test.ts` beside it |
| A component with logic (branches, derived state, effects) | Behavior test (Testing Library): the states a user sees | `*.test.tsx` beside it |
| A hook | `renderHook` behavior test | beside it |
| A route in `src/routes/**` | Render + key interactions (keep thin — push logic to hooks) | `src/routes/*.test.tsx` |
| An API client (`*-api.ts`, `api.ts`) | Test mocking at the `api.ts` boundary: envelope unwrap, `ApiError` mapping, query keys | beside it |
| Permission gate logic (`permissions.ts`) | Allow/deny matrix test | `permissions.test.ts` |
| **Plans / bundles / discounts / pricing UI** | **Mandatory** behavior + regression test citing the rule (see invariant map in CLAUDE.md) | beside it — **no waiver** |
| A date column | Assert it routes through `<DateTimeCell>` / `formatTableDate` | beside it |
| Pure primitive (styling-only), type-only, config | Usually exempt — waive on the record (§8) | — |
| **Deleted a feature** | Delete/repoint its tests **in the same commit** | — |

### Backend (Laravel) — mirrored in `../backend/TESTING.md`

| You changed… | You owe… | Suite |
|---|---|---|
| Service / business logic (`app/Services/**`) | Unit or Feature test of behavior + edges | `tests/Unit` or `tests/Feature` |
| Controller / endpoint | Feature test: happy path, validation (422), authorization (403), unauth (401) | `tests/Feature` |
| Model scope / accessor / cast with logic | Unit test | `tests/Unit/Models` |
| Observer / cron / lifecycle | Feature test of the full cascade | `tests/Feature` |
| **Pricing math** (`Bundles::calculatePrices`, `PlanDiscountService`, tax) | **Mandatory** regression test with the exact numbers — **never weaken** | `tests/Feature` — **no waiver** |
| Permission / role / grant | Feature test **and** `coexistence-check.sh` PASS | `tests/Feature/Permissions` + script |
| Migration on a shared column/perm | `coexistence-check.sh` PASS; additive only | script |
| FormRequest validation | Rule test | `tests/Unit/Requests` or Feature |
| Bug fix | Failing test first (§6) | nearest suite |

If your change isn't in the table, the principle still applies: **logic that can
break gets a test that breaks with it.** When unsure which layer, prefer the
lowest one that can express the behaviour (cheaper, faster, less brittle).

---

## 4. Test quality standards — why these tests won't themselves go stale

Stale tests are usually *brittle* tests. These rules prevent rot at the source:

- **Behaviour, not implementation.** Assert on what a user/caller observes —
  rendered output, return values, thrown errors — never on private internals or
  "was this function called". Implementation-coupled tests break on every
  refactor and get deleted out of frustration; behaviour tests survive.
- **Query the way users do.** Find elements by role / accessible name
  (`getByRole`, `getByLabelText`) — not test-ids, class names, or DOM structure.
  It mirrors how a user (and assistive tech) reaches the UI, doubles as a free
  accessibility check, and survives refactors.
- **No snapshot-as-assertion.** A whole-component snapshot asserts nothing
  specific and gets blindly re-recorded on every change — a green test with no
  teeth. Assert the exact output that matters instead.
- **AAA + one behaviour per test.** Arrange, Act, Assert. The test *name* states
  the behaviour: `"returns dash for null"`, `"hides Save when role lacks edit"`.
- **Deterministic, always.** Control time (`vi.useFakeTimers`), seed randomness,
  pin locale; **never** real network — mock at the `api.ts` boundary or with MSW.
  No `sleep`. **Flaky = broken (no "green on re-run"):** a test that fails once and
  passes on re-run is a DEFECT, not a pass — diagnose the nondeterminism (shared
  state across tests, test-order coupling, unfaked time, unseeded randomness, a real
  timer/network) and fix it, or quarantine it with a tracked owner. Never shrug it off.
- **Data via builders/factories**, not copy-pasted fixtures.
- **No logic in tests** — no `if`/loops choosing assertions.
- **Cover the unhappy paths**: null / empty / zero / max / permission-denied /
  validation-fail — not just the golden path. That's where regressions hide.
- **Test the contract, not the framework.** Don't test React or Laravel itself.

---

## 5. The shape of the suite (testing trophy for this stack)

Invest where confidence-per-second is highest:

- **Static** — TS `strict` + `npm run build`. Free, catches a whole class of bugs.
- **Unit** (many, ms-fast) — pure functions, hooks, services, pricing, permissions.
- **Integration** (*the bulk of our confidence*) — component + route tests
  (Testing Library) and backend Feature tests; real wiring, network mocked at the
  boundary.
- **E2E** (few, precious) — Playwright against a real backend for the journeys
  that *must* work: login, plan purchase, cashflow movement.
- **Contract** (first-class) — `coexistence-check.sh` + `parity-check.sh` guard
  the crm2/crm3 shared-DB contract. A broken contract test = a prod incident.

---

## 6. Bug-fix protocol — red, green, refactor (non-negotiable)

1. **Reproduce in a test.** Write the smallest test that fails *because of the
   bug*. Run it. **See it go red.** This proves the bug is real and the test has
   teeth.
2. **Fix minimally** until it goes green.
3. **Refactor** with the test as your safety net.

Skipping the red step is how "fixed" bugs come back. For bugs, the test comes
*first* — every time.

---

## 7. Anti-staleness — the part most teams skip

"Tests exist" is not "tests are current". These keep them honest:

- **Co-location** — tests sit beside their code, so they move and die with it.
- **Orphan sweep** (`npm run test:stale`) — flags any test whose subject file was
  deleted. Tests must not outlive their code.
- **Mutation testing** (`npm run test:mutation`, Stryker) on the critical
  modules — deliberately breaks the code and checks a test catches it. **A test
  that stays green against mutated code is stale by definition.** This is the only
  layer that proves assertions still mean something. Bar: see `stryker.config.json`.
- **Diff-coverage** (`npm run test:diff-cover`) — every changed *line* of logic
  must be exercised, not just the file. Absolute-coverage targets get gamed;
  diff-coverage can't be.
- **Skip / quarantine policy** — a `.skip` is allowed **only** with (a) a one-line
  reason and (b) a tracking note. `.only` is **forbidden** in committed code (CI
  fails). The sweep lists every skip so they can never pile up silently.
- **Waivers are logged, never silent** (§8).

---

## 8. Waiver policy — block-by-default, waive-on-the-record

The gate blocks by default.

<!-- TESTING-SYNC:BEGIN -- shared cross-repo test contract: byte-identical in ../backend/TESTING.md, enforced by scripts/check-guidelines-sync.sh. Edit BOTH. -->
A genuinely test-exempt change is waived **with a reason**, never by disabling the gate — via a commit trailer `Test-exempt: <path>` (auditable in history forever), or the in-session ack file where the repo has one.

**Valid:** pure rename/move, formatting, comments/docs, config with no logic, generated code, type-only declarations, dependency bump with no behaviour change.
**Invalid:** "no time", "will add later", "it's simple", or **anything touching a critical/invariant module** — those have **no waiver**.
<!-- TESTING-SYNC:END -->

This repo's in-session ack is `.claude/test-sync-ack`
(`src/lib/foo.ts -- pure rename, covered by foo.test.ts`; backend tokens are prefixed
`backend:`). Emergency only: `.claude/test-sync-off` disables the in-session gate entirely —
it shows in `git status`, so it can't hide. Don't commit it.

---

## 9. Commands

**The gate run must NAME its failures.** Vitest's default reporter lists each failed
test; don't gate on a dots-only/summary reporter that shows a pass/fail COUNT but not
WHICH test failed (a single failure then forces a full re-run just to learn the name).
A quick local loop can be terse; the run that decides "done" names its failures.

```bash
npm test                 # unit + integration (Vitest) — the suite CI gates on
npm run test:watch       # TDD loop
npm run test:coverage    # coverage report (text + html + lcov)
npm run test:diff-cover  # changed lines must be covered (CI gate)
npm run test:stale       # orphan tests + lingering skips + stray .only
npm run test:mutation    # mutation testing on critical modules (Stryker)
npm run typecheck        # tsc -b --noEmit
npm run build            # typecheck + production build

npx playwright test      # E2E against a real backend (see playwright.config.ts)
bash .claude/hooks/test-sync-guard.sh --check   # what the gate sees, right now
bash ../backend/scripts/coexistence-check.sh    # crm2/crm3 contract (must PASS)
```

---

## 10. When code and test disagree

A red test is a *question*, not always a bug in the code. Two honest outcomes:
the code is wrong (fix the code), or the test encodes an unrealistic expectation
(fix the test). **Don't reflexively edit whichever is faster.** If it's a genuine
judgment call, surface it with a plain example and decide deliberately —
weakening a test to get green is how suites rot.
