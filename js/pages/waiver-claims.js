// js/pages/waiver-claims.js — damage-waiver claims (stellar.md §2.1).
// Classic script (not a module): top-level functions and vars are global by design.
//
// A renter (or business) paid a damage-waiver fee on Stellar; when the car
// comes back damaged, a claim asks the waiver to pay for it. Claims filed by a
// business Manager/agent first wait for the business's Owner/Finance
// (awaiting_business), which admins can see but not decide. Once the business
// approves, or when an Owner/Finance or host files, it is `pending` here and
// an admin approves (up to the contract's cap) or rejects it.
//
// Pilot: on a backend without /admin/waiver-claims the page says so and the
// nav item stays hidden (see stellar-shared.js).

let waiverClaimPage = 1;
let waiverClaimStatus = "pending";
let waiverClaimOpenId = null;
const WAIVER_CLAIM_PAGE_SIZE = 20;

const WAIVER_CLAIM_STATUS = {
  awaiting_business: { label: "Waiting for the business", tone: "muted" },
  pending: { label: "Waiting for Ardena", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  rejected: { label: "Rejected", tone: "danger" },
};

const WAIVER_DECIDED_BY = {
  business: "Rejected by the business",
  ardena: "Decided by Ardena",
  expired: "Expired, not reviewed in 7 days",
};

function initWaiverClaimsPage() {
  const filter = document.getElementById("waiverClaimStatusFilter");
  if (filter) {
    filter.value = waiverClaimStatus;
    filter.onchange = () => {
      waiverClaimStatus = filter.value;
      waiverClaimPage = 1;
      loadWaiverClaims();
    };
  }
  loadWaiverClaims();
}

function waiverClaimBadge(status) {
  const meta = WAIVER_CLAIM_STATUS[status] || { label: status || "Unknown", tone: "muted" };
  return stellarTone(meta.label, meta.tone);
}

async function loadWaiverClaims() {
  if (typeof refreshNavBadges === "function") refreshNavBadges();
  const content = document.getElementById("waiverClaimsContent");
  if (!content) return;
  try {
    content.innerHTML = '<div class="loading">Loading waiver claims...</div>';
    const data = await api.getWaiverClaims({
      status: waiverClaimStatus,
      page: waiverClaimPage,
      limit: WAIVER_CLAIM_PAGE_SIZE,
    });
    const rows = data.items || [];

    const counts = data.counts || null;
    const countsEl = document.getElementById("waiverClaimCounts");
    if (countsEl) {
      countsEl.innerHTML = counts
        ? ["awaiting_business", "pending", "approved", "rejected"]
            .map(
              (k) => `<div class="mod-stat-card">
                <div class="mod-stat-label">${escapeHtml(WAIVER_CLAIM_STATUS[k].label)}</div>
                <div class="mod-stat-value">${Number(counts[k] || 0).toLocaleString()}</div>
              </div>`,
            )
            .join("")
        : "";
    }

    if (!rows.length) {
      content.innerHTML = `<div class="empty-state">${waiverClaimStatus === "pending" ? "No claims waiting for Ardena." : "No waiver claims found."}</div>`;
      document.getElementById("waiverClaimsPagination").innerHTML = "";
      return;
    }

    content.innerHTML = `
      <div class="table-container">
        <table>
          <thead>
            <tr>
              <th>Claim</th>
              <th>Booking</th>
              <th>Car</th>
              <th>Filed by</th>
              <th>Requested</th>
              <th>Status</th>
              <th>Filed</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>${rows.map(waiverClaimRowHtml).join("")}</tbody>
        </table>
      </div>`;
    renderListPagination(
      "waiverClaimsPagination",
      data.page || waiverClaimPage,
      rows.length,
      data.limit || WAIVER_CLAIM_PAGE_SIZE,
      data.total,
      "goToWaiverClaimPage",
    );
  } catch (error) {
    if (stellarIsMissing(error)) {
      content.innerHTML = stellarUnavailableHtml("Waiver claims");
      return;
    }
    console.error("Error loading waiver claims:", error);
    content.innerHTML = `<div class="empty-state">Error loading waiver claims: ${escapeHtml(error.message)}</div>`;
  }
}

function waiverClaimRowHtml(c) {
  const open = waiverClaimOpenId === c.id;
  const decided =
    c.status === "approved" && c.approved_amount_kes != null
      ? `<div class="detail-note">${fmtKes(c.approved_amount_kes)}${c.approved_usdc ? " · " + escapeHtml(fmtUsdc(c.approved_usdc)) + " USDC" : ""}</div>`
      : c.status === "rejected" && WAIVER_DECIDED_BY[c.decided_by]
        ? `<div class="detail-note">${escapeHtml(WAIVER_DECIDED_BY[c.decided_by])}</div>`
        : "";
  return `
    <tr>
      <td>#${c.id}</td>
      <td>
        <strong>${escapeHtml(c.booking_ref || "-")}</strong>
        <div class="detail-note">${escapeHtml(c.booking_kind === "app" ? "Ardena app" : "Business dashboard")}${c.customer_name ? " · " + escapeHtml(c.customer_name) : ""}</div>
      </td>
      <td>${escapeHtml(c.vehicle_plate || "-")}</td>
      <td>${escapeHtml(c.filed_by_name || (c.filed_by === "host" ? "Host" : "Business"))}</td>
      <td>
        <strong>${fmtKes(c.requested_amount_kes)}</strong>
        ${c.requested_usdc ? `<div class="detail-note">${escapeHtml(fmtUsdc(c.requested_usdc))} USDC</div>` : ""}
      </td>
      <td>${waiverClaimBadge(c.status)}${decided}</td>
      <td>${fmtDate(c.created_at)}</td>
      <td>
        <button class="btn btn-secondary btn-small" onclick="toggleWaiverClaim(${c.id})">${open ? "Hide" : "View"}</button>
        ${c.status === "pending" ? `<button class="btn btn-primary btn-small" onclick="decideWaiverClaim(${c.id})">Decide</button>` : ""}
      </td>
    </tr>
    ${open ? waiverClaimDetailHtml(c) : ""}`;
}

function waiverBusinessReviewHtml(c) {
  const r = c.business_review;
  if (!r) return "";
  const verb = c.status === "rejected" && c.decided_by === "business" ? "Rejected" : "Approved";
  return `<div class="st-callout">${verb} by ${escapeHtml(r.by_name || "the business")}${r.at ? " · " + escapeHtml(fmtDateTime(r.at)) : ""}${r.note ? ": " + escapeHtml(r.note) : ""}</div>`;
}

function waiverClaimDetailHtml(c) {
  const evidence = (c.evidence_urls || []).filter(Boolean);
  const links = evidence.length
    ? evidence
        .map(
          (url, i) =>
            `<a href="${escapeHtmlAttr(url)}" target="_blank" rel="noopener noreferrer">Evidence ${i + 1}</a>`,
        )
        .join(" · ")
    : "No evidence attached.";
  const drafted =
    c.drafted_amount_kes != null && c.drafted_amount_kes !== c.requested_amount_kes
      ? `<div class="detail-note">Staff first asked for ${fmtKes(c.drafted_amount_kes)}; the business changed it to ${fmtKes(c.requested_amount_kes)}.</div>`
      : "";
  return `
    <tr>
      <td colspan="8" style="background: var(--surface-2, transparent);">
        ${waiverBusinessReviewHtml(c)}
        <div style="white-space: pre-wrap; margin-bottom: 8px;">${escapeHtml(c.description || "No description given.")}</div>
        ${drafted}
        <div class="detail-note">${links}</div>
        <div class="detail-note">Waiver fee ${escapeHtml(fmtUsdc(c.fee_usdc))} USDC · ${escapeHtml(c.waiver_status || "-")}${c.claim_window_ends ? " · claim window ends " + escapeHtml(fmtDateTime(c.claim_window_ends)) : ""}</div>
        ${c.admin_note ? `<div class="detail-note">Admin note: ${escapeHtml(c.admin_note)}</div>` : ""}
      </td>
    </tr>`;
}

function toggleWaiverClaim(id) {
  waiverClaimOpenId = waiverClaimOpenId === id ? null : id;
  loadWaiverClaims();
}

function goToWaiverClaimPage(page) {
  waiverClaimPage = page;
  loadWaiverClaims();
}

async function decideWaiverClaim(id) {
  let claim;
  try {
    // Re-read it: another admin may have decided it, and the detail carries
    // the cap and the waiver.
    claim = await api.getWaiverClaim(id);
  } catch (error) {
    uiToast(`Couldn't load the claim: ${error.message}`, "error");
    return;
  }
  if (claim.status !== "pending") {
    uiToast(
      claim.status === "awaiting_business"
        ? "That claim is still waiting for the business to review it."
        : "That claim has already been decided.",
      "warning",
    );
    loadWaiverClaims();
    return;
  }

  const requested = Number(claim.requested_amount_kes) || 0;
  // KES per USDC, from the claim's own figures, for the "≈" line only.
  const rate =
    claim.requested_usdc && Number(claim.requested_usdc) > 0
      ? requested / Number(claim.requested_usdc)
      : null;
  const cap = claim.max_payout_usdc;
  const toUsdc = (kes) => (rate ? (Number(kes) / rate).toFixed(2) : null);
  const review = claim.business_review
    ? ` Approved by ${claim.business_review.by_name}${claim.business_review.note ? ": " + claim.business_review.note : ""}.`
    : "";

  const values = await uiForm({
    title: `Decide waiver claim #${claim.id}`,
    message:
      `${claim.filed_by_name || "The business"} asks for ${fmtKes(requested)}` +
      `${claim.requested_usdc ? " (" + fmtUsdc(claim.requested_usdc) + " USDC)" : ""} on booking ${claim.booking_ref}.` +
      review +
      (cap ? ` Cap: ${fmtUsdc(cap)} USDC.` : "") +
      " This moves money and can't be changed afterwards.",
    confirmText: "Record decision",
    fields: [
      {
        name: "decision",
        label: "Decision",
        type: "select",
        value: "approved",
        options: [
          { value: "approved", label: "Approve (paid to the business wallet in USDC)" },
          { value: "rejected", label: "Reject (the fee goes to the waiver pool)" },
        ],
      },
      {
        name: "amount",
        label: "Approved amount (KES)",
        type: "number",
        min: 1,
        step: "any",
        value: String(requested),
        hint:
          (rate ? `${fmtKes(requested)} ≈ ${toUsdc(requested)} USDC. ` : "") +
          (cap ? `Cap: ${fmtUsdc(cap)} USDC; more is refused.` : ""),
      },
      {
        name: "note",
        label: "Note",
        type: "textarea",
        placeholder: "Why, for the record and for the business",
        maxLength: 1000,
      },
    ],
    validate: (v) => {
      if (v.decision !== "approved") return null;
      const amount = Number(v.amount);
      if (!v.amount || !(amount > 0)) return "Enter the amount to approve.";
      if (rate && cap) {
        const usdc = Number(toUsdc(amount));
        if (usdc > Number(cap)) {
          return `${fmtKes(amount)} is about ${usdc.toFixed(2)} USDC, above the ${fmtUsdc(cap)} USDC cap.`;
        }
      }
      return null;
    },
  });
  if (!values) return;

  const body = { decision: values.decision, admin_note: values.note || null };
  if (values.decision === "approved") body.approved_amount = Number(values.amount);

  try {
    await api.reviewWaiverClaim(id, body);
    uiToast("Decision recorded.", "success");
    waiverClaimOpenId = null;
    loadWaiverClaims();
  } catch (error) {
    uiToast(`Couldn't record the decision: ${error.message}`, "error");
  }
}
