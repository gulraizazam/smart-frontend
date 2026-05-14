---
description: Audit and prune the project's memory files for staleness
---

Audit and prune the memory files in `/Users/shah4moon/.claude/projects/-Users-shah4moon-Documents-cutera-frontend/memory/`.

## Process

1. **Read `MEMORY.md`** to get the index of all memories.
2. **Read each memory file** referenced in the index.
3. **Verify each verifiable claim** against current code:
   - File paths, function names, line numbers cited in memory bodies — do they still exist?
   - Claims like "X is implemented" / "X is still open" / "Y migration shipped" — verify by reading the current code in `/Users/shah4moon/Documents/cutera/frontend/` (SPA) and `/Users/shah4moon/Documents/cutera/backend/` (Laravel backend).
   - Claims about completion stages ("Stage 1 done, Stages 2-4 pending") — check if more stages have shipped since the memory was written.
4. **Categorize each memory:**
   - **KEEP** — claim still accurate, no edit needed
   - **UPDATE** — partial drift; rewrite the affected section in-place
   - **DELETE** — feature gone, memory no longer relevant, or fully superseded
   - **ASK** — cannot verify from code alone; need user input
5. **Apply obvious updates** (KEEP/UPDATE) without asking. Edit memory body AND the corresponding line in `MEMORY.md` so they stay in sync.
6. **For DELETE candidates**, list them with a one-line reason each and ask the user to confirm before removing.
7. **For ASK items**, list the question and wait for the user's reply before deciding.
8. **Final consistency pass:** ensure every `MEMORY.md` line accurately summarizes the body of its target file. Description fields in memory frontmatter must match the body.

## Output

End with a short report:
- Counts: kept / updated / deleted / awaiting-input
- Total memory count before vs after
- One-line summary of each change

## Constraints

- Honor the memory rules in the system prompt: don't add memories about code patterns, conventions, file paths, project structure, debugging recipes, or git history — those belong in code, CLAUDE.md, or `git log`.
- Don't delete a memory just because it's old — age alone isn't staleness. Only delete when the underlying claim is no longer true or relevant.
- Don't fabricate verification. If a quick grep/read can't confirm a claim, ask the user — don't guess.
- Stay within the memory directory and the two project repos. Don't push, don't commit, don't open PRs.
