// js/core/charts.js — one visual system for every chart in the dashboard.
// Classic script (not a module): top-level functions are global by design.
//
// Every chart goes through these builders so they all read alike: thin 2px
// lines, 4px rounded bar ends, a 2px surface gap between stacked fills,
// recessive grid, a hover tooltip on every mark, and colours picked by the
// job they do:
//   • categorical  — fixed slot order, never cycled (VIZ_CAT_*)
//   • status       — good / warning / serious / critical, reserved for state
// The categorical slots are the validated reference palette (CVD-checked in
// both modes, adjacent pairs). Dark mode uses its own stepped values, not a flip.
//
// Charts paint to canvas, so they don't follow a theme change on their own;
// app.js re-renders the open page on `adminthemechange`.

const VIZ_CAT_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const VIZ_CAT_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
const VIZ_STATUS = { good: "#0ca30c", warning: "#fab219", serious: "#ec835a", critical: "#d03b3b" };
const VIZ_FONT = '"Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

function vizDark() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

// Categorical slot i (0-based). Past the eighth slot the caller must fold
// into "Other" — we never generate a ninth hue.
function vizCat(i) {
  const p = vizDark() ? VIZ_CAT_DARK : VIZ_CAT_LIGHT;
  return p[Math.min(i, p.length - 1)];
}

function vizChrome() {
  const css = getComputedStyle(document.documentElement);
  const dark = vizDark();
  return {
    surface: css.getPropertyValue("--surface").trim() || (dark ? "#1e1e1d" : "#ffffff"),
    ink: dark ? "#f0efec" : "#161a23",
    ink2: dark ? "#c3c2b7" : "#52514e",
    muted: "#898781",
    grid: dark ? "#2c2c2a" : "#eceef2",
    baseline: dark ? "#383835" : "#d7d9e0",
    ring: dark ? "rgba(255,255,255,0.10)" : "rgba(11,11,11,0.08)",
  };
}

// Hex -> rgba, for area washes.
function vizAlpha(hex, a) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// ---------------------------------------------------------------------------
// Number formatting
// ---------------------------------------------------------------------------
function vizShort(v) {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const trim = (x) => x.toFixed(1).replace(/\.0$/, "");
  if (abs >= 1e9) return trim(n / 1e9) + "B";
  if (abs >= 1e6) return trim(n / 1e6) + "M";
  if (abs >= 1e3) return trim(n / 1e3) + "K";
  return String(Math.round(n * 100) / 100);
}

function vizKes(v) {
  return "KES " + (Math.round(Number(v) || 0)).toLocaleString("en-KE");
}

function vizKesShort(v) {
  return "KES " + vizShort(v);
}

// ---------------------------------------------------------------------------
// Status: which state a raw status string is, so approved/paid/verified are
// always "good", pending is always "warning", etc. Anything else is a plain
// category and takes a categorical slot.
// ---------------------------------------------------------------------------
const VIZ_STATUS_WORDS = {
  good: ["approved", "verified", "paid", "completed", "complete", "success", "successful", "resolved", "active", "published", "live", "accepted", "confirmed", "sent", "processed", "operational", "open_ok", "settled", "refunded", "visible", "enabled"],
  warning: ["pending", "awaiting", "processing", "in_review", "reviewing", "review", "received", "submitted", "requested", "draft", "queued", "upcoming", "investigating", "monitoring", "unanswered", "not_started", "pending_review", "scheduled"],
  serious: ["degraded", "partial", "escalated", "on_hold", "suspended", "inactive", "hidden", "disabled", "expired", "closed", "archived"],
  critical: ["rejected", "declined", "failed", "cancelled", "canceled", "denied", "reversed", "error", "outage", "major_outage", "blocked", "deleted", "fraud"],
};

function vizStatusTone(raw) {
  const key = String(raw == null ? "" : raw).toLowerCase().trim().replace(/[\s-]+/g, "_");
  for (const tone of Object.keys(VIZ_STATUS_WORDS)) {
    if (VIZ_STATUS_WORDS[tone].includes(key)) return tone;
  }
  if (/cancel/.test(key)) return "critical";
  if (/pend|await|wait/.test(key)) return "warning";
  return null;
}

// Colours for a list of status labels: a state word gets its status colour;
// everything else takes categorical slots in order.
function vizStatusColors(labels) {
  let slot = 0;
  const usedTones = new Set();
  return labels.map((l) => {
    const tone = vizStatusTone(l);
    if (tone && !usedTones.has(tone)) {
      usedTones.add(tone);
      return VIZ_STATUS[tone];
    }
    return vizCat(slot++);
  });
}

function vizLabel(raw) {
  if (raw === true) return "Yes";
  if (raw === false) return "No";
  if (raw == null || raw === "") return "Unknown";
  const s = String(raw).replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------------------
// Chart.js defaults + two small plugins (crosshair, donut centre text).
// ---------------------------------------------------------------------------
function vizApplyDefaults() {
  if (typeof Chart === "undefined") return;
  const c = vizChrome();
  Chart.defaults.font.family = VIZ_FONT;
  Chart.defaults.font.size = 11;
  Chart.defaults.color = c.muted;
  Chart.defaults.borderColor = c.grid;
  Chart.defaults.animation.duration = 600;
  Chart.defaults.animation.easing = "easeOutQuart";
  Chart.defaults.maintainAspectRatio = false;
  Chart.defaults.responsive = true;
  const tt = Chart.defaults.plugins.tooltip;
  tt.backgroundColor = c.surface;
  tt.titleColor = c.ink;
  tt.bodyColor = c.ink2;
  tt.footerColor = c.ink;
  tt.borderColor = c.ring;
  tt.borderWidth = 1;
  tt.padding = 10;
  tt.cornerRadius = 10;
  tt.boxPadding = 5;
  tt.usePointStyle = true;
  tt.titleFont = { family: VIZ_FONT, size: 12, weight: "700" };
  tt.bodyFont = { family: VIZ_FONT, size: 12, weight: "500" };
  tt.footerFont = { family: VIZ_FONT, size: 11, weight: "600" };
  tt.caretSize = 0;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.elements.point.pointStyle = "circle";
}

const vizCrosshairPlugin = {
  id: "vizCrosshair",
  afterDatasetsDraw(chart) {
    // Unset plugin options resolve to {}, so opt in with an explicit flag.
    if (!chart.options.plugins?.vizCrosshair?.enabled) return;
    const active = chart.tooltip?.getActiveElements?.() || [];
    if (!active.length) return;
    const x = active[0].element.x;
    const { top, bottom } = chart.chartArea;
    const ctx = chart.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.lineWidth = 1;
    ctx.strokeStyle = vizChrome().baseline;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.restore();
  },
};

const vizCenterPlugin = {
  id: "vizCenter",
  afterDraw(chart) {
    const o = chart.options.plugins?.vizCenter;
    if (!o || o.value == null) return;
    const meta = chart.getDatasetMeta(0);
    const arc = meta?.data?.[0];
    if (!arc) return;
    const { x, y } = arc;
    const c = vizChrome();
    const ctx = chart.ctx;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = c.ink;
    ctx.font = `700 ${o.size || 20}px ${VIZ_FONT}`;
    ctx.fillText(o.value, x, y - 7);
    ctx.fillStyle = c.muted;
    ctx.font = `600 11px ${VIZ_FONT}`;
    ctx.fillText(o.label || "", x, y + 13);
    ctx.restore();
  },
};

if (typeof Chart !== "undefined") {
  Chart.register(vizCrosshairPlugin, vizCenterPlugin);
  vizApplyDefaults();
  window.addEventListener("adminthemechange", vizApplyDefaults);
}

// Destroy whatever chart already lives on this canvas, so re-rendering a page
// never stacks two charts on one canvas.
function vizReset(canvas) {
  if (!canvas || typeof Chart === "undefined") return null;
  const existing = Chart.getChart(canvas);
  if (existing) existing.destroy();
  return canvas.getContext("2d");
}

function vizAxes({ yFormat, stacked, horizontal, xTicks } = {}) {
  const c = vizChrome();
  const value = {
    stacked: !!stacked,
    beginAtZero: true,
    border: { display: false },
    grid: { color: c.grid, drawTicks: false },
    ticks: {
      color: c.muted,
      padding: 8,
      maxTicksLimit: 5,
      precision: 0,
      callback: yFormat || ((v) => vizShort(v)),
    },
  };
  const cat = {
    stacked: !!stacked,
    border: { display: true, color: c.baseline },
    grid: { display: false },
    ticks: { color: c.muted, maxRotation: 0, autoSkipPadding: 14, padding: 6, ...(xTicks || {}) },
  };
  return horizontal ? { x: value, y: { ...cat, border: { display: false } } } : { x: cat, y: value };
}

// Soft vertical wash under a line, fading to nothing at the baseline.
function vizAreaFill(color, strength = 0.22) {
  return (ctx) => {
    const { chart } = ctx;
    const area = chart.chartArea;
    if (!area) return vizAlpha(color, strength / 2);
    const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
    g.addColorStop(0, vizAlpha(color, strength));
    g.addColorStop(1, vizAlpha(color, 0));
    return g;
  };
}

// Line / area chart. series: [{ label, data, color?, fill?, dashed? }]
function vizLine(canvas, { labels, series, yFormat, valueFormat, footer, stacked }) {
  const ctx = vizReset(canvas);
  if (!ctx) return null;
  const c = vizChrome();
  const fmt = valueFormat || ((v) => Number(v || 0).toLocaleString());
  return new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: series.map((s, i) => {
        const color = s.color || vizCat(i);
        return {
          label: s.label,
          data: s.data,
          borderColor: color,
          backgroundColor: s.fill === false ? "transparent" : vizAreaFill(color, series.length > 1 ? 0.14 : 0.24),
          fill: s.fill === false ? false : stacked ? (i === 0 ? "origin" : "-1") : "origin",
          borderWidth: 2,
          borderDash: s.dashed ? [5, 4] : undefined,
          tension: 0.35,
          cubicInterpolationMode: "monotone",
          pointRadius: 0,
          pointHitRadius: 12,
          pointHoverRadius: 5,
          pointHoverBackgroundColor: color,
          pointHoverBorderColor: c.surface,
          pointHoverBorderWidth: 2,
        };
      }),
    },
    options: {
      interaction: { intersect: false, mode: "index" },
      plugins: {
        vizCrosshair: { enabled: true },
        tooltip: {
          callbacks: {
            label: (it) => ` ${it.dataset.label}: ${fmt(it.raw)}`,
            ...(footer ? { footer } : {}),
          },
        },
      },
      scales: vizAxes({ yFormat, stacked }),
    },
  });
}

// Bar chart. series: [{ label, data, color? }]. Rounded 4px data-ends sit on
// the far end from the baseline; stacked segments keep a 2px surface gap.
function vizBar(canvas, { labels, series, stacked, horizontal, yFormat, valueFormat, footer, maxBar }) {
  const ctx = vizReset(canvas);
  if (!ctx) return null;
  const c = vizChrome();
  const fmt = valueFormat || ((v) => Number(v || 0).toLocaleString());
  return new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: series.map((s, i) => {
        const color = s.color || vizCat(i);
        return {
          label: s.label,
          data: s.data,
          backgroundColor: color,
          hoverBackgroundColor: color,
          borderColor: c.surface,
          borderWidth: stacked ? (horizontal ? { right: 2 } : { top: 2 }) : 0,
          borderRadius: 4,
          borderSkipped: "start",
          maxBarThickness: maxBar || 26,
          categoryPercentage: 0.72,
          barPercentage: stacked ? 0.9 : 0.86,
        };
      }),
    },
    options: {
      indexAxis: horizontal ? "y" : "x",
      interaction: { intersect: false, mode: "index" },
      plugins: {
        tooltip: {
          callbacks: {
            label: (it) => ` ${it.dataset.label}: ${fmt(it.raw)}`,
            ...(footer ? { footer } : {}),
          },
        },
      },
      scales: vizAxes({ yFormat, stacked, horizontal }),
    },
  });
}

// Donut with the total (or any headline) in the hole.
function vizDonut(canvas, { labels, values, colors, centerValue, centerLabel, valueFormat }) {
  const ctx = vizReset(canvas);
  if (!ctx) return null;
  const c = vizChrome();
  const total = values.reduce((a, b) => a + (Number(b) || 0), 0);
  const fmt = valueFormat || ((v) => Number(v || 0).toLocaleString());
  return new Chart(ctx, {
    type: "doughnut",
    data: {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors || labels.map((_, i) => vizCat(i)),
          borderColor: c.surface,
          borderWidth: 2,
          borderRadius: 6,
          spacing: 1,
          hoverOffset: 4,
        },
      ],
    },
    options: {
      cutout: "74%",
      layout: { padding: 6 },
      plugins: {
        vizCenter: { value: centerValue != null ? centerValue : vizShort(total), label: centerLabel || "Total" },
        tooltip: {
          callbacks: {
            label: (it) => {
              const pct = total ? Math.round((it.raw / total) * 100) : 0;
              return ` ${it.label}: ${fmt(it.raw)} (${pct}%)`;
            },
          },
        },
      },
    },
  });
}

// ---------------------------------------------------------------------------
// HTML pieces (no canvas): legends, breakdown meters, progress rings, tiles.
// ---------------------------------------------------------------------------
function vizLegendHtml(items) {
  return items
    .map(
      (it) =>
        `<span class="viz-legend-item"><span class="viz-legend-swatch" style="background:${it.color}"></span>${escapeHtml(it.label)}${
          it.value != null ? `<b>${escapeHtml(String(it.value))}</b>` : ""
        }</span>`,
    )
    .join("");
}

// Horizontal breakdown: one row per category with a rounded meter.
function vizMeterRowsHtml(items, { format } = {}) {
  const total = items.reduce((a, b) => a + (Number(b.value) || 0), 0);
  const max = Math.max(1, ...items.map((i) => Number(i.value) || 0));
  const fmt = format || ((v) => Number(v || 0).toLocaleString());
  return `<div class="viz-meters">${items
    .map((it) => {
      const v = Number(it.value) || 0;
      const pct = total ? Math.round((v / total) * 100) : 0;
      const w = Math.max(v > 0 ? 3 : 0, Math.round((v / max) * 100));
      return `<div class="viz-meter" title="${escapeHtml(it.label)}: ${fmt(v)} (${pct}%)">
          <div class="viz-meter-head"><span class="viz-meter-label"><span class="viz-legend-swatch" style="background:${it.color}"></span>${escapeHtml(it.label)}</span><span class="viz-meter-value">${fmt(v)} <small>${pct}%</small></span></div>
          <div class="viz-meter-track"><span style="width:${w}%;background:${it.color}"></span></div>
        </div>`;
    })
    .join("")}</div>`;
}

// One segmented 100% bar with a legend underneath: the compact breakdown.
function vizStackBarHtml(items, { format } = {}) {
  const total = items.reduce((a, b) => a + (Number(b.value) || 0), 0);
  const fmt = format || ((v) => Number(v || 0).toLocaleString());
  const segs = items
    .filter((it) => Number(it.value) > 0)
    .map((it) => {
      const pct = total ? (Number(it.value) / total) * 100 : 0;
      return `<span style="flex:${pct} 0 0;background:${it.color}" title="${escapeHtml(it.label)}: ${fmt(it.value)} (${Math.round(pct)}%)"></span>`;
    })
    .join("");
  return `<div class="viz-stackbar">${segs || '<span style="flex:1;background:var(--surface-3)"></span>'}</div>
    <div class="viz-legend viz-legend--wrap">${vizLegendHtml(items.map((it) => ({ label: it.label, color: it.color, value: fmt(it.value) })))}</div>`;
}

// Progress ring (SVG). pct 0..100.
function vizRingHtml(pct, color, { size = 76, stroke = 8, label = "" } = {}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<svg class="viz-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${escapeHtml(label)} ${Math.round(p)}%">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${vizAlpha(color, 0.16)}" stroke-width="${stroke}"></circle>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
        stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - p / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"></circle>
      <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="viz-ring-text">${Math.round(p)}%</text>
    </svg>`;
}

// Tiny inline sparkline (SVG polyline), for stat tiles.
function vizSparkHtml(values, color, { w = 96, h = 28 } = {}) {
  const v = (values || []).map((x) => Number(x) || 0);
  if (v.length < 2) return "";
  const max = Math.max(...v, 1);
  const min = Math.min(...v, 0);
  const span = max - min || 1;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * w},${h - 2 - ((y - min) / span) * (h - 4)}`).join(" ");
  return `<svg class="viz-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
}

// A chart card. body is the inner HTML (usually a canvas wrapper).
function vizCardHtml({ title, subtitle, body, legend, cls = "", pill }) {
  return `<section class="viz-card ${cls}">
      <header class="viz-card-head">
        <div>
          <h3 class="viz-card-title">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="viz-card-sub">${subtitle}</p>` : ""}
        </div>
        ${pill ? `<span class="viz-pill">${pill}</span>` : ""}
      </header>
      ${legend ? `<div class="viz-legend">${legend}</div>` : ""}
      ${body}
    </section>`;
}

function vizCanvasHtml(id, height = 190) {
  return `<div class="viz-canvas" style="height:${height}px"><canvas id="${id}"></canvas></div>`;
}

// ---------------------------------------------------------------------------
// Date bucketing for "how many per day/week" charts.
// ---------------------------------------------------------------------------
function vizDayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Count (or sum `valueOf(row)`) per day for the last `days` days ending today.
function vizDailySeries(rows, dateOf, days = 30, valueOf) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const keys = [];
  const index = {};
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const k = vizDayKey(d);
    index[k] = keys.length;
    keys.push(d);
  }
  const values = new Array(days).fill(0);
  rows.forEach((r) => {
    const raw = dateOf(r);
    if (!raw) return;
    const d = new Date(raw);
    if (isNaN(d)) return;
    const k = vizDayKey(d);
    if (index[k] == null) return;
    values[index[k]] += valueOf ? Number(valueOf(r)) || 0 : 1;
  });
  return {
    labels: keys.map((d) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" })),
    values,
  };
}

// Count per month across whatever range the rows span (max `months`).
function vizMonthlySeries(rows, dateOf, months = 6, valueOf) {
  const now = new Date();
  const keys = [];
  const index = {};
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const k = `${d.getFullYear()}-${d.getMonth()}`;
    index[k] = keys.length;
    keys.push(d);
  }
  const values = new Array(months).fill(0);
  rows.forEach((r) => {
    const raw = dateOf(r);
    if (!raw) return;
    const d = new Date(raw);
    if (isNaN(d)) return;
    const k = `${d.getFullYear()}-${d.getMonth()}`;
    if (index[k] == null) return;
    values[index[k]] += valueOf ? Number(valueOf(r)) || 0 : 1;
  });
  return {
    labels: keys.map((d) => d.toLocaleDateString(undefined, { month: "short" })),
    values,
  };
}

// Money direction: green for money coming in, orange for money going out
// (matches the .money-in / .money-out text tokens in refresh.css).
function vizMoneyColor(flow) {
  if (flow === "in") return vizDark() ? "#199e70" : "#0f9d58";
  if (flow === "out") return vizDark() ? "#e8823f" : "#e8661c";
  return vizCat(2);
}
