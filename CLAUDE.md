# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this repo is

A standalone React + Vite + TypeScript SPA (`cutera-admin-spa`). It is the **frontend layer only** for the Cutera admin CRM. The backend is a separate Laravel app.

- Frontend dev: `http://localhost:5173/` (`npm run dev`)
- Backend: `http://cutera-upgradation.test/` (Laravel, Herd)
- Dev proxy: Vite forwards `/api/*` to `VITE_API_PROXY_TARGET` (set in `.env.local`). Browser sees a single origin — no CORS in dev.

## Hard separation: frontend ≠ backend

This repo contains **no backend code**. Not now, not later.

- No Laravel, PHP, Blade, Eloquent models, DB migrations, queue workers, mail templates, or server-rendered views here.
- No direct DB access, no SSR against app data, no reading env secrets that belong to the server.
- **Every** interaction with domain data goes through the Laravel HTTP API. If a feature needs data the API doesn't expose, the fix is a backend endpoint — not a workaround in the SPA.
- Do not import from, symlink to, or hardcode paths into the Laravel repo. The only coupling point is the API contract.
- Auth is owned by the backend (Sanctum cookie by default, bearer/passport modes for legacy/mobile). The SPA never mints tokens or trusts client-side role checks as a security boundary — those are UX hints, the server is the authority.

When in doubt: if it would run on the server, it does not belong in this repo.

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

Never hardcode `http://cutera-upgradation.test` in source. Use relative `/api/...` paths so the Vite proxy (dev) and same-origin deploy (prod) both work. Override origins via `VITE_API_BASE_URL` only.

## Environment

`.env.local` (gitignored) overrides `.env.example`:

- `VITE_API_PROXY_TARGET` — dev proxy upstream (default `http://localhost:8000`; set to `http://cutera-upgradation.test` for Herd).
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

**Permissions**

- `src/lib/permissions.ts` gates UI (hide buttons, disable actions). This is UX, not security. The backend still enforces.

**TypeScript**

- Strict. No `any` without a comment explaining why. Prefer `unknown` + narrowing.
- Type API responses explicitly; don't rely on inferred `any` from `fetch`.

**Tests**

- Unit: Vitest + Testing Library. Test behavior, not implementation. Mock the network at the `api.ts` boundary or with MSW — never real HTTP.
- E2E: Playwright in `tests/`. Run against a real backend.
- `npm test` runs the unit suite; Playwright has its own command in `playwright.config.ts`.

## Scripts

- `npm run dev` — Vite dev server on `:5173`
- `npm run build` — typecheck + production build to `dist/`
- `npm run typecheck` — `tsc -b --noEmit`
- `npm test` / `npm run test:watch` / `npm run test:coverage`
- `npm run deploy:laravel` — builds and copies `dist/` into the Laravel repo's `public/admin-v2/` (one-way; the Laravel repo does not commit back here)

## Do / Don't

Do:
- Treat the API as the only contract. If it's missing something, ask for a backend endpoint.
- Keep route files thin; push logic into hooks and feature components.
- Use the existing `api.ts`, `auth.tsx`, `toast.ts`, `cn.ts`, `permissions.ts` — don't duplicate their concerns.
- Write relative `/api/...` URLs.

Don't:
- Don't add backend code, DB access, or server templates to this repo.
- Don't call `fetch` directly from components.
- Don't hardcode backend origins in source.
- Don't store auth tokens in `localStorage` (use `sessionStorage` for bearer/passport, or cookies for Sanctum — already handled).
- Don't rely on client-side permission checks for security.
- Don't introduce a new state library, UI kit, or data-fetching lib without a clear reason — the stack above is the stack.
