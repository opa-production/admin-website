const API_BASE_URL = "https://api.ardena.xyz/api/v1";
const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

function getSessionExpiry() {
  return Number(localStorage.getItem("admin_session_expiry") || "0");
}

function setSessionExpiry() {
  localStorage.setItem(
    "admin_session_expiry",
    String(Date.now() + SESSION_TIMEOUT_MS),
  );
}

function clearSessionStorage() {
  localStorage.removeItem("admin_token");
  localStorage.removeItem("admin_info");
  localStorage.removeItem("admin_session_expiry");
}

function isSessionExpired() {
  const expiry = getSessionExpiry();
  return expiry > 0 && Date.now() >= expiry;
}

// Reason for the last forced sign-out, read once by the login page. Session
// storage (not local) so it dies with the tab and never resurfaces later.
const LOGOUT_REASON_KEY = "admin_logout_reason";

function setLogoutReason(message) {
  try {
    if (message) sessionStorage.setItem(LOGOUT_REASON_KEY, message);
  } catch (e) {
    /* storage blocked — the redirect still happens, just unexplained */
  }
}

function takeLogoutReason() {
  try {
    const reason = sessionStorage.getItem(LOGOUT_REASON_KEY);
    sessionStorage.removeItem(LOGOUT_REASON_KEY);
    return reason;
  } catch (e) {
    return null;
  }
}

function logoutAndRedirect(message = "Session expired") {
  clearSessionStorage();
  if (message) {
    console.warn(message);
  }
  setLogoutReason(message);
  window.location.href = "/";
  throw new Error(message);
}

// Ping the current API to verify connectivity (call on load to confirm backend is reached)
async function checkApiReachable() {
  const url = API_BASE_URL + "/ping";
  try {
    const r = await fetch(url);
    const ok = r.ok;
    const data = ok ? await r.json().catch(() => ({})) : {};
    console.log("[Admin API]", API_BASE_URL, ok ? "OK" : r.status, data);
    return { ok, status: r.status, data };
  } catch (e) {
    console.warn("[Admin API] Cannot reach", url, e.message);
    return { ok: false, status: 0, error: e.message };
  }
}

// Get stored admin token
function getAuthToken() {
  return localStorage.getItem("admin_token");
}

// Get stored admin info
function getAdminInfo() {
  const info = localStorage.getItem("admin_info");
  return info ? JSON.parse(info) : null;
}

// The message to show for a failed request. FastAPI's `detail` is a sentence
// for errors the backend raises itself, but a LIST of objects when a request
// fails validation (422): one per rejected field. Passing that list straight to
// `new Error()` is how a toast ends up reading "[object Object]", which hides
// the one thing worth knowing: which field was wrong.
function apiErrorMessage(data) {
  const detail = data && data.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail
      .map((item) => {
        if (!item || typeof item !== "object") return String(item);
        const field = (item.loc || [])
          .filter((part) => !["query", "body", "path", "header"].includes(part))
          .join(".");
        const message = item.msg || "is not valid";
        return field ? `${field}: ${message}` : message;
      })
      .join("; ");
  }
  if (detail && typeof detail === "object") {
    return detail.message || detail.msg || JSON.stringify(detail);
  }
  return "Request failed";
}

// Make authenticated API request
async function apiRequest(endpoint, options = {}) {
  if (isSessionExpired()) {
    logoutAndRedirect("Session expired. Please sign in again.");
  }

  const token = getAuthToken();
  if (!token) {
    throw new Error("Not authenticated");
  }

  const defaultOptions = {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  };

  console.log(`Making API request to: ${API_BASE_URL}${endpoint}`, {
    method: options.method || "GET",
    headers: {
      ...defaultOptions.headers,
      ...options.headers,
    },
  });

  const headers = { ...defaultOptions.headers, ...options.headers };
  // A FormData body (file upload) needs the browser to set its own multipart
  // Content-Type with the boundary; the JSON default would break it.
  if (typeof FormData !== "undefined" && options.body instanceof FormData) {
    delete headers["Content-Type"];
  }

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...defaultOptions,
    ...options,
    headers,
  });

  console.log(`API response status: ${response.status}`, response.statusText);

  // Handle empty responses (like DELETE)
  let data;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = {};
  }

  if (response.status === 401) {
    // A 401 on a *background* call (the sidebar badge poll, say) is not proof
    // the session is dead — an endpoint the role can't reach, or one that
    // isn't deployed yet, answers the same way. Evicting the admin over one of
    // those is how a working session ends up back at the login screen.
    // Foreground calls still sign out, because there the 401 IS the answer to
    // what the admin asked for.
    if (options.background) {
      const err = new Error("Unauthorized");
      err.status = 401;
      throw err;
    }
    clearSessionStorage();
    setLogoutReason(
      "Signed out: the server rejected this session (401 on " + endpoint + ").",
    );
    window.location.href = "/";
    throw new Error("Unauthorized");
  }

  if (!response.ok) {
    const err = new Error(apiErrorMessage(data));
    err.status = response.status;
    throw err;
  }

  return data;
}

// Query string without empty values (the Stellar endpoints treat "" as a filter).
function stellarQs(params = {}) {
  return new URLSearchParams(
    Object.entries(params).filter(([, v]) => v != null && v !== ""),
  ).toString();
}

// Download a file from an authenticated endpoint (the Stellar CSV exports):
// fetch it with the token, then save the blob under `filename`.
async function apiDownload(endpoint, filename) {
  const token = getAuthToken();
  if (!token) throw new Error("Not authenticated");
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const err = new Error(apiErrorMessage(data));
    err.status = response.status;
    throw err;
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Streaming chat. Not routed through apiRequest(): that awaits response.json(),
// which defeats the point. Auth and the 401 handling are duplicated here on
// purpose — this is the only streaming endpoint in the dashboard.
async function assistantStream(body, handlers) {
  const token = getAuthToken();
  if (!token) throw new Error("Not authenticated");

  const response = await fetch(`${API_BASE_URL}/admin/assistant/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });

  if (response.status === 401) {
    clearSessionStorage();
    setLogoutReason("Signed out: the server rejected this session.");
    window.location.href = "/";
    throw new Error("Unauthorized");
  }
  if (!response.ok) {
    // A failure before the stream starts is still plain JSON.
    const data = await response.json().catch(() => ({}));
    const err = new Error(
      data.detail || "The assistant is unavailable right now.",
    );
    err.status = response.status;
    throw err;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // Frames are separated by a blank line.
    const frames = buffer.split("\n\n");
    buffer = frames.pop();

    for (const frame of frames) {
      if (!frame.startsWith("event:")) continue; // a ": ping" comment
      const [head, ...rest] = frame.split("\n");
      const event = head.slice(6).trim();
      const dataLine = rest.find((l) => l.startsWith("data:"));
      if (!dataLine) continue;
      let payload;
      try {
        payload = JSON.parse(dataLine.slice(5).trim());
      } catch (e) {
        continue;
      }
      if (handlers[event]) handlers[event](payload);
    }
  }
}

// API methods
const api = {
  // Admin
  getCurrentAdmin: () => apiRequest("/admin/me"),
  logout: () => apiRequest("/admin/auth/logout", { method: "POST" }),

  // Whole-table aggregates for a list page's chart strip (js/core/insights.js).
  // 404 = no aggregate for that page yet; the caller samples the list instead.
  getInsights: (resource, days = 30, months = 6) =>
    apiRequest(
      `/admin/insights/${encodeURIComponent(resource)}?days=${days}&months=${months}`,
      { background: true },
    ),

  // Dashboard
  getDashboardStats: () => apiRequest("/admin/dashboard/stats"),
  getRecentActivity: () => apiRequest("/admin/dashboard/activity"),
  getVerificationQueueStats: (opts = {}) =>
    apiRequest("/admin/dashboard/verification-queue", opts),
  getRevenueStats: () => apiRequest("/admin/dashboard/revenue"),
  getKycTrends: () => apiRequest("/admin/dashboard/kyc-trends"),
  getBookingTrends: (days = 14) =>
    apiRequest(`/admin/dashboard/booking-trends?days=${days}`),
  // Snapshot per user type: { total, verified, pending, verified_percentage }.
  getKycStats: () => apiRequest("/admin/dashboard/kyc-stats"),

  // Hosts
  getHosts: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/hosts${queryString ? "?" + queryString : ""}`);
  },
  getHost: (id) => apiRequest(`/admin/hosts/${id}`),
  updateHost: (id, data) =>
    apiRequest(`/admin/hosts/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deactivateHost: (id) =>
    apiRequest(`/admin/hosts/${id}/deactivate`, { method: "PUT" }),
  activateHost: (id) =>
    apiRequest(`/admin/hosts/${id}/activate`, { method: "PUT" }),
  deleteHost: (id) => apiRequest(`/admin/hosts/${id}`, { method: "DELETE" }),
  // Super-admin only. Returns the new password once, in the body — there is no
  // endpoint that fetches it again.
  resetHostPassword: (id) =>
    apiRequest(`/admin/hosts/${id}/reset-password`, { method: "POST" }),
  getHostCars: (id) => apiRequest(`/admin/hosts/${id}/cars`),
  getHostPaymentMethods: (id) =>
    apiRequest(`/admin/hosts/${id}/payment-methods`),
  getHostFeedback: (id) => apiRequest(`/admin/hosts/${id}/feedback`),

  // Clients
  getClients: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/clients${queryString ? "?" + queryString : ""}`);
  },
  getClient: (id) => apiRequest(`/admin/clients/${id}`),
  updateClient: (id, data) =>
    apiRequest(`/admin/clients/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deactivateClient: (id) =>
    apiRequest(`/admin/clients/${id}/deactivate`, { method: "PUT" }),
  activateClient: (id) =>
    apiRequest(`/admin/clients/${id}/activate`, { method: "PUT" }),
  deleteClient: (id) =>
    apiRequest(`/admin/clients/${id}`, { method: "DELETE" }),

  // Cars
  getCars: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/cars${queryString ? "?" + queryString : ""}`);
  },
  getCar: (id) => apiRequest(`/admin/cars/${id}`),
  getCarMedia: (id) => apiRequest(`/admin/cars/${id}/media`),
  replaceCarCover: (id, file) => {
    const body = new FormData();
    body.append("file", file);
    return apiRequest(`/admin/cars/${id}/cover`, { method: "POST", body });
  },
  deleteCarPhotos: (id, urls) =>
    apiRequest(`/admin/cars/${id}/photos/delete`, {
      method: "POST",
      body: JSON.stringify({ urls }),
    }),
  approveCar: (id) =>
    apiRequest(`/admin/cars/${id}/approve`, { method: "PUT" }),
  rejectCar: (id, rejectionReason) =>
    apiRequest(`/admin/cars/${id}/reject`, {
      method: "PUT",
      body: JSON.stringify({ rejection_reason: rejectionReason }),
    }),
  updateCarStatus: (id, status, rejectionReason = null) => {
    const body = { verification_status: status };
    if (rejectionReason) {
      body.rejection_reason = rejectionReason;
    }
    return apiRequest(`/admin/cars/${id}/status`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },
  // One decision for several cars. status: awaiting | verified | denied; a
  // reason is required for denied and is what each host sees.
  bulkUpdateCarStatus: (carIds, status, rejectionReason = null) => {
    const body = { car_ids: carIds, verification_status: status };
    if (rejectionReason) body.rejection_reason = rejectionReason;
    return apiRequest("/admin/cars/bulk-status", {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },
  // The three review queues, each its own endpoint (page/limit only).
  getCarsByReviewQueue: (queue, params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/cars/${queue}${queryString ? "?" + queryString : ""}`,
    );
  },
  hideCar: (id) => apiRequest(`/admin/cars/${id}/hide`, { method: "PUT" }),
  showCar: (id) => apiRequest(`/admin/cars/${id}/show`, { method: "PUT" }),
  deleteCar: (id) => apiRequest(`/admin/cars/${id}`, { method: "DELETE" }),

  // Feedback
  getFeedback: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/feedback${queryString ? "?" + queryString : ""}`);
  },

  getFeedbackItem: (id) => apiRequest(`/admin/feedback/${id}`),
  flagFeedback: (id) =>
    apiRequest(`/admin/feedback/${id}/flag`, { method: "PUT" }),
  unflagFeedback: (id) =>
    apiRequest(`/admin/feedback/${id}/unflag`, { method: "PUT" }),
  deleteFeedback: (id) =>
    apiRequest(`/admin/feedback/${id}`, { method: "DELETE" }),

  // Notifications
  broadcastToHosts: (data) =>
    apiRequest("/admin/notifications/broadcast-hosts", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  broadcastToClients: (data) =>
    apiRequest("/admin/notifications/broadcast-clients", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  broadcastToClientsByPreferences: (data) =>
    apiRequest("/admin/notifications/broadcast-clients-preferences", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  sendToUser: (data) =>
    apiRequest("/admin/notifications/send", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // Clients
  getClients: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/clients${queryString ? "?" + queryString : ""}`);
  },

  // Admin Management
  getAdmins: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/admins${queryString ? "?" + queryString : ""}`);
  },
  getAdmin: (id) => apiRequest(`/admin/admins/${id}`),
  createAdmin: (data) =>
    apiRequest("/admin/admins", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  // Invite flow: server generates a temp password and emails credentials (no password sent). See invite.md
  inviteAdmin: (data) =>
    apiRequest("/admin/admins/invite", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  resendAdminCredentials: (id) =>
    apiRequest(`/admin/admins/${id}/resend-credentials`, { method: "POST" }),
  updateAdmin: (id, data) =>
    apiRequest(`/admin/admins/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  deleteAdmin: (id) => apiRequest(`/admin/admins/${id}`, { method: "DELETE" }),
  changeAdminPassword: (id, data) =>
    apiRequest(`/admin/admins/${id}/password`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  activateAdmin: (id) =>
    apiRequest(`/admin/admins/${id}/activate`, { method: "PUT" }),
  deactivateAdmin: (id) =>
    apiRequest(`/admin/admins/${id}/deactivate`, { method: "PUT" }),

  // Own Profile Management
  // AI assistant. The buffered endpoint; the panel prefers assistantStream()
  // and keeps this as the fallback.
  assistantChat: (data) =>
    apiRequest("/admin/assistant/chat", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  assistantStream: (data, handlers) => assistantStream(data, handlers),
  // This admin's own past threads, newest first, and one thread's messages.
  getAssistantConversations: (limit = 20) =>
    apiRequest(`/admin/assistant/conversations?limit=${limit}`),
  getAssistantConversation: (id) =>
    apiRequest(`/admin/assistant/conversation/${id}`),
  closeAssistantConversation: (id) =>
    apiRequest(`/admin/assistant/conversation/${id}/close`, { method: "POST" }),

  updateOwnProfile: (data) =>
    apiRequest("/admin/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  // A saved mobile number is stored but unverified: it receives no sign-in
  // codes until a code sent *to that number* comes back through here. Without
  // this step sign-in codes stay email-only.
  verifyOwnPhone: (code) =>
    apiRequest("/admin/profile/phone/verify", {
      method: "POST",
      body: JSON.stringify({ code: code }),
    }),
  resendOwnPhoneCode: () =>
    apiRequest("/admin/profile/phone/resend", { method: "POST" }),
  changeOwnPassword: (data) =>
    apiRequest("/admin/change-password", {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  // Payment Methods
  getPaymentMethods: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/payment-methods${queryString ? "?" + queryString : ""}`,
    );
  },
  getPaymentMethod: (id) => apiRequest(`/admin/payment-methods/${id}`),
  deletePaymentMethod: (id) =>
    apiRequest(`/admin/payment-methods/${id}`, { method: "DELETE" }),

  // Support Conversations
  getSupportConversations: (params = {}, opts = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/support/conversations${queryString ? "?" + queryString : ""}`,
      opts,
    );
  },
  getSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}`),
  respondToSupportConversation: (id, message) =>
    apiRequest(`/admin/support/conversations/${id}/respond`, {
      method: "POST",
      body: JSON.stringify({ message }),
    }),
  closeSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}/close`, { method: "PUT" }),
  reopenSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}/reopen`, { method: "PUT" }),
  // Archive takes a conversation out of the default inbox without changing its
  // status; list it again with `archived=true`. See ADMIN_ACTIONS_BACKEND.md §2.
  archiveSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}/archive`, { method: "PUT" }),
  unarchiveSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}/unarchive`, {
      method: "PUT",
    }),
  // Permanent: the conversation and every message in it. Super and general
  // admins only.
  deleteSupportConversation: (id) =>
    apiRequest(`/admin/support/conversations/${id}`, { method: "DELETE" }),

  // Bookings
  getBookings: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/bookings${queryString ? "?" + queryString : ""}`);
  },
  getBooking: (bookingId) => apiRequest(`/admin/bookings/${bookingId}`),
  updateBookingStatus: (bookingId, newStatus, reason = null) => {
    const params = new URLSearchParams({ new_status: newStatus });
    if (reason) params.append("reason", reason);
    return apiRequest(
      `/admin/bookings/${bookingId}/status?${params.toString()}`,
      { method: "PUT" },
    );
  },
  cancelBooking: (bookingId, reason = null) => {
    const params = reason ? new URLSearchParams({ reason }) : "";
    return apiRequest(
      `/admin/bookings/${bookingId}/cancel${params ? "?" + params.toString() : ""}`,
      { method: "POST" },
    );
  },
  confirmBooking: (bookingId) =>
    apiRequest(`/admin/bookings/${bookingId}/confirm`, { method: "POST" }),
  deleteBooking: (bookingId) =>
    apiRequest(`/admin/bookings/${bookingId}`, { method: "DELETE" }),
  getBookingStats: () => apiRequest("/admin/bookings/stats"),

  // Refunds
  getRefunds: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/refunds${queryString ? "?" + queryString : ""}`);
  },
  getRefund: (id) => apiRequest(`/admin/refunds/${id}`),
  createRefund: (data) =>
    apiRequest("/admin/refunds", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateRefund: (id, data) =>
    apiRequest(`/admin/refunds/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  // Withdrawals
  getWithdrawals: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/withdrawals${queryString ? "?" + queryString : ""}`,
    );
  },
  getWithdrawal: (id) => apiRequest(`/admin/withdrawals/${id}`),
  updateWithdrawalStatus: (id, data) =>
    apiRequest(`/admin/withdrawals/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  // Referrers (who referred whom) — see refferals.md
  // Hosts who referred other hosts
  getReferrers: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/referrers${queryString ? "?" + queryString : ""}`,
    );
  },
  getReferrer: (hostId) => apiRequest(`/admin/referrers/${hostId}`),
  // Clients who referred hosts (parity)
  getClientReferrers: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/client-referrers${queryString ? "?" + queryString : ""}`,
    );
  },
  getClientReferrer: (clientId) =>
    apiRequest(`/admin/client-referrers/${clientId}`),

  // Client referral earnings (client referred a host) — see refferals.md §1
  getClientReferralEarnings: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/client-referral-earnings${queryString ? "?" + queryString : ""}`,
    );
  },
  reverseClientReferralEarning: (id, reason) =>
    apiRequest(`/admin/client-referral-earnings/${id}/reverse`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Host referral earnings (a host referred a host). Same shape and rules as
  // the client ones above, keyed on referrer_host_id.
  getReferralEarnings: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/referral-earnings${queryString ? "?" + queryString : ""}`,
    );
  },
  reverseReferralEarning: (id, reason) =>
    apiRequest(`/admin/referral-earnings/${id}/reverse`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Deposit claims: a host asks to keep part of a renter's deposit.
  // decision: approved (full) | partial (0 < amount < requested) | rejected.
  getDepositClaims: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/deposit-claims${queryString ? "?" + queryString : ""}`,
    );
  },
  getDepositClaim: (id) => apiRequest(`/admin/deposit-claims/${id}`),

  // ---- Stellar pilot (stellar.md, Part 2) ----
  // Damage-waiver claims. The business may have reviewed one first
  // (awaiting_business → pending); admins decide the pending ones.
  // review body: { decision: "approved" | "rejected", approved_amount, admin_note }
  getWaiverClaims: (params = {}, opts = {}) =>
    apiRequest(`/admin/waiver-claims?${stellarQs(params)}`, opts),
  getWaiverClaim: (id) => apiRequest(`/admin/waiver-claims/${encodeURIComponent(id)}`),
  reviewWaiverClaim: (id, data) =>
    apiRequest(`/admin/waiver-claims/${encodeURIComponent(id)}/review`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // Stellar monitor: overview, escrows, waivers, transactions, alerts, audit,
  // reconciliation and the report page.
  getStellarOverview: (opts = {}) => apiRequest("/admin/stellar/overview", opts),
  runStellarReconciliation: () =>
    apiRequest("/admin/stellar/reconciliation/run", { method: "POST" }),
  getStellarReconciliationRuns: (params = {}) =>
    apiRequest(`/admin/stellar/reconciliation/runs?${stellarQs(params)}`),
  getStellarReconciliationRun: (id) =>
    apiRequest(`/admin/stellar/reconciliation/runs/${encodeURIComponent(id)}`),
  getStellarEscrows: (params = {}) =>
    apiRequest(`/admin/stellar/escrows?${stellarQs(params)}`),
  getStellarEscrow: (id) => apiRequest(`/admin/stellar/escrows/${encodeURIComponent(id)}`),
  syncStellarEscrow: (id) =>
    apiRequest(`/admin/stellar/escrows/${encodeURIComponent(id)}/sync`, { method: "POST" }),
  getStellarWaivers: (params = {}) =>
    apiRequest(`/admin/stellar/waivers?${stellarQs(params)}`),
  getStellarWaiver: (id) => apiRequest(`/admin/stellar/waivers/${encodeURIComponent(id)}`),
  syncStellarWaiver: (id) =>
    apiRequest(`/admin/stellar/waivers/${encodeURIComponent(id)}/sync`, { method: "POST" }),
  getStellarTransactions: (params = {}) =>
    apiRequest(`/admin/stellar/transactions?${stellarQs(params)}`),
  getStellarAlerts: (params = {}) =>
    apiRequest(`/admin/stellar/alerts?${stellarQs(params)}`),
  resolveStellarAlert: (id, note) =>
    apiRequest(`/admin/stellar/alerts/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),
  getStellarAudit: (entityType, entityId) =>
    apiRequest(`/admin/stellar/audit?${stellarQs({ entity_type: entityType, entity_id: entityId })}`),
  getStellarReport: (params = {}) =>
    apiRequest(`/admin/stellar/report?${stellarQs(params)}`),
  reviewDepositClaim: (id, data) =>
    apiRequest(`/admin/deposit-claims/${id}/review`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // Status page (ardena.co.ke/status): the incidents people read there. The
  // component list comes from the public status feed.
  getStatusFeed: () => apiRequest("/status"),
  // Service health: live state of every outside integration (card payments,
  // M-Pesa, Dojah, Peleza, SMS, email, ...). See BACKEND_SERVICE_HEALTH.md.
  getServiceHealth: (opts = {}) => apiRequest("/admin/service-health", opts),
  checkServiceHealth: (key) =>
    apiRequest(`/admin/service-health/${encodeURIComponent(key)}/check`, { method: "POST" }),
  getStatusIncidents: (limit = 50) =>
    apiRequest(`/admin/status/incidents?limit=${limit}`),
  createStatusIncident: (data) =>
    apiRequest("/admin/status/incidents", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  postStatusIncidentUpdate: (id, data) =>
    apiRequest(`/admin/status/incidents/${id}/updates`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteStatusIncident: (id) =>
    apiRequest(`/admin/status/incidents/${id}`, { method: "DELETE" }),

  // Fuel prices (fuel estimate in the client app). GET /fuel-prices is the
  // public endpoint the app reads; the admin endpoints enter EPRA's monthly
  // prices. Posting the same fuel type + town + start date corrects that entry.
  getFuelPrices: (town = "") =>
    apiRequest(`/fuel-prices${town ? `?town=${encodeURIComponent(town)}` : ""}`),
  getAdminFuelPrices: (params = {}) =>
    apiRequest(`/admin/fuel-prices?${new URLSearchParams(params).toString()}`),
  createFuelPrice: (data) =>
    apiRequest("/admin/fuel-prices", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  deleteFuelPrice: (id) =>
    apiRequest(`/admin/fuel-prices/${id}`, { method: "DELETE" }),

  // Subscribers (newsletter)
  getSubscribers: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/subscribers${queryString ? "?" + queryString : ""}`,
    );
  },
  getSubscriberCount: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/subscribers/count${queryString ? "?" + queryString : ""}`,
    );
  },
  getSubscriberTrends: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/subscribers/trends${queryString ? "?" + queryString : ""}`,
    );
  },
  sendNewsletter: (data) =>
    apiRequest("/admin/subscribers/send", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // Bulk email service — send a branded email to all clients and/or all hosts.
  // Backend wraps the body in the Ardena template + per-recipient unsubscribe. See emails.md
  sendBulkEmail: (data) =>
    apiRequest("/admin/emails/send", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  // Send a single test email to one address using the same template. See test.md
  sendTestEmail: (data) =>
    apiRequest("/admin/emails/test", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  // Every Ardena email design (nudges, weekly report, booking, codes) with sample data.
  sendEmailPreviews: (to) =>
    apiRequest("/admin/lifecycle-emails/send-previews", {
      method: "POST",
      body: JSON.stringify({ to }),
    }),

  // Ratings moderation
  getRatings: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/ratings${queryString ? "?" + queryString : ""}`);
  },
  getRatingsStats: () => apiRequest("/admin/ratings/stats"),
  getRating: (ratingType, ratingId) =>
    apiRequest(`/admin/ratings/${ratingType}/${ratingId}`),
  deleteRating: (ratingType, ratingId) =>
    apiRequest(`/admin/ratings/${ratingType}/${ratingId}`, {
      method: "DELETE",
    }),

  // Secondary contacts
  getSecondaryContacts: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/secondary-contacts${queryString ? "?" + queryString : ""}`,
    );
  },
  getSecondaryContactsStats: () =>
    apiRequest("/admin/secondary-contacts/stats"),
  getSecondaryContact: (clientId) =>
    apiRequest(`/admin/secondary-contacts/${clientId}`),
  clearSecondaryContact: (clientId) =>
    apiRequest(`/admin/secondary-contacts/${clientId}`, { method: "DELETE" }),

  // B2B (Ardena for Business) — access requests, workspaces, credentials. See b2b.md
  // ---- Newsroom (writers and stories for ardena.co.ke/newsroom) ----
  getNewsroomRequests: (status = "pending") =>
    apiRequest(`/admin/newsroom/requests${status ? "?status=" + encodeURIComponent(status) : ""}`),
  approveNewsroomRequest: (id, canPublish = true) =>
    apiRequest(`/admin/newsroom/requests/${id}/approve`, {
      method: "POST",
      body: JSON.stringify({ can_publish: canPublish }),
    }),
  rejectNewsroomRequest: (id, note = null, notify = false) =>
    apiRequest(`/admin/newsroom/requests/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ note, notify }),
    }),
  getNewsroomEditors: () => apiRequest("/admin/newsroom/editors"),
  inviteNewsroomEditor: (fullName, email, canPublish = true) =>
    apiRequest("/admin/newsroom/editors", {
      method: "POST",
      body: JSON.stringify({ full_name: fullName, email, can_publish: canPublish }),
    }),
  setNewsroomPublisher: (id, canPublish) =>
    apiRequest(`/admin/newsroom/editors/${id}/publisher`, {
      method: "PUT",
      body: JSON.stringify({ can_publish: canPublish }),
    }),
  setNewsroomEditorActive: (id, isActive) =>
    apiRequest(`/admin/newsroom/editors/${id}/active`, {
      method: "PUT",
      body: JSON.stringify({ is_active: isActive }),
    }),
  resendNewsroomInvite: (id) =>
    apiRequest(`/admin/newsroom/editors/${id}/resend-invite`, { method: "POST" }),
  removeNewsroomAvatar: (id) =>
    apiRequest(`/admin/newsroom/editors/${id}/avatar`, { method: "DELETE" }),
  getNewsroomArticles: (status = "") =>
    apiRequest(`/admin/newsroom/articles${status ? "?status=" + encodeURIComponent(status) : ""}`),
  updateNewsroomArticle: (id, changes) =>
    apiRequest(`/admin/newsroom/articles/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(changes),
    }),
  getNewsroomAudit: (limit = 100) => apiRequest(`/admin/newsroom/audit?limit=${limit}`),

  getB2BAccessRequests: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/access-requests${queryString ? "?" + queryString : ""}`,
    );
  },
  getB2BAccessRequest: (id) => apiRequest(`/admin/b2b/access-requests/${id}`),
  // Approve: server creates the business + Owner login, emails the credentials
  // and returns them ONCE for manual handover.
  approveB2BAccessRequest: (id, data = {}) =>
    apiRequest(`/admin/b2b/access-requests/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  rejectB2BAccessRequest: (id, reason = null) =>
    apiRequest(`/admin/b2b/access-requests/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  // Puts a rejected request back in the pending queue (a rejection made by
  // mistake). See ADMIN_ACTIONS_BACKEND.md §3.
  reopenB2BAccessRequest: (id) =>
    apiRequest(`/admin/b2b/access-requests/${id}/reopen`, { method: "POST" }),
  // Permanent, for spam and duplicates. 409 for an approved request: it is the
  // record of how its workspace was created.
  deleteB2BAccessRequest: (id) =>
    apiRequest(`/admin/b2b/access-requests/${id}`, { method: "DELETE" }),
  getB2BBusinesses: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/businesses${queryString ? "?" + queryString : ""}`,
    );
  },
  // Direct creation (sales-led onboarding, no access request)
  createB2BBusiness: (data) =>
    apiRequest("/admin/b2b/businesses", {
      method: "POST",
      body: JSON.stringify(data),
    }),
  getB2BBusinessUsers: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/users`),
  resetB2BUserPassword: (userId) =>
    apiRequest(`/admin/b2b/users/${userId}/reset-password`, {
      method: "POST",
    }),
  // Resolves to the workspace's Owner login, so the caller doesn't have to pick
  // a row out of the users modal and risk resetting the wrong one.
  resetB2BBusinessOwnerPassword: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/reset-owner-password`, {
      method: "POST",
    }),
  activateB2BUser: (userId) =>
    apiRequest(`/admin/b2b/users/${userId}/activate`, { method: "PUT" }),
  deactivateB2BUser: (userId) =>
    apiRequest(`/admin/b2b/users/${userId}/deactivate`, { method: "PUT" }),
  activateB2BBusiness: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/activate`, {
      method: "PUT",
    }),
  deactivateB2BBusiness: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/deactivate`, {
      method: "PUT",
    }),

  // Enterprise terms, a paid-until date or a free period, set by hand. No
  // money moves. `note` is required and is logged with the admin's id.
  setB2BBusinessPlan: (businessId, data) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/plan`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  // KYB. Approval already verifies a workspace; unverify takes it off the
  // public trust page and stops it listing on the app.
  verifyB2BBusiness: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/verify`, { method: "PUT" }),
  unverifyB2BBusiness: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}/unverify`, {
      method: "PUT",
    }),
  // Where workspaces stall between applying and taking app bookings.
  getB2BFunnel: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(`/admin/b2b/funnel${queryString ? "?" + queryString : ""}`);
  },
  getB2BFunnelBusinesses: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/funnel/businesses${queryString ? "?" + queryString : ""}`,
    );
  },

  // Permanently deletes a workspace and everything under it. Super and general
  // admins only. The server answers 409 for a workspace with payment history,
  // a wallet balance, app bookings or a live booking: deactivate those instead.
  deleteB2BBusiness: (businessId) =>
    apiRequest(`/admin/b2b/businesses/${businessId}`, {
      method: "DELETE",
    }),

  // B2B fleet: every vehicle in every business fleet, and how far it has got
  // towards the Ardena consumer app. Rows are keyed on vehicle_id, NOT on the
  // marketplace listing — a vehicle a business has added but never offered has
  // no listing, and those are exactly the rows that used to go missing.
  // Two independent gates decide visibility: the business publishing their
  // listing, and our verification_status. `blocked_by` says which one is
  // holding a car back.
  getB2BFleetCars: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/fleet/cars${queryString ? "?" + queryString : ""}`,
    );
  },
  getB2BFleetStats: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/fleet/cars/stats${queryString ? "?" + queryString : ""}`,
    );
  },
  getB2BFleetCar: (vehicleId) =>
    apiRequest(`/admin/b2b/fleet/cars/${vehicleId}`),
  // "Make visible in the Ardena app". Returns { car, message } — read the
  // message: approving a car the business has hidden themselves does NOT put it
  // on the app, and the message is what says so.
  approveB2BFleetCar: (vehicleId) =>
    apiRequest(`/admin/b2b/fleet/cars/${vehicleId}/approve`, {
      method: "POST",
    }),
  rejectB2BFleetCar: (vehicleId, reason) =>
    apiRequest(`/admin/b2b/fleet/cars/${vehicleId}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Permanently removes a fleet vehicle, its listing and its app car (an app
  // car with past bookings is hidden and kept). 409 while it has a live booking.
  deleteB2BFleetVehicle: (vehicleId) =>
    apiRequest(`/admin/b2b/fleet/cars/${vehicleId}`, {
      method: "DELETE",
    }),

  // B2B support (see support.md §2). Unlike /admin/support/* there is no
  // conversation row: b2b_support_messages is one flat thread per business, so
  // the unit of the inbox is the BUSINESS and a thread is addressed by
  // business_id. Paging is skip/limit like the rest of /admin/b2b/*, not the
  // page/limit of /admin/support/*.
  getB2BSupportThreads: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/support/threads${queryString ? "?" + queryString : ""}`,
    );
  },
  // Whole thread oldest-first plus the business header. Marks nothing read —
  // `read` is the business's badge, admin-side seen state is not modelled.
  // An empty thread is a 200; only an unknown business_id is a 404.
  getB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}`),
  // Writes from_role="support", read=false — the false is what raises the
  // unread badge on their dashboard — and sends a B2BNotification.
  replyToB2BSupportThread: (businessId, text) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}/reply`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  // Whole backlog of threads whose newest message is from the business.
  getB2BSupportUnansweredCount: (opts = {}) =>
    apiRequest("/admin/b2b/support/unanswered-count", opts),
  // Thread state (ADMIN_ACTIONS_BACKEND.md §1). A thread is still one per
  // business and still addressed by business_id; close and archive are flags
  // on it, and a new message from the business clears both.
  closeB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}/close`, {
      method: "PUT",
    }),
  reopenB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}/reopen`, {
      method: "PUT",
    }),
  archiveB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}/archive`, {
      method: "PUT",
    }),
  unarchiveB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}/unarchive`, {
      method: "PUT",
    }),
  // Permanent: every message in the business's thread, on their dashboard too.
  // Super and general admins only.
  deleteB2BSupportThread: (businessId) =>
    apiRequest(`/admin/b2b/support/threads/${businessId}`, {
      method: "DELETE",
    }),

  // B2B subscription revenue: totals, run rate, a monthly series, who is on
  // which plan and the latest plan payments. Money page — the backend refuses
  // customer service. Amounts are what wallets were charged, in whole KES.
  getB2BRevenue: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/b2b/revenue${queryString ? "?" + queryString : ""}`,
    );
  },

  // Listing reports (moderation queue) — see reports.md
  getListingReports: (params = {}) => {
    const queryString = new URLSearchParams(params).toString();
    return apiRequest(
      `/admin/listing-reports${queryString ? "?" + queryString : ""}`,
    );
  },
  getListingReport: (reportId) =>
    apiRequest(`/admin/listing-reports/${reportId}`),
  updateListingReportStatus: (reportId, status) =>
    apiRequest(`/admin/listing-reports/${reportId}/status`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  deleteListingReport: (reportId) =>
    apiRequest(`/admin/listing-reports/${reportId}`, { method: "DELETE" }),

  // ID Checks: identity verifications waiting for a person (js/pages/id-checks.js).
  getIdChecks: (params = {}, opts = {}) =>
    apiRequest(`/admin/identity-reviews?${new URLSearchParams(params).toString()}`, opts),
  getIdCheck: (kind, kycId) =>
    apiRequest(`/admin/identity-reviews/${encodeURIComponent(kind)}/${encodeURIComponent(kycId)}`),
  approveIdCheck: (kind, kycId, data) =>
    apiRequest(`/admin/identity-reviews/${encodeURIComponent(kind)}/${encodeURIComponent(kycId)}/approve`, {
      method: "POST",
      body: JSON.stringify(data || {}),
    }),
  declineIdCheck: (kind, kycId, data) =>
    apiRequest(`/admin/identity-reviews/${encodeURIComponent(kind)}/${encodeURIComponent(kycId)}/decline`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  manualVerifyUser: (data) =>
    apiRequest("/admin/identity-reviews/manual-verify", { method: "POST", body: JSON.stringify(data) }),

  // Renters' driving licences to verify (CHAUFFEURS_LOCATION_LICENCE_UI.md §4).
  getDrivingLicences: (params = {}) =>
    apiRequest(`/admin/driving-licenses?${new URLSearchParams(params).toString()}`),
  setDrivingLicenceVerification: (clientId, data) =>
    apiRequest(`/admin/clients/${encodeURIComponent(clientId)}/driving-license`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  // B2B testimonials: what businesses wrote, before it goes on the landing page.
  getB2BTestimonials: (params = {}) =>
    apiRequest(`/admin/testimonials?${new URLSearchParams(params).toString()}`),
  approveB2BTestimonial: (id, data) =>
    apiRequest(`/admin/testimonials/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  rejectB2BTestimonial: (id, data) =>
    apiRequest(`/admin/testimonials/${encodeURIComponent(id)}/reject`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  updateB2BTestimonial: (id, data) =>
    apiRequest(`/admin/testimonials/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  // Affiliates: marketers who applied on ardena.co.ke/affiliate.
  getAffiliateApplications: (params = {}) =>
    apiRequest(
      `/admin/affiliates/applications?${new URLSearchParams(params).toString()}`,
    ),
  getAffiliateApplication: (id) =>
    apiRequest(`/admin/affiliates/applications/${encodeURIComponent(id)}`),
  getAffiliateSuggestedCode: (id) =>
    apiRequest(
      `/admin/affiliates/applications/${encodeURIComponent(id)}/suggested-code`,
      { background: true },
    ),
  approveAffiliateApplication: (id, data) =>
    apiRequest(
      `/admin/affiliates/applications/${encodeURIComponent(id)}/approve`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  rejectAffiliateApplication: (id, data) =>
    apiRequest(
      `/admin/affiliates/applications/${encodeURIComponent(id)}/reject`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  markAffiliatePaid: (id, data) =>
    apiRequest(
      `/admin/affiliates/applications/${encodeURIComponent(id)}/mark-paid`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  getAffiliateEarnings: (params = {}) =>
    apiRequest(`/admin/affiliates/earnings?${new URLSearchParams(params).toString()}`),
  markAffiliateEarningPaid: (id, data) =>
    apiRequest(
      `/admin/affiliates/earnings/${encodeURIComponent(id)}/mark-paid`,
      { method: "POST", body: JSON.stringify(data) },
    ),

  // Chauffeurs — see chauffer.md. Params are sent as given, so an empty
  // `status` goes out as `status=` (the payouts and refunds queues read that
  // as "all", and their default without it is the open queue).
  getChauffeurSummary: (options = {}) =>
    apiRequest("/admin/chauffeur-summary", options),

  getChauffeurApplications: (params = {}) =>
    apiRequest(
      `/admin/chauffeur-applications?${new URLSearchParams(params).toString()}`,
    ),
  getChauffeurApplication: (id) =>
    apiRequest(`/admin/chauffeur-applications/${encodeURIComponent(id)}`),
  approveChauffeurApplication: (id, data) =>
    apiRequest(
      `/admin/chauffeur-applications/${encodeURIComponent(id)}/approve`,
      { method: "POST", body: JSON.stringify(data) },
    ),
  rejectChauffeurApplication: (id, data) =>
    apiRequest(
      `/admin/chauffeur-applications/${encodeURIComponent(id)}/reject`,
      { method: "POST", body: JSON.stringify(data) },
    ),

  getChauffeurs: (params = {}) =>
    apiRequest(`/admin/chauffeurs?${new URLSearchParams(params).toString()}`),
  updateChauffeurStatus: (id, data) =>
    apiRequest(`/admin/chauffeurs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  getChauffeurBookings: (params = {}) =>
    apiRequest(
      `/admin/chauffeur-bookings?${new URLSearchParams(params).toString()}`,
    ),
  cancelChauffeurBooking: (id, data) =>
    apiRequest(`/admin/chauffeur-bookings/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getChauffeurPayouts: (params = {}) =>
    apiRequest(
      `/admin/chauffeur-payouts?${new URLSearchParams(params).toString()}`,
    ),
  updateChauffeurPayout: (id, data) =>
    apiRequest(`/admin/chauffeur-payouts/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  getChauffeurRefunds: (params = {}) =>
    apiRequest(
      `/admin/chauffeur-refunds?${new URLSearchParams(params).toString()}`,
    ),
  updateChauffeurRefund: (id, data) =>
    apiRequest(`/admin/chauffeur-refunds/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
};
