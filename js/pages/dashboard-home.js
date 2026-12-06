// js/pages/dashboard-home.js — the overview page.
// Classic script (not a module): top-level functions and vars are global by design.
//
// Charts (all drawn with js/core/charts.js so they match every other page):
//   • Bookings over time   — area, bookings created per day (30 days)
//   • Car verification     — donut of verified / awaiting / denied, total in the hole
//   • Booking outcomes     — stacked bars per day: successful vs each kind of cancel
//   • KYC verified users   — two lines, verified hosts vs verified clients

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

const DASH_TILE_ICONS = {
  hosts: '<circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-6 8-6s8 2 8 6"></path>',
  clients: '<circle cx="9" cy="8" r="3.2"></circle><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"></path><path d="M16 5.2a3.2 3.2 0 0 1 0 6.1"></path><path d="M17 14.5c2.4.5 4 2.2 4 4.5"></path>',
  cars: '<path d="M3 13l2-5a2 2 0 0 1 1.9-1.3h10.2A2 2 0 0 1 19 8l2 5"></path><path d="M3 13h18v4a1 1 0 0 1-1 1h-1a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H4a1 1 0 0 1-1-1z"></path>',
  queue: '<circle cx="12" cy="12" r="9"></circle><polyline points="12 7 12 12 15 14"></polyline>',
};

function dashTile({ label, value, sub, icon, tone, spark, sparkColor }) {
  return `
    <div class="stat-card stat-card--${tone}">
        <div class="stat-card-top">
            <span class="stat-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DASH_TILE_ICONS[icon]}</svg></span>
            ${spark ? vizSparkHtml(spark, sparkColor) : ""}
        </div>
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
    const [stats, kyc, bookingTrends] = await Promise.all([
      api.getDashboardStats(),
      api.getKycTrends().catch((err) => {
        console.error("Failed to load KYC trends:", err);
        return { hosts: [], clients: [] };
      }),
      api.getBookingTrends(DASH_TREND_DAYS).catch((err) => {
        console.error("Failed to load booking trends:", err);
        return null;
      }),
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
        icon: "hosts",
        tone: "blue",
        spark: hostsK.verified_series.slice(-14),
        sparkColor: vizCat(0),
      }) +
      dashTile({
        label: "Clients",
        value: fmt(stats.total_clients),
        sub: `${fmt(stats.active_clients)} active · ${fmt(stats.inactive_clients)} inactive`,
        icon: "clients",
        tone: "green",
        spark: clientsK.verified_series.slice(-14),
        sparkColor: vizCat(2),
      }) +
      dashTile({
        label: "Cars",
        value: fmt(stats.total_cars),
        sub: `${fmt(stats.visible_cars)} visible · ${fmt(stats.hidden_cars)} hidden`,
        icon: "cars",
        tone: "violet",
      }) +
      dashTile({
        label: "Awaiting verification",
        value: fmt(stats.cars_awaiting_verification),
        sub: `${fmt(stats.verified_cars)} verified · ${fmt(stats.rejected_cars)} rejected`,
        icon: "queue",
        tone: "amber",
      });

    createVerificationStatusChart(stats);
    createKycGrowthChart(hostsK, clientsK);
    if (bookingTrends) {
      createBookingOutcomesChart(normalizeBookingOutcomes(bookingTrends));
      createBookingsVolumeChart(normalizeBookingsTrend(bookingTrends));
    }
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
