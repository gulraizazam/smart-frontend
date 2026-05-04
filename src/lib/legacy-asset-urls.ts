/**
 * Centralised URL builders for the 5 download / view / file-stream
 * endpoints that used to live under `/admin/*` (legacy Blade routes)
 * and now live under `/api/*`.
 *
 * Each helper points at a Laravel route registered in
 * `routes/api/finance.php` (Migration block) backed by the SAME
 * controller method as the legacy `/admin/*` route — only the URL
 * prefix changed. This is the SPA-side half of the cutover work to
 * stop depending on Blade-only routes (per
 * `feedback_no_new_legacy_dependencies` memory).
 *
 * Why a single module: the URLs are used by `<a href>`, `window.open`,
 * and `<img src>` — none go through the `api` JSON helper, so they'd
 * otherwise scatter across the codebase as raw strings and silently
 * drift. Centralising them makes a regression test cheap and makes the
 * cutover audit trivial (grep this one file).
 *
 * After legacy Blade is dropped from production and the
 * `routes/web/admin-*` group is removed, the legacy `/admin/*` URLs
 * disappear; these `/api/*` URLs survive.
 */

/**
 * Printable invoice PDF (treatment-invoice dialog uses this in
 * `window.open` after a successful invoice save).
 *
 * Returns a PDF binary streamed inline (Content-Disposition: inline) so
 * the browser opens its built-in PDF viewer — the user prints from
 * there. `flag=1` selects consultancy-invoice formatting; `flag=0` is
 * treatment-invoice. `download="print"` is a placeholder the backend
 * strips (sets `$download = null`) before falling into the `->stream()`
 * branch; it is NOT a download trigger.
 *
 * Was previously a Blade view; migrated to PDF-only in Phase 1A.1 so
 * the SPA's print flow survives Blade retirement.
 */
export function invoicePrintUrl(invoiceId: number, flag = 1): string {
  return `/api/invoices/${invoiceId}/pdf/print/${flag}`;
}

/**
 * Services-tree PDF export (the Services list page exposes this as an
 * anchor download). Backend returns `BinaryFileResponse` with
 * `services-tree.pdf` filename.
 */
export function servicesExportPdfUrl(): string {
  return `/api/services/export-pdf`;
}

/**
 * Plan finance-log XLSX export (Plan Log page export button — opened
 * via `window.open`). Backend dispatches on `type` segment: `excel`
 * triggers `packagelogexcel()` which streams XLSX directly.
 */
export function planLogExcelUrl(planId: number): string {
  return `/api/plans/log/${planId}/excel`;
}

/**
 * Streamed student-verification document (PDF/image) for the membership
 * dialog. Backend `PatientFileController::studentVerification()` checks
 * the file is owned by a patient in the caller's account before
 * streaming. Sanctum cookie auth handles the credentials automatically
 * since this loads via `<img src>`.
 */
export function studentVerificationFileUrl(filename: string): string {
  return `/api/files/student-verification/${filename}`;
}
