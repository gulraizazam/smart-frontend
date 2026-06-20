import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { addBundleRow, addServiceRow, cascadeDeleteGroup, downloadPlanPdf, fetchCustomDiscountInfo, fetchDiscountInfo, fetchPlanEditData, fetchServiceInfo, savePlan, searchPatients, updatePlan } from './plan-api';

/**
 * Regression suite for the "Regular column shows the SOLD price on
 * freshly-added bundles" bug. The plan edit dialog reads `r.bundle?.
 * services_price` for the Regular column. On already-saved rows that
 * field arrives via the eager-loaded `bundle` relation in
 * `getEditFormData`. On freshly-added rows it has to be synthesised
 * from the catalog selection — without that, the SPA falls through to
 * `r.service_price` (the SOLD price) and the Regular column collapses
 * to the same number as Total. Pinned here because the fix has
 * regressed twice; if a future refactor strips the synthetic relation,
 * these tests fail loudly instead of the bug shipping silently.
 */
describe('addBundleRow — catalog regular passthrough', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Mirrors the `/api/packages/savebundle_service` envelope —
  // `servicesData.bundlesData` is the persisted package_bundles row;
  // `packageServicesData` is the per-session breakdown. Notably absent:
  // the eager-loaded `bundle` relation. That absence is the WHOLE
  // reason `addBundleRow` has to receive the catalog regular as an
  // argument.
  const mockSaveBundleResponse = (overrides: Record<string, unknown> = {}) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          status: true,
          message: 'ok',
          data: {
            servicesData: {
              bundlesData: {
                id: 999,
                service_name: 'Aqualyx Double Chin - 2 sessions',
                service_price: 19995,
                net_amount: 19995,
                tax_percentage: 17,
                tax_price: 2905,
                tax_including_price: 19995,
              },
              packageServicesData: [
                {
                  name: 'Aqualyx - Double chin 2ml',
                  service_id: 56,
                  tax_exclusive_price: 8545,
                  tax_price: 1453,
                  tax_including_price: 9997.5,
                },
                {
                  name: 'Aqualyx - Double chin 2ml',
                  service_id: 56,
                  tax_exclusive_price: 8545,
                  tax_price: 1453,
                  tax_including_price: 9997.5,
                },
              ],
              ...overrides,
            },
          },
          errors: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  };

  it('synthesises bundle.services_price from catalog regular for source_type=bundle', async () => {
    // The exact case the user flagged: 2× Aqualyx, catalog regular
    // 23,990, sold 19,995. Without the synthetic bundle relation the
    // dialog reads `r.service_price` (19,995) and Regular column =
    // Sold — the bug. With the catalog passthrough, `bundle.
    // services_price` = 23,990 and the Regular column matches /packages.
    mockSaveBundleResponse();

    const row = await addBundleRow({
      bundle_id: 400,
      location_id: 46,
      net_amount: 19995,
      random_id: 'rand-1',
      sold_by: 7,
      catalog_regular_price: 23990,
      catalog_source_type: 'bundle',
    });

    expect(row.bundle).not.toBeNull();
    expect(Number(row.bundle?.services_price)).toBe(23990);
    expect(Number(row.bundle?.price)).toBe(19995);
    // service_bundle stays null on a `bundle` source — they're
    // mutually exclusive shapes, never both populated.
    expect(row.service_bundle).toBeNull();
    // The operator who sold the row rides along verbatim.
    expect(row.sold_by).toBe(7);
  });

  it('synthesises service_bundle.service.price = regular ÷ sessions for source_type=service_bundle', async () => {
    // service_bundle = N-session pack of ONE service, so the catalog
    // regular total = service.price × sessions. The Regular column
    // re-derives that product, so we have to invert the math here:
    // store service.price = regular ÷ sessions on the synthetic
    // relation. Three sessions of 9,995 each → regular 29,985.
    mockSaveBundleResponse({
      packageServicesData: [
        { name: 'Carbon laser facial', service_id: 48, tax_exclusive_price: 5981, tax_price: 1016, tax_including_price: 6996.67 },
        { name: 'Carbon laser facial', service_id: 48, tax_exclusive_price: 5981, tax_price: 1016, tax_including_price: 6996.67 },
        { name: 'Carbon laser facial', service_id: 48, tax_exclusive_price: 5981, tax_price: 1016, tax_including_price: 6996.66 },
      ],
    });

    const row = await addBundleRow({
      bundle_id: 186,
      location_id: 46,
      net_amount: 20990,
      random_id: 'rand-2',
      catalog_regular_price: 29985,
      catalog_source_type: 'service_bundle',
    });

    expect(row.service_bundle).not.toBeNull();
    expect(Number(row.service_bundle?.service?.price)).toBe(29985 / 3);
    expect(row.bundle).toBeNull();
  });

  it('leaves bundle and service_bundle null when catalog regular is omitted (legacy fallback)', async () => {
    // Defensive: legacy callers that don't yet pass the catalog data
    // still get a working StagedPlanRow back — they just lose the
    // Regular-column fix. The fallback in plan-create-dialog reads
    // `r.service_price` for Regular, which is the OLD (buggy)
    // behaviour but no worse than before. Pinning this so we don't
    // accidentally throw when the args go missing.
    mockSaveBundleResponse();

    const row = await addBundleRow({
      bundle_id: 400,
      location_id: 46,
      net_amount: 19995,
      random_id: 'rand-3',
    });

    expect(row.bundle).toBeNull();
    expect(row.service_bundle).toBeNull();
    expect(Number(row.service_price)).toBe(19995);
    // No sold_by supplied → a clean null, not undefined (consumers
    // compare with `=== null`).
    expect(row.sold_by).toBeNull();
  });

  it('synthesises NO relation when the catalog price or source type is missing (partial data never fakes a Regular)', async () => {
    // A half-supplied catalog selection must not fabricate a Regular
    // value (a bundle relation with services_price: undefined would
    // render "Rs NaN" in the Regular column). All three partial
    // combinations fall back to the legacy nulls.
    mockSaveBundleResponse();
    let row = await addBundleRow({
      bundle_id: 400, location_id: 46, net_amount: 19995, random_id: 'p-1',
      catalog_source_type: 'bundle',
    });
    expect(row.bundle).toBeNull();
    expect(row.service_bundle).toBeNull();

    mockSaveBundleResponse();
    row = await addBundleRow({
      bundle_id: 186, location_id: 46, net_amount: 20990, random_id: 'p-2',
      catalog_source_type: 'service_bundle',
    });
    expect(row.bundle).toBeNull();
    expect(row.service_bundle).toBeNull();

    mockSaveBundleResponse();
    row = await addBundleRow({
      bundle_id: 400, location_id: 46, net_amount: 19995, random_id: 'p-3',
      catalog_regular_price: 23990,
    });
    expect(row.bundle).toBeNull();
    expect(row.service_bundle).toBeNull();
  });

  it('normalises numeric is_consumed flags on children to real booleans', async () => {
    // The backend ships is_consumed as 0/1; the table's consumed
    // styling compares with `=== true`, so the mapper must coerce.
    mockSaveBundleResponse({
      packageServicesData: [
        { name: 'S', service_id: 56, tax_exclusive_price: 8545, tax_price: 1453, tax_including_price: 9997.5, is_consumed: 1 },
        { name: 'S', service_id: 56, tax_exclusive_price: 8545, tax_price: 1453, tax_including_price: 9997.5, is_consumed: 0 },
      ],
    });

    const row = await addBundleRow({
      bundle_id: 400, location_id: 46, net_amount: 19995, random_id: 'c-1',
    });

    expect(row.children?.[0].is_consumed).toBe(true);
    expect(row.children?.[1].is_consumed).toBe(false);
  });

  it('preserves the children breakdown so the table can render indented session rows', async () => {
    // Independent of the Regular fix: the staged row still has to
    // carry per-session children so the edit dialog can render the
    // ↳-style indented breakdown. A regression here would silently
    // collapse the bundle row into a single line in the table.
    mockSaveBundleResponse();

    const row = await addBundleRow({
      bundle_id: 400,
      location_id: 46,
      net_amount: 19995,
      random_id: 'rand-4',
      catalog_regular_price: 23990,
      catalog_source_type: 'bundle',
    });

    expect(row.children).toHaveLength(2);
    expect(row.children?.[0].service_id).toBe(56);
    expect(Number(row.children?.[0].tax_including_price)).toBe(9997.5);
  });

  it('forwards the catalog source_type (service_bundle), not a hardcoded "bundle"', async () => {
    // The bug: hardcoding source_type='bundle' made the server resolve a
    // service_bundle's id against the `bundles` table (id-collision) and
    // return the wrong item ("Coolglide face" → "CoolGlide - Forehead").
    mockSaveBundleResponse();
    await addBundleRow({
      bundle_id: 186,
      location_id: 46,
      net_amount: 20990,
      random_id: 'rand-sb',
      catalog_regular_price: 29985,
      catalog_source_type: 'service_bundle',
    });
    const body = JSON.parse(
      (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body as string,
    );
    expect(body.source_type).toBe('service_bundle');
    // …and to the staging endpoint, not one of its siblings.
    expect(String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0])).toBe(
      '/api/packages/savebundle_service',
    );
  });

  it('defaults source_type to "bundle" when the caller omits it (legacy fallback)', async () => {
    mockSaveBundleResponse();
    await addBundleRow({ bundle_id: 400, location_id: 46, net_amount: 19995, random_id: 'rand-b' });
    const body = JSON.parse(
      (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body as string,
    );
    expect(body.source_type).toBe('bundle');
  });
});

/**
 * `addServiceRow` is the staging endpoint for the Plan subtype: simple
 * services and configurable Buy/Get discounts both flow through the
 * legacy `savepackages_service_for_plan` endpoint. The configurable
 * branch returns N rows (1 BUY + N-1 GETs) that must share a stable
 * `config_group_id` so the table can render the synthesized group
 * anchor + cascade-delete the whole set on a single trash click.
 *
 * Pinned because the group_id derivation has shifted twice (legacy
 * `configurable_group_id` vs server-side `config_group_id`) and a
 * silent regression here would split the BUY/GET rows in the UI.
 */
describe('addServiceRow — configurable Buy/Get grouping', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mockResponse = (body: unknown) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, status: true, message: 'ok', data: body, errors: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  };

  it('returns a single row with null group_id for a simple (non-configurable) discount', () => {
    mockResponse({
      is_configurable: false,
      myarray: {
        record: { id: 7001, net_amount: 5000, tax_percentage: 17, tax_price: 727, tax_including_price: 5000 },
        service_id: 100,
        service_name: 'Service X',
        service_price: 6000,
        discount_name: 'Spring Sale',
        discount_type: 'Fixed',
        discount_price: 1000,
      },
    });

    return addServiceRow({
      bundle_id: 100,
      discount_id: 5,
      discount_price: 1000,
      net_amount: 5000,
      random_id: 'r-1',
      location_id: 46,
      user_id: 7,
    }).then((rows) => {
      expect(rows).toHaveLength(1);
      expect(rows[0].config_group_id).toBeNull();
      expect(rows[0].configurable_group_id).toBeNull();
      expect(rows[0].discount_name).toBe('Spring Sale');
      // Real discount_type passes through untouched (only the legacy
      // "-" sentinel maps to null — pinned separately below).
      expect(rows[0].discount_type).toBe('Fixed');
      expect(rows[0].service_id).toBe(100);
      // No sold_by supplied → a clean null, not undefined.
      expect(rows[0].sold_by).toBeNull();
    });
  });

  it('returns [] when a configurable response carries no rows array (malformed)', () => {
    // A degraded backend response (is_configurable flag set but the
    // rows array missing) must produce an empty stage, not a crash in
    // the dialog's add handler.
    mockResponse({ is_configurable: true });
    return addServiceRow({
      bundle_id: 100, discount_id: 5, discount_price: 0, net_amount: 5000,
      random_id: 'r-m1', location_id: 46, user_id: 7,
    }).then((rows) => expect(rows).toEqual([]));
  });

  it('returns [] for a configurable response with zero rows', () => {
    mockResponse({ is_configurable: true, rows: [] });
    return addServiceRow({
      bundle_id: 100, discount_id: 5, discount_price: 0, net_amount: 5000,
      random_id: 'r-m2', location_id: 46, user_id: 7,
    }).then((rows) => expect(rows).toEqual([]));
  });

  it('returns [] when the response has neither configurable rows nor a myarray row', () => {
    mockResponse({ is_configurable: false });
    return addServiceRow({
      bundle_id: 100, discount_id: 5, discount_price: 0, net_amount: 5000,
      random_id: 'r-m3', location_id: 46, user_id: 7,
    }).then((rows) => expect(rows).toEqual([]));
  });

  it('returns N rows sharing the BUY anchor id as group_id for a configurable Buy/Get discount', () => {
    // The BUY row's record.id is the anchor; every row in the same
    // save (BUY + GETs) carries that as its group_id. The UI uses
    // this to render one synthesized "BOGO" header above the rows
    // and to drive a single cascade-delete on trash. If the GET
    // rows ended up with different (or null) group_ids, the table
    // would render them as separate ungrouped lines and the trash
    // wouldn't tear the set down — the operator-visible regression.
    mockResponse({
      is_configurable: true,
      rows: [
        {
          record: { id: 8001, net_amount: 1000, tax_percentage: 17, tax_price: 145, tax_including_price: 1000 },
          service_id: 200,
          service_name: 'Buy item',
          service_price: 1000,
          discount_name: 'BOGO',
          discount_type: '-',
          discount_price: 0,
        },
        {
          record: { id: 8002, net_amount: 0, tax_percentage: 17, tax_price: 0, tax_including_price: 0 },
          service_id: 201,
          service_name: 'Get item',
          service_price: 1000,
          discount_name: 'BOGO',
          discount_type: 'Complimentary',
          discount_price: 1000,
        },
      ],
    });

    return addServiceRow({
      bundle_id: 200,
      discount_id: 99,
      discount_price: 0,
      net_amount: 1000,
      random_id: 'r-2',
      location_id: 46,
      user_id: 7,
      sold_by: 9,
    }).then((rows) => {
      expect(rows).toHaveLength(2);
      expect(rows[0].config_group_id).toBe(8001);
      expect(rows[1].config_group_id).toBe(8001);
      // configurable_group_id mirrors the same id — both fields are
      // populated so consumers reading either name still grouping.
      expect(rows[1].configurable_group_id).toBe(8001);
      // Each row keeps ITS OWN service id (the GET row is a different
      // service than the BUY anchor / the picked bundle_id).
      expect(rows[1].service_id).toBe(201);
      // The seller rides along on every row of the group.
      expect(rows[0].sold_by).toBe(9);
    });
  });

  it('normalises the legacy "-" sentinel on discount fields to null', () => {
    // Backend returns "-" instead of NULL on un-discounted rows.
    // The SPA needs null so React conditionals (`?? '—'`) treat
    // them as "no discount" rather than rendering the literal "-".
    mockResponse({
      is_configurable: false,
      myarray: {
        record: { id: 7002, net_amount: 5000, tax_percentage: 17, tax_price: 727, tax_including_price: 5000 },
        service_id: 100,
        service_name: 'Service Y',
        service_price: 5000,
        discount_name: '-',
        discount_type: '-',
        discount_price: 0,
      },
    });

    return addServiceRow({
      bundle_id: 100,
      discount_id: null,
      discount_price: 0,
      net_amount: 5000,
      random_id: 'r-3',
      location_id: 46,
      user_id: 7,
    }).then((rows) => {
      expect(rows[0].discount_name).toBeNull();
      expect(rows[0].discount_type).toBeNull();
    });
  });
});

/**
 * `fetchPlanEditData` reshapes the backend's `packageservice` array
 * into a `children` array on each bundle row. Two extraction quirks
 * make this fragile and have already regressed:
 *
 *   1. `sold_by` arrives as either an eager-loaded User object OR the
 *      raw int column from `package_services`. Reading `.name` blindly
 *      either crashed or silently produced `undefined` on every row.
 *   2. The reshape MUST keep the parent's other fields (bundle
 *      relation, can_remove flag, session_count, etc.) — earlier
 *      iterations dropped them by accident.
 */
describe('fetchPlanEditData — children reshape and sold-by extraction', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mockEditData = (packageservice: unknown[], pbExtra: Record<string, unknown> = {}) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          status: true,
          message: 'ok',
          data: {
            package: { id: 47439, patient_id: 34, location_id: 46, plan_type: 'plan' },
            locations: [],
            packagebundles: [
              {
                id: 165363,
                service_id: 56,
                service_name: 'Aqualyx Double Chin - 2 sessions',
                service_price: 19995,
                discount_name: null,
                discount_type: null,
                discount_price: 0,
                net_amount: 19995,
                tax_percentage: 17,
                tax_price: 2905,
                tax_including_price: 19995,
                sold_by: 7,
                sold_by_name: 'Dr. Huma',
                bundle: { id: 400, services_price: 23990, price: 19995 },
                can_remove: true,
                session_count: 2,
                consumed_count: 0,
                packageservice,
                ...pbExtra,
              },
            ],
            packageservices: [],
            users: [],
            packageadvances: [],
            paymentmodes: {},
            grand_total: '0',
            range: [],
            locationhasservice: [],
            total_price: 19995,
            session_count: 2,
            consumed_count: 0,
          },
          errors: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  };

  it('reshapes packageservice → children with normalised sold_by_name when relation is loaded', () => {
    mockEditData([
      {
        service_id: 56,
        service: { id: 56, name: 'Aqualyx - Double chin 2ml' },
        tax_including_price: 9997.5,
        tax_price: 1453,
        tax_exclusive_price: 8545,
        // Numeric flag straight off the DB column — the reshape must
        // coerce it to a real boolean for the `=== true` consumers.
        is_consumed: 1,
        sold_by: { id: 7, name: 'Dr. Huma Akram Baig' },
      },
    ]);

    return fetchPlanEditData(47439).then((data) => {
      expect(
        String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]),
      ).toBe('/api/plans/edit/47439');
      expect(data.packagebundles).toHaveLength(1);
      expect(data.packagebundles[0].children).toHaveLength(1);
      expect(data.packagebundles[0].children?.[0].name).toBe('Aqualyx - Double chin 2ml');
      expect(data.packagebundles[0].children?.[0].is_consumed).toBe(true);
      // The User-shaped sold_by must surface as the operator's name.
      // The earlier `soldBy` (camelCase) lookup always read undefined
      // and every Sold-by cell rendered "—" even when the DB had a
      // name on it. Pin the name so that bug can't return.
      expect(data.packagebundles[0].children?.[0].sold_by_name).toBe('Dr. Huma Akram Baig');
    });
  });

  it('returns sold_by_name=null when sold_by arrived as the raw int column (relation not loaded)', () => {
    // Some legacy rows ship sold_by as a number (the DB column) when
    // the eager-load failed or was deliberately skipped. The reshape
    // must NOT crash on `.name` access — it returns null cleanly so
    // the table cell falls back to "—".
    mockEditData([
      {
        service_id: 56,
        service: { id: 56, name: 'Service' },
        tax_including_price: 100,
        tax_price: 14,
        tax_exclusive_price: 86,
        is_consumed: false,
        sold_by: 7,
      },
    ]);

    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].children?.[0].sold_by_name).toBeNull();
    });
  });

  it('preserves the parent bundle row fields (bundle relation, can_remove, session_count) through the reshape', () => {
    // Reshape spreads `...pb` and removes only `packageservice` —
    // every other field on the row must survive untouched. This pin
    // would catch an over-eager `pick`/`omit` regression that strips
    // the eager-loaded bundle relation and re-introduces the
    // "Regular = Sold" bug for saved rows.
    mockEditData(
      [
        {
          service_id: 56,
          service: { id: 56, name: 'X' },
          tax_including_price: 9997.5,
          tax_price: 1453,
          tax_exclusive_price: 8545,
          is_consumed: false,
          sold_by: null,
        },
      ],
    );

    return fetchPlanEditData(47439).then((data) => {
      const pb = data.packagebundles[0];
      expect(pb.bundle?.services_price).toBe(23990);
      expect(pb.can_remove).toBe(true);
      expect(pb.session_count).toBe(2);
    });
  });

  it('handles a bundle row with no children (empty packageservice array) without throwing', () => {
    // Defensive: legacy/empty rows should produce children: [].
    mockEditData([]);
    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].children).toEqual([]);
    });
  });

  it('falls back to "Service #<id>" when the eager-loaded service relation is missing', () => {
    // Mirrors the table's own fallback so a child row with a
    // missing service relation still renders something identifying.
    mockEditData([
      {
        service_id: 999,
        service: null,
        tax_including_price: 100,
        tax_price: 14,
        tax_exclusive_price: 86,
        is_consumed: false,
        sold_by: null,
      },
    ]);

    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].children?.[0].name).toBe('Service #999');
    });
  });

  it('bubbles consumption_order from the first child up to the bundle row when config_group_id is set', () => {
    // Closes gap G3 — the table renders a "1st / 2nd / 3rd" chip
    // on configurable Buy/Get rows, but the StagedPlanRow had no
    // consumption_order field. The reshape now copies it from the
    // first packageservice child whenever the bundle is part of a
    // configurable group (each configurable bundle is one session,
    // so first-child order IS the bundle's order).
    mockEditData(
      [
        {
          service_id: 56,
          service: { id: 56, name: 'Aqualyx' },
          tax_including_price: 1000,
          tax_price: 146,
          tax_exclusive_price: 854,
          is_consumed: false,
          consumption_order: 1,
          sold_by: null,
        },
      ],
      { config_group_id: 8001 },
    );

    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].consumption_order).toBe(1);
      expect(data.packagebundles[0].children?.[0].consumption_order).toBe(1);
    });
  });

  it('does NOT bubble consumption_order when the bundle has no config_group_id (non-configurable rows stay clean)', () => {
    // Non-configurable rows must NOT show the queue-position chip —
    // even when dirty legacy data left a non-zero order on the child
    // row, a bundle outside a configurable group has no queue and
    // surfacing "2nd" on it would be misleading.
    mockEditData([
      {
        service_id: 56,
        service: { id: 56, name: 'Plain Service' },
        tax_including_price: 1000,
        tax_price: 146,
        tax_exclusive_price: 854,
        is_consumed: false,
        consumption_order: 2,
        sold_by: null,
      },
    ]);

    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].consumption_order).toBe(0);
    });
  });

  it('keeps consumption_order 0 when a configurable bundle has no children to bubble from', () => {
    // Defensive: a configurable group whose packageservice rows are
    // missing (draft/legacy data) must not crash the reshape — it
    // just has no queue position to show.
    mockEditData([], { config_group_id: 8001 });

    return fetchPlanEditData(47439).then((data) => {
      expect(data.packagebundles[0].consumption_order).toBe(0);
    });
  });
});

/**
 * Endpoint-family routing: the bundle subtype talks to the legacy
 * `getserviceinfo`/`getdiscountinfo` family, the plan subtype to the
 * `*_for_plan` twins. Hitting the wrong family doesn't error — it
 * silently returns `net_amount: 0` and the staged row shows
 * Net=0/Tax=0/Total=0 (the exact bug that motivated the split).
 * The full query string is pinned too: the backend reads these
 * params positionally-by-name off the query, and a dropped
 * patient_id silently kills membership-discount filtering.
 */
describe('info-path routing — bundle vs plan endpoint families', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ success: true, status: true, message: 'ok', data: {}, errors: [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const calledUrl = (n: number) =>
    String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[n][0]);

  it('fetchServiceInfo routes by subtype and carries the full query string', async () => {
    await fetchServiceInfo({ service_id: 56, location_id: 46, patient_id: 34, subtype: 'bundle' });
    await fetchServiceInfo({ service_id: 56, location_id: 46, patient_id: 34 });

    expect(calledUrl(0)).toBe('/api/packages/getserviceinfo?service_id=56&location_id=46&patient_id=34');
    expect(calledUrl(1)).toBe('/api/packages/getserviceinfo_for_plan?service_id=56&location_id=46&patient_id=34');
  });

  it('fetchDiscountInfo routes by subtype and carries the full query string', async () => {
    await fetchDiscountInfo({ service_id: 10, discount_id: 99, patient_id: 1, location_id: 3, subtype: 'bundle' });
    await fetchDiscountInfo({ service_id: 10, discount_id: 99, patient_id: 1, location_id: 3 });

    expect(calledUrl(0)).toBe('/api/packages/getdiscountinfo?service_id=10&discount_id=99&patient_id=1&location_id=3');
    expect(calledUrl(1)).toBe('/api/packages/getdiscountinfo_for_plan?service_id=10&discount_id=99&patient_id=1&location_id=3');
  });

  it('fetchCustomDiscountInfo routes by subtype and carries the operator-entered value', async () => {
    await fetchCustomDiscountInfo({ service_id: 10, discount_id: 99, discount_value: 20, discount_type: 'Percentage', patient_id: 1, location_id: 3, subtype: 'bundle' });
    await fetchCustomDiscountInfo({ service_id: 10, discount_id: 99, discount_value: 20, discount_type: 'Percentage', patient_id: 1, location_id: 3 });

    expect(calledUrl(0)).toBe('/api/packages/getdiscountinfo_custom?service_id=10&discount_id=99&discount_value=20&discount_type=Percentage&patient_id=1&location_id=3');
    expect(calledUrl(1)).toBe('/api/packages/getdiscountinfocustom_for_plan?service_id=10&discount_id=99&discount_value=20&discount_type=Percentage&patient_id=1&location_id=3');
  });
});

/**
 * `cascadeDeleteGroup` is the SPA-side wrapper for the new atomic
 * cascade endpoint that closes G6. The earlier sequential per-row
 * loop could leave the operator with half-state on partial failure
 * (voucher refunded but row still here, or rows 1–3 gone with row 4
 * failed). The new endpoint runs voucher refunds + per-row deletes
 * inside a single backend DB transaction; this test pins the
 * client-side payload shape so a future refactor can't silently drop
 * the vouchers field or change the route.
 */
describe('cascadeDeleteGroup — atomic teardown of a configurable group', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mockOk = (body: unknown) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, status: true, message: 'ok', data: body, errors: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  };

  const mockFail = (status: number, message: string) => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, status: false, message, data: null, errors: [] }),
        { status, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  };

  it('POSTs to /api/plans/cascade-delete with ids + vouchers + patient_id', async () => {
    mockOk({ removed_ids: [1, 2, 3], voucher_refunds: 1 });

    const result = await cascadeDeleteGroup({
      ids: [1, 2, 3],
      random_id: 'rand-x',
      patient_id: 100,
      vouchers: [{ voucher_id: 5, amount: 250 }],
    });

    expect(result.removed_ids).toEqual([1, 2, 3]);
    expect(result.voucher_refunds).toBe(1);

    // Pin the wire shape — a refactor that drops the vouchers field
    // would silently revert to the buggy "ledger drift" path.
    const fetchCall = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(fetchCall[0]).toContain('/api/plans/cascade-delete');
    const body = JSON.parse(fetchCall[1].body);
    expect(body).toMatchObject({
      ids: [1, 2, 3],
      random_id: 'rand-x',
      patient_id: 100,
      vouchers: [{ voucher_id: 5, amount: 250 }],
    });
  });

  it('omits vouchers field when caller supplies no voucher refunds', async () => {
    mockOk({ removed_ids: [99], voucher_refunds: 0 });

    await cascadeDeleteGroup({ ids: [99] });

    const fetchCall = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    const body = JSON.parse(fetchCall[1].body);
    expect(body.vouchers).toBeUndefined();
  });

  it('throws an ApiError when the backend rolls back the transaction', async () => {
    // The whole point of the endpoint: a server-side rollback
    // returns 500 with a message describing why. The SPA must
    // surface that to the operator (via the toast) instead of
    // silently swallowing it. Pinning the throw guards against a
    // regression that turns the cascade back into best-effort.
    mockFail(500, 'Cascade delete rolled back: voucher refund failed');

    await expect(
      cascadeDeleteGroup({ ids: [1, 2], patient_id: 100, vouchers: [{ voucher_id: 5, amount: 100 }] }),
    ).rejects.toThrow();
  });
});

describe('GET-mutate cleanup — staging + update use POST, not GET', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mockOk = (data: unknown) =>
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, status: true, message: 'ok', data, errors: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

  const lastCall = () => (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];

  it('addServiceRow POSTs (no GET-mutate, no query string) with the fields in the body', async () => {
    mockOk({
      is_configurable: false,
      myarray: {
        record: { id: 1, net_amount: 5000, tax_percentage: 0, tax_price: 0, tax_including_price: 5000 },
        service_id: 100, service_name: 'X', service_price: 6000,
        discount_name: null, discount_type: null, discount_price: 0,
      },
    });

    await addServiceRow({
      bundle_id: 100, discount_id: null, discount_price: 0, net_amount: 5000,
      random_id: 'r-1', location_id: 46, user_id: 7,
    });

    const [url, init] = lastCall();
    expect(init.method).toBe('POST');
    expect(url).toBe('/api/packages/savepackages_service_for_plan'); // no `?...`
    // The controller reads via $request->all() with the LEGACY field
    // names/sentinels — '' for "no discount", string-typed flags. A
    // renamed/retyped field silently stages a wrong row.
    expect(JSON.parse(init.body)).toMatchObject({
      service_id: 100,
      net_amount: 5000,
      random_id: 'r-1',
      discount_id: '',
      is_exclusive: '0',
      package_total: '0',
    });
  });

  it('updatePlan POSTs (no GET-mutate) with package_bundles in the body', async () => {
    mockOk({ status: true });

    const res = await updatePlan({
      random_id: 'r-2', patient_id: 1, location_id: 46, appointment_id: '5.A',
      total: '5000', package_bundles: [11, 12],
    });

    const [url, init] = lastCall();
    expect(init.method).toBe('POST');
    expect(url).toBe('/api/packages/updatepackages'); // no `?...`
    expect(JSON.parse(init.body)).toMatchObject({ package_bundles: [11, 12], random_id: 'r-2' });
    // raw mode: the caller reads top-level status/message off the legacy
    // body verbatim — an envelope unwrap here would lose them.
    expect(res.message).toBe('ok');
  });
});

describe('savePlan — stable idempotency key', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends an Idempotency-Key derived from the plan random_id (so a reclick dedupes server-side)', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify({ status: true, package_id: 1 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await savePlan({
      random_id: 'ABC123',
      patient_id: 1,
      location_id: 3,
      appointment_id: '5.A',
      plan_type: 'plan',
      total: '1000',
      package_bundles: [10],
    });

    // Wire shape: the legacy savepackages endpoint, read RAW — the body
    // carries status/package_id at the top level (no data envelope), so
    // an unwrap here would lose the new plan's id.
    expect(
      String((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]),
    ).toBe('/api/packages/savepackages');
    expect(res).toEqual({ status: true, package_id: 1 });

    const headers = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1]
      .headers as Record<string, string>;
    // Stable per plan-creation attempt — the WHOLE point: two saves of the
    // same staged plan carry the same key, so the backend replays instead
    // of creating a second plan.
    expect(headers['Idempotency-Key']).toBe('plan-create-ABC123');
  });
});

describe('fetchDiscountInfo — custom cap passthrough', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // A custom ("up to X%") allocation: getdiscountinfo returns the caps the
  // operator-entered value is validated against. The SPA reads these to show
  // the EXACT allowed range (0–30 / its rupee equivalent) instead of a
  // generic 0–100. If this passthrough breaks, the cap UI silently lies.
  it('surfaces max_percentage + max_fixed_amount for a custom discount', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          status: true,
          message: 'custom',
          data: {
            custom_checked: 1,
            allocation_type: 'Percentage',
            allocation_amount: 30,
            service_price: 10000,
            max_percentage: 30,
            max_fixed_amount: 3000,
          },
          errors: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const info = await fetchDiscountInfo({
      service_id: 10,
      discount_id: 99,
      patient_id: 1,
      location_id: 3,
    });

    expect(info).not.toBeNull();
    expect(info?.custom_checked).toBe(1);
    expect(Number(info?.max_percentage)).toBe(30);
    expect(Number(info?.max_fixed_amount)).toBe(3000);
  });
});

/**
 * "Save PDF" must download a real .pdf immediately. Operators reported the
 * old behavior — opening the print-styled tab and expecting a manual
 * Print → Save as PDF — as broken (2026-06-10). Pins that the helper hits
 * the server-rendered dompdf endpoint with GET and hands the bytes to a
 * browser download (anchor click), honouring the server's
 * Content-Disposition filename.
 */
describe('downloadPlanPdf', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:plan-pdf'),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('GETs /api/packages/pdf/{id} and triggers an anchor download', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'inline; filename="C-34-50408.pdf"',
        },
      }),
    );
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    await downloadPlanPdf(50408);

    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain('/api/packages/pdf/50408');
    expect((init as RequestInit).method).toBe('GET');
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('surfaces a server error instead of silently downloading nothing', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'You are not authorized.' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(downloadPlanPdf(50408)).rejects.toThrow('You are not authorized.');
  });
});

describe('searchPatients — network-wide opt-in', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function envelope(patients: unknown[]) {
    return new Response(JSON.stringify({ success: true, data: { patients } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('adds network=1 to the lookup URL only when opts.network is set', async () => {
    const fetchMock = fetch as unknown as ReturnType<typeof vi.fn>;

    // Default call — centre-scoped, no network flag on the wire.
    fetchMock.mockResolvedValueOnce(envelope([]));
    await searchPatients('03001234567');
    const scopedUrl = String(fetchMock.mock.calls[0][0]);
    expect(scopedUrl).toContain('search=03001234567');
    expect(scopedUrl).not.toContain('network=1');

    // Network call — order flow opts into the account-wide search.
    fetchMock.mockResolvedValueOnce(envelope([{ id: 7, name: 'Crossbranch' }]));
    const rows = await searchPatients('03001234567', { network: true });
    const networkUrl = String(fetchMock.mock.calls[1][0]);
    expect(networkUrl).toContain('network=1');
    expect(rows).toEqual([{ id: 7, name: 'Crossbranch' }]);
  });

  it('short-circuits queries under 2 chars without hitting the network', async () => {
    await searchPatients('0', { network: true });
    expect(fetch).not.toHaveBeenCalled();
  });
});
