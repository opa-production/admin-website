// js/pages/stellar.js — Stellar monitor (stellar.md §2.2, Deliverable 3).
// Classic script (not a module): top-level functions and vars are global by design.
//
// One page, six tabs:
//   Overview      tiles, health (config, treasury, waiver pool, workers) and
//                 reconciliation (last run, run now, past runs)
//   Escrows       deposit escrows; the drawer shows DB vs chain, sync, audit
//   Waivers       damage-waiver fees; same drawer
//   Transactions  every on-chain transaction we made, plus the CSV exports
//   Alerts        open/resolved alerts, resolve with a note
//   Report        the printable numbers page for the Stellar report
//
// Everyone can look; only STELLAR_ACTION_ROLES see the action buttons.
// Pilot: a backend without /admin/stellar shows a quiet "not available".

let stellarTab = "overview";
let stellarOverviewTimer = null;
const STELLAR_PAGE_SIZE = 20;

const stellarState = {
  escrows: { page: 1, kind: "", status: "", q: "" },
  waivers: { page: 1, kind: "", status: "", q: "" },
  transactions: { page: 1, type: "", action: "", from: "", to: "" },
  alerts: { page: 1, state: "open" },
  report: { from: "", to: "" },
};

const STELLAR_TABS = [
  ["overview", "Overview"],
  ["escrows", "Escrows"],
  ["waivers", "Waivers"],
  ["transactions", "Transactions"],
  ["alerts", "Alerts"],
  ["report", "Report"],
];

const ESCROW_STATUS_TONE = {
  pending: "muted",
  locked: "info",
  disputed: "warn",
  released: "ok",
  resolved: "ok",
  refunded: "ok",
  failed: "danger",
};

const WAIVER_STATUS_TONE = {
  held: "info",
  claimed: "warn",
  paid_out: "ok",
  rejected: "muted",
  settled: "ok",
  refunded: "muted",
};

const ALERT_KIND_LABEL = {
  tx_failed: "Transaction failed",
  stuck_pending: "Stuck pending",
  state_mismatch: "DB and chain disagree",
  no_deposit_after_start: "No deposit after trip start",
  treasury_low: "Treasury low",
  waiver_pool_low: "Waiver pool low",
  config_missing: "Config missing",
  return_failed: "Return to business failed",
  reconcile_error: "Reconciliation error",
};

function initStellarPage() {
  const tabs = document.getElementById("stellarTabs");
  if (tabs) {
    tabs.innerHTML = STELLAR_TABS.map(
      ([key, label]) =>
        `<button type="button" class="moderation-tab" role="tab" data-st-tab="${key}" onclick="switchStellarTab('${key}')">${label}</button>`,
    ).join("");
  }
  switchStellarTab(stellarTab);

  // Keep the overview (and the nav badge) current while this page is open.
  if (stellarOverviewTimer) clearInterval(stellarOverviewTimer);
  stellarOverviewTimer = setInterval(() => {
    if (typeof currentDashboardPage !== "undefined" && currentDashboardPage !== "stellar") {
      clearInterval(stellarOverviewTimer);
      stellarOverviewTimer = null;
      return;
    }
    if (document.hidden) return;
    if (stellarTab === "overview") loadStellarOverview(true);
    else if (typeof refreshNavBadges === "function") refreshNavBadges();
  }, 60000);
}

function switchStellarTab(tab) {
  stellarTab = tab;
  document.querySelectorAll("#stellarTabs .moderation-tab").forEach((btn) => {
    const active = btn.getAttribute("data-st-tab") === tab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  const loaders = {
    overview: loadStellarOverview,
    escrows: () => loadStellarEntities("escrows"),
    waivers: () => loadStellarEntities("waivers"),
    transactions: loadStellarTransactions,
    alerts: loadStellarAlerts,
    report: renderStellarReportForm,
  };
  (loaders[tab] || loadStellarOverview)();
}

function stellarPane() {
  return document.getElementById("stellarPane");
}

function stellarFail(pane, error, what) {
  if (stellarIsMissing(error)) {
    pane.innerHTML = stellarUnavailableHtml("The Stellar monitor");
    return;
  }
  console.error(`Error loading ${what}:`, error);
  pane.innerHTML = `<div class="empty-state">Error loading ${escapeHtml(what)}: ${escapeHtml(error.message)}</div>`;
}

function stellarSelect(id, value, options, onchange) {
  return `<select id="${id}" class="mod-filter-select" onchange="${onchange}">${options
    .map(
      ([v, l]) => `<option value="${escapeHtmlAttr(v)}"${v === value ? " selected" : ""}>${escapeHtml(l)}</option>`,
    )
    .join("")}</select>`;
}

// ---------------------------------------------------------------- Overview --

async function loadStellarOverview(quiet) {
  const pane = stellarPane();
  if (!pane) return;
  if (!quiet) pane.innerHTML = '<div class="loading">Loading Stellar overview...</div>';
  try {
    const o = await api.getStellarOverview();
    setNavBadge("stellar", o.alerts_open || 0);
    pane.innerHTML = stellarOverviewHtml(o);
  } catch (error) {
    if (!quiet) stellarFail(pane, error, "the Stellar overview");
  }
}

function stellarAgeMinutes(iso) {
  if (!iso) return Infinity;
  const t = new Date(iso).getTime();
  return isNaN(t) ? Infinity : (Date.now() - t) / 60000;
}

function stellarHealthLine(label, ok, value) {
  return `<div class="st-health-line ${ok ? "" : "is-bad"}">
    <span>${ok ? "✓" : "✗"} ${escapeHtml(label)}</span>
    <span>${value != null ? value : ""}</span>
  </div>`;
}

function stellarOverviewHtml(o) {
  const e = o.escrows || {};
  const w = o.waivers || {};
  const c = o.claims || {};
  const cfg = o.configured || {};
  const workers = o.workers || {};
  const run = o.last_reconciliation;

  const workerLabels = {
    escrow_sweep_last_run: "Escrow sweep",
    waiver_sweep_last_run: "Waiver sweep",
    reconcile_last_run: "Reconciliation",
  };

  return `
    <div class="mod-stats-row">
      <div class="mod-stat-card">
        <div class="mod-stat-label">Locked deposits ${testnetTag(o.network)}</div>
        <div class="mod-stat-value">${Number(e.locked_count || 0).toLocaleString()}</div>
        <div class="mod-stat-sub">${escapeHtml(fmtUsdc(e.locked_usdc || "0"))} USDC · ${e.disputed_count || 0} disputed · ${e.pending_count || 0} pending · ${e.failed_24h || 0} failed (24h)</div>
      </div>
      <div class="mod-stat-card">
        <div class="mod-stat-label">Held waivers</div>
        <div class="mod-stat-value">${Number(w.held_count || 0).toLocaleString()}</div>
        <div class="mod-stat-sub">${escapeHtml(fmtUsdc(w.held_usdc || "0"))} USDC · ${w.claimed_count || 0} with a claim</div>
      </div>
      <div class="mod-stat-card">
        <div class="mod-stat-label">Claims waiting</div>
        <div class="mod-stat-value">${Number(c.pending || 0).toLocaleString()}</div>
        <div class="mod-stat-sub">for Ardena · ${c.awaiting_business || 0} with the business</div>
      </div>
      <div class="mod-stat-card">
        <div class="mod-stat-label">Open alerts</div>
        <div class="mod-stat-value ${o.alerts_open ? "st-bad" : ""}">${Number(o.alerts_open || 0).toLocaleString()}</div>
        <div class="mod-stat-sub"><a href="#" onclick="switchStellarTab('alerts'); return false;">See alerts</a></div>
      </div>
    </div>

    <div class="st-grid-2">
      <div class="content-section">
        <h2>Health</h2>
        ${["escrow", "waiver", "treasury", "rpc"]
          .map((k) => stellarHealthLine(`${k === "rpc" ? "RPC" : k[0].toUpperCase() + k.slice(1)} configured`, cfg[k] !== false))
          .join("")}
        ${stellarHealthLine(
          "Treasury XLM",
          !(o.treasury || {}).low,
          `${escapeHtml(fmtUsdc((o.treasury || {}).balance_xlm || "0"))} XLM`,
        )}
        ${stellarHealthLine(
          "Waiver pool",
          !(o.waiver_pool || {}).low,
          `${escapeHtml(fmtUsdc((o.waiver_pool || {}).balance_usdc || "0"))} USDC`,
        )}
        ${Object.keys(workerLabels)
          .map((k) =>
            stellarHealthLine(
              `${workerLabels[k]} last run`,
              stellarAgeMinutes(workers[k]) <= 10,
              escapeHtml(workers[k] ? formatRelativeTime(workers[k]) : "never"),
            ),
          )
          .join("")}
        <div class="detail-note">Network: ${escapeHtml(o.network || "-")} ${testnetTag(o.network)}${(o.treasury || {}).public_key ? " · treasury " + escapeHtml(shortKey(o.treasury.public_key)) : ""}</div>
      </div>

      <div class="content-section">
        <h2>Reconciliation</h2>
        ${
          run
            ? `<div class="st-health-line ${run.status === "ok" ? "" : "is-bad"}">
                 <span>Last run #${run.id} · ${escapeHtml(run.status)}</span>
                 <span>${escapeHtml(fmtDateTime(run.finished_at))}</span>
               </div>
               <div class="detail-note">${run.checked || 0} checked · ${run.mismatches || 0} mismatches</div>`
            : '<div class="detail-note">No reconciliation has run yet.</div>'
        }
        <div class="st-actions">
          ${stellarCanAct() ? '<button class="btn btn-primary btn-small" onclick="runStellarReconciliation(this)">Run now</button>' : ""}
          <button class="btn btn-secondary btn-small" onclick="openStellarRuns(1)">Past runs</button>
          ${run ? `<button class="btn btn-secondary btn-small" onclick="openStellarRun(${run.id})">Last run details</button>` : ""}
        </div>
      </div>
    </div>`;
}

async function runStellarReconciliation(btn) {
  if (btn) btn.disabled = true;
  try {
    const run = await api.runStellarReconciliation();
    uiToast(
      `Reconciliation ${run.status === "ok" ? "clean" : run.status}: ${run.checked || 0} checked, ${run.mismatches || 0} mismatches.`,
      run.status === "ok" ? "success" : "warning",
    );
    loadStellarOverview(true);
  } catch (error) {
    uiToast(`Couldn't run reconciliation: ${error.message}`, "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function openStellarRuns(page) {
  openStellarDrawer("Reconciliation runs", '<div class="loading">Loading runs...</div>');
  try {
    const data = await api.getStellarReconciliationRuns({ page });
    const rows = data.items || [];
    const total = data.total || rows.length;
    setStellarDrawerBody(
      rows.length
        ? `<table class="st-table">
            <thead><tr><th>Run</th><th>Finished</th><th>Trigger</th><th>Status</th><th>Checked</th><th>Mismatches</th></tr></thead>
            <tbody>${rows
              .map(
                (r) => `<tr class="st-row" onclick="openStellarRun(${r.id})">
                  <td>#${r.id}</td>
                  <td>${escapeHtml(fmtDateTime(r.finished_at))}</td>
                  <td>${escapeHtml(r.trigger || "-")}</td>
                  <td>${stellarTone(r.status, r.status === "ok" ? "ok" : r.status === "error" ? "danger" : "warn")}</td>
                  <td>${r.checked || 0}</td>
                  <td>${r.mismatches || 0}</td>
                </tr>`,
              )
              .join("")}</tbody>
          </table>
          <div class="st-actions">
            ${page > 1 ? `<button class="btn btn-secondary btn-small" onclick="openStellarRuns(${page - 1})">Previous</button>` : ""}
            ${page * rows.length < total && rows.length ? `<button class="btn btn-secondary btn-small" onclick="openStellarRuns(${page + 1})">Next</button>` : ""}
          </div>`
        : '<div class="empty-state">No runs yet.</div>',
    );
  } catch (error) {
    setStellarDrawerBody(`<div class="empty-state">Error: ${escapeHtml(error.message)}</div>`);
  }
}

async function openStellarRun(id) {
  openStellarDrawer(`Reconciliation run #${id}`, '<div class="loading">Loading run...</div>');
  try {
    const r = await api.getStellarReconciliationRun(id);
    const findings = r.findings || [];
    setStellarDrawerBody(`
      <div class="st-facts">
        <div><span>Status</span>${stellarTone(r.status, r.status === "ok" ? "ok" : r.status === "error" ? "danger" : "warn")}</div>
        <div><span>Trigger</span>${escapeHtml(r.trigger || "-")}</div>
        <div><span>Started</span>${escapeHtml(fmtDateTime(r.started_at))}</div>
        <div><span>Finished</span>${escapeHtml(fmtDateTime(r.finished_at))}</div>
        <div><span>Checked</span>${r.checked || 0}</div>
        <div><span>Mismatches</span>${r.mismatches || 0}</div>
      </div>
      <h4>Findings</h4>
      ${
        findings.length
          ? `<table class="st-table">
              <thead><tr><th>Entity</th><th>Booking</th><th>Problem</th><th>DB</th><th>Chain</th><th>Repaired</th></tr></thead>
              <tbody>${findings
                .map(
                  (f) => `<tr>
                    <td>${escapeHtml(f.entity_type)} #${escapeHtml(f.entity_id)}</td>
                    <td>${escapeHtml(f.booking_ref || "-")}</td>
                    <td>${escapeHtml(String(f.problem || "").replace(/_/g, " "))}${f.detail ? `<div class="detail-note">${escapeHtml(f.detail)}</div>` : ""}</td>
                    <td>${escapeHtml(f.db ?? "-")}</td>
                    <td class="st-bad">${escapeHtml(f.chain ?? "-")}</td>
                    <td>${f.repaired ? stellarTone("Yes", "ok") : stellarTone("No", "danger")}</td>
                  </tr>`,
                )
                .join("")}</tbody>
            </table>`
          : '<div class="detail-note">Nothing out of line.</div>'
      }`);
  } catch (error) {
    setStellarDrawerBody(`<div class="empty-state">Error: ${escapeHtml(error.message)}</div>`);
  }
}

// --------------------------------------------------- Escrows and waivers --

function stellarEntityMeta(kind) {
  return kind === "escrows"
    ? {
        title: "Escrows",
        list: api.getStellarEscrows,
        one: api.getStellarEscrow,
        sync: api.syncStellarEscrow,
        audit: "escrow",
        tones: ESCROW_STATUS_TONE,
        statuses: ["pending", "locked", "disputed", "released", "resolved", "refunded", "failed"],
      }
    : {
        title: "Waivers",
        list: api.getStellarWaivers,
        one: api.getStellarWaiver,
        sync: api.syncStellarWaiver,
        audit: "waiver",
        tones: WAIVER_STATUS_TONE,
        statuses: ["held", "claimed", "paid_out", "rejected", "settled", "refunded"],
      };
}

function setStellarFilter(kind, field, value) {
  stellarState[kind][field] = value;
  stellarState[kind].page = 1;
  if (kind === "escrows" || kind === "waivers") loadStellarEntities(kind);
  else if (kind === "transactions") loadStellarTransactions();
  else if (kind === "alerts") loadStellarAlerts();
}

let stellarSearchTimer = null;
function searchStellarEntities(kind, value) {
  clearTimeout(stellarSearchTimer);
  stellarSearchTimer = setTimeout(() => setStellarFilter(kind, "q", value.trim()), 350);
}

function goToStellarPage(kind, page) {
  stellarState[kind].page = page;
  if (kind === "escrows" || kind === "waivers") loadStellarEntities(kind);
  else if (kind === "transactions") loadStellarTransactions();
  else if (kind === "alerts") loadStellarAlerts();
}

function stellarPagerHtml(kind, page, count, limit, total) {
  const pages = total ? Math.ceil(total / limit) : null;
  const hasNext = pages ? page < pages : count === limit;
  if (page <= 1 && !hasNext) return "";
  return `<div class="st-pager">
    ${page > 1 ? `<button class="btn btn-secondary" onclick="goToStellarPage('${kind}', ${page - 1})">Previous</button>` : ""}
    <span>Page ${page}${pages ? " of " + pages : ""}</span>
    ${hasNext ? `<button class="btn btn-secondary" onclick="goToStellarPage('${kind}', ${page + 1})">Next</button>` : ""}
  </div>`;
}

async function loadStellarEntities(kind) {
  const pane = stellarPane();
  if (!pane) return;
  const meta = stellarEntityMeta(kind);
  const s = stellarState[kind];
  const filters = `
    <div class="mod-filters">
      ${stellarSelect(`st-${kind}-kind`, s.kind, [["", "App and dashboard"], ["app", "Ardena app"], ["dashboard", "Business dashboard"]], `setStellarFilter('${kind}', 'kind', this.value)`)}
      ${stellarSelect(`st-${kind}-status`, s.status, [["", "Every status"], ...meta.statuses.map((x) => [x, x.replace(/_/g, " ")])], `setStellarFilter('${kind}', 'status', this.value)`)}
      <input type="search" class="mod-filter-select st-search" placeholder="Booking ref, escrow id or public key" value="${escapeHtmlAttr(s.q)}" oninput="searchStellarEntities('${kind}', this.value)">
    </div>`;
  pane.innerHTML = `<div class="content-section">${filters}<div id="stellarListBody"><div class="loading">Loading ${meta.title.toLowerCase()}...</div></div></div>`;
  const body = document.getElementById("stellarListBody");
  try {
    const data = await meta.list({
      kind: s.kind,
      status: s.status,
      q: s.q,
      page: s.page,
      limit: STELLAR_PAGE_SIZE,
    });
    const rows = data.items || [];
    if (!rows.length) {
      body.innerHTML = `<div class="empty-state">No ${meta.title.toLowerCase()} match.</div>`;
      return;
    }
    body.innerHTML = `
      <div class="table-container">
        <table>
          <thead><tr>
            <th>Booking</th><th>Business</th><th>Status</th><th>Amount</th>
            <th>${kind === "escrows" ? "Releases after" : "Settles after"}</th><th>Updated</th>
          </tr></thead>
          <tbody>${rows.map((r) => stellarEntityRowHtml(kind, r, meta)).join("")}</tbody>
        </table>
      </div>
      ${stellarPagerHtml(kind, data.page || s.page, rows.length, data.limit || STELLAR_PAGE_SIZE, data.total)}`;
  } catch (error) {
    stellarFail(body, error, meta.title.toLowerCase());
  }
}

function stellarEntityRowHtml(kind, r, meta) {
  const amount =
    kind === "escrows"
      ? `${usdcHtml(r.amount_usdc, r.network)}${r.amount_kes != null ? `<div class="detail-note">${fmtKes(r.amount_kes)}</div>` : ""}`
      : `${usdcHtml(r.fee_usdc, r.network)}${r.fee_kes != null ? `<div class="detail-note">${fmtKes(r.fee_kes)}</div>` : ""}`;
  const flags = [
    r.last_error ? `<div class="detail-note st-bad">${escapeHtml(r.last_error)}</div>` : "",
    r.pending_action ? `<div class="detail-note">Pending: ${escapeHtml(stellarActionLabel(r.pending_action))}</div>` : "",
  ].join("");
  return `<tr class="st-row" onclick="openStellarEntity('${kind}', ${Number(r.id)})">
    <td><strong>${escapeHtml(r.booking_ref || "-")}</strong><div class="detail-note">${escapeHtml(r.kind === "app" ? "Ardena app" : "Dashboard")}${r.escrow_id ? " · " + escapeHtml(r.escrow_id) : ""}</div></td>
    <td>${escapeHtml(r.business_name || "-")}</td>
    <td>${stellarTone(String(r.status || "-").replace(/_/g, " "), meta.tones[r.status])}${flags}</td>
    <td>${amount}</td>
    <td>${escapeHtml(fmtDateTime(kind === "escrows" ? r.release_after : r.settle_after))}</td>
    <td>${escapeHtml(fmtDateTime(r.updated_at))}</td>
  </tr>`;
}

async function openStellarEntity(kind, id) {
  const meta = stellarEntityMeta(kind);
  const noun = kind === "escrows" ? "Escrow" : "Waiver";
  openStellarDrawer(`${noun} #${id}`, '<div class="loading">Loading...</div>');
  try {
    const [d, audit] = await Promise.all([
      meta.one(id),
      api.getStellarAudit(meta.audit, id).catch(() => ({ items: [] })),
    ]);
    setStellarDrawerBody(stellarEntityDetailHtml(kind, d, audit.items || []));
  } catch (error) {
    setStellarDrawerBody(`<div class="empty-state">Error: ${escapeHtml(error.message)}</div>`);
  }
}

async function syncStellarEntity(kind, id, btn) {
  const meta = stellarEntityMeta(kind);
  if (btn) btn.disabled = true;
  try {
    const d = await meta.sync(id);
    const audit = await api.getStellarAudit(meta.audit, id).catch(() => ({ items: [] }));
    setStellarDrawerBody(stellarEntityDetailHtml(kind, d, audit.items || []));
    uiToast(d.in_sync === false ? "Synced, but DB and chain still differ." : "Synced from Stellar.", d.in_sync === false ? "warning" : "success");
    loadStellarEntities(kind);
  } catch (error) {
    uiToast(`Couldn't sync: ${error.message}`, "error");
    if (btn) btn.disabled = false;
  }
}

// DB vs chain, side by side, differences in red.
function stellarCompareHtml(kind, d) {
  if (d.chain == null) {
    return '<div class="st-callout is-bad">Stellar couldn\'t be reached, so the chain side is unknown.</div>';
  }
  const fields =
    kind === "escrows"
      ? ["status", "amount_usdc", "release_after", "to_business_usdc"]
      : Array.from(new Set(["status", "fee_usdc", "paid_out_usdc", "settle_after", ...Object.keys(d.chain)]));
  const norm = (v) => (v == null || v === "" ? "-" : String(v));
  const same = (a, b) => {
    if (norm(a) === norm(b)) return true;
    const ta = Date.parse(a);
    const tb = Date.parse(b);
    if (!isNaN(ta) && !isNaN(tb) && /\d{4}-\d\d-\d\d/.test(String(a))) return ta === tb;
    if (!isNaN(Number(a)) && !isNaN(Number(b))) return Number(a) === Number(b);
    return false;
  };
  return `<table class="st-table st-compare">
    <thead><tr><th>Field</th><th>Database</th><th>Chain</th></tr></thead>
    <tbody>${fields
      .map((f) => {
        const ok = same(d[f], d.chain[f]);
        return `<tr class="${ok ? "" : "is-diff"}"><td>${escapeHtml(f.replace(/_/g, " "))}</td><td>${escapeHtml(norm(d[f]))}</td><td>${escapeHtml(norm(d.chain[f]))}</td></tr>`;
      })
      .join("")}</tbody>
  </table>`;
}

const STELLAR_ACTOR_LABEL = {
  system: "System",
  admin: "Admin",
  business_user: "Business",
  host: "Host",
  client: "Renter",
};

function stellarAuditHtml(items) {
  if (!items.length) return '<div class="detail-note">No audit events.</div>';
  return `<ol class="st-timeline">${items
    .map((a) => {
      const detail = a.detail && typeof a.detail === "object"
        ? Object.entries(a.detail)
            .map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
            .join(" · ")
        : a.detail || "";
      return `<li>
        <span class="st-dot"></span>
        <div>
          <strong>${escapeHtml(String(a.action || "").replace(/_/g, " "))}</strong>
          <div class="detail-note">${escapeHtml(STELLAR_ACTOR_LABEL[a.actor_type] || a.actor_type || "")}${a.actor_name ? " · " + escapeHtml(a.actor_name) : ""} · ${escapeHtml(fmtDateTime(a.at))}${a.entity_type ? " · " + escapeHtml(a.entity_type) + " #" + escapeHtml(a.entity_id) : ""}</div>
          ${detail ? `<div class="detail-note">${escapeHtml(detail)}</div>` : ""}
        </div>
        <div>${a.tx_hash ? `<span class="detail-note">${escapeHtml(shortKey(a.tx_hash))}</span>` : ""}</div>
      </li>`;
    })
    .join("")}</ol>`;
}

function stellarEntityDetailHtml(kind, d, audit) {
  const meta = stellarEntityMeta(kind);
  const facts =
    kind === "escrows"
      ? [
          ["Booking", escapeHtml(d.booking_ref || "-")],
          ["Business", escapeHtml(d.business_name || "-")],
          ["Escrow id", escapeHtml(d.escrow_id || "-")],
          ["Funded by", escapeHtml(d.funded_by || "-")],
          ["Amount", `${usdcHtml(d.amount_usdc, d.network)}${d.amount_kes != null ? " · " + fmtKes(d.amount_kes) : ""}`],
          ["Releases after", escapeHtml(fmtDateTime(d.release_after))],
        ]
      : [
          ["Booking", escapeHtml(d.booking_ref || "-")],
          ["Business", escapeHtml(d.business_name || "-")],
          ["Paid by", escapeHtml(d.payer || "-")],
          ["Fee", `${usdcHtml(d.fee_usdc, d.network)}${d.fee_kes != null ? " · " + fmtKes(d.fee_kes) : ""}`],
          ["Paid out", d.paid_out_usdc ? usdcHtml(d.paid_out_usdc, d.network) : "-"],
          ["Settles after", escapeHtml(fmtDateTime(d.settle_after))],
        ];
  const ret = d.return
    ? `<div class="detail-note">Return to business: ${escapeHtml(d.return.status || "-")}${d.return.amount_usdc ? " · " + escapeHtml(fmtUsdc(d.return.amount_usdc)) + " USDC" : ""} ${stellarLink(d.return.url, d.network)}</div>`
    : "";
  const claim = d.claim
    ? `<div class="st-callout">Claim #${d.claim.id}: ${escapeHtml(d.claim.status)} · ${fmtKes(d.claim.requested_amount_kes)} requested</div>`
    : "";
  return `
    <div class="st-head-row">
      ${stellarTone(String(d.status || "-").replace(/_/g, " "), meta.tones[d.status])}
      ${d.in_sync === false ? stellarTone("Out of sync", "danger") : d.in_sync ? stellarTone("In sync", "ok") : ""}
      ${stellarCanAct() ? `<button class="btn btn-primary btn-small" onclick="syncStellarEntity('${kind}', ${Number(d.id)}, this)">Sync from Stellar</button>` : ""}
    </div>
    ${d.last_error ? `<div class="st-callout is-bad">${escapeHtml(d.last_error)}</div>` : ""}
    <div class="st-facts">${facts.map(([k, v]) => `<div><span>${escapeHtml(k)}</span>${v}</div>`).join("")}</div>
    ${ret}${claim}
    <h4>Database vs chain</h4>
    ${stellarCompareHtml(kind, d)}
    <h4>Transactions</h4>
    ${stellarTxTimelineHtml(d.transactions, d.network)}
    <h4>Audit trail</h4>
    ${stellarAuditHtml(audit)}`;
}

// ------------------------------------------------------------ Transactions --

function stellarTxParams() {
  const s = stellarState.transactions;
  return { type: s.type, action: s.action, from: s.from, to: s.to };
}

async function loadStellarTransactions() {
  const pane = stellarPane();
  if (!pane) return;
  const s = stellarState.transactions;
  const actions = Object.keys(STELLAR_ACTION_LABEL).map((a) => [a, stellarActionLabel(a)]);
  pane.innerHTML = `
    <div class="content-section">
      <div class="mod-filters">
        ${stellarSelect("st-tx-type", s.type, [["", "Every type"], ["escrow", "Escrow"], ["waiver", "Waiver"], ["withdrawal", "Withdrawal"]], "setStellarFilter('transactions', 'type', this.value)")}
        ${stellarSelect("st-tx-action", s.action, [["", "Every action"], ...actions], "setStellarFilter('transactions', 'action', this.value)")}
        <input type="date" class="mod-filter-select" value="${escapeHtmlAttr(s.from)}" onchange="setStellarFilter('transactions', 'from', this.value)" title="From">
        <input type="date" class="mod-filter-select" value="${escapeHtmlAttr(s.to)}" onchange="setStellarFilter('transactions', 'to', this.value)" title="To">
      </div>
      <div class="st-actions">
        <button class="btn btn-secondary btn-small" onclick="exportStellarTransactions(this)">Export CSV</button>
        <button class="btn btn-secondary btn-small" onclick="exportStellarFile('waivers', this)">Waiver fees export</button>
        <button class="btn btn-secondary btn-small" onclick="exportStellarFile('escrows', this)">Escrows export</button>
        <span class="detail-note">Exports use the From/To dates above.</span>
      </div>
      <div id="stellarListBody"><div class="loading">Loading transactions...</div></div>
    </div>`;
  const body = document.getElementById("stellarListBody");
  try {
    const data = await api.getStellarTransactions({ ...stellarTxParams(), page: s.page, limit: 50 });
    const rows = data.items || [];
    if (!rows.length) {
      body.innerHTML = '<div class="empty-state">No transactions match.</div>';
      return;
    }
    body.innerHTML = `
      <div class="table-container">
        <table>
          <thead><tr><th>When</th><th>Type</th><th>Action</th><th>Booking</th><th>Business</th><th>Amount</th><th>Proof</th></tr></thead>
          <tbody>${rows
            .map(
              (t) => `<tr>
                <td>${escapeHtml(fmtDateTime(t.at))}</td>
                <td>${escapeHtml(t.type || "-")}</td>
                <td>${escapeHtml(stellarActionLabel(t.action))}</td>
                <td>${escapeHtml(t.booking_ref || "-")}</td>
                <td>${escapeHtml(t.business_name || "-")}</td>
                <td>${t.amount_usdc ? usdcHtml(t.amount_usdc, t.network) : "-"}</td>
                <td>${stellarLink(t.url, t.network)}<div class="detail-note">${escapeHtml(shortKey(t.tx_hash))}</div></td>
              </tr>`,
            )
            .join("")}</tbody>
        </table>
      </div>
      ${stellarPagerHtml("transactions", data.page || s.page, rows.length, data.limit || 50, data.total)}`;
  } catch (error) {
    stellarFail(body, error, "transactions");
  }
}

async function stellarDownload(btn, endpoint, filename) {
  if (btn) btn.disabled = true;
  try {
    await apiDownload(endpoint, filename);
  } catch (error) {
    uiToast(`Couldn't export: ${error.message}`, "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function stellarDateTag() {
  const s = stellarState.transactions;
  return [s.from, s.to].filter(Boolean).join("_to_") || new Date().toISOString().slice(0, 10);
}

function exportStellarTransactions(btn) {
  const qs = stellarQs({ ...stellarTxParams(), format: "csv" });
  stellarDownload(btn, `/admin/stellar/transactions?${qs}`, `stellar-transactions-${stellarDateTag()}.csv`);
}

function exportStellarFile(which, btn) {
  const s = stellarState.transactions;
  const qs = stellarQs({ from: s.from, to: s.to });
  stellarDownload(btn, `/admin/stellar/export/${which}.csv${qs ? "?" + qs : ""}`, `stellar-${which}-${stellarDateTag()}.csv`);
}

// ------------------------------------------------------------------ Alerts --

async function loadStellarAlerts() {
  const pane = stellarPane();
  if (!pane) return;
  const s = stellarState.alerts;
  pane.innerHTML = `
    <div class="content-section">
      <div class="mod-filters">
        ${stellarSelect("st-alert-state", s.state, [["open", "Open"], ["resolved", "Resolved"], ["all", "All"]], "setStellarFilter('alerts', 'state', this.value)")}
      </div>
      <div id="stellarListBody"><div class="loading">Loading alerts...</div></div>
    </div>`;
  const body = document.getElementById("stellarListBody");
  try {
    const data = await api.getStellarAlerts({ state: s.state, page: s.page });
    const rows = data.items || [];
    if (s.state === "open") setNavBadge("stellar", data.total ?? rows.length);
    if (!rows.length) {
      body.innerHTML = `<div class="empty-state">${s.state === "open" ? "No open alerts. All quiet." : "No alerts."}</div>`;
      return;
    }
    const canAct = stellarCanAct();
    body.innerHTML = `
      <div class="table-container">
        <table>
          <thead><tr><th>Severity</th><th>Alert</th><th>Entity</th><th>Seen</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>${rows
            .map(
              (a) => `<tr>
                <td>${stellarTone(a.severity || "-", a.severity === "critical" ? "danger" : "warn")}</td>
                <td><strong>${escapeHtml(ALERT_KIND_LABEL[a.kind] || a.kind)}</strong><div class="detail-note">${escapeHtml(a.message || "")}</div></td>
                <td>${escapeHtml(a.entity_type || "-")}${a.entity_id != null ? " #" + escapeHtml(a.entity_id) : ""}${a.booking_ref ? `<div class="detail-note">${escapeHtml(a.booking_ref)}</div>` : ""}</td>
                <td>${a.count || 1}× · last ${escapeHtml(formatRelativeTime(a.last_seen_at))}<div class="detail-note">first ${escapeHtml(fmtDateTime(a.first_seen_at))}</div></td>
                <td>${
                  a.resolved_at
                    ? `${stellarTone("Resolved", "ok")}<div class="detail-note">${escapeHtml(a.resolved_by_name || "")}${a.resolution_note ? ": " + escapeHtml(a.resolution_note) : ""}</div>`
                    : stellarTone("Open", "warn")
                }</td>
                <td>
                  ${(a.entity_type === "escrow" || a.entity_type === "waiver") && a.entity_id != null ? `<button class="btn btn-secondary btn-small" onclick="openStellarEntity('${a.entity_type}s', ${Number(a.entity_id)})">Open</button>` : ""}
                  ${!a.resolved_at && canAct ? `<button class="btn btn-primary btn-small" onclick="resolveStellarAlert(${Number(a.id)})">Resolve</button>` : ""}
                </td>
              </tr>`,
            )
            .join("")}</tbody>
        </table>
      </div>
      ${stellarPagerHtml("alerts", s.page, rows.length, STELLAR_PAGE_SIZE, data.total)}`;
  } catch (error) {
    stellarFail(body, error, "alerts");
  }
}

async function resolveStellarAlert(id) {
  const note = await uiPrompt("What was done about it? This is kept with the alert.", {
    title: "Resolve alert",
    placeholder: "Synced manually",
    confirmText: "Resolve",
    multiline: true,
  });
  if (note === null) return;
  try {
    await api.resolveStellarAlert(id, note.trim() || null);
    uiToast("Alert resolved.", "success");
    loadStellarAlerts();
  } catch (error) {
    uiToast(`Couldn't resolve: ${error.message}`, "error");
  }
}

// ------------------------------------------------------------------ Report --

function renderStellarReportForm() {
  const pane = stellarPane();
  if (!pane) return;
  const s = stellarState.report;
  pane.innerHTML = `
    <div class="content-section st-no-print">
      <div class="mod-filters">
        <input type="date" id="stReportFrom" class="mod-filter-select" value="${escapeHtmlAttr(s.from)}" title="From">
        <input type="date" id="stReportTo" class="mod-filter-select" value="${escapeHtmlAttr(s.to)}" title="To">
        <button class="btn btn-primary btn-small" onclick="loadStellarReport()">Show</button>
        <button class="btn btn-secondary btn-small" onclick="window.print()">Print</button>
      </div>
    </div>
    <div id="stellarReportBody"><div class="loading">Loading report...</div></div>`;
  loadStellarReport();
}

async function loadStellarReport() {
  const s = stellarState.report;
  s.from = (document.getElementById("stReportFrom") || {}).value || "";
  s.to = (document.getElementById("stReportTo") || {}).value || "";
  const body = document.getElementById("stellarReportBody");
  if (!body) return;
  body.innerHTML = '<div class="loading">Loading report...</div>';
  try {
    const r = await api.getStellarReport({ from: s.from, to: s.to });
    body.innerHTML = stellarReportHtml(r);
  } catch (error) {
    stellarFail(body, error, "the report");
  }
}

function stellarReportHtml(r) {
  const w = r.wallets || {};
  const e = r.escrow || {};
  const v = r.waiver || {};
  const t = r.transactions || {};
  const tile = (label, value, sub) =>
    `<div class="mod-stat-card"><div class="mod-stat-label">${escapeHtml(label)}</div><div class="mod-stat-value">${value}</div>${sub ? `<div class="mod-stat-sub">${sub}</div>` : ""}</div>`;
  const row = (label, value) => `<tr><td>${escapeHtml(label)}</td><td><strong>${value}</strong></td></tr>`;
  const n = (x) => Number(x || 0).toLocaleString();
  const byAction = Object.entries(t.by_action || {}).filter(([, c]) => c);
  return `
    <div class="content-section st-report">
      <h2>Stellar report ${testnetTag(r.network)}</h2>
      <div class="detail-note">${escapeHtml(r.network || "")} · ${escapeHtml(r.from ? fmtDate(r.from) : "start")} to ${escapeHtml(r.to ? fmtDate(r.to) : "today")}</div>
      <div class="mod-stats-row">
        ${tile("Wallets", n(w.total), `${n(w.business)} business · ${n(w.dashboard_renters + w.app_renters)} renters · ${n(w.hosts)} hosts`)}
        ${tile("Escrowed bookings", n(e.bookings), `${escapeHtml(fmtUsdc(e.locked_usdc || "0"))} USDC locked`)}
        ${tile("Waiver fees", n(v.fees_collected), `${escapeHtml(fmtUsdc(v.fees_usdc || "0"))} USDC`)}
        ${tile("Transactions", n(t.total), `${n(r.businesses_transacting)} businesses transacting`)}
      </div>
      <div class="st-grid-2">
        <table class="st-table">
          <thead><tr><th colspan="2">Wallets</th></tr></thead>
          <tbody>
            ${row("Businesses", n(w.business))}
            ${row("Dashboard renters", n(w.dashboard_renters))}
            ${row("App renters", n(w.app_renters))}
            ${row("Hosts", n(w.hosts))}
            ${row("Total", n(w.total))}
          </tbody>
          <thead><tr><th colspan="2">Escrow</th></tr></thead>
          <tbody>
            ${row("Bookings escrowed", n(e.bookings))}
            ${row("From the dashboard", n(e.dashboard))}
            ${row("From the app", n(e.app))}
            ${row("USDC locked", escapeHtml(fmtUsdc(e.locked_usdc || "0")))}
            ${row("Released", n(e.released))}
            ${row("Disputed", n(e.disputed))}
          </tbody>
        </table>
        <table class="st-table">
          <thead><tr><th colspan="2">Damage waiver</th></tr></thead>
          <tbody>
            ${row("Fees collected", n(v.fees_collected))}
            ${row("Fees, USDC", escapeHtml(fmtUsdc(v.fees_usdc || "0")))}
            ${row("Settled", n(v.settled))}
            ${row("Claims paid", n(v.claims_paid))}
            ${row("Paid out, USDC", escapeHtml(fmtUsdc(v.paid_out_usdc || "0")))}
          </tbody>
          <thead><tr><th colspan="2">Transactions by action</th></tr></thead>
          <tbody>
            ${byAction.length ? byAction.map(([a, c]) => row(stellarActionLabel(a), n(c))).join("") : row("None", "0")}
            ${row("Total", n(t.total))}
          </tbody>
        </table>
      </div>
    </div>`;
}
