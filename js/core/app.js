// js/core/app.js — extracted from dashboard.js during the per-page refactor.
// Classic script (not a module): top-level functions and vars are global by design.

// Check authentication on load
window.addEventListener("DOMContentLoaded", async () => {
  const token = localStorage.getItem("admin_token");
  if (!token) {
    window.location.href = "/";
    return;
  }

  if (typeof isSessionExpired === "function" && isSessionExpired()) {
    logoutAndRedirect("Session expired. Please sign in again.");
    return;
  }

  // Render the sidebar from the single NAV_ITEMS config before anything reads
  // or wires the .nav-item elements.
  renderSidebar();

  // Load admin info (also applies role-based nav visibility)
  await loadAdminInfo();

  // Setup navigation
  setupNavigation();

  setupMobileNav();

  // Collapsible (icon-only) sidebar toggle
  setupSidebarCollapse();

  // Setup profile dropdown
  setupProfileDropdown();

  // Light/dark toggle in the top bar.
  initThemeToggle();

  // Surface attention-needed counts (support, cars) on the sidebar and keep
  // them fresh.
  startNavBadgePolling();

  // Open whatever page the URL points at, so a refresh (or a bookmarked link)
  // lands where the admin was rather than back on the dashboard.
  loadPage(pageFromHash());

  // Back/forward, and any other change to the hash.
  window.addEventListener("hashchange", () => {
    const page = pageFromHash();
    if (page !== currentDashboardPage) loadPage(page);
  });

  // Warn before the session lapses instead of redirecting out from under the
  // admin mid-task (js/core/session.js).
  setupSessionWatcher();

  // AI assistant launcher + panel, available on every page.
  setupAssistant();

  // Charts are painted to a canvas, so they don't re-colour themselves when the
  // theme changes — re-render the current page to redraw them.
  window.addEventListener("adminthemechange", () => {
    if (currentDashboardPage) loadPage(currentDashboardPage);
  });
});

// Load admin info
async function loadAdminInfo() {
  const profileName = document.getElementById("profileName");
  const profileEmail = document.getElementById("profileEmail");
  const profileAvatar = document.getElementById("profileAvatar");

  if (!profileName || !profileEmail || !profileAvatar) {
    console.error("Profile elements not found");
    return;
  }

  try {
    // Try to fetch from API first (most up-to-date)
    console.log("Fetching admin info from API...");
    const admin = await api.getCurrentAdmin();
    console.log("Admin data received:", admin);

    if (admin && (admin.full_name || admin.email)) {
      localStorage.setItem("admin_info", JSON.stringify(admin));
      profileName.textContent = admin.full_name || "Admin";
      profileEmail.textContent = admin.email || "";
      renderAdminAvatar(profileAvatar, admin.full_name || admin.email, admin);
      console.log("Admin profile loaded successfully");

      // Cache role globally for access control
      window.currentAdminRole = admin.role;
      configureNavigationForRole(admin.role);

      return;
    }
  } catch (error) {
    console.error("Error fetching admin from API:", error);
    // Fallback to localStorage if API fails
    try {
      const adminInfo = api.getAdminInfo();
      console.log("Admin info from localStorage:", adminInfo);
      if (adminInfo && (adminInfo.full_name || adminInfo.email)) {
        profileName.textContent = adminInfo.full_name || "Admin";
        profileEmail.textContent = adminInfo.email || "";
        renderAdminAvatar(
          profileAvatar,
          adminInfo.full_name || adminInfo.email,
          adminInfo,
        );
        console.log("Admin profile loaded from localStorage");

        // Cache role globally for access control
        window.currentAdminRole = adminInfo.role;
        configureNavigationForRole(adminInfo.role);

        return;
      }
    } catch (localError) {
      console.error("Error reading from localStorage:", localError);
    }
  }

  // If both fail, show error
  console.error("Failed to load admin profile");
  profileName.textContent = "Error";
  profileEmail.textContent = "Unable to load profile";
  profileAvatar.textContent = "?";
}

// ---------------------------------------------------------------------------
// Routing. The open page is kept in the URL hash (#cars, #b2b-fleet, ...) so a
// refresh, a bookmark and the browser's back button all behave. loadPage() is
// the single entry point: it writes the hash and highlights the nav, so every
// caller (sidebar clicks, "back to list" buttons, the profile menu) stays in
// sync without repeating that bookkeeping.
// ---------------------------------------------------------------------------

// The page currently rendered — used to ignore hashchange events we caused
// ourselves.
let currentDashboardPage = null;

function isKnownPage(page) {
  if (!page) return false;
  if (page === "my-profile") return true;
  return NAV_ITEMS.some((item) => item.page === page);
}

function pageFromHash() {
  const raw = decodeURIComponent(window.location.hash || "")
    .replace(/^#\/?/, "")
    .trim();
  return isKnownPage(raw) ? raw : "dashboard";
}

function setActiveNavItem(page) {
  document.querySelectorAll(".nav-item").forEach((nav) => {
    nav.classList.toggle("active", nav.getAttribute("data-page") === page);
  });
  revealNavItem(page);
}

// Setup navigation
function setupNavigation() {
  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      loadPage(item.getAttribute("data-page"));
      if (typeof window.closeAdminMobileNav === "function") {
        window.closeAdminMobileNav();
      }
    });
  });
}

// Configure sidebar/navigation visibility based on admin role
function configureNavigationForRole(role) {
  // Super and general admins manage admins; managers get a read-only view.
  const adminsNavItem = document.getElementById("adminsNavItem");
  if (adminsNavItem) {
    adminsNavItem.style.display = canViewAdmins(role) ? "" : "none";
  }

  const hideForCustomerService = [
    "revenue",
    "b2b-revenue",
    "withdrawals",
    "referrals",
    "referral-earnings",
    "payment-methods",
    "refunds",
    "subscribers",
  ];
  const hideForFinance = [
    "subscribers",
    "notifications",
    "feedback",
    "support",
    "b2b-support",
    "moderation",
  ];

  document.querySelectorAll(".nav-item").forEach((item) => {
    const page = item.getAttribute("data-page");
    if (CHAUFFEUR_PAGE_ROLES[page]) {
      if (!CHAUFFEUR_PAGE_ROLES[page].includes(role)) item.style.display = "none";
    } else if (role === "customer_service" && hideForCustomerService.includes(page)) {
      item.style.display = "none";
    } else if (role === "finance" && hideForFinance.includes(page)) {
      item.style.display = "none";
    }
  });

  // A group with nothing visible inside it is hidden altogether.
  refreshNavGroupVisibility();
  refreshNavGroupBadges();
}

// Chauffeurs pages are gated by an explicit allow-list (chauffer.md §1): the
// backend answers 403 to anyone else, so their nav entries are hidden instead.
const CHAUFFEUR_REVIEW_ROLES = ["super_admin", "general_admin", "manager", "customer_service"];
const CHAUFFEUR_MONEY_ROLES = ["super_admin", "general_admin", "finance"];
const CHAUFFEUR_PAGE_ROLES = {
  "chauffeur-applications": CHAUFFEUR_REVIEW_ROLES,
  "chauffeur-drivers": CHAUFFEUR_REVIEW_ROLES,
  "driving-licences": CHAUFFEUR_REVIEW_ROLES,
  // Same people verify renters' and hosts' IDs (app/admin/identity_reviews.py).
  "id-checks": CHAUFFEUR_REVIEW_ROLES,
  "chauffeur-hires": [...CHAUFFEUR_REVIEW_ROLES, "finance"],
  "chauffeur-withdrawals": CHAUFFEUR_MONEY_ROLES,
  "chauffeur-refunds": CHAUFFEUR_MONEY_ROLES,
  // Not a chauffeur page, but gated the same way: the backend moderates
  // testimonials for these roles only (app/admin/testimonials.py).
  "b2b-testimonials": ["super_admin", "general_admin", "manager"],
};

// Load page content
function loadPage(page) {
  // Enforce role-based access control for pages
  const role =
    window.currentAdminRole ||
    (function () {
      try {
        const info = api.getAdminInfo();
        return info?.role;
      } catch {
        return undefined;
      }
    })();

  if (role && !isPageAllowedForRole(page, role)) {
    alert("You do not have access to this section.");
    page = "dashboard";
  }

  currentDashboardPage = page;
  setActiveNavItem(page);

  // Keep the URL in step. Assigning the hash pushes a history entry, which is
  // what makes the back button walk through visited pages.
  const hashPage = decodeURIComponent(window.location.hash || "").replace(
    /^#\/?/,
    "",
  );
  if (hashPage !== page) window.location.hash = page;

  // Hide all pages
  document.querySelectorAll(".page-content").forEach((p) => {
    p.style.display = "none";
  });

  // Overlays belong to the page that opened them, so don't let a modal
  // survive a navigation.
  if (typeof closeEmailPreview === "function") closeEmailPreview();

  // Update page title
  const titles = {
    dashboard: "Overview",
    hosts: "Hosts",
    clients: "Clients",
    cars: "Cars",
    verifications: "Verifications",
    feedback: "Feedback",
    notifications: "Notifications",
    "payment-methods": "Payment Methods",
    bookings: "Bookings",
    withdrawals: "Withdrawals",
    referrals: "Referrals",
    "referral-earnings": "Referral Earnings",
    affiliates: "Affiliates",
    subscribers: "Email Service",
    revenue: "Revenue",
    support: "Support",
    moderation: "Moderation",
    b2b: "B2B Businesses",
    "b2b-fleet": "B2B Fleet",
    "b2b-support": "B2B Support",
    "b2b-revenue": "B2B Revenue",
    "b2b-testimonials": "B2B Testimonials",
    "driving-licences": "Driving Licences",
    "id-checks": "ID Checks",
    "deposit-claims": "Deposit Claims",
    "waiver-claims": "Waiver Claims",
    stellar: "Stellar",
    "status-incidents": "Status Page",
    "fuel-prices": "Fuel Prices",
    "service-health": "Service health",
    newsroom: "Newsroom",
    "chauffeur-applications": "Chauffeur Applications",
    "chauffeur-drivers": "Chauffeur Drivers",
    "chauffeur-hires": "Chauffeur Hires",
    "chauffeur-withdrawals": "Chauffeur Withdrawals",
    "chauffeur-refunds": "Chauffeur Refunds",
    admins: "Admins",
    "my-profile": "My Profile",
  };
  document.getElementById("pageTitle").textContent =
    titles[page] || "Overview";

  // Show selected page
  // Convert page name with hyphens to camelCase for element ID
  const pageId = page.replace(/-([a-z])/g, (g) => g[1].toUpperCase()) + "Page";
  const pageElement = document.getElementById(pageId);
  if (pageElement) {
    pageElement.style.display = "block";
  }

  // Load page-specific content
  switch (page) {
    case "dashboard":
      loadDashboard();
      break;
    case "hosts":
      loadHosts();
      break;
    case "clients":
      loadClients();
      break;
    case "cars":
      setupCarSearch();
      loadCars();
      break;
    case "verifications":
      loadVerifications();
      break;
    case "feedback":
      loadFeedback();
      break;
    case "notifications":
      switchNotificationTab("host");
      loadHostsForNotifications();
      setupNotificationsInteractions();
      updateNotifPreview();
      break;
    case "admins":
      setupAdminSearch();
      loadAdmins();
      break;
    case "payment-methods":
      setupPaymentMethodSearch();
      loadPaymentMethods();
      break;
    case "bookings":
      setupBookingSearch();
      loadBookings();
      break;
    case "revenue":
      loadRevenue();
      break;
    case "support":
      setupSupportSearch();
      loadSupportConversations();
      break;
    case "withdrawals":
      setupWithdrawalFilters();
      loadWithdrawals();
      break;
    case "referrals":
      setupReferrerSearch();
      switchReferralTab(currentReferralTab);
      break;
    case "referral-earnings":
      setupClientEarningFilters();
      loadClientReferralEarnings();
      break;
    case "refunds":
      setupRefundFilters();
      loadRefunds();
      break;
    case "subscribers":
      loadSubscribers();
      break;
    case "moderation":
      initModerationPage();
      break;
    case "b2b":
      initB2BPage();
      break;
    case "b2b-fleet":
      initB2BFleetPage();
      break;
    case "b2b-support":
      initB2BSupportPage();
      break;
    case "b2b-revenue":
      loadB2BRevenue();
      break;
    case "deposit-claims":
      initDepositClaimsPage();
      break;
    case "waiver-claims":
      initWaiverClaimsPage();
      break;
    case "stellar":
      initStellarPage();
      break;
    case "status-incidents":
      initStatusIncidentsPage();
      break;
    case "fuel-prices":
      initFuelPricesPage();
      break;
    case "service-health":
      initServiceHealthPage();
      break;
    case "newsroom":
      initNewsroomPage();
      break;
    case "affiliates":
      initAffiliatesPage();
      break;
    case "b2b-testimonials":
      initB2BTestimonialsPage();
      break;
    case "driving-licences":
      initDrivingLicencesPage();
      break;
    case "id-checks":
      initIdChecksPage();
      break;
    case "chauffeur-applications":
      initChauffeurApplicationsPage();
      break;
    case "chauffeur-drivers":
      initChauffeurDriversPage();
      break;
    case "chauffeur-hires":
      initChauffeurHiresPage();
      break;
    case "chauffeur-withdrawals":
      initChauffeurWithdrawalsPage();
      break;
    case "chauffeur-refunds":
      initChauffeurRefundsPage();
      break;
    case "my-profile":
      loadMyProfile();
      break;
  }

  // "At a glance" charts above or beside the page's list (js/core/insights.js).
  if (typeof renderPageInsights === "function") renderPageInsights(page);
}

// Check if a page is allowed for a given admin role
function isPageAllowedForRole(page, role) {
  if (CHAUFFEUR_PAGE_ROLES[page]) {
    return CHAUFFEUR_PAGE_ROLES[page].includes(role);
  }

  if (role === "super_admin" || role === "general_admin") {
    return true;
  }

  // Managers have full operational access plus the (read-only) admins section.
  if (role === "manager") {
    return true;
  }

  // Restrictions should mirror configureNavigationForRole
  const restrictedForCustomerService = new Set([
    "revenue",
    "b2b-revenue",
    "withdrawals",
    "referrals",
    "referral-earnings",
    "payment-methods",
    "refunds",
    "subscribers",
    "admins",
  ]);
  const restrictedForFinance = new Set([
    "subscribers",
    "notifications",
    "feedback",
    "support",
    "b2b-support",
    "moderation",
    "admins",
  ]);

  if (role === "customer_service") {
    return !restrictedForCustomerService.has(page);
  }
  if (role === "finance") {
    return !restrictedForFinance.has(page);
  }

  // Fallback: unknown roles get default access (same as current behavior)
  return true;
}
