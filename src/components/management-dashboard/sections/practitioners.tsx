/**
 * Practitioners section — intentionally empty.
 *
 * The previous build (briefing / heat / inbox / roster / scatter, powered by
 * the nationwide `people` endpoint) was removed: that endpoint fanned out
 * thousands of per-doctor sub-queries and timed out under the shared-DB load
 * ("Failed to fetch" in production). The tab is kept as a deliberate
 * placeholder — new practitioner content will land here later. This section
 * fires no queries, so it adds zero backend load.
 */
export function PractitionersSection() {
  return (
    <div className="rounded-xl border border-hairline bg-surface px-6 py-12 text-center">
      <div className="mx-auto max-w-md text-13p5 text-fg-subtle">
        This section is being rebuilt. New practitioner insights will appear
        here soon.
      </div>
    </div>
  );
}
