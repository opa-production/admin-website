// js/pages/dashboard-home.js — the overview page.
// Classic script (not a module): top-level functions and vars are global by design.
//
// Charts (all drawn with js/core/charts.js so they match every other page):
//   • Bookings over time   — area, bookings created per day (30 days)
//   • Car verification     — donut of verified / awaiting / denied, total in the hole
//   • Booking outcomes     — stacked bars per day: successful vs each kind of cancel
//   • KYC verified users   — two lines, verified hosts vs verified clients
//   • Revenue              — stacked bars per month, cars vs chauffeur hires
//   • Needs attention      — every queue waiting on an admin (sidebar badge counts)
//   • B2B subscriptions    — bars, plan payments collected per month
//   • Community            — donut, hosts and clients by account state
//   • Chauffeur hires      — bars, completed trips per month
// Revenue-backed cards hide themselves for roles that can't read revenue.

const DASH_TREND_DAYS = 30;

// Normalize the kyc-trends response (an array of { date, verified, pending }).
function normalizeKycSeries(rows) {
  const safe = Array.isArray(rows) ? rows : [];
  const last = safe[safe.length - 1] || { verified: 0, pending: 0 };
  return {
    labels: safe.map((r) => formatBookingDateLabel(r.date)),
    verified_series: safe.map((r) => r.verified || 0),
    pending_series: safe.map((r) => r.pending || 0),
    verified_now: last.verified || 0,
    pending_now: last.pending || 0,
  };
}

// Overview skeletons. The stat grid and every chart card are stood in for
// while the requests are in flight; see js/core/skeletons.js.
function showDashboardSkeleton() {
  const statsGrid = document.getElementById("statsGrid");
  if (statsGrid) {
    statsGrid.setAttribute("aria-busy", "true");
    statsGrid.innerHTML = skStatCards(4);
  }
  skShowCharts("#dashboardPage");
}

function hideDashboardSkeleton() {
  document.getElementById("statsGrid")?.removeAttribute("aria-busy");
  skHideCharts("#dashboardPage");
}


function dashTile({ label, value, sub }) {
  return `
    <div class="stat-card">
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
        <div class="stat-subvalue">${sub}</div>
    </div>`;
}

// Load dashboard
async function loadDashboard() {
  const statsGrid = document.getElementById("statsGrid");

  showDashboardSkeleton();

  try {
    const [stats, kyc, bookingTrends, b2b, revenue] = await Promise.all([
      api.getDashboardStats(),
      api.getKycTrends().catch((err) => {
        console.error("Failed to load KYC trends:", err);
        return { hosts: [], clients: [] };
      }),
      api.getBookingTrends(DASH_TREND_DAYS).catch((err) => {
        console.error("Failed to load booking trends:", err);
        return null;
      }),
      api.getB2BRevenue({ months: 6, payments_limit: 1 }).catch(() => null),
      // Not every role may read revenue; those cards just hide.
      api.getRevenueStats().catch(() => null),
    ]);

    hideDashboardSkeleton();

    const hostsK = normalizeKycSeries(kyc.hosts);
    const clientsK = normalizeKycSeries(kyc.clients);
    const fmt = (n) => (Number(n) || 0).toLocaleString();

    statsGrid.innerHTML =
      dashTile({
        label: "Hosts",
        value: fmt(stats.total_hosts),
        sub: `${fmt(stats.active_hosts)} active · ${fmt(stats.inactive_hosts)} inactive`,
      }) +
      dashTile({
        label: "Clients",
        value: fmt(stats.total_clients),
        sub: `${fmt(stats.active_clients)} active · ${fmt(stats.inactive_clients)} inactive`,
      }) +
      dashTile({
        label: "Cars",
        value: fmt(stats.total_cars),
        sub: `${fmt(stats.visible_cars)} visible · ${fmt(stats.hidden_cars)} hidden`,
      }) +
      dashTile({
        label: "Awaiting verification",
        value: fmt(stats.cars_awaiting_verification),
        sub: `${fmt(stats.verified_cars)} verified · ${fmt(stats.rejected_cars)} rejected`,
      });

    createVerificationStatusChart(stats);
    createKycGrowthChart(hostsK, clientsK);
    if (bookingTrends) {
      createBookingOutcomesChart(normalizeBookingOutcomes(bookingTrends));
      createBookingsVolumeChart(normalizeBookingsTrend(bookingTrends));
    }
    createOverviewRevenue(revenue);
    createOverviewB2B(b2b);
    createOverviewChauffeurs(revenue);
    createOverviewUsers(stats);
    renderOverviewQueue();
  } catch (error) {
    console.error("Error loading dashboard:", error);
    hideDashboardSkeleton();
    statsGrid.innerHTML =
      '<div class="empty-state">Error loading statistics</div>';
  }
}

// ---------------------------------------------------------------------------
// KYC verified users — verified hosts vs verified clients on one count axis.
// ---------------------------------------------------------------------------
function createKycGrowthChart(hosts, clients) {
  const canvas = document.getElementById("kycGrowthChart");
  if (!canvas) return;
  const labels = hosts.labels.length >= clients.labels.length ? hosts.labels : clients.labels;
  const series = [
    { label: "Hosts", data: hosts.verified_series, color: vizCat(0) },
    { label: "Clients", data: clients.verified_series, color: vizCat(2) },
  ];
  vizLine(canvas, { labels, series });

  const legend = document.getElementById("kycGrowthLegend");
  if (legend) {
    legend.innerHTML = vizLegendHtml([
      { label: "Hosts", color: vizCat(0), value: hosts.verified_now.toLocaleString() },
      { label: "Clients", color: vizCat(2), value: clients.verified_now.toLocaleString() },
    ]);
  }
  const subtitle = document.getElementById("kycGrowthSubtitle");
  if (subtitle) {
    const pending = hosts.pending_now + clients.pending_now;
    subtitle.textContent = `Verified over time · ${pending.toLocaleString()} still pending`;
  }
}

// ---------------------------------------------------------------------------
// Car verification — donut, status colours, total in the hole.
// ---------------------------------------------------------------------------
function createVerificationStatusChart(stats) {
  const canvas = document.getElementById("verificationStatusChart");
  if (!canvas) return;

  const series = [
    { label: "Verified", value: stats.verified_cars || 0, color: VIZ_STATUS.good },
    { label: "Awaiting", value: stats.cars_awaiting_verification || 0, color: VIZ_STATUS.warning },
    { label: "Denied", value: stats.rejected_cars || 0, color: VIZ_STATUS.critical },
  ];
  const total = series.reduce((a, s) => a + s.value, 0);

  vizDonut(canvas, {
    labels: series.map((s) => s.label),
    values: series.map((s) => s.value),
    colors: series.map((s) => s.color),
    centerLabel: "Cars",
    centerValue: total.toLocaleString(),
  });

  const legendEl = document.getElementById("verificationLegend");
  if (legendEl) {
    legendEl.innerHTML = vizLegendHtml(
      series.map((s) => ({
        label: s.label,
        color: s.color,
        value: `${s.value.toLocaleString()} · ${total ? Math.round((s.value / total) * 100) : 0}%`,
      })),
    );
  }
}

// ---------------------------------------------------------------------------
// Booking analytics — backed by GET /admin/dashboard/booking-trends?days=N.
// Response shape: { outcomes: [{date, successful, cancelled_by_host,
// cancelled_by_client}], trend: [{date, bookings}], totals: {...} }
// (insights.js reuses these helpers for the Bookings page.)
// ---------------------------------------------------------------------------
function formatBookingDateLabel(value) {
  const d = new Date(value);
  if (isNaN(d)) return value;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function normalizeBookingOutcomes(resp) {
  const outcomes = Array.isArray(resp?.outcomes) ? resp.outcomes : [];
  const totals = resp?.totals || {};
  return {
    labels: outcomes.map((o) => formatBookingDateLabel(o.date)),
    successful: outcomes.map((o) => o.successful || 0),
    cancelledByHost: outcomes.map((o) => o.cancelled_by_host || 0),
    cancelledByClient: outcomes.map((o) => o.cancelled_by_client || 0),
    totalSuccessful: totals.successful || 0,
    totalCancelledByHost: totals.cancelled_by_host || 0,
    totalCancelledByClient: totals.cancelled_by_client || 0,
    days: resp?.days || outcomes.length,
  };
}

function normalizeBookingsTrend(resp) {
  const trend = Array.isArray(resp?.trend) ? resp.trend : [];
  const totals = resp?.totals || {};
  return {
    labels: trend.map((t) => formatBookingDateLabel(t.date)),
    totals: trend.map((t) => t.bookings || 0),
    totalCreated: totals.bookings_created || 0,
    days: resp?.days || trend.length,
  };
}

function createBookingOutcomesChart(data) {
  const canvas = document.getElementById("bookingOutcomesChart");
  if (!canvas) return;
  const series = [
    { label: "Successful", data: data.successful, color: VIZ_STATUS.good },
    { label: "Cancelled by client", data: data.cancelledByClient, color: VIZ_STATUS.warning },
    { label: "Cancelled by host", data: data.cancelledByHost, color: VIZ_STATUS.critical },
  ];
  vizBar(canvas, {
    labels: data.labels,
    series,
    stacked: true,
    maxBar: 12,
    footer: (items) => `Total: ${items.reduce((s, i) => s + (i.raw || 0), 0)}`,
  });

  const legendEl = document.getElementById("bookingOutcomesLegend");
  if (legendEl) {
    legendEl.innerHTML = vizLegendHtml(series.map((s) => ({ label: s.label, color: s.color })));
  }

  const subtitle = document.getElementById("bookingOutcomesSubtitle");
  if (subtitle) {
    const success = data.totalSuccessful || 0;
    const cancels = (data.totalCancelledByHost || 0) + (data.totalCancelledByClient || 0);
    const denom = success + cancels;
    const cancelRate = denom > 0 ? Math.round((cancels / denom) * 100) : 0;
    subtitle.textContent = `Last ${data.days} days · ${success.toLocaleString()} successful · ${cancelRate}% cancel rate`;
  }
}

function createBookingsVolumeChart(data) {
  const canvas = document.getElementById("bookingsVolumeChart");
  if (!canvas) return;
  vizLine(canvas, {
    labels: data.labels,
    series: [{ label: "Bookings", data: data.totals, color: vizCat(0) }],
  });

  const subtitle = document.getElementById("bookingsVolumeSubtitle");
  if (subtitle) {
    const total = data.totalCreated || data.totals.reduce((a, b) => a + b, 0);
    const today = data.totals[data.totals.length - 1] || 0;
    subtitle.innerHTML = `<span class="viz-hero">${total.toLocaleString()}</span> created in the last ${data.days} days · ${today} today`;
  }
  const pill = document.getElementById("bookingsVolumePill");
  if (pill) pill.textContent = `${data.days} days`;
}

// ---------------------------------------------------------------------------
// Overview extras
// ---------------------------------------------------------------------------

function createOverviewRevenue(data) {
  const card = document.getElementById("overviewRevenueCard");
  if (!data) {
    // No access (or no backend support): don't leave empty cards behind.
    if (card) card.style.display = "none";
    return;
  }
  if (card) card.style.display = "";
  const monthly = data.monthly_breakdown || [];
  const labels = monthly.map((m) => m.label);
  const series = [
    { label: "Car bookings", data: monthly.map((m) => m.commission || 0), color: vizCat(0) },
    { label: "Chauffeur hires", data: monthly.map((m) => m.chauffeur_commission || 0), color: vizCat(1) },
  ];
  vizBar(document.getElementById("overviewRevenueChart"), {
    labels,
    series,
    stacked: true,
    maxBar: 30,
    yFormat: (v) => vizShort(v),
    valueFormat: vizKes,
    footer: (items) => `Revenue: ${vizKes(items.reduce((a, i) => a + (i.raw || 0), 0))}`,
  });
  const total = data.total_revenue ?? data.commission ?? 0;
  const sub = document.getElementById("overviewRevenueSubtitle");
  if (sub) sub.innerHTML = `<span class="viz-hero money-in">${vizKesShort(total)}</span> earned all time`;
  const legend = document.getElementById("overviewRevenueLegend");
  if (legend) legend.innerHTML = vizLegendHtml(series.map((x) => ({ label: x.label, color: x.color })));

}

// B2B subscriptions: plan payments collected per month (GET /admin/b2b/revenue).
function createOverviewB2B(data) {
  const card = document.getElementById("overviewB2BCard");
  if (!data) {
    if (card) card.style.display = "none";
    return;
  }
  if (card) card.style.display = "";
  const monthly = data.monthly || [];
  const t = data.totals || {};
  const subs = data.subscribers || {};
  vizBar(document.getElementById("overviewB2BChart"), {
    labels: monthly.map((m) => m.label),
    series: [{ label: "Collected", data: monthly.map((m) => m.amount || 0), color: vizCat(6) }],
    maxBar: 26,
    yFormat: (v) => vizShort(v),
    valueFormat: vizKes,
  });
  const sub = document.getElementById("overviewB2BSubtitle");
  if (sub) sub.innerHTML = `<span class="viz-hero money-in">${vizKesShort(t.all_time)}</span> collected all time`;
  const legend = document.getElementById("overviewB2BLegend");
  if (legend) {
    legend.innerHTML = `<span class="viz-legend-item">Paying<b>${(subs.fleet_paid || 0).toLocaleString()} of ${(subs.active_workspaces || 0).toLocaleString()}</b></span>
      <span class="viz-legend-item">Run rate<b>${vizKesShort(data.mrr)}/mo</b></span>`;
  }
}

// Chauffeur hires: completed trips per month, with our commission in the
// subtitle and tooltip (trips and KES are different units, so one series).
function createOverviewChauffeurs(data) {
  const card = document.getElementById("overviewChauffeurCard");
  if (!data) {
    if (card) card.style.display = "none";
    return;
  }
  if (card) card.style.display = "";
  const monthly = data.monthly_breakdown || [];
  const hires = data.chauffeurs || { commission: 0, trips: 0 };
  const chart = vizBar(document.getElementById("overviewChauffeurChart"), {
    labels: monthly.map((m) => m.label),
    series: [{ label: "Completed trips", data: monthly.map((m) => m.chauffeur_trips || 0), color: vizCat(1) }],
    maxBar: 26,
  });
  if (chart) {
    chart.options.plugins.tooltip.callbacks.footer = (items) => {
      const m = monthly[items[0]?.dataIndex] || {};
      return `Commission ${vizKes(m.chauffeur_commission)} · trip value ${vizKes(m.chauffeur_gross)}`;
    };
  }
  const sub = document.getElementById("overviewChauffeurSubtitle");
  if (sub) {
    sub.innerHTML = `<span class="viz-hero">${(hires.trips || 0).toLocaleString()}</span> trips · ${vizKesShort(hires.commission)} commission`;
  }
  const legend = document.getElementById("overviewChauffeurLegend");
  if (legend) {
    const fill = () => {
      const n = (k) => Number(navBadgeCounts[k] || 0);
      legend.innerHTML = `<span class="viz-legend-item">Applications waiting<b>${n("chauffeur-applications")}</b></span>
        <span class="viz-legend-item">Payouts processing<b>${n("chauffeur-withdrawals")}</b></span>`;
    };
    fill();
    navBadgesReady.then(fill, fill);
  }
}

function createOverviewUsers(stats) {
  const items = [
    { label: "Active hosts", value: stats.active_hosts || 0, color: vizCat(0) },
    { label: "Active clients", value: stats.active_clients || 0, color: vizCat(2) },
    { label: "Inactive", value: (stats.inactive_hosts || 0) + (stats.inactive_clients || 0), color: vizChrome().muted },
  ];
  const total = items.reduce((a, i) => a + i.value, 0);
  vizDonut(document.getElementById("overviewUsersChart"), {
    labels: items.map((i) => i.label),
    values: items.map((i) => i.value),
    colors: items.map((i) => i.color),
    centerLabel: "Users",
    centerValue: vizShort(total),
  });
  const legend = document.getElementById("overviewUsersLegend");
  if (legend) {
    legend.innerHTML = vizLegendHtml(items.map((i) => ({ label: i.label, color: i.color, value: i.value.toLocaleString() })));
  }
}

// Every queue the sidebar badges count, biggest first. Rows open their page.
async function renderOverviewQueue() {
  const el = document.getElementById("overviewQueue");
  if (!el) return;
  if (!el.querySelector(".overview-queue-row")) {
    el.innerHTML = ["46%", "38%", "52%", "34%", "44%", "40%"]
      .map(
        (w, i) => `<div class="overview-queue-row skeleton" aria-hidden="true">
        <span class="overview-queue-label">${skText(w)}</span>
        <span class="overview-queue-track"><span class="sk-track" style="width:${90 - i * 12}%"></span></span>
        <span class="overview-queue-num">${skText("22px")}</span>
      </div>`,
      )
      .join("");
  }
  try {
    await navBadgesReady;
  } catch (e) {
    /* counts that failed are simply missing */
  }
  if (currentDashboardPage !== "dashboard") return;
  const labelOf = (page) => {
    const item = NAV_ITEMS.find((i) => i.page === page);
    if (!item) return page;
    const group = item.group && NAV_GROUPS[item.group];
    return group && !["marketplace", "payments", "growth", "trust", "content"].includes(item.group)
      ? `${group.label} · ${item.label}`
      : item.label;
  };
  const visible = (page) => {
    const nav = document.querySelector(`.nav-item[data-page="${page}"]`);
    return nav && nav.style.display !== "none";
  };
  const rows = Object.entries(navBadgeCounts)
    .filter(([page, n]) => n > 0 && visible(page))
    .sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((a, r) => a + r[1], 0);
  const sub = document.getElementById("overviewQueueSubtitle");
  if (sub) sub.innerHTML = total ? `<span class="viz-hero">${total.toLocaleString()}</span> items waiting on an admin` : "Items waiting on an admin";
  if (!rows.length) {
    el.innerHTML = '<div class="overview-queue-empty">All clear — nothing is waiting.</div>';
    return;
  }
  const max = rows[0][1];
  el.innerHTML = rows
    .slice(0, 6)
    .map(
      ([page, n]) => `<button type="button" class="overview-queue-row" onclick="loadPage('${page}')">
        <span class="overview-queue-label">${escapeHtml(labelOf(page))}</span>
        <span class="overview-queue-track"><span style="width:${Math.max(4, Math.round((n / max) * 100))}%"></span></span>
        <span class="overview-queue-num">${n > 99 ? "99+" : n}</span>
      </button>`,
    )
    .join("");
}
