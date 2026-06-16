/**
 * Stale-chunk recovery.
 *
 * Every route is a lazily-imported, content-hashed JS chunk (e.g.
 * `plans-Dm74PFMZ.js`). A deploy publishes new hashes and removes the old
 * files, so a browser tab opened BEFORE the deploy still points at chunk names
 * that no longer exist — the next navigation to a not-yet-loaded route fails
 * with "Failed to fetch dynamically imported module". The cure is simply to
 * reload: the fresh index.html references the new chunk names.
 */

/** True when an error is a failed dynamic-import / stale-chunk error. */
export function isChunkLoadError(error: unknown): boolean {
  if (error == null) return false;
  const obj = error as { name?: unknown; message?: unknown };
  const name = typeof obj.name === 'string' ? obj.name : '';
  const message = typeof obj.message === 'string' ? obj.message : String(error);
  return (
    name === 'ChunkLoadError' ||
    // Chrome/Firefox: "Failed to fetch dynamically imported module"; Safari:
    // "Importing a module script failed"; webpack-era: "Loading chunk N failed".
    /Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i.test(
      message,
    )
  );
}

// Reload at most once per short window. Enough to recover from a deploy, but if
// the chunk is genuinely gone (CDN lag, bad build) a second failure inside the
// window stops us looping so the UI can offer a manual reload instead.
const RELOAD_AT_KEY = 'chunk-reload-at';
const RELOAD_WINDOW_MS = 10_000;

/**
 * Reload once to pick up the freshly-deployed build, guarded against a reload
 * loop. Returns true if it triggered a reload, false if one already happened
 * within the last RELOAD_WINDOW_MS (so the caller can show a manual prompt).
 *
 * `now` is injectable for tests.
 */
export function reloadForStaleChunk(now: number = Date.now()): boolean {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_AT_KEY)) || 0;
  } catch {
    // sessionStorage blocked (private mode) — fall through and reload once.
  }
  // last === 0 means "never reloaded" — always allow the first reload; only the
  // window guard applies once we've actually recorded an attempt.
  if (last > 0 && now - last < RELOAD_WINDOW_MS) return false;
  try {
    sessionStorage.setItem(RELOAD_AT_KEY, String(now));
  } catch {
    // ignore — see above
  }
  window.location.reload();
  return true;
}
