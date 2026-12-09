// js/pages/id-checks.js — ID Checks: identity verifications waiting for a person.
//
// A check lands here when Dojah couldn't run (out of credit, down) or wasn't
// sure (borderline face match, registry mismatch). The user was told "we're
// verifying your documents"; they can't book until someone decides here.
// Approving or declining texts, emails and pushes the user.
// Backend: app/admin/identity_reviews.py. Roles: super/general admin, manager,
// customer service.
// Classic script (not a module): top-level functions and vars are global by design.

let idcState = "waiting";
let idcRows = [];
let idcOpen = null; // { kind, kyc_id } of the check shown in the review panel

const IDC_REASONS = {
  dojah_unavailable: ["Dojah unavailable", "warn"],
  needs_review: ["Dojah unsure", "info"],
  admin_manual: ["Verified manually", "ok"],
};

function idcText(v) {
  return v === null || v === undefined || v === "" ? "" : escapeHtml(String(v));
}

function idcBadge(label, tone) {
  const colors = {
    ok: "background:#e7f6ec;color:#1a7f37;",
    warn: "background:#fff4e0;color:#9a6700;",
    danger: "background:#fdecec;color:#c62828;",
    info: "background:#eef6ff;color:#0b63c5;",
  };
  return `<span class="status-badge" style="${colors[tone] || ""}">${idcText(label)}</span>`;
}

function idcStatusBadge(status) {
  if (status === "approved") return idcBadge("Approved", "ok");
  if (status === "declined") return idcBadge("Declined", "danger");
  return idcBadge("Waiting", "warn");
}

function idcReasonBadge(reason) {
  const [label, tone] = IDC_REASONS[reason] || [reason || "—", "info"];
  return idcBadge(label, tone);
}

function idcWho(kind) {
  return kind === "host" ? "Host" : "Renter";
}

function idcDocType(t) {
  return { national_id: "National ID", passport: "Passport", alien_id: "Alien ID" }[(t || "").toLowerCase()] || t || "—";
}

function initIdChecksPage() {
  const state = document.getElementById("idcStateFilter");
  if (state) {
    state.value = idcState;
    state.onchange = () => {
      idcState = state.value;
      idcOpen = null;
      loadIdChecks();
    };
  }
  loadIdChecks();
}

async function loadIdChecks() {
  if (typeof refreshNavBadges === "function") refreshNavBadges();
  const content = document.getElementById("idcContent");
  const summary = document.getElementById("idcSummary");
  if (!content) return;
  content.innerHTML = '<div class="loading">Loading ID checks...</div>';
  try {
    const data = await api.getIdChecks({ state: idcState });
    idcRows = Array.isArray(data.items) ? data.items : [];
    if (summary) {
      summary.innerHTML = data.waiting
        ? `<strong>${data.waiting}</strong> waiting. They can't book until you decide.`
        : "Nobody is waiting.";
    }
    if (!idcRows.length) {
      content.innerHTML = `<div class="empty-state">${
        idcState === "waiting" ? "No ID checks waiting. 🎉" : "No decisions yet."
      }</div>`;
      idcRenderPanel(null);
      return;
    }
    content.innerHTML = `
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>Person</th>
                            <th>Document</th>
                            <th>Why here</th>
                            <th>${idcState === "waiting" ? "Sent" : "Decided"}</th>
                            <th>Status</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>${idcRows.map(idcRow).join("")}</tbody>
                </table>
            </div>`;
    if (idcOpen) openIdCheck(idcOpen.kind, idcOpen.kyc_id);
  } catch (error) {
    console.error("Error loading ID checks:", error);
    content.innerHTML = `<div class="empty-state">Couldn't load ID checks: ${idcText(error.message)}</div>`;
  }
}

function idcRow(r) {
  const when = idcState === "waiting" ? r.created_at : r.reviewed_at;
  const by = r.reviewed_by ? `<div class="detail-note">by ${idcText(r.reviewed_by)}</div>` : "";
  return `
        <tr>
            <td><strong>${idcText(r.full_name) || "—"}</strong>
                <div class="detail-note">${idcWho(r.kind)} · ${idcText(r.mobile_number) || "no phone"}</div></td>
            <td>${idcText(idcDocType(r.document_type))}
                <div class="detail-note">${idcText(r.document_number) || "no number"}</div></td>
            <td>${idcReasonBadge(r.review_reason)}${r.has_photos ? "" : '<div class="detail-note">No photos</div>'}</td>
            <td>${typeof fmtDateTime === "function" ? fmtDateTime(when) : idcText(when)}${by}</td>
            <td>${idcStatusBadge(r.status)}</td>
            <td class="row-actions" style="white-space: nowrap;">
                <button class="btn ${r.status === "pending" ? "btn-primary" : "btn-secondary"} btn-small"
                    onclick="openIdCheck('${r.kind}', ${Number(r.kyc_id)})">${r.status === "pending" ? "Review" : "View"}</button>
            </td>
        </tr>`;
}

function idcPhoto(url, label) {
  if (!url) {
    return `<div class="idc-photo idc-photo-empty"><span>${label}</span><small>Not available</small></div>`;
  }
  const u = escapeHtmlAttr(url);
  return `<a class="idc-photo" href="${u}" target="_blank" rel="noopener noreferrer" title="Open full size">
            <img src="${u}" alt="${label}" loading="lazy"><span>${label}</span></a>`;
}

function idcRenderPanel(html) {
  const panel = document.getElementById("idcPanel");
  if (!panel) return;
  panel.style.display = html ? "block" : "none";
  panel.innerHTML = html || "";
}

async function openIdCheck(kind, kycId) {
  idcOpen = { kind, kyc_id: kycId };
  idcRenderPanel('<div class="loading">Loading photos...</div>');
  try {
    const d = await api.getIdCheck(kind, kycId);
    const row = (label, value) =>
      `<div class="detail-row"><div class="detail-label">${label}</div><div class="detail-value">${value || "—"}</div></div>`;
    const typedVsProfile =
      d.document_number && d.profile_id_number && d.document_number !== d.profile_id_number
        ? `<div class="detail-note" style="color:#c62828;">Differs from the number on their profile (${idcText(d.profile_id_number)}).</div>`
        : "";
    const actions =
      d.status === "pending" && !d.reviewed_at
        ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
               <button class="btn btn-primary" onclick="approveIdCheck('${d.kind}', ${Number(d.kyc_id)})">Approve</button>
               <button class="btn btn-danger" onclick="declineIdCheck('${d.kind}', ${Number(d.kyc_id)})">Decline</button>
               <button class="btn btn-secondary" onclick="closeIdCheck()">Close</button>
           </div>`
        : `<div style="margin-top:16px;"><button class="btn btn-secondary" onclick="closeIdCheck()">Close</button></div>`;
    idcRenderPanel(`
        <div class="host-detail-section">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
                <h3 style="margin:0;">${idcText(d.full_name) || "—"} · ${idcWho(d.kind)}</h3>
                <div>${idcReasonBadge(d.review_reason)} ${idcStatusBadge(d.status)}</div>
            </div>
            ${d.already_verified && d.status === "pending" ? '<p class="detail-note">This person is already verified through another check.</p>' : ""}
            <div class="idc-photos">
                ${idcPhoto(d.document_front_url, "ID front")}
                ${d.document_type === "passport" ? "" : idcPhoto(d.document_back_url, "ID back")}
                ${idcPhoto(d.selfie_url, "Selfie")}
            </div>
            <p class="detail-note">Photo links work for 15 minutes; reopen the check for fresh ones.
               Compare the selfie with the ID photo, and the name and number with the profile.</p>
            <div class="responsive-detail-grid">
                <div>
                    ${row("Document", idcText(idcDocType(d.document_type)))}
                    ${row("Number typed", idcText(d.document_number) + typedVsProfile)}
                    ${row("Profile ID number", idcText(d.profile_id_number))}
                    ${row("Date of birth", idcText(d.profile_date_of_birth))}
                </div>
                <div>
                    ${row("Phone", idcText(d.mobile_number))}
                    ${row("Email", idcText(d.email))}
                    ${row("Face match", d.face_match_score != null ? `${Math.round(d.face_match_score)}%` : "")}
                    ${row("Sent", typeof fmtDateTime === "function" ? fmtDateTime(d.created_at) : idcText(d.created_at))}
                </div>
            </div>
            ${d.review_note ? row("Note", idcText(d.review_note)) : ""}
            ${d.decision_reason ? row("Told the user", idcText(d.decision_reason)) : ""}
            ${d.reviewed_by ? row("Decided by", idcText(d.reviewed_by)) : ""}
            ${actions}
        </div>`);
    document.getElementById("idcPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    idcRenderPanel(`<div class="empty-state">Couldn't open this check: ${idcText(error.message)}</div>`);
  }
}

function closeIdCheck() {
  idcOpen = null;
  idcRenderPanel(null);
}

async function approveIdCheck(kind, kycId) {
  const d = idcRows.find((r) => r.kind === kind && Number(r.kyc_id) === Number(kycId));
  const values = await uiForm({
    title: "Approve ID",
    message: `${d ? d.full_name : "This person"} will be verified and can book straight away. We'll text and email them.`,
    confirmText: "Approve",
    fields: [{ name: "note", label: "How you checked (internal)", placeholder: "Selfie matches ID; number matches profile", maxLength: 500 }],
  });
  if (!values) return;
  try {
    await api.approveIdCheck(kind, kycId, { note: values.note.trim() || null });
    uiToast("Approved. The user has been notified.", "success");
    idcOpen = null;
    idcRenderPanel(null);
    loadIdChecks();
  } catch (error) {
    uiToast(`Couldn't approve: ${error.message}`, "error");
  }
}

async function declineIdCheck(kind, kycId) {
  const values = await uiForm({
    title: "Decline ID",
    message: "The user is told the reason by SMS and email and asked to verify again in the app.",
    confirmText: "Decline",
    danger: true,
    fields: [
      { name: "reason", label: "Reason (the user sees this)", type: "textarea", required: true, maxLength: 300,
        placeholder: "The selfie doesn't match the photo on the ID." },
      { name: "note", label: "Internal note", maxLength: 500 },
    ],
    validate: (v) => (v.reason.trim().length >= 3 ? "" : "Tell the user why, so they can fix it."),
  });
  if (!values) return;
  try {
    await api.declineIdCheck(kind, kycId, { reason: values.reason.trim(), note: values.note.trim() || null });
    uiToast("Declined. The user has been notified.", "success");
    idcOpen = null;
    idcRenderPanel(null);
    loadIdChecks();
  } catch (error) {
    uiToast(`Couldn't decline: ${error.message}`, "error");
  }
}

// From a renter's or host's detail page: verify someone the team already knows,
// without photos. The note is the audit trail.
async function manualVerifyUser(kind, ownerId, name) {
  const values = await uiForm({
    title: "Verify manually",
    message: `Mark ${name || "this person"} as ID-verified without a Dojah check. Only do this for someone whose ID you've seen. We'll text and email them.`,
    confirmText: "Verify",
    fields: [
      { name: "note", label: "Why you're vouching (required)", type: "textarea", required: true, maxLength: 500,
        placeholder: "Long-time client; saw their national ID at the office on 9 Dec" },
      { name: "document_number", label: "ID / passport number (optional)", maxLength: 100 },
    ],
    validate: (v) => (v.note.trim().length >= 5 ? "" : "Write a short note saying how you know them."),
  });
  if (!values) return;
  try {
    await api.manualVerifyUser({
      kind,
      owner_id: Number(ownerId),
      note: values.note.trim(),
      document_number: values.document_number.trim() || null,
    });
    uiToast("Verified. The user has been notified.", "success");
    if (kind === "host" && typeof viewHostDetails === "function") viewHostDetails(ownerId);
    if (kind === "client" && typeof viewClientDetails === "function") viewClientDetails(ownerId);
  } catch (error) {
    uiToast(`Couldn't verify: ${error.message}`, "error");
  }
}
