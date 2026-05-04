import { describe, expect, it } from 'vitest';
import {
  invoicePrintUrl,
  planLogExcelUrl,
  servicesExportPdfUrl,
  studentVerificationFileUrl,
} from './legacy-asset-urls';

/**
 * Pins the URL shape for the 5 download / view / file-stream endpoints
 * that used to point at /admin/* (legacy Blade) and now point at /api/*.
 *
 * The point of this file is one specific regression: someone "fixes" a
 * bug by reverting one of these to /admin/... and the SPA quietly works
 * in dev (Vite proxy used to forward /admin/invoices and /admin/files —
 * now removed) but breaks at production cutover when the legacy Blade
 * route group is dropped.
 *
 * Each test asserts the EXACT URL shape, including the /api/ prefix.
 * If a test fails because someone migrated to a different /api/ route,
 * update it explicitly — don't silently flip the assertion to /admin/*.
 */
describe('legacy-asset-urls', () => {
  it('invoicePrintUrl points at /api/invoices/{id}/pdf/print/{flag}', () => {
    expect(invoicePrintUrl(42)).toBe('/api/invoices/42/pdf/print/1');
    expect(invoicePrintUrl(42, 0)).toBe('/api/invoices/42/pdf/print/0');
  });

  it('servicesExportPdfUrl points at /api/services/export-pdf', () => {
    expect(servicesExportPdfUrl()).toBe('/api/services/export-pdf');
  });

  it('planLogExcelUrl points at /api/plans/log/{id}/excel', () => {
    expect(planLogExcelUrl(123)).toBe('/api/plans/log/123/excel');
  });

  it('studentVerificationFileUrl points at /api/files/student-verification/{filename}', () => {
    expect(studentVerificationFileUrl('proof.pdf')).toBe(
      '/api/files/student-verification/proof.pdf',
    );
  });

  it('NONE of the helpers return a /admin/ URL — that prefix dies at cutover', () => {
    const urls = [
      invoicePrintUrl(1),
      servicesExportPdfUrl(),
      planLogExcelUrl(1),
      studentVerificationFileUrl('x.pdf'),
    ];
    for (const url of urls) {
      expect(url.startsWith('/api/')).toBe(true);
      expect(url.startsWith('/admin/')).toBe(false);
    }
  });
});
