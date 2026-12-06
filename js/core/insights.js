// js/core/insights.js — "at a glance" charts on every list page.
// Classic script (not a module): top-level functions are global by design.
//
// Each page gets a few charts that sum up its data, either as a strip above
// the list ("top") or as a column beside it ("rail"). loadPage() calls
// renderPageInsights(page) after the page's own loader starts.
//
// Pages first ask GET /admin/insights/{page} (BACKEND_INSIGHTS.md), which
// aggregates the whole table, so every card is exact. When that answers 404
// (no aggregate for the page yet: waiver-claims, stellar, referrals) or fails,
// the page is summarised from a SAMPLE instead: up to INSIGHTS_SAMPLE_PAGES
// pages of the list endpoint it already uses. When the list is bigger than the
// sample, the cards say so ("latest 200 of 1,284"). Sampled status counts use
// the endpoint's own `counts` object when it returns one.
//
// Both sources are turned into the same "summary" object, which
// insightsRenderGeneric() draws.

const INSIGHTS_PAGE_SIZE = 50;
const INSIGHTS_SAMPLE_PAGES = 4;
const INSIGHTS_TTL_MS = 2 * 60 * 1000;
const insightsCache = {};

const INSIGHT_STATUS_KEYS = ["status", "state", "kyc_status", "verification_status", "payment_status", "review_status"];
const INSIGHT_DATE_KEYS = ["created_at", "submitted_at", "requested_at", "applied_at", "joined_at", "start_date", "last_message_at", "effective_from", "date", "updated_at"];
const INSIGHT_AMOUNT_KEYS = ["amount", "amount_kes", "amount_ksh", "total_price", "amount_refund", "total", "amount_paid"];

// Per-page configuration.
//   layout   "top" | "rail"
//   fetch    (params) => Promise — the page's list endpoint
//   key      response field holding the rows (auto-detected if omitted)
//   noun     plural noun for titles ("bookings")
//   status   field(s) to break down by (candidates, first present wins)
//   statusTitle  card title for the breakdown
//   date / amount   field candidates; amount adds a money card
//   render   custom renderer (host, page) => Promise, replaces the generic cards
const PAGE_INSIGHTS = {
  bookings: { layout: "top", render: insightsBookings },
  hosts: {
    layout: "top", fetch: (p) => api.getHosts(p), key: "hosts", noun: "hosts",
    status: ["kyc_status"], statusTitle: "KYC status", extraStatus: { field: "is_active", title: "Account state", labels: { true: "Active", false: "Inactive" } },
  },
  clients: {
    layout: "top", fetch: (p) => api.getClients(p), key: "clients", noun: "clients",
    status: ["kyc_status"], statusTitle: "KYC status", extraStatus: { field: "is_active", title: "Account state", labels: { true: "Active", false: "Inactive" } },
  },
  cars: {
    layout: "top", fetch: (p) => api.getCars(p), key: "cars", noun: "cars",
    status: ["verification_status"], statusTitle: "Verification", extraStatus: { field: "is_hidden", title: "Visibility", labels: { true: "Hidden", false: "Visible" } },
  },
  "payment-methods": {
    layout: "top", fetch: (p) => api.getPaymentMethods(p), noun: "payment methods",
    status: ["method_type", "type", "payment_type", "provider", "method"], statusTitle: "By type",
  },
  withdrawals: { layout: "top", fetch: (p) => api.getWithdrawals(p), noun: "withdrawals", statusTitle: "By status", amountTitle: "Amount requested" },
  refunds: { layout: "top", fetch: (p) => api.getRefunds(p), noun: "refunds", statusTitle: "By status", amount: ["amount_refund", "amount"], amountTitle: "Refunded amount" },
  "deposit-claims": { layout: "top", fetch: (p) => api.getDepositClaims(p), noun: "claims", statusTitle: "Claim outcomes", amountTitle: "Amount claimed" },
  "waiver-claims": { layout: "top", fetch: (p) => api.getWaiverClaims(p), noun: "claims", statusTitle: "Claim outcomes", amountTitle: "Amount claimed" },
  stellar: { layout: "top", fetch: (p) => api.getStellarTransactions(p), noun: "transactions", status: ["status", "state"], statusTitle: "Transaction status", amount: ["amount_kes"], amountTitle: "Volume (KES)" },
  referrals: { layout: "rail", fetch: (p) => api.getClientReferrers(p), noun: "referrers", status: ["kind", "status"], statusTitle: "Referrers by type" },
  "referral-earnings": { layout: "top", fetch: (p) => api.getClientReferralEarnings(p), noun: "earnings", statusTitle: "By status", amount: ["amount_ksh", "amount"], amountTitle: "Earnings paid out" },
  affiliates: { layout: "rail", fetch: (p) => api.getAffiliateApplications(p), noun: "applications", statusTitle: "Applications" },
  subscribers: { layout: "rail", fetch: (p) => api.getSubscribers(p), noun: "subscribers", status: ["status", "is_active", "source"], statusTitle: "Subscribers", statusLabels: { true: "Subscribed", false: "Unsubscribed" } },
  feedback: { layout: "rail", fetch: (p) => api.getFeedback(p), noun: "feedback", status: ["rating", "status", "type"], statusTitle: "Breakdown", statusLabels: { true: "Flagged", false: "Not flagged" } },
  b2b: { layout: "top", fetch: (p) => api.getB2BAccessRequests(p), noun: "access requests", statusTitle: "Request outcomes" },
  "b2b-fleet": { layout: "top", fetch: (p) => api.getB2BFleetCars(p), noun: "fleet cars", status: ["review_status", "status", "state", "is_live"], statusTitle: "Review state" },
  "b2b-testimonials": { layout: "rail", fetch: (p) => api.getB2BTestimonials(p), noun: "testimonials", statusTitle: "Moderation" },
  newsroom: { layout: "rail", fetch: () => api.getNewsroomArticles(""), noun: "stories", statusTitle: "Stories by status", date: ["published_at", "created_at"], single: true },
  "status-incidents": { layout: "rail", fetch: () => api.getStatusIncidents(50), noun: "incidents", status: ["status", "severity", "impact"], statusTitle: "Incidents", single: true },
  "fuel-prices": { layout: "top", render: insightsFuel },
  "chauffeur-applications": { layout: "rail", fetch: (p) => api.getChauffeurApplications(p), noun: "applications", statusTitle: "Applications", date: ["submitted_at", "created_at"] },
  "chauffeur-drivers": { layout: "rail", fetch: (p) => api.getChauffeurs(p), noun: "drivers", statusTitle: "Drivers by status" },
  "driving-licences": { layout: "rail", fetch: (p) => api.getDrivingLicences(p), noun: "licences", status: ["verified", "is_verified", "status"], statusTitle: "Verification", statusLabels: { true: "Verified", false: "Not verified" } },
  "chauffeur-hires": { layout: "top", fetch: (p) => api.getChauffeurBookings(p), noun: "hires", statusTitle: "Hire status", amount: ["total", "amount_paid"], amountTitle: "Hire value" },
  "chauffeur-withdrawals": { layout: "top", fetch: (p) => api.getChauffeurPayouts(p), noun: "payouts", statusTitle: "Payout status", amountTitle: "Payout amount" },
  "chauffeur-refunds": { layout: "top", fetch: (p) => api.getChauffeurRefunds(p), noun: "refunds", statusTitle: "Refund status", amountTitle: "Refunded" },
  admins: { layout: "rail", fetch: (p) => api.getAdmins(p), noun: "admins", status: ["role"], statusTitle: "Team by role", extraStatus: { field: "is_active", title: "Account state", labels: { true: "Active", false: "Inactive" } } },
};

// ---------------------------------------------------------------------------
// Layout: make (once) the host element the cards render into.
// ---------------------------------------------------------------------------
function insightsPageElement(page) {
  const id = page.replace(/-([a-z])/g, (g) => g[1].toUpperCase()) + "Page";
  return document.getElementById(id);
}

function insightsHost(page, layout, compact) {
  const pageEl = insightsPageElement(page);
  if (!pageEl) return null;
  let host = pageEl.querySelector(":scope .insights-host");
  if (host) return host;

  host = document.createElement("div");
  host.className = `insights-host insights-${layout}${compact ? " insights-compact" : ""}`;
  host.setAttribute("aria-label", "Overview charts");

  if (layout === "rail") {
    // Move the page's existing content into a main column; charts take the
    // right-hand column. Moving nodes keeps their ids and listeners.
    const grid = document.createElement("div");
    grid.className = "insights-layout";
    const main = document.createElement("div");
    main.className = "insights-main";
    while (pageEl.firstChild) main.appendChild(pageEl.firstChild);
    grid.appendChild(main);
    grid.appendChild(host);
    pageEl.appendChild(grid);
  } else {
    pageEl.insertBefore(host, pageEl.firstChild);
  }
  return host;
}

function insightsSkeleton(host, n) {
  host.innerHTML = Array.from({ length: n })
    .map(() => `<section class="viz-card viz-card--loading" aria-hidden="true"><span class="sk-line skeleton" style="width:45%;height:11px"></span><span class="sk-line skeleton" style="width:30%;height:9px"></span><div class="viz-skel-plot skeleton"></div></section>`)
    .join("");
}

// Entry point, called from loadPage().
async function renderPageInsights(page) {
  const cfg = PAGE_INSIGHTS[page];
  if (!cfg) return;
  const host = insightsHost(page, cfg.layout, cfg.compact);
  if (!host) return;
  host.dataset.page = page;

  const cached = insightsCache[page];
  const fresh = cached && Date.now() - cached.at < INSIGHTS_TTL_MS;
  if (!cached) insightsSkeleton(host, 2);

  try {
    if (cfg.render) {
      await cfg.render(host, page);
      return;
    }
    const summary = fresh ? cached.summary : await insightsSummary(page, cfg);
    insightsCache[page] = { at: fresh ? cached.at : Date.now(), summary };
    // The admin may have moved on while we were fetching.
    if (currentDashboardPage !== page) return;
    insightsRenderGeneric(host, page, cfg, summary);
  } catch (err) {
    console.warn(`[insights] ${page}:`, err);
    host.innerHTML = "";
    host.classList.add("insights-empty");
  }
}

// ---------------------------------------------------------------------------
// Sampling + field detection
// ---------------------------------------------------------------------------
function insightsRows(data, key) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== "object") return [];
  if (key && Array.isArray(data[key])) return data[key];
  for (const k of ["items", "results", "rows", "data"]) if (Array.isArray(data[k])) return data[k];
  const first = Object.values(data).find((v) => Array.isArray(v) && (v.length === 0 || typeof v[0] === "object"));
  return first || [];
}

async function insightsSample(cfg) {
  const rows = [];
  let total = null;
  let counts = null;
  let firstSig = null;
  for (let page = 1; page <= INSIGHTS_SAMPLE_PAGES; page++) {
    const data = await cfg.fetch({ page, limit: INSIGHTS_PAGE_SIZE });
    const batch = insightsRows(data, cfg.key);
    if (page === 1) {
      total = data && typeof data.total === "number" ? data.total : null;
      if (data && data.counts && typeof data.counts === "object") {
        const numeric = Object.entries(data.counts).filter(([, v]) => typeof v === "number");
        if (numeric.length) counts = Object.fromEntries(numeric);
      }
    }
    // An endpoint that ignores paging returns the same rows again: stop.
    const sig = batch.length ? JSON.stringify(batch[0]).slice(0, 200) : "";
    if (page > 1 && sig === firstSig) break;
    if (page === 1) firstSig = sig;
    rows.push(...batch);
    if (cfg.single || batch.length < INSIGHTS_PAGE_SIZE) break;
  }
  return { rows, total, counts };
}

function insightsPick(rows, candidates, test) {
  const probe = rows.slice(0, 20);
  for (const k of candidates || []) {
    if (probe.some((r) => r && r[k] !== undefined && r[k] !== null && test(r[k]))) return k;
  }
  return null;
}

const isScalar = (v) => typeof v === "string" || typeof v === "boolean" || typeof v === "number";
const isDateish = (v) => typeof v === "string" && !isNaN(Date.parse(v));
const isNumberish = (v) => typeof v === "number" || (typeof v === "string" && v.trim() !== "" && !isNaN(Number(v)));

// Count rows by a field, folding past 6 categories into "Other".
function insightsGroup(rows, field, labels) {
  const map = new Map();
  rows.forEach((r) => {
    const raw = r[field];
    const k = raw == null ? "unknown" : String(raw);
    map.set(k, (map.get(k) || 0) + 1);
  });
  return insightsFold(Array.from(map.entries()), labels);
}

function insightsFold(entries, labels) {
  const sorted = entries.sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 6);
  const rest = sorted.slice(6).reduce((s, e) => s + e[1], 0);
  const items = top.map(([k, v]) => ({ key: k, label: (labels && labels[k]) || vizLabel(k), value: v }));
  if (rest) items.push({ key: "other", label: "Other", value: rest });
  const colors = vizStatusColors(items.map((i) => (labels && labels[i.key]) || i.key));
  items.forEach((it, i) => (it.color = it.key === "other" ? vizChrome().muted : colors[i]));
  return items;
}

// ---------------------------------------------------------------------------
// Summaries: one shape for both sources
//   { empty, noun, scope,
//     trend:  { labels, values, period, per } | null,
//     status: { items, sub } | null,
//     extra:  items | null,
//     money:  { labels, values } | null }
// ---------------------------------------------------------------------------
async function insightsSummary(page, cfg) {
  try {
    const agg = await api.getInsights(page, 30, 6);
    if (agg && Array.isArray(agg.daily) && Array.isArray(agg.monthly)) return insightsFromAggregate(cfg, agg);
  } catch (err) {
    // 404 = no aggregate for this page yet. Anything else (an older backend,
    // a blip) also falls back: a sampled card beats an empty one.
    if (err && err.status !== 404) console.warn(`[insights] ${page}: aggregate failed, sampling`, err);
  }
  return insightsFromSample(cfg, await insightsSample(cfg));
}

// "2026-11-07" / "2026-11" are calendar keys, not instants: build local dates
// so the label never slides a day in a timezone west of UTC.
function insightsDayLabel(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
function insightsMonthLabel(ym) {
  const [y, m] = String(ym).split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: "short" });
}

function insightsFromAggregate(cfg, agg) {
  const noun = cfg.noun || "records";
  const total = Number(agg.total) || 0;
  const scope = `${total.toLocaleString()} total`;
  if (!total) return { empty: true, noun, scope };

  // Trend: per day over 30 days, or per month when the last 30 days are quiet.
  let trend = {
    labels: agg.daily.map((d) => insightsDayLabel(d.date)),
    values: agg.daily.map((d) => d.count || 0),
    period: "last 30 days",
    per: "day",
  };
  if (trend.values.reduce((a, b) => a + b, 0) < 4) {
    trend = {
      labels: agg.monthly.map((m) => insightsMonthLabel(m.month)),
      values: agg.monthly.map((m) => m.count || 0),
      period: `last ${agg.monthly.length} months`,
      per: "month",
    };
  }

  let status = null;
  const byStatus = Object.entries(agg.by_status || {}).filter(([, v]) => typeof v === "number" && v > 0);
  if (byStatus.length) {
    const items = insightsFold(byStatus, cfg.statusLabels);
    const sum = items.reduce((a, b) => a + b.value, 0);
    status = { items, sub: `${sum.toLocaleString()} ${noun} · all time` };
  }

  let extra = null;
  const ex = cfg.extraStatus && agg.extra && agg.extra[cfg.extraStatus.field];
  if (ex) {
    const entries = Object.entries(ex).filter(([, v]) => typeof v === "number" && v > 0);
    if (entries.length) extra = insightsFold(entries, cfg.extraStatus.labels);
  }

  let money = null;
  if (cfg.amountTitle && agg.monthly.some((m) => m.amount != null)) {
    money = {
      labels: agg.monthly.map((m) => insightsMonthLabel(m.month)),
      values: agg.monthly.map((m) => Number(m.amount) || 0),
    };
  }

  return { empty: false, noun, scope, trend, status, extra, money };
}

function insightsFromSample(cfg, sample) {
  const { rows, total, counts } = sample;
  const noun = cfg.noun || "records";
  const scope =
    total != null && total > rows.length
      ? `latest ${rows.length.toLocaleString()} of ${total.toLocaleString()}`
      : `${(total != null ? total : rows.length).toLocaleString()} total`;
  if (!rows.length && !counts) return { empty: true, noun, scope };

  const statusKey = insightsPick(rows, cfg.status || INSIGHT_STATUS_KEYS, isScalar);
  const dateKey = insightsPick(rows, cfg.date || INSIGHT_DATE_KEYS, isDateish);
  // Only money pages (those that name an amount card) get one.
  const amountKey = cfg.amountTitle ? insightsPick(rows, cfg.amount || INSIGHT_AMOUNT_KEYS, isNumberish) : null;

  let trend = null;
  if (dateKey) {
    let s = vizDailySeries(rows, (r) => r[dateKey], 30);
    let period = "last 30 days";
    let per = "day";
    if (s.values.reduce((a, b) => a + b, 0) < 4) {
      s = vizMonthlySeries(rows, (r) => r[dateKey], 6);
      period = "last 6 months";
      per = "month";
    }
    trend = { labels: s.labels, values: s.values, period, per };
  }

  // Full-table counts when the list endpoint gives them.
  let status = null;
  let items = null;
  if (counts) {
    items = insightsFold(Object.entries(counts).filter(([k]) => k !== "all" && k !== "total"), cfg.statusLabels);
  } else if (statusKey) {
    items = insightsGroup(rows, statusKey, cfg.statusLabels);
  }
  if (items && items.length) {
    const sum = items.reduce((a, b) => a + b.value, 0);
    status = { items, sub: counts ? `${sum.toLocaleString()} ${noun} · all time` : `${sum.toLocaleString()} ${noun} · ${scope}` };
  }

  let extra = null;
  if (cfg.extraStatus && rows.some((r) => r[cfg.extraStatus.field] !== undefined)) {
    extra = insightsGroup(rows, cfg.extraStatus.field, cfg.extraStatus.labels);
  }

  let money = null;
  if (amountKey && dateKey) {
    const m = vizMonthlySeries(rows, (r) => r[dateKey], 6, (r) => r[amountKey]);
    money = { labels: m.labels, values: m.values };
  }

  return { empty: false, noun, scope, trend, status, extra, money };
}

// ---------------------------------------------------------------------------
// Generic renderer: trend + breakdown (+ money) cards
// ---------------------------------------------------------------------------
function insightsRenderGeneric(host, page, cfg, summary) {
  const { noun, scope, trend, status, extra, money } = summary;
  const uid = page.replace(/[^a-z0-9]/gi, "");
  const rail = cfg.layout === "rail";
  const cards = [];
  const after = [];

  if (summary.empty) {
    host.innerHTML = vizCardHtml({ title: `No ${noun} yet`, subtitle: "Charts appear here once there is data.", body: "", cls: "viz-card--empty" });
    return;
  }

  // 1) Trend.
  if (trend) {
    const sum = trend.values.reduce((a, b) => a + b, 0);
    const id = `ins-${uid}-trend`;
    cards.push(
      vizCardHtml({
        title: `New ${noun}`,
        subtitle: `${sum.toLocaleString()} in the ${trend.period}`,
        body: vizCanvasHtml(id, rail ? 130 : cfg.compact ? 84 : 170),
        pill: scope,
      }),
    );
    after.push(() =>
      vizBar(document.getElementById(id), {
        labels: trend.labels,
        series: [{ label: vizLabel(noun), data: trend.values, color: vizCat(0) }],
        maxBar: trend.per === "day" ? 12 : 30,
      }),
    );
  }

  // 2) Breakdown by status.
  if (status) {
    const { items, sub } = status;
    if (cfg.compact) {
      cards.push(vizCardHtml({ title: cfg.statusTitle || "Breakdown", subtitle: sub, body: vizStackBarHtml(items) }));
    } else if (rail || items.length > 4) {
      cards.push(vizCardHtml({ title: cfg.statusTitle || "Breakdown", subtitle: sub, body: vizMeterRowsHtml(items) }));
    } else {
      const id = `ins-${uid}-status`;
      cards.push(
        vizCardHtml({
          title: cfg.statusTitle || "Breakdown",
          subtitle: sub,
          body: `<div class="viz-donut-row">${vizCanvasHtml(id, 150)}<div class="viz-legend viz-legend--stack">${vizLegendHtml(items.map((i) => ({ label: i.label, color: i.color, value: i.value.toLocaleString() })))}</div></div>`,
        }),
      );
      after.push(() =>
        vizDonut(document.getElementById(id), {
          labels: items.map((i) => i.label),
          values: items.map((i) => i.value),
          colors: items.map((i) => i.color),
          centerLabel: vizLabel(noun),
        }),
      );
    }
  }

  // 2b) A second breakdown (e.g. active vs inactive accounts) as rings.
  if (extra && extra.length) {
    cards.push(vizCardHtml({ title: cfg.extraStatus.title, subtitle: scope, body: vizMeterRowsHtml(extra) }));
  }

  // 3) Money over time.
  if (money && !cfg.compact) {
    const sum = money.values.reduce((a, b) => a + b, 0);
    if (sum > 0) {
      const id = `ins-${uid}-amount`;
      cards.push(
        vizCardHtml({
          title: cfg.amountTitle || "Amount",
          subtitle: `${vizKes(sum)} · last ${money.values.length} months`,
          body: vizCanvasHtml(id, rail ? 130 : 170),
        }),
      );
      after.push(() =>
        vizLine(document.getElementById(id), {
          labels: money.labels,
          series: [{ label: cfg.amountTitle || "Amount", data: money.values, color: vizCat(2) }],
          yFormat: (v) => vizShort(v),
          valueFormat: vizKes,
        }),
      );
    }
  }

  host.classList.remove("insights-empty");
  host.dataset.cards = String(Math.min(cards.length, 4));
  host.innerHTML = cards.join("");
  after.forEach((fn) => fn());
}

// ---------------------------------------------------------------------------
// Custom pages
// ---------------------------------------------------------------------------

// Bookings: two charts from the booking-trends endpoint (full data, not a sample).
async function insightsBookings(host) {
  host.dataset.cards = "2";
  const cached = insightsCache.bookings;
  const resp =
    cached && Date.now() - cached.at < INSIGHTS_TTL_MS ? cached.resp : await api.getBookingTrends(30);
  insightsCache.bookings = { at: cached && cached.resp === resp ? cached.at : Date.now(), resp };
  if (currentDashboardPage !== "bookings") return;

  const trend = Array.isArray(resp?.trend) ? resp.trend : [];
  const outcomes = Array.isArray(resp?.outcomes) ? resp.outcomes : [];
  const totals = resp?.totals || {};
  const lbl = (d) => formatBookingDateLabel(d);
  const created = totals.bookings_created ?? trend.reduce((a, t) => a + (t.bookings || 0), 0);
  const ok = totals.successful || 0;
  const host_ = totals.cancelled_by_host || 0;
  const client = totals.cancelled_by_client || 0;
  const done = ok + host_ + client;
  const cancelRate = done ? Math.round(((host_ + client) / done) * 100) : 0;
  const outSeries = [
    { label: "Successful", data: outcomes.map((o) => o.successful || 0), color: VIZ_STATUS.good },
    { label: "Cancelled by client", data: outcomes.map((o) => o.cancelled_by_client || 0), color: VIZ_STATUS.warning },
    { label: "Cancelled by host", data: outcomes.map((o) => o.cancelled_by_host || 0), color: VIZ_STATUS.critical },
  ];

  host.innerHTML =
    vizCardHtml({
      title: "Bookings created",
      subtitle: `<span class="viz-hero">${created.toLocaleString()}</span> in the last 30 days`,
      body: vizCanvasHtml("insBookingsTrend", 180),
    }) +
    vizCardHtml({
      title: "Booking outcomes",
      subtitle: `${ok.toLocaleString()} successful · ${cancelRate}% cancelled`,
      legend: vizLegendHtml(outSeries.map((s) => ({ label: s.label, color: s.color }))),
      body: vizCanvasHtml("insBookingsOutcomes", 160),
    });

  vizLine(document.getElementById("insBookingsTrend"), {
    labels: trend.map((t) => lbl(t.date)),
    series: [{ label: "Bookings", data: trend.map((t) => t.bookings || 0), color: vizCat(0) }],
  });
  vizBar(document.getElementById("insBookingsOutcomes"), {
    labels: outcomes.map((o) => lbl(o.date)),
    series: outSeries,
    stacked: true,
    maxBar: 12,
    footer: (items) => `Total: ${items.reduce((s, i) => s + (i.raw || 0), 0)}`,
  });
}

// Fuel prices: national pump price per fuel type over time.
async function insightsFuel(host) {
  host.dataset.cards = "2";
  const rows = await api.getAdminFuelPrices({ limit: 300 });
  if (currentDashboardPage !== "fuel-prices") return;
  const national = (Array.isArray(rows) ? rows : []).filter((r) => !r.town);
  if (!national.length) {
    host.innerHTML = vizCardHtml({ title: "No national prices yet", subtitle: "Enter EPRA's monthly prices to see the trend.", body: "", cls: "viz-card--empty" });
    return;
  }
  const dates = Array.from(new Set(national.map((r) => r.effective_from))).sort().slice(-12);
  const fuels = Array.from(new Set(national.map((r) => r.fuel_type))).slice(0, 4);
  const price = (f, d) => {
    const hit = national.find((r) => r.fuel_type === f && r.effective_from === d);
    return hit ? Number(hit.price_per_unit) : null;
  };
  const series = fuels.map((f, i) => ({ label: vizLabel(f), data: dates.map((d) => price(f, d)), color: vizCat(i), fill: false }));
  const latest = fuels.map((f, i) => {
    const d = [...dates].reverse().find((x) => price(f, x) != null);
    const prevD = [...dates].reverse().filter((x) => price(f, x) != null)[1];
    const now = price(f, d);
    const prev = prevD ? price(f, prevD) : null;
    return { label: vizLabel(f), now, delta: prev != null ? now - prev : null, color: vizCat(i) };
  });

  host.innerHTML =
    vizCardHtml({
      title: "National pump prices",
      subtitle: `KES per unit · ${dates.length} price period${dates.length === 1 ? "" : "s"}`,
      legend: vizLegendHtml(series.map((s) => ({ label: s.label, color: s.color }))),
      body: vizCanvasHtml("insFuelTrend", 190),
      cls: "viz-card--wide",
    }) +
    vizCardHtml({
      title: "Current prices",
      subtitle: "Change vs the previous period",
      body: `<div class="viz-stat-list">${latest
        .map(
          (l) => `<div class="viz-stat-row"><span class="viz-meter-label"><span class="viz-legend-swatch" style="background:${l.color}"></span>${escapeHtml(l.label)}</span>
            <span class="viz-stat-num">${l.now == null ? "—" : "KES " + l.now.toFixed(2)}${
              l.delta == null || l.delta === 0
                ? ""
                : ` <small class="viz-delta ${l.delta > 0 ? "up" : "down"}">${l.delta > 0 ? "▲" : "▼"} ${Math.abs(l.delta).toFixed(2)}</small>`
            }</span></div>`,
        )
        .join("")}</div>`,
    });
  vizLine(document.getElementById("insFuelTrend"), {
    labels: dates.map((d) => fmtDate(d)),
    series,
    yFormat: (v) => v,
    valueFormat: (v) => (v == null ? "—" : "KES " + Number(v).toFixed(2)),
  });
  // Prices sit far from zero: don't force the axis to start there.
  const ch = Chart.getChart(document.getElementById("insFuelTrend"));
  if (ch) {
    ch.options.scales.y.beginAtZero = false;
    ch.options.spanGaps = true;
    ch.update();
  }
}
