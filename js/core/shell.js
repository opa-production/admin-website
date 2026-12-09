// js/core/shell.js — extracted from dashboard.js during the per-page refactor.
// Classic script (not a module): top-level functions and vars are global by design.

// ---------------------------------------------------------------------------
// Sidebar shell: the navigation is defined ONCE here and rendered into every
// page, so the sidebar can never diverge between pages (this is what caused the
// old reports page to show a shrunken nav). Add/rename/reorder pages here only.
// ---------------------------------------------------------------------------

// Inline line-icons (20x20, stroke = currentColor) keyed by name.
const NAV_ICONS = {
  dashboard:
    '<rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect>',
  hosts:
    '<circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-6 8-6s8 2 8 6"></path>',
  clients:
    '<circle cx="9" cy="8" r="3.2"></circle><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"></path><path d="M16 5.2a3.2 3.2 0 0 1 0 6.1"></path><path d="M17 14.5c2.4.5 4 2.2 4 4.5"></path>',
  cars: '<path d="M3 13l2-5a2 2 0 0 1 1.9-1.3h10.2A2 2 0 0 1 19 8l2 5"></path><path d="M3 13h18v4a1 1 0 0 1-1 1h-1a2 2 0 0 1-4 0H9a2 2 0 0 1-4 0H4a1 1 0 0 1-1-1z"></path>',
  feedback:
    '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
  notifications:
    '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.7 21a2 2 0 0 1-3.4 0"></path>',
  "payment-methods":
    '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="2" y1="10" x2="22" y2="10"></line>',
  bookings:
    '<rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>',
  withdrawals:
    '<rect x="2" y="5" width="20" height="14" rx="2"></rect><circle cx="12" cy="12" r="2.5"></circle>',
  referrals:
    '<circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.6" y1="10.7" x2="15.4" y2="6.3"></line><line x1="8.6" y1="13.3" x2="15.4" y2="17.7"></line>',
  "referral-earnings":
    '<ellipse cx="12" cy="6" rx="8" ry="3"></ellipse><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"></path><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"></path>',
  refunds:
    '<polyline points="9 14 4 9 9 4"></polyline><path d="M20 20v-5a4 4 0 0 0-4-4H4"></path>',
  subscribers:
    '<rect x="3" y="5" width="18" height="14" rx="2"></rect><polyline points="3 7 12 13 21 7"></polyline>',
  revenue:
    '<line x1="3" y1="21" x2="21" y2="21"></line><polyline points="4 15 9 10 13 14 20 6"></polyline>',
  support:
    '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="3.5"></circle><line x1="5.6" y1="5.6" x2="9.5" y2="9.5"></line><line x1="14.5" y1="14.5" x2="18.4" y2="18.4"></line><line x1="18.4" y1="5.6" x2="14.5" y2="9.5"></line><line x1="9.5" y1="14.5" x2="5.6" y2="18.4"></line>',
  moderation:
    '<path d="M12 3l8 3v5c0 4.5-3.2 8-8 10-4.8-2-8-5.5-8-10V6z"></path>',
  "id-checks":
    '<rect x="3" y="4" width="18" height="16" rx="2"></rect><circle cx="9" cy="10" r="2.2"></circle><path d="M5.8 16c.7-1.6 1.8-2.4 3.2-2.4s2.5.8 3.2 2.4"></path><polyline points="14 11 15.8 12.8 19 9.5"></polyline>',
  verifications:
    '<path d="M12 3l7.5 2.8v5.4c0 4.3-3 7.7-7.5 9.5-4.5-1.8-7.5-5.2-7.5-9.5V5.8z"></path><polyline points="9 12 11 14 15 9.8"></polyline>',
  admins:
    '<circle cx="9" cy="8" r="3.2"></circle><path d="M3 20c0-3.3 2.7-5 6-5 1.2 0 2.3.2 3.2.7"></path><circle cx="17.5" cy="16.5" r="3"></circle><line x1="17.5" y1="11.8" x2="17.5" y2="13.5"></line><line x1="17.5" y1="19.5" x2="17.5" y2="21.2"></line><line x1="21.5" y1="16.5" x2="19.8" y2="16.5"></line><line x1="15.2" y1="16.5" x2="13.5" y2="16.5"></line>',
  b2b: '<path d="M3 21h18"></path><path d="M5 21V7l7-4 7 4v14"></path><path d="M9 9h1.5M9 12h1.5M9 15h1.5M13.5 9H15M13.5 12H15M13.5 15H15"></path>',
  "b2b-support":
    '<path d="M4 18V8a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H8z"></path><path d="M17 10h1a2 2 0 0 1 2 2v9l-3-3h-6a2 2 0 0 1-2-2"></path>',
  "deposit-claims":
    '<path d="M12 3l8 3v5c0 4.5-3.2 8-8 10-4.8-2-8-5.5-8-10V6z"></path><path d="M12 8v5"></path><circle cx="12" cy="16" r="0.6"></circle>',
  "waiver-claims":
    '<path d="M12 3l8 3v5c0 4.5-3.2 8-8 10-4.8-2-8-5.5-8-10V6z"></path><path d="M9 12h6"></path><path d="M12 9v6"></path>',
  stellar:
    '<path d="M12 3l2.4 5.6L20 9.5l-4.3 3.9 1.2 5.9L12 16.4l-4.9 2.9 1.2-5.9L4 9.5l5.6-.9z"></path>',
  "service-health":
    '<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11z"></path><polyline points="7 12 10 12 11.5 9.5 13 14 14.5 12 17 12"></polyline>',
  "status-incidents":
    '<polyline points="3 12 7 12 10 5 14 19 17 12 21 12"></polyline>',
  "fuel-prices":
    '<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16"></path><path d="M3 21h12"></path><rect x="6" y="6" width="6" height="4" rx="0.5"></rect><path d="M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8.5L18 6"></path>',
  "b2b-revenue":
    '<path d="M3 21h18"></path><path d="M5 21V10l5-3v14"></path><path d="M10 21V4l9 4v13"></path><path d="M14 11v6"></path><path d="M12.6 12.4c.3-.9 2.8-.9 2.8.3 0 1.3-2.8.9-2.8 2.2 0 1.2 2.5 1.2 2.8.3"></path>',
  "driving-licences":
    '<rect x="3" y="5" width="18" height="14" rx="2"></rect><circle cx="9" cy="11" r="2"></circle><path d="M6 16c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2"></path><path d="M14.5 10h4"></path><path d="M14.5 13.5h3"></path>',
  "b2b-testimonials":
    '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 20l1-4.6A8 8 0 1 1 21 12z"></path><path d="M9 10.5h.01"></path><path d="M9 10.5c0 1.5-.6 2.5-1.6 3"></path><path d="M14 10.5h.01"></path><path d="M14 10.5c0 1.5-.6 2.5-1.6 3"></path>',
  newsroom:
    '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"></path><path d="M17 8h3v9a2 2 0 0 1-2 2"></path><line x1="7.5" y1="9" x2="13.5" y2="9"></line><line x1="7.5" y1="12.5" x2="13.5" y2="12.5"></line><line x1="7.5" y1="16" x2="11" y2="16"></line>',
  "b2b-fleet":
    '<path d="M5 17h14"></path><path d="M4 17v-4l2-5h12l2 5v4"></path><circle cx="7.5" cy="17.5" r="1.8"></circle><circle cx="16.5" cy="17.5" r="1.8"></circle><polyline points="9 6 11 8 15 4"></polyline>',
  affiliates:
    '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path>',
  "chauffeur-applications":
    '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="14 3 14 9 20 9"></polyline><polyline points="9 15 11 17 15 13"></polyline>',
  "chauffeur-drivers":
    '<circle cx="12" cy="12" r="9"></circle><circle cx="12" cy="12" r="2"></circle><path d="M3.5 10.5c5.5-1.5 11.5-1.5 17 0"></path><path d="M10.5 13.8 7 20.2"></path><path d="M13.5 13.8 17 20.2"></path>',
  "chauffeur-hires":
    '<circle cx="12" cy="10" r="3"></circle><path d="M12 21s-7-6.1-7-11a7 7 0 0 1 14 0c0 4.9-7 11-7 11z"></path>',
};

// Group headers in the sidebar. Items with a `group` are folded under that
// header (a dropdown the admin opens); items without one stay top-level.
const NAV_GROUPS = {
  marketplace: { label: "Marketplace", icon: "cars" },
  payments: { label: "Payments", icon: "payment-methods" },
  growth: { label: "Growth", icon: "referrals" },
  trust: { label: "Support & Trust", icon: "support" },
  b2b: { label: "B2B", icon: "b2b" },
  chauffeurs: { label: "Chauffeurs", icon: "chauffeur-drivers" },
  content: { label: "Content", icon: "newsroom" },
};

// Single source of truth for the sidebar. Order = display order; a group's
// header is drawn where its first item sits. `title` is the page heading when
// the sidebar label is shortened inside its group.
const NAV_ITEMS = [
  { page: "dashboard", label: "Overview", icon: "dashboard" },
  { page: "bookings", label: "Bookings", icon: "bookings" },
  { page: "revenue", label: "Revenue", icon: "revenue" },

  { page: "hosts", label: "Hosts", icon: "hosts", group: "marketplace" },
  { page: "clients", label: "Clients", icon: "clients", group: "marketplace" },
  { page: "cars", label: "Cars", icon: "cars", group: "marketplace" },
  { page: "verifications", label: "Verifications", icon: "verifications", group: "marketplace" },
  { page: "id-checks", label: "ID Checks", icon: "id-checks", group: "marketplace" },

  { page: "payment-methods", label: "Payment Methods", icon: "payment-methods", group: "payments" },
  { page: "withdrawals", label: "Withdrawals", icon: "withdrawals", group: "payments" },
  { page: "refunds", label: "Refunds", icon: "refunds", group: "payments" },
  { page: "deposit-claims", label: "Deposit Claims", icon: "deposit-claims", group: "payments" },
  // Stellar pilot (stellar.md Part 2). Hidden until the backend answers for
  // them: their badge sources below call revealPilotNav() on success, so a
  // backend without the endpoints never shows the rows.
  { page: "waiver-claims", label: "Waiver Claims", icon: "waiver-claims", group: "payments", hidden: true },
  { page: "stellar", label: "Stellar", icon: "stellar", group: "payments", hidden: true },

  { page: "referrals", label: "Referrals", icon: "referrals", group: "growth" },
  { page: "referral-earnings", label: "Referral Earnings", icon: "referral-earnings", group: "growth" },
  { page: "affiliates", label: "Affiliates", icon: "affiliates", group: "growth" },
  { page: "subscribers", label: "Email Service", icon: "subscribers", group: "growth" },
  { page: "notifications", label: "Notifications", icon: "notifications", group: "growth" },

  { page: "support", label: "Support", icon: "support", group: "trust" },
  { page: "moderation", label: "Moderation", icon: "moderation", group: "trust" },
  // Feedback is hidden for now (the page itself still works at #feedback).
  // Drop `hidden: true` to put it back in the sidebar.
  { page: "feedback", label: "Feedback", icon: "feedback", group: "trust", hidden: true },

  { page: "b2b", label: "Businesses", icon: "b2b", group: "b2b" },
  { page: "b2b-fleet", label: "Fleet", icon: "b2b-fleet", group: "b2b" },
  { page: "b2b-support", label: "Support", icon: "b2b-support", group: "b2b" },
  { page: "b2b-revenue", label: "Revenue", icon: "b2b-revenue", group: "b2b" },
  { page: "b2b-testimonials", label: "Testimonials", icon: "b2b-testimonials", group: "b2b" },

  // Chauffeurs (chauffer.md).
  { page: "chauffeur-applications", label: "Applications", icon: "chauffeur-applications", group: "chauffeurs" },
  { page: "chauffeur-drivers", label: "Drivers", icon: "chauffeur-drivers", group: "chauffeurs" },
  { page: "driving-licences", label: "Licences", icon: "driving-licences", group: "chauffeurs" },
  { page: "chauffeur-hires", label: "Hires", icon: "chauffeur-hires", group: "chauffeurs" },
  { page: "chauffeur-withdrawals", label: "Withdrawals", icon: "withdrawals", group: "chauffeurs" },
  { page: "chauffeur-refunds", label: "Refunds", icon: "refunds", group: "chauffeurs" },

  { page: "newsroom", label: "Newsroom", icon: "newsroom", group: "content" },
  { page: "status-incidents", label: "Status Page", icon: "status-incidents", group: "content" },
  { page: "fuel-prices", label: "Fuel Prices", icon: "fuel-prices", group: "content" },

  {
    page: "admins",
    label: "Admins",
    icon: "admins",
    id: "adminsNavItem",
    hidden: true,
  },
  // Last in the list, after Admins.
  { page: "service-health", label: "Service health", icon: "service-health" },
];

function navIconSvgEl(name) {
  return (
    '<svg class="nav-icon-svg" viewBox="0 0 24 24" width="20" height="20" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (NAV_ICONS[name] || "") +
    "</svg>"
  );
}

const NAV_GROUPS_OPEN_KEY = "admin_nav_groups_open";

function navOpenGroups() {
  try {
    return new Set(JSON.parse(localStorage.getItem(NAV_GROUPS_OPEN_KEY) || "[]"));
  } catch (e) {
    return new Set();
  }
}

function saveNavOpenGroups() {
  const open = Array.from(document.querySelectorAll(".nav-group.open")).map(
    (g) => g.dataset.group,
  );
  try {
    localStorage.setItem(NAV_GROUPS_OPEN_KEY, JSON.stringify(open));
  } catch (e) {
    /* storage blocked: the open state just won't survive a reload */
  }
}

function navItemHtml(item) {
  const cls = "nav-item" + (item.page === "dashboard" ? " active" : "");
  const idAttr = item.id ? ` id="${item.id}"` : "";
  const styleAttr = item.hidden ? ' style="display: none;"' : "";
  const groupAttr = item.group ? ` data-group="${item.group}"` : "";
  return (
    `<a href="#" class="${cls}" data-page="${item.page}"${idAttr}${styleAttr}${groupAttr} title="${item.label}">` +
    `<span class="nav-icon">${navIconSvgEl(item.icon)}</span>` +
    `<span class="nav-label">${item.label}</span>` +
    `<span class="nav-badge" id="navBadge-${item.page}" style="display:none;"></span>` +
    `</a>`
  );
}

// Render the sidebar nav from NAV_ITEMS. Must run before setupNavigation()
// (which wires click handlers) and before configureNavigationForRole().
function renderSidebar() {
  const nav = document.getElementById("sidebarNav");
  if (!nav) return;
  const open = navOpenGroups();
  const html = [];
  const seen = new Set();
  NAV_ITEMS.forEach((item) => {
    if (!item.group) {
      html.push(navItemHtml(item));
      return;
    }
    if (seen.has(item.group)) return;
    seen.add(item.group);
    const g = NAV_GROUPS[item.group] || { label: item.group, icon: "" };
    const children = NAV_ITEMS.filter((i) => i.group === item.group);
    const isOpen = open.has(item.group);
    html.push(
      `<div class="nav-group${isOpen ? " open" : ""}" data-group="${item.group}">` +
        `<button type="button" class="nav-group-toggle" aria-expanded="${isOpen}" title="${g.label}">` +
        `<span class="nav-icon">${navIconSvgEl(g.icon)}</span>` +
        `<span class="nav-label">${g.label}</span>` +
        `<span class="nav-badge nav-group-badge" style="display:none;"></span>` +
        `<svg class="nav-group-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>` +
        `</button>` +
        `<div class="nav-group-items"><div class="nav-group-inner">${children.map(navItemHtml).join("")}</div></div>` +
        `</div>`,
    );
  });
  nav.innerHTML = html.join("");
  refreshNavGroupVisibility();

  nav.querySelectorAll(".nav-group-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const group = btn.closest(".nav-group");
      const layout = document.getElementById("dashboardLayout");
      // In the icon-only rail the items can't show, so a group click widens
      // the sidebar and opens that group.
      if (layout && layout.classList.contains("sidebar-collapsed")) {
        document.getElementById("sidebarCollapseToggle")?.click();
        setNavGroupOpen(group, true);
        return;
      }
      setNavGroupOpen(group, !group.classList.contains("open"));
    });
  });
}

function setNavGroupOpen(group, isOpen) {
  if (!group) return;
  group.classList.toggle("open", isOpen);
  group.querySelector(".nav-group-toggle")?.setAttribute("aria-expanded", String(isOpen));
  saveNavOpenGroups();
}

// Open the group holding `page` and mark the group as holding the active page.
function revealNavItem(page) {
  document.querySelectorAll(".nav-group").forEach((g) => {
    const has = !!g.querySelector(`.nav-item[data-page="${page}"]`);
    g.classList.toggle("has-active", has);
    if (has && !g.classList.contains("open")) setNavGroupOpen(g, true);
  });
}

// A group with nothing visible inside (role rules, pilot pages) is hidden.
function refreshNavGroupVisibility() {
  document.querySelectorAll(".nav-group").forEach((g) => {
    const visible = Array.from(g.querySelectorAll(".nav-item")).some(
      (i) => i.style.display !== "none",
    );
    g.style.display = visible ? "" : "none";
  });
}

// Sum the waiting counts of a group's items onto its header, so a closed
// group still shows there's work inside.
function refreshNavGroupBadges() {
  document.querySelectorAll(".nav-group").forEach((g) => {
    let sum = 0;
    g.querySelectorAll(".nav-item").forEach((i) => {
      if (i.style.display === "none") return;
      sum += Number(navBadgeCounts[i.dataset.page] || 0);
    });
    const el = g.querySelector(".nav-group-badge");
    if (!el) return;
    el.textContent = sum > 99 ? "99+" : String(sum);
    el.style.display = sum > 0 ? "" : "none";
  });
}

// ---------------------------------------------------------------------------
// Sidebar notification badges: surface work that needs the admin's attention
// (unread support, cars to verify, payouts, requests to approve) on the nav itself.
// ---------------------------------------------------------------------------
const navBadgeCounts = {};

function setNavBadge(page, count) {
  const el = document.getElementById("navBadge-" + page);
  if (!el) return;
  const n = Number(count) || 0;
  navBadgeCounts[page] = n;
  if (n > 0) {
    el.textContent = n > 99 ? "99+" : String(n);
    el.style.display = "";
    el.setAttribute("title", n + " need attention");
  } else {
    el.textContent = "";
    el.style.display = "none";
    el.removeAttribute("title");
  }
  refreshNavGroupBadges();
}

let navBadgeTimer = null;

// A list endpoint's total for one status, read off a limit=1 page. Background,
// so a role that can't reach the endpoint skips its badge instead of being
// signed out.
async function navQueueTotal(path, params) {
  const qs = new URLSearchParams({ limit: 1, ...params }).toString();
  const res = await apiRequest(`${path}?${qs}`, { background: true });
  return res.total || 0;
}

// Every badge: the page it sits on and how many items are waiting on an
// admin there. Each source is fetched on its own, so one failing (no access,
// endpoint not deployed, offline) leaves the others — and its own last
// value — alone.
const NAV_BADGE_SOURCES = [
  // People whose ID Dojah couldn't check; they can't book until someone decides.
  ["id-checks", async () =>
    (await api.getIdChecks({ state: "waiting", limit: 1 }, { background: true })).waiting],
  // Outside services that are down right now (BACKEND_SERVICE_HEALTH.md).
  ["service-health", async () =>
    ((await api.getServiceHealth({ background: true })).services || []).filter((s) => s.status === "down").length],
  // Cars awaiting verification (neither approved nor rejected yet).
  ["cars", async () =>
    (await api.getVerificationQueueStats({ background: true })).cars_awaiting_verification],
  // Unread support conversations needing a reply.
  ["support", async () =>
    (await api.getSupportConversations({ page: 1, limit: 1 }, { background: true })).unread_count],
  // B2B threads whose newest message is from the business (support.md §2).
  // Its own endpoint rather than a field off the inbox list, so the badge is
  // the whole backlog and never disagrees with a filtered view of the page.
  ["b2b-support", async () =>
    (await api.getB2BSupportUnansweredCount({ background: true })).count],
  // Payouts a host asked for that nobody has paid or rejected.
  ["withdrawals", () => navQueueTotal("/admin/withdrawals", { status: "pending" })],
  ["refunds", () => navQueueTotal("/admin/refunds", { status: "pending" })],
  ["deposit-claims", () => navQueueTotal("/admin/deposit-claims", { status: "pending" })],
  // Stellar pilot: these double as the "is it deployed?" probe.
  ["waiver-claims", async () => {
    const data = await api.getWaiverClaims({ status: "pending", limit: 1 }, { background: true });
    revealPilotNav("waiver-claims");
    return data.total ?? (data.counts || {}).pending ?? 0;
  }],
  ["stellar", async () => {
    const overview = await api.getStellarOverview({ background: true });
    revealPilotNav("stellar");
    return overview.alerts_open || 0;
  }],
  // Listing reports nobody has resolved: received + reviewing.
  ["moderation", async () => {
    const [received, reviewing] = await Promise.all([
      navQueueTotal("/admin/listing-reports", { status: "received" }),
      navQueueTotal("/admin/listing-reports", { status: "reviewing" }),
    ]);
    return received + reviewing;
  }],
  // Marketers who applied on ardena.co.ke/affiliate and are waiting for an answer.
  ["affiliates", async () =>
    (await apiRequest("/admin/affiliates/applications?status=pending&limit=1", { background: true })).counts.pending],
  // Testimonials businesses sent for the landing page. Only moderators get a count.
  ["b2b-testimonials", async () => {
    const role = window.currentAdminRole || (typeof currentAdminInfo === "function" ? (currentAdminInfo() || {}).role : null);
    if (!["super_admin", "general_admin", "manager"].includes(role)) return 0;
    const data = await apiRequest("/admin/testimonials?status=pending", { background: true });
    return (data.items || []).length;
  }],
  // Businesses that applied for access and are waiting for an answer.
  ["b2b", () => navQueueTotal("/admin/b2b/access-requests", { status: "pending" })],
  // Business cars published to the app that only our review is holding back.
  ["b2b-fleet", async () =>
    (await apiRequest("/admin/b2b/fleet/cars/stats", { background: true })).pending_review],
  // People who asked to write for the newsroom. Only a super admin can
  // approve them, so nobody else is shown a count they can't act on.
  ["newsroom", async () => {
    if (typeof canManageAdmins === "function" && !canManageAdmins()) return 0;
    const rows = await apiRequest("/admin/newsroom/requests?status=pending", { background: true });
    return Array.isArray(rows) ? rows.length : 0;
  }],
];

// The four Chauffeurs badges come from one summary call (chauffer.md §2).
const CHAUFFEUR_SUMMARY_BADGES = [
  ["chauffeur-applications", "applications_pending"],
  ["chauffeur-withdrawals", "payouts_processing"],
  ["chauffeur-refunds", "refunds_pending"],
  ["chauffeur-hires", "stuck_trips"],
];

async function refreshChauffeurBadges() {
  try {
    const summary = await api.getChauffeurSummary({ background: true });
    CHAUFFEUR_SUMMARY_BADGES.forEach(([page, field]) =>
      setNavBadge(page, summary[field]),
    );
  } catch (e) {
    /* no access / not deployed — leave badges as-is */
  }
}

// Fetch the counts that drive the badges.
async function refreshNavBadges() {
  if (!localStorage.getItem("admin_token")) return;
  await Promise.all([
    ...NAV_BADGE_SOURCES.map(async ([page, count]) => {
      try {
        setNavBadge(page, (await count()) || 0);
      } catch (e) {
        /* no access / offline — leave badge as-is */
      }
    }),
    refreshChauffeurBadges(),
  ]);
}

// Poll periodically so the badges self-heal without a page reload.
// Resolves once the first round of counts is in (the Overview reads them).
let navBadgesReady = Promise.resolve();

function startNavBadgePolling() {
  navBadgesReady = refreshNavBadges();
  if (navBadgeTimer) clearInterval(navBadgeTimer);
  navBadgeTimer = setInterval(refreshNavBadges, 60000);
}

// Collapsible sidebar (desktop): icon-only rail when collapsed, state persisted.
const SIDEBAR_COLLAPSE_KEY = "admin_sidebar_collapsed";

function setupSidebarCollapse() {
  const layout = document.getElementById("dashboardLayout");
  const btn = document.getElementById("sidebarCollapseToggle");
  if (!layout || !btn) return;

  const apply = (collapsed) => {
    layout.classList.toggle("sidebar-collapsed", collapsed);
    btn.setAttribute("aria-expanded", String(!collapsed));
    btn.setAttribute(
      "aria-label",
      collapsed ? "Expand sidebar" : "Collapse sidebar",
    );
    btn.setAttribute(
      "title",
      collapsed ? "Expand sidebar" : "Collapse sidebar",
    );
  };

  apply(localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1");

  btn.addEventListener("click", () => {
    const collapsed = !layout.classList.contains("sidebar-collapsed");
    apply(collapsed);
    localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? "1" : "0");
  });
}

// Mobile sidebar (off-canvas below --admin-mobile-breakpoint)
function setupMobileNav() {
  const layout = document.getElementById("dashboardLayout");
  const toggle = document.getElementById("mobileNavToggle");
  const backdrop = document.getElementById("sidebarBackdrop");
  if (!layout || !toggle || !backdrop) {
    return;
  }

  function closeNav() {
    layout.classList.remove("sidebar-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Open menu");
    document.body.classList.remove("admin-nav-open");
    backdrop.setAttribute("aria-hidden", "true");
  }

  function openNav() {
    layout.classList.add("sidebar-open");
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", "Close menu");
    document.body.classList.add("admin-nav-open");
    backdrop.setAttribute("aria-hidden", "false");
  }

  function toggleNav() {
    if (layout.classList.contains("sidebar-open")) {
      closeNav();
    } else {
      openNav();
    }
  }

  toggle.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleNav();
  });

  backdrop.addEventListener("click", () => closeNav());

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && layout.classList.contains("sidebar-open")) {
      closeNav();
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 900) {
      closeNav();
    }
  });

  window.closeAdminMobileNav = closeNav;
}

// Wire the dark mode button in the top bar. The theme itself is applied
// by js/core/theme.js (which runs in <head>); this only reflects and flips it.
function initThemeToggle() {
  const toggle = document.getElementById("themeToggle");
  if (!toggle || !window.adminTheme) return;

  const sync = () => {
    toggle.setAttribute(
      "aria-checked",
      window.adminTheme.current() === "dark" ? "true" : "false",
    );
  };

  toggle.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.adminTheme.toggle();
    sync();
  });

  // Keeps the switch honest when the OS theme changes underneath us.
  window.addEventListener("adminthemechange", sync);
  sync();
}

// Setup profile dropdown
function setupProfileDropdown() {
  const profileButton = document.getElementById("profileButton");
  const profileMenu = document.getElementById("profileMenu");
  const logoutLink = document.getElementById("logoutLink");

  // The account block sits at the bottom of the sidebar and expands upward.
  const account = document.getElementById("sidebarAccount");
  const setOpen = (open) => {
    account.classList.toggle("open", open);
    profileButton.setAttribute("aria-expanded", String(open));
  };
  profileButton.addEventListener("click", (e) => {
    e.stopPropagation();
    // In the collapsed rail there's no room to expand: go straight to Profile.
    if (document.querySelector(".dashboard-layout.sidebar-collapsed") && window.innerWidth > 768) {
      loadPage("my-profile");
      return;
    }
    setOpen(!account.classList.contains("open"));
  });

  // Close when clicking outside
  document.addEventListener("click", (e) => {
    if (!account.contains(e.target)) setOpen(false);
  });

  logoutLink.addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      await api.logout();
    } catch (error) {
      console.error("Logout error:", error);
    }
    localStorage.removeItem("admin_token");
    localStorage.removeItem("admin_info");
    localStorage.removeItem("admin_session_expiry");
    window.location.href = "/";
  });

  // Profile link
  const profileLink = document.getElementById("profileLink");
  if (profileLink) {
    profileLink.addEventListener("click", (e) => {
      e.preventDefault();
      account.classList.remove("open");
      profileButton.setAttribute("aria-expanded", "false");
      // Route through loadPage so the URL hash records the profile page and a
      // refresh stays on it.
      loadPage("my-profile");
    });
  }
}
