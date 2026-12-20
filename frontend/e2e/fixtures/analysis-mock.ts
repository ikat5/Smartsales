// MOCK DATA for the analysis pages. It lives in tests and screenshots only, never in the app: the Kohinoor demo company has no sales history.
const week = (i: number) => new Date(Date.UTC(2026, 5, 22 + 7 * i)).toISOString().slice(0, 10);

const rows = Array.from({ length: 34 }, (_, i) => {
  const base = 4000 + 400 * Math.sin(i / 3);
  return i < 26
    ? { kind: "actual", week_start: week(i), p10: null, p50: Math.round(base), p90: null, value_p50: 0 }
    : { kind: "forecast", week_start: week(i), p10: Math.round(base * 0.9), p50: Math.round(base), p90: Math.round(base * 1.12), value_p50: Math.round(base * 38) };
});

export const FORECAST = {
  tag: "simulated", basis: "sales", unit_id: "all", weeks: rows.filter((r) => r.kind === "forecast").map((r) => r.week_start), rows,
  drivers: [{ rank: 1, text: "Eid week is about 18% above an average week", effect_pct: 18 }, { rank: 2, text: "Monsoon floods lower access by about 6%", effect_pct: -6 }],
  drivers_level: { level: "division", unit_id: null },
  accuracy: { series: null, upazila_product_week: null, division_product_week: { wape_model: 0.11, wape_seasonal_naive: 0.17, wape_moving_average_8: 0.14 }, sparse_model: null, backtest_weeks: 8 },
  notes: { intervals: "conformal, 80% coverage", future_promotions: "not included" },
};

const place = (i: number, mode: string, site: string | null) => ({
  place_id: `p${i}`, name: `Mock upazila ${i}`, district: "Mock district", lon: 91.7 + i * 0.12, lat: 24.7 + i * 0.08, units_day: 400 + i * 150, shops: 90 + i * 10, haor_share: 0.1, potential: 60 + i, hotspot: null,
  factory_km: 40 + i * 12, mode, site_id: site, site_name: site ? "Mock warehouse" : null, lastmile_km: site ? 12 : null, monthly_bdt: 200000 + i * 20000, bdt_per_unit: 28 + i, direct_bdt: null, distributor_bdt: null, tag: "simulated", quote_needed: false, path: null,
});
const site = { site_id: "s1", name: "Mock warehouse", district: "Mock district", lon: 91.85, lat: 24.9, kind: "rented_warehouse", sqft: 2500, staff: 4, places: 2, place_names: "Mock upazila 1, Mock upazila 2", units_day: 1100, factory_km: 30, monthly_bdt: 180000, capex_bdt: 0, tag: "simulated", npv_own_minus_rent_bdt: -50000, irr_pct: null, break_even_rent: 30, own_or_rent: "rent", dcf_sqft: 2500, dcf_capex_bdt: 0, dcf_tag: "estimated" };

export const DISTRIBUTION = {
  tag: "estimated", plan: { status: "optimal", gap: 0, method: "milp", seconds: 1 },
  totals: { monthly_bdt: 900000, capex_bdt: 0, sites: 2, places: 3, units_day: 5000 }, banner: null, factory: { city: "Sylhet", lon: 91.87, lat: 24.89 }, distance_source: "mock",
  savings: { compared_with: "courier", compared_with_is_current: false, baseline_monthly_bdt: null, monthly_saving_bdt: null, saving_pct: null },
  places: [place(1, "rented_warehouse", "s1"), place(2, "rented_warehouse", "s1"), place(3, "direct", null)], sites: [site], lines: [], unserved: [], simplifications: "", product: null,
  sensitivity: [{ units_day: 300, bdt_per_unit: 41.5, sites: 0 }, { units_day: 5000, bdt_per_unit: 30, sites: 1 }, { units_day: 35000, bdt_per_unit: 22.25, sites: 2 }],
};

export const HOTSPOTS = {
  tag_potential: "estimated", tag_sales: "simulated", sales_basis: "mock", finished_at: "2026-06-22T00:00:00Z", layer: "cell", basis: "sales", locations: [],
  data: { h3: ["883c26a5a1fffff"], potential: [85], sales_value: [12000], sales_pct: [70], combined: [78], gi: ["hot"], opportunity: [false], wholesale_outlier: [false] },
  hotspots: [{ kind: "hotspot", rank: 1, h3: "883c26a5a1fffff", lat: 24.89, lon: 91.87, potential: 85, sales_value: 12000, sales_pct: 70, gi: "hot", population: 5000, reasons: ["High population density"], has_sales: true, pack_mix: "Standard", label: "Zindabazar, Sylhet", locality: "Zindabazar", union_or_ward: "Ward 1", upazila: "Sylhet Sadar" }],
  opportunities: [], clusters: [], category: "soap", weights: { pop: 0.3 }, default_weights: { pop: 0.3 }, feature_labels: { pop: "Population" }, pack_mix_source: "mock",
  intelligence: { sales_used: true, method: "Mock method.", features: [{ key: "pop", label: "Population", weight: 0.3, share_pct: 100, direction: "more", in_top_places: 0.8, why: "More people, more buyers.", source: "Mock census", tag: "estimated" }] },
};

export const TARGETS = {
  tag: "simulated",
  summary: { tier_counts: { A: 2, B: 3, C: 5 }, salesmen: 1, supervisors: 1, field_cost_month_bdt: 25000, revenue_month_bdt: 500000, field_cost_pct_of_revenue: 5, allocation_status: { floor: 0, cap: 0 }, territory: { A: { status: "balanced", max_dev_from_mean_pct: 3, tolerance: 0.1 } }, kpi_source: "mock", travel_times: "mock" },
  headcount: [{ level: "zone", unit_id: "A", A: 2, B: 3, C: 5, fte: 1.1, salesmen: 1, supervisors: 1 }],
  territories: [{ territory_id: "A-01", zone: "A", name: "Sylhet Sadar", shops: 5, shops_A: 2, shops_B: 3, visits_month: 14, work_minutes: 600, travel_minutes: 200, target_value_month: 500000, workload_pct_of_month: 112, productive_call_pct: 60, productive_call_pct_target: 70, lines_per_call: 2.1, lines_per_call_target: 2.5, base_lon: 91.87, base_lat: 24.89 }],
  shops: { items: [{ shop_id: 1, tier: "A", zone: "A", territory_id: "A-01", target_units: 100, target_value: 5000, recent_value_week: 1200, visits_per_month: 4, skus: 3, suggested_lines: [], lon: 91.87, lat: 24.89, shop_type: "grocery", union_or_ward_id: "u1" }], total: 1 },
  product: null, tiers: [{ tier: "A", name: "Key", visits_per_month: 4, rule: "Top shops", action: "Visit weekly" }],
};

export const ROUTES = {
  tag: "simulated", baseline: "nearest-next", travel_times: ["osrm"], cost_tags: { salesman: "estimated", motorbike: "estimated" }, finished_at: "2026-06-22T00:00:00Z",
  totals: [{ network: "normal", planned: 10, visited: 9, km: 22, baseline_km: 30, bdt: 1200, baseline_bdt: 1500, boat_legs: 0 }],
  territories: [{ territory_id: "A-01", zone: "A", name: "Sylhet Sadar", shops: 10 }],
  routes: [{ territory_id: "A-01", week: 1, day: 1, planned: 10, visited: 9, dropped: [99], km: 22, day_min: 360, bdt: 1200, baseline_km: 30, baseline_day_min: 420, baseline_bdt: 1500, km_saved: 8, bdt_saved: 300, boat_legs: 0, unreachable_legs: 0, status: "ok", areas: ["Zindabazar"], upazilas: ["Sylhet Sadar"] }],
  day: { base: { lon: 91.87, lat: 24.89 }, after: [{ seq: 1, shop_id: 1, shop_name: "Rahim Store", area: "Zindabazar", lon: 91.88, lat: 24.9, arrive_min: 555, leg_min: 10, leg_km: 2.1, boat_leg: false }], before: [], dropped: [{ shop_id: 99, shop_name: "Far Shop", area: "Outskirt", lon: 91.92, lat: 24.94, tier: "B", value_week: 300 }] },
};

export const INVENTORY_SUMMARY = {
  tag: "simulated",
  summary: { as_of: "2026-06-22", last_sales_week: "2026-06-15", stock_count_week: "2026-06-15", shops: 10, shops_with_stock: 10, items: 20, stock_status: "ok", holding_pct_year: 18, lead_times: "mock", stock_tag: "simulated", finished_at: "2026-06-22T00:00:00Z", totals: { out_of_stock: 2, at_risk: 3, reorder: 1, overstock: 1, slow: 0, no_stock_count: 0, transfers: 0, add_lines: 1, remove_lines: 0, replenish_units: 120, replenish_value: 15000, excess_value: 4000, holding_cost_month: 60, transfer_units: 0 } },
  shops: { tag: "simulated", items: [], total: 0, page: 1, page_size: 1 },
};

export const INVENTORY_RISK = {
  tag: "simulated", total: 1, page: 1, page_size: 25,
  items: [{ shop_id: 1, shop_name: "Rahim Store", tier: "A", upazila: "Sylhet Sadar", product_id: 1, sku: "SOAP-100", product: "Soap 100g", status: "out_of_stock", action: "Send 24 units", why: ["On hand is 0 units."], has_stock: true, on_hand: 0, on_order: 0, forecast_week: 12, min: 6, reorder_point: 12, max: 24, replenish: 24, replenish_value: 2400, stockout_risk: 1, stockout_date: "2026-06-22", days_left: 0, cover_weeks: 0, excess: 0, excess_value: 0, holding_cost_month: 0, lead_days: 2, review_days: 7, tag: "simulated" }],
};

const FACTORY = { name: "Factory, Mock city", kind: "factory", address: "Mock city", lon: 91.6, lat: 24.6, location_note: "Centre of Mock city." };
const DEALER = { id: 1, code: "D1", name: "Mock Dealer", area: "Mock area", address: "Road 1", phone: null, source_tag: "simulated", lon: 91.85, lat: 24.88, upazila: "Sylhet Sadar", district: "Sylhet", location: "approximate", location_note: "Centre of the area.", shops: 1, factory_leg: { km: 40, kind: "straight line", path: null } };
export const SUPPLY = {
  factory: FACTORY, depots: [], dealers: [DEALER],
  shops: [1, 2].map((i) => ({ id: i, name: `Mock shop ${i}`, shop_type: null, source_tag: "simulated", address: null, lon: 91.87 + i / 100, lat: 24.9, area: "Ward 1", upazila: "Sylhet Sadar", district: "Sylhet", route: "R1", market: "M1", dealer_id: i === 1 ? 1 : null, salesmen: ["Mock SR"], dealer_leg: i === 1 ? { km: 3.1, kind: "straight line", path: null } : null, nearest_dealer_id: 1, nearest_dealer_km: 3.1 })),
};

const dayShop = (i: number, status: string, o = {}) => ({ shop_id: i, name: `Mock shop ${i}`, address: null, area: "Ward 1", upazila: "Sylhet Sadar", lon: 91.87 + i / 100, lat: 24.9, route: "R1", on_market: true, plan_no: i, visit_no: null, status, arrived: null, left: null, minutes: null, visit_distance_m: null, visit_point: null, entered_at: null, exited_at: null, source_tag: null, planned_leg: { km: 2, kind: "straight line", path: null, minutes: 8 }, from_previous_km: null, from_dealer_km: 3, from_salesman_km: null, ...o });
export const DAY_LIST = { today: "2026-12-20", salesmen: [{ id: 7, ext_id: "SR-7", name: "Mock SR", source_tag: "simulated", days: ["2026-12-19"], default_day: "2026-12-19" }] };
export const DAY_ROUTE = {
  day: "2026-12-19", today: "2026-12-20", salesman: { id: 7, ext_id: "SR-7", name: "Mock SR", phone: null, source_tag: "simulated" }, dealer: { ...DEALER, assigned_shops: 2, from_salesman_km: null }, market: { id: 1, name: "M1", fence: null, fence_source: null }, radius_m: 100,
  shops: [dayShop(1, "verified", { visit_no: 1, arrived: "2026-12-19T04:30:00Z", left: "2026-12-19T04:45:00Z", minutes: 15, visit_distance_m: 12, source_tag: "simulated", from_previous_km: 2.4 }), dayShop(2, "missed")], counts: { verified: 1, missed: 1 },
  planned: { order: [1, 2], km: 4, kind: "straight line", travel_min: 16, visit_min: 40, tag: "estimated", legs: [1, 2].map((to) => ({ to, km: 2, kind: "straight line", path: null, minutes: 8 })) },
  actual: { order: [1], km: 2.6, in_order: true, tag: "simulated", path: [{ ts: "2026-12-19T04:00:00Z", lon: 91.85, lat: 24.88, source_tag: "simulated" }, { ts: "2026-12-19T04:30:00Z", lon: 91.88, lat: 24.9, source_tag: "simulated" }] }, live: null, visited: 1, assigned: 2,
};
