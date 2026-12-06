// js/pages/stellar-shared.js — bits the Waiver Claims and Stellar pages share.
// Classic script (not a module): top-level functions and vars are global by design.
//
// Stellar pilot (stellar.md, Part 2). USDC amounts arrive as decimal strings
// ("12.5") and are shown as given; only estimates ("≈") use floats.
//
// Pilot rule: the backend may not have these endpoints yet (production
// doesn't). A 404 "Not Found" means the route isn't deployed, so the nav
// items stay hidden and a page opened by hash says so quietly.

// Roles that may press Stellar action buttons (sync, run reconciliation,
// resolve alert). Everyone else can look; the backend answers 403 otherwise.
const STELLAR_ACTION_ROLES = ["super_admin", "general_admin", "finance", "manager"];

function stellarCanAct() {
  const role =
    window.currentAdminRole ||
    (typeof currentAdminInfo === "function" ? (currentAdminInfo() || {}).role : null);
  return STELLAR_ACTION_ROLES.includes(role);
}

// True when an error means "this pilot endpoint isn't on this backend".
function stellarIsMissing(error) {
  return error && error.status === 404 && /not found/i.test(error.message || "");
}

// The nav items start hidden (shell.js); a badge source that gets an answer
// shows them. Role rules from configureNavigationForRole still win, so this
// only ever un-hides, never overrides a role's restriction.
function revealPilotNav(page) {
  const item = document.querySelector(`.nav-item[data-page="${page}"]`);
  if (item && item.dataset.pilotShown !== "1") {
    item.dataset.pilotShown = "1";
    item.style.display = "";
    if (typeof refreshNavGroupVisibility === "function") refreshNavGroupVisibility();
  }
}

function stellarUnavailableHtml(what) {
  return `<div class="empty-state">${escapeHtml(what)} is part of the Stellar pilot and isn't on this backend yet.</div>`;
}

function fmtUsdc(value) {
  if (value == null || value === "") return "-";
  const [whole, frac] = String(value).split(".");
  const w = Number(whole).toLocaleString("en-KE");
  return `${w}${frac ? "." + frac : ""}`;
}

function testnetTag(network) {
  return network === "testnet" ? '<span class="st-testnet">Testnet</span>' : "";
}

function usdcHtml(value, network) {
  if (value == null || value === "") return "-";
  return `<span class="st-nowrap">${escapeHtml(fmtUsdc(value))} USDC</span>${testnetTag(network)}`;
}

function stellarLink(url, network, label = "View on Stellar") {
  if (!url) return "";
  return `<a class="st-link" href="${escapeHtmlAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} ↗</a>${testnetTag(network)}`;
}

function shortKey(k) {
  if (!k) return "-";
  return k.length > 14 ? `${k.slice(0, 6)}…${k.slice(-6)}` : k;
}

// A coloured status word, reusing the chauffeur tone classes.
function stellarTone(text, tone) {
  return `<span class="status-badge ch-tone-${tone || "muted"}">${escapeHtml(text)}</span>`;
}

const STELLAR_ACTION_LABEL = {
  fund: "Deposit funded",
  lock: "Locked in escrow",
  release: "Released",
  release_early: "Released early",
  refund: "Refunded",
  dispute: "Disputed",
  resolve: "Dispute settled",
  return: "USDC returned to business",
  set_release_after: "Release date set",
  collect: "Waiver fee collected",
  settle: "Settled to Ardena",
  claim: "Claim filed on-chain",
  pay_claim: "Claim paid",
  reject_claim: "Claim rejected",
  set_settle_after: "Settle date set",
  send: "Sent out",
};

function stellarActionLabel(action) {
  return STELLAR_ACTION_LABEL[action] || String(action || "").replace(/_/g, " ");
}

// Transactions as a vertical timeline, each with its stellar.expert link.
function stellarTxTimelineHtml(transactions, network) {
  if (!transactions || !transactions.length) return '<div class="detail-note">No transactions on Stellar yet.</div>';
  return `<ol class="st-timeline">${transactions
    .map(
      (t) => `<li>
        <span class="st-dot"></span>
        <div>
          <strong>${escapeHtml(stellarActionLabel(t.action))}</strong>
          <div class="detail-note">${escapeHtml(fmtDateTime(t.at))}${t.amount_usdc ? " · " + escapeHtml(fmtUsdc(t.amount_usdc)) + " USDC" : ""}</div>
        </div>
        <div>${stellarLink(t.url, network)}</div>
      </li>`,
    )
    .join("")}</ol>`;
}

// ---- Side drawer (escrow / waiver / claim / run details) ----

function openStellarDrawer(title, bodyHtml) {
  closeStellarDrawer();
  const back = document.createElement("div");
  back.className = "st-drawer-back";
  back.id = "stellarDrawer";
  back.innerHTML = `
    <aside class="st-drawer" role="dialog" aria-modal="true">
      <header class="st-drawer-head">
        <h3></h3>
        <button type="button" class="btn btn-secondary btn-small" onclick="closeStellarDrawer()">Close</button>
      </header>
      <div class="st-drawer-body" id="stellarDrawerBody"></div>
    </aside>`;
  back.querySelector("h3").textContent = title;
  back.querySelector("#stellarDrawerBody").innerHTML = bodyHtml;
  back.addEventListener("mousedown", (e) => {
    if (e.target === back) closeStellarDrawer();
  });
  document.body.appendChild(back);
  document.addEventListener("keydown", stellarDrawerKey);
}

function setStellarDrawerBody(html) {
  const body = document.getElementById("stellarDrawerBody");
  if (body) body.innerHTML = html;
}

function closeStellarDrawer() {
  const el = document.getElementById("stellarDrawer");
  if (el) el.remove();
  document.removeEventListener("keydown", stellarDrawerKey);
}

function stellarDrawerKey(e) {
  // A dialog opened on top of the drawer handles its own Escape.
  if (e.key === "Escape" && !document.querySelector(".ui-dialog-overlay")) closeStellarDrawer();
}
