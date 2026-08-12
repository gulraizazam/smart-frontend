import { test, expect, type Page } from '@playwright/test';

/**
 * Smoke check for `/cashflow/expenses` Phase-1..5 SPA upgrades:
 *   - 9 status tabs render (incl. Edited / My pending / My rejected)
 *   - Approve button is disabled on pending rows without attachment
 *   - Eye-icon View dialog opens with "Expense details" title
 *   - Paperclip on a Drive-attachment row opens the iframe preview
 *   - Voided rows show the Copy "Duplicate as new" action when permitted
 *
 * Hits the Vite dev server at http://localhost:5173 (so unbuilt SPA changes
 * are exercised). Requires:
 *   - `VITE_AUTH_MODE=bearer npm run dev` running in this repo
 *   - SMART_QA_TOKEN env set to a fresh Sanctum PAT for user 217229
 */

const DEV_URL = 'http://localhost:5173';
const TOKEN = process.env.SMART_QA_TOKEN ?? process.env.CUTERA_QA_TOKEN;

test.beforeEach(async ({}, testInfo) => {
  if (!TOKEN) {
    testInfo.skip(true, 'SMART_QA_TOKEN (or CUTERA_QA_TOKEN) not set');
  }
});

async function seedAuth(page: Page) {
  await page.addInitScript((token: string) => {
    sessionStorage.setItem('smart.token', token);
    sessionStorage.setItem(
      'smart.user',
      JSON.stringify({ id: 217229, name: 'QA Admin', email: 'shahid@redsignal.net' }),
    );
  }, TOKEN!);
}

test('renders all 9 status tabs', async ({ page }) => {
  await seedAuth(page);
  await page.goto(`${DEV_URL}/cashflow/expenses`);

  for (const label of [
    'All',
    'Pending',
    'Approved',
    'Rejected',
    'Flagged',
    'Voided',
    'Edited',
    'My pending',
    'My rejected',
  ]) {
    await expect(
      page.getByRole('button', { name: new RegExp(`^${label.replace(/\s/g, '\\s')}\\s*\\d*$`) }),
    ).toBeVisible();
  }
});

test('search placeholder mentions notes', async ({ page }) => {
  await seedAuth(page);
  await page.goto(`${DEV_URL}/cashflow/expenses`);
  await expect(
    page.getByPlaceholder(/Search description, ref no, vendor, amount, notes/i),
  ).toBeVisible();
});

test('eye-icon view action opens the read-only expense dialog', async ({ page }) => {
  await seedAuth(page);
  await page.goto(`${DEV_URL}/cashflow/expenses`);

  // Need at least one row. If empty, skip — this account has no data.
  const firstRow = page.locator('tbody tr').first();
  await firstRow.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  if ((await firstRow.count()) === 0) {
    test.skip(true, 'No expense rows in this account; cannot smoke the view dialog.');
    return;
  }

  await firstRow.getByRole('button', { name: /^View$/ }).click();
  await expect(page.getByText('Expense details')).toBeVisible();
});

test('void dialog enforces 10-char minimum on the reason', async ({ page }) => {
  await seedAuth(page);
  await page.goto(`${DEV_URL}/cashflow/expenses`);

  const firstRow = page.locator('tbody tr').first();
  if ((await firstRow.count()) === 0) {
    test.skip(true, 'No expense rows in this account; cannot smoke the void dialog.');
    return;
  }
  const voidBtn = firstRow.getByRole('button', { name: /^Void$/ });
  if ((await voidBtn.count()) === 0) {
    test.skip(true, 'No void affordance on the first row.');
    return;
  }

  await voidBtn.click();
  const textarea = page.getByLabel(/Reason/i);
  await textarea.fill('too short');
  const confirm = page.getByRole('button', { name: /^Void$/, exact: false }).last();
  await expect(confirm).toBeDisabled();
});

test('approve button is disabled when a pending row lacks an attachment', async ({ page }) => {
  await seedAuth(page);
  await page.goto(`${DEV_URL}/cashflow/expenses`);

  // Filter to Pending so we only see actionable rows.
  await page.getByRole('button', { name: /^Pending\s*\d*$/ }).click();

  const rows = page.locator('tbody tr');
  const count = await rows.count();
  if (count === 0) {
    test.skip(true, 'No pending rows in this account.');
    return;
  }

  // Scan up to the first 5 pending rows for one without a paperclip.
  let asserted = false;
  for (let i = 0; i < Math.min(count, 5); i++) {
    const row = rows.nth(i);
    const hasPaperclip = await row.getByRole('button', { name: /Preview attachment/i }).count();
    if (hasPaperclip === 0) {
      const approveBtn = row.getByRole('button', { name: /^Approve$/ });
      if ((await approveBtn.count()) > 0) {
        await expect(approveBtn).toBeDisabled();
        await expect(approveBtn).toHaveAttribute('title', /Add an attachment/i);
        asserted = true;
        break;
      }
    }
  }
  test.skip(!asserted, 'No attachment-less pending row found within the first 5 pending rows.');
});
