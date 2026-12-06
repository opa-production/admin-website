// js/pages/revenue.js — extracted from dashboard.js during the per-page refactor.
// Classic script (not a module): top-level functions and vars are global by design.
//
// The charts are intentionally distinct (no two show the same series):
//   1. revenueTrendChart    — stacked bars: OUR revenue per month by source (cars, chauffeurs)
//   1b. chauffeurIncomeChart — area + dashed line: chauffeur commission vs trip value
//   2. cashFlowChart        — stacked area: processed cash = host payout + commission
//   3. bookingVolumeChart   — bars: paid bookings per month
//   4. revenueSplitChart    — donut: all-time commission vs host payout (total in the hole)
// All are drawn by js/core/charts.js.
//
// All numbers come straight from the ledger via the backend (no hardcoded
// commission rate), so every chart reconciles with the KPI cards above.

// Shared currency formatter (KES, no decimals). b2b-revenue.js uses it too.
const revFmt = (n) =>
  (n || 0).toLocaleString("en-KE", {
    style: "currency",
    currency: "KES",
    maximumFractionDigits: 0,
  });

const revShort = (v) => vizShort(v);

// Revenue skeletons: four stat tiles plus a plot placeholder in each of the
// page's chart cards. See js/core/skeletons.js.
function showRevenueSkeleton() {
  const statsGrid = document.getElementById("revenueStatsGrid");
  if (statsGrid) {
    statsGrid.setAttribute("aria-busy", "true");
    statsGrid.innerHTML = skStatCards(4);
  }
  skShowCharts("#revenuePage");
}

function hideRevenueSkeleton() {
  document.getElementById("revenueStatsGrid")?.removeAttribute("aria-busy");
  skHideCharts("#revenuePage");
}

// Load revenue page
async function loadRevenue() {
  const statsGrid = document.getElementById("revenueStatsGrid");
  if (!statsGrid) return;

  showRevenueSkeleton();

  try {
    const data = await api.getRevenueStats();

    // Older backends send no chauffeur figures: fall back to car commission.
    const hires = data.chauffeurs || { commission: 0, trips: 0 };
    const totalRevenue = data.total_revenue ?? data.commission;

    const ratePct = ((data.commission_rate || 0) * 100).toFixed(
      (data.commission_rate || 0) * 100 % 1 ? 1 : 0
    );

    statsGrid.innerHTML = `
            <div class="stat-card stat-card--muted">
                <div class="stat-label">Processed Cash</div>
                <div class="stat-value money-in">${revFmt(data.money_in)}</div>
                <div class="stat-subvalue">Total handled — not revenue</div>
            </div>
            <div class="stat-card stat-card--revenue">
                <div class="stat-label">Revenue</div>
                <div class="stat-value money-in">${revFmt(totalRevenue)}</div>
                <div class="stat-subvalue">Cars ${revFmt(data.commission)} · Chauffeurs ${revFmt(hires.commission)}</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Host Payout</div>
                <div class="stat-value money-out">${revFmt(data.host_payout)}</div>
                <div class="stat-subvalue">Paid out to hosts</div>
            </div>
            <div class="stat-card">
                <div class="stat-label">Paid Bookings</div>
                <div class="stat-value">${(data.paid_bookings_count || 0).toLocaleString()}</div>
                <div class="stat-subvalue">Car bookings · ${ratePct}% platform fee</div>
            </div>
        `;

    hideRevenueSkeleton();

    createRevenueTrendChart(data);
    createChauffeurIncomeChart(data);
    createCashFlowChart(data);
    createBookingVolumeChart(data);
    createRevenueSplitChart(data);
    loadRevenueRecent();
  } catch (error) {
    console.error("Error loading revenue:", error);
    hideRevenueSkeleton();
    statsGrid.innerHTML = `<div class="empty-state">Error loading revenue: ${error.message}</div>`;
  }
}

// 1. Revenue over time — stacked bars per month: car commission + chauffeur
// commission. The bar height is our total revenue; the tooltip footer sums it.
function createRevenueTrendChart(data) {
  const canvas = document.getElementById("revenueTrendChart");
  if (!canvas) return;
  const monthly = data.monthly_breakdown || [];
  const series = [
    { label: "Car bookings", data: monthly.map((m) => m.commission || 0), color: vizCat(0) },
    { label: "Chauffeur hires", data: monthly.map((m) => m.chauffeur_commission || 0), color: vizCat(1) },
  ];
  vizBar(canvas, {
    labels: monthly.map((m) => m.label),
    series,
    stacked: true,
    maxBar: 34,
    yFormat: (v) => vizShort(v),
    valueFormat: revFmt,
    footer: (items) => `Revenue: ${revFmt(items.reduce((s, i) => s + (i.raw || 0), 0))}`,
  });
  const legend = document.getElementById("revenueTrendLegend");
  if (legend) {
    const hires = data.chauffeurs || {};
    legend.innerHTML = vizLegendHtml([
      { label: "Car bookings", color: vizCat(0), value: revFmt(data.commission) },
      { label: "Chauffeur hires", color: vizCat(1), value: revFmt(hires.commission) },
    ]);
  }
}

// 1b. Chauffeur income — our commission on hires (area) against the trip
// value renters paid (dashed line), per month. Same unit, one axis.
function createChauffeurIncomeChart(data) {
  const canvas = document.getElementById("chauffeurIncomeChart");
  if (!canvas) return;
  const hires = data.chauffeurs || { commission: 0, trips: 0 };
  const pill = document.getElementById("chauffeurIncomePill");
  if (pill) {
    pill.textContent = `${revFmt(hires.commission)} · ${hires.trips} trip${hires.trips === 1 ? "" : "s"}`;
  }
  const monthly = data.monthly_breakdown || [];
  const series = [
    { label: "Our commission", data: monthly.map((m) => m.chauffeur_commission || 0), color: vizCat(1) },
    { label: "Trip value", data: monthly.map((m) => m.chauffeur_gross || 0), color: vizChrome().muted, dashed: true, fill: false },
  ];
  vizLine(canvas, {
    labels: monthly.map((m) => m.label),
    series,
    yFormat: (v) => vizShort(v),
    valueFormat: revFmt,
    footer: (items) => {
      const trips = monthly[items[0]?.dataIndex]?.chauffeur_trips || 0;
      return `${trips} completed trip${trips === 1 ? "" : "s"}`;
    },
  });
  const legend = document.getElementById("chauffeurIncomeLegend");
  if (legend) legend.innerHTML = vizLegendHtml(series.map((s) => ({ label: s.label, color: s.color })));
}

// 2. Cash flow — car booking cash per month as a stacked area: what hosts
// were paid underneath, our commission on top. The top edge is processed cash.
function createCashFlowChart(data) {
  const canvas = document.getElementById("cashFlowChart");
  if (!canvas) return;
  const monthly = data.monthly_breakdown || [];
  const series = [
    { label: "Host payout", data: monthly.map((m) => m.host_payout || 0), color: vizMoneyColor("out") },
    { label: "Our commission", data: monthly.map((m) => m.commission || 0), color: vizMoneyColor("in") },
  ];
  vizLine(canvas, {
    labels: monthly.map((m) => m.label),
    series,
    stacked: true,
    yFormat: (v) => vizShort(v),
    valueFormat: revFmt,
    footer: (items) => `Processed: ${revFmt(items.reduce((s, i) => s + (i.raw || 0), 0))}`,
  });
  const legend = document.getElementById("cashFlowLegend");
  if (legend) legend.innerHTML = vizLegendHtml(series.map((s) => ({ label: s.label, color: s.color })));
}

// 3. Booking volume — paid car bookings per month.
function createBookingVolumeChart(data) {
  const canvas = document.getElementById("bookingVolumeChart");
  if (!canvas) return;
  const monthly = data.monthly_breakdown || [];
  vizBar(canvas, {
    labels: monthly.map((m) => m.label),
    series: [{ label: "Paid bookings", data: monthly.map((m) => m.booking_count || 0), color: vizCat(2) }],
    maxBar: 30,
  });
}

// 4. Where the money goes — all-time car booking cash: commission vs payout.
function createRevenueSplitChart(data) {
  const canvas = document.getElementById("revenueSplitChart");
  if (!canvas) return;
  const commission = data.commission || 0;
  const hostPayout = data.host_payout || 0;
  const total = commission + hostPayout;
  const items = [
    { label: "Our commission", value: commission, color: vizMoneyColor("in") },
    { label: "Host payout", value: hostPayout, color: vizMoneyColor("out") },
  ];
  vizDonut(canvas, {
    labels: items.map((i) => i.label),
    values: items.map((i) => i.value),
    colors: items.map((i) => i.color),
    centerLabel: "Processed",
    centerValue: "KES " + vizShort(total),
    valueFormat: revFmt,
  });
  const legend = document.getElementById("revenueSplitLegend");
  if (legend) {
    legend.innerHTML = vizLegendHtml(
      items.map((i) => ({ label: i.label, color: i.color, value: `${total ? Math.round((i.value / total) * 100) : 0}%` })),
    );
  }
}

// ------------------------------------------------- Recent transactions ----
// The five latest pieces of money in, merged from the three places revenue
// comes from: paid car bookings, paid chauffeur hires and B2B plan payments.
// Each source is optional — a role that can't read one simply skips it.
const REVENUE_RECENT_COLUMNS = ["Date", "Source", "Details", "Amount", "Status"];
const REVENUE_PAID_BOOKING = ["confirmed", "active", "completed"];

async function loadRevenueRecent() {
  const el = document.getElementById("revenueRecentContent");
  if (!el) return;
  el.innerHTML = skTable(REVENUE_RECENT_COLUMNS, 5);

  const [bookings, hires, b2b] = await Promise.all([
    api.getBookings({ page: 1, limit: 20 }).catch(() => null),
    api.getChauffeurBookings({ skip: 0, limit: 20 }).catch(() => null),
    api.getB2BRevenue({ months: 1, payments_limit: 5 }).catch(() => null),
  ]);

  const rows = [];
  ((bookings && bookings.bookings) || [])
    .filter((b) => REVENUE_PAID_BOOKING.includes(String(b.status || "").toLowerCase()))
    .forEach((b) =>
      rows.push({
        at: b.created_at || b.start_date,
        source: "Car booking",
        tone: 0,
        detail: [b.car_name || b.car_model, b.client_name].filter(Boolean).join(" · ") || `Booking #${b.id}`,
        amount: b.total_price,
        status: b.status,
      }),
    );
  (Array.isArray(hires) ? hires : (hires && hires.items) || [])
    .filter((h) => String(h.payment_status || "").toLowerCase() === "paid")
    .forEach((h) =>
      rows.push({
        at: h.created_at || h.start,
        source: "Chauffeur hire",
        tone: 1,
        detail: [h.chauffeur && (h.chauffeur.name || h.chauffeur.full_name || h.chauffeur), h.client_name]
          .filter((x) => typeof x === "string" && x)
          .join(" · ") || `Hire #${h.id}`,
        amount: h.amount_paid || h.total,
        status: h.status,
      }),
    );
  ((b2b && b2b.recent_payments) || []).forEach((p) =>
    rows.push({
      at: p.paid_at,
      source: "B2B plan",
      tone: 6,
      detail: [p.business_name, p.title].filter(Boolean).join(" · "),
      amount: p.amount,
      status: "paid",
    }),
  );

  const recent = rows
    .filter((r) => r.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 5);

  if (!recent.length) {
    el.innerHTML = '<div class="empty-state">No transactions yet.</div>';
    return;
  }
  el.innerHTML = `
    <div class="table-container">
      <table>
        <thead><tr>${REVENUE_RECENT_COLUMNS.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
        <tbody>
          ${recent
            .map(
              (r) => `<tr>
              <td>${fmtDateTime(r.at)}</td>
              <td><span class="revenue-source"><i style="background:${vizCat(r.tone)}"></i>${r.source}</span></td>
              <td>${escapeHtml(r.detail)}</td>
              <td><strong class="money-in">${revFmt(r.amount)}</strong></td>
              <td><span class="status-badge ${escapeHtmlAttr(String(r.status || "").toLowerCase())}">${escapeHtml(vizLabel(r.status || ""))}</span></td>
            </tr>`,
            )
            .join("")}
        </tbody>
      </table>
    </div>`;
}
