// js/pages/service-health.js — is every outside service we depend on working?
// Classic script: top-level functions are global by design.
//
// One card per integration (card payments, M-Pesa, Dojah, Peleza, SMS, email,
// ...) with its current state, the last 24 hours hour by hour, and the latest
// error, so an admin can see at a glance what failed and since when.
//
// Data: GET /admin/service-health (spec in BACKEND_SERVICE_HEALTH.md). The
// page renders whatever services the backend lists, so adding one is a
// backend-only change.

const SH_REFRESH_MS = 60000;
let shTimer = null;
let shData = null;
const shOpen = new Set();

const SH_STATES = {
  operational: { label: "Operational", tone: "good" },
  degraded: { label: "Degraded", tone: "warning" },
  down: { label: "Down", tone: "critical" },
  not_configured: { label: "Not configured", tone: "neutral" },
  unknown: { label: "No data", tone: "neutral" },
};

const SH_CATEGORIES = {
  payments: "Payments",
  identity: "Identity & checks",
  messaging: "Messaging",
  infrastructure: "Infrastructure",
};

// Status glyphs so state is never colour alone.
const SH_ICONS = {
  good: '<path d="M5 12.5l4.5 4.5L19 7.5"></path>',
  warning: '<path d="M12 8v5"></path><circle cx="12" cy="16.5" r="0.6"></circle>',
  critical: '<path d="M7 7l10 10M17 7L7 17"></path>',
  neutral: '<path d="M7 12h10"></path>',
};

function shState(s) {
  return SH_STATES[s] || SH_STATES.unknown;
}

function shIcon(tone) {
  return `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SH_ICONS[tone]}</svg>`;
}

function shPill(status) {
  const st = shState(status);
  return `<span class="sh-pill sh-pill--${st.tone}">${shIcon(st.tone)}${st.label}</span>`;
}

// "3 min ago", "2 h ago", "5 Dec" — enough to judge freshness.
function shAgo(iso) {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "—";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function shPct(v) {
  if (v == null || Number.isNaN(Number(v))) return "—";
  const p = Number(v) * 100;
  return `${p >= 99.95 ? 100 : p.toFixed(p >= 99 ? 1 : 0)}%`;
}

// 24 hourly cells: green = all calls ok, amber = some failed, red = all
// failed, grey = no calls that hour.
function shStrip(hourly) {
  const hours = (hourly || []).slice(-24);
  if (!hours.length) return '<div class="sh-strip sh-strip--empty">No calls recorded in the last 24 hours</div>';
  const cells = hours
    .map((h) => {
      const ok = Number(h.ok) || 0;
      const bad = Number(h.failed) || 0;
      const tone = !ok && !bad ? "none" : !bad ? "good" : !ok ? "critical" : "warning";
      const when = new Date(h.hour).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      return `<span class="sh-cell sh-cell--${tone}" title="${escapeHtmlAttr(`${when} · ${ok} ok, ${bad} failed`)}"></span>`;
    })
    .join("");
  return `<div class="sh-strip" role="img" aria-label="Last 24 hours, hour by hour">${cells}</div>
    <div class="sh-strip-axis"><span>24 h ago</span><span>now</span></div>`;
}

function shCard(svc) {
  const st = shState(svc.status);
  const healthy = svc.status === "operational";
  const err = svc.last_error;
  const failures = svc.recent_failures || [];
  const open = shOpen.has(svc.key);
  const latency = svc.latency_ms_p50 != null ? `${Math.round(svc.latency_ms_p50).toLocaleString()} ms` : "—";
  return `
    <article class="sh-card sh-card--${st.tone}">
      <header class="sh-card-head">
        <div class="sh-card-title">
          <h3>${escapeHtml(svc.name || svc.key)}</h3>
          <span>${escapeHtml(svc.provider || "")}${svc.purpose ? ` · ${escapeHtml(svc.purpose)}` : ""}</span>
        </div>
        ${shPill(svc.status)}
      </header>
      ${!healthy && svc.detail ? `<p class="sh-detail">${escapeHtml(svc.detail)}</p>` : ""}
      ${svc.status === "not_configured" || svc.status === "unknown" ? "" : shStrip(svc.hourly)}
      <dl class="sh-stats">
        <div><dt>Success 24 h</dt><dd>${shPct(svc.success_rate_24h)}</dd></div>
        <div><dt>Calls 24 h</dt><dd>${(svc.calls_24h ?? 0).toLocaleString()}${svc.failures_24h ? ` <em>${svc.failures_24h.toLocaleString()} failed</em>` : ""}</dd></div>
        <div><dt>Typical speed</dt><dd>${latency}</dd></div>
        <div><dt>Last success</dt><dd>${shAgo(svc.last_success_at)}</dd></div>
      </dl>
      ${
        err && (!healthy || shAgo(err.at) !== "—")
          ? `<div class="sh-error ${healthy ? "sh-error--past" : ""}">
              <div class="sh-error-head"><strong>Last error</strong><span>${shAgo(err.at)}</span></div>
              <code>${escapeHtml(err.message || "Unknown error")}${err.code ? ` (${escapeHtml(String(err.code))})` : ""}</code>
              ${err.reference ? `<div class="sh-error-ref">Ref ${escapeHtml(String(err.reference))}</div>` : ""}
            </div>`
          : ""
      }
      <footer class="sh-card-foot">
        <span class="sh-checked">Checked ${shAgo(svc.last_checked_at)}</span>
        <div class="sh-card-actions">
          ${failures.length ? `<button type="button" class="btn btn-secondary btn-small" onclick="toggleServiceFailures('${escapeHtmlAttr(svc.key)}')">${open ? "Hide" : "Recent"} failures (${failures.length})</button>` : ""}
          ${svc.can_check === false ? "" : `<button type="button" class="btn btn-secondary btn-small" onclick="checkServiceNow('${escapeHtmlAttr(svc.key)}', this)">Check now</button>`}
        </div>
      </footer>
      ${
        open && failures.length
          ? `<ul class="sh-failures">${failures
              .map(
                (f) => `<li><span>${escapeHtml(fmtDateTime(f.at))}</span><span>${escapeHtml(f.message || "")}</span>${f.reference ? `<span class="sh-error-ref">${escapeHtml(String(f.reference))}</span>` : ""}</li>`,
              )
              .join("")}</ul>`
          : ""
      }
    </article>`;
}

function shBanner(data) {
  const services = data.services || [];
  const down = services.filter((s) => s.status === "down");
  const degraded = services.filter((s) => s.status === "degraded");
  let tone = "good";
  let title = "All systems operational";
  let sub = `${services.length} services monitored`;
  if (down.length) {
    tone = "critical";
    title = `${down.length} service${down.length === 1 ? " is" : "s are"} down`;
    sub = down.map((s) => s.name).join(", ");
  } else if (degraded.length) {
    tone = "warning";
    title = `${degraded.length} service${degraded.length === 1 ? " is" : "s are"} having problems`;
    sub = degraded.map((s) => s.name).join(", ");
  }
  return `
    <div class="sh-banner sh-banner--${tone}">
      <span class="sh-banner-dot">${shIcon(tone)}</span>
      <div class="sh-banner-text">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(sub)}</span>
      </div>
      <div class="sh-banner-meta">
        <span>Updated ${shAgo(data.checked_at)}</span>
        <button type="button" class="btn btn-secondary btn-small" onclick="loadServiceHealth()">Refresh</button>
      </div>
    </div>`;
}

function renderServiceHealth() {
  const el = document.getElementById("serviceHealthContent");
  if (!el || !shData) return;
  const services = shData.services || [];
  // Worst first inside each category, so a failure is the first thing seen.
  const rank = { down: 0, degraded: 1, unknown: 2, not_configured: 3, operational: 4 };
  const groups = {};
  services.forEach((s) => (groups[s.category || "infrastructure"] ||= []).push(s));
  const order = [...Object.keys(SH_CATEGORIES), ...Object.keys(groups).filter((k) => !SH_CATEGORIES[k])];
  el.innerHTML =
    shBanner(shData) +
    order
      .filter((k) => groups[k])
      .map(
        (k) => `
      <section class="sh-group">
        <h2>${escapeHtml(SH_CATEGORIES[k] || vizLabel(k))}</h2>
        <div class="sh-grid">${groups[k]
          .sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2))
          .map(shCard)
          .join("")}</div>
      </section>`,
      )
      .join("");
}

async function loadServiceHealth() {
  const el = document.getElementById("serviceHealthContent");
  if (!el) return;
  if (!shData) el.innerHTML = '<div class="loading">Checking services...</div>';
  try {
    shData = await api.getServiceHealth();
    renderServiceHealth();
    const down = (shData.services || []).filter((s) => s.status === "down").length;
    if (typeof setNavBadge === "function") setNavBadge("service-health", down);
  } catch (error) {
    if (shData) return; // keep the last good view on a failed refresh
    const missing = error && (error.status === 404 || /not found/i.test(error.message || ""));
    el.innerHTML = missing
      ? `<div class="empty-state">
          <strong>Service health isn't live yet.</strong><br>
          The backend needs <code>GET /admin/service-health</code> — see BACKEND_SERVICE_HEALTH.md.
        </div>`
      : `<div class="empty-state">Couldn't load service health: ${escapeHtml(error.message || "unknown error")}</div>`;
  }
}

function toggleServiceFailures(key) {
  if (shOpen.has(key)) shOpen.delete(key);
  else shOpen.add(key);
  renderServiceHealth();
}

async function checkServiceNow(key, button) {
  button.disabled = true;
  button.textContent = "Checking...";
  try {
    const updated = await api.checkServiceHealth(key);
    if (updated && updated.key && shData) {
      shData.services = (shData.services || []).map((s) => (s.key === updated.key ? updated : s));
      renderServiceHealth();
    } else {
      await loadServiceHealth();
    }
  } catch (error) {
    button.disabled = false;
    button.textContent = "Check failed";
    setTimeout(() => (button.textContent = "Check now"), 3000);
  }
}

function initServiceHealthPage() {
  loadServiceHealth();
  if (shTimer) clearInterval(shTimer);
  // Refresh while the page is open; stop once the admin navigates away.
  shTimer = setInterval(() => {
    const page = document.getElementById("serviceHealthPage");
    if (!page || page.style.display === "none") {
      clearInterval(shTimer);
      shTimer = null;
      return;
    }
    if (!document.hidden) loadServiceHealth();
  }, SH_REFRESH_MS);
}
