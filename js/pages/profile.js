// js/pages/profile.js — extracted from dashboard.js during the per-page refactor.
// Classic script (not a module): top-level functions and vars are global by design.


// --- Two-step verification --------------------------------------------------
// The sign-in code always goes to both the mobile number and the email on file,
// so there is nothing to choose here — only a number to store.
//
// /admin/me now returns `phone_number` and `phone_number_verified`, so the API
// is the source of truth and the old `admin_phone:*` localStorage mirror is
// gone. Anything a browser kept from the stopgap is ignored.
//
// A number is not a second factor the moment it is typed. Saving one sends a
// confirmation code *to that number*, and until that code comes back sign-in
// codes go to email alone — otherwise anyone with a live session could point
// the second factor at their own handset. That is why this page has a confirm
// step: without it a number can be saved but will never receive anything.

// The one line that tells an admin whether SMS codes actually reach them.
// "Saved" is not the same as "working", and the difference is invisible until a
// sign-in arrives by email only.
function phoneStateMarkup(phone, verified) {
  if (!phone) {
    return "No number on file — sign-in codes go to your email only.";
  }
  if (verified) {
    return '<span style="color:#2e7d32;">&#10003; Confirmed — sign-in codes are sent by SMS and email.</span>';
  }
  return '<span style="color:#b26a00;">Not confirmed yet — sign-in codes go to your email only until you enter the code sent to this number.</span>';
}

// Confirm the number just saved. Until this succeeds the number is stored but
// inert.
async function confirmMyProfilePhone() {
  const errorDiv = document.getElementById("myProfilePhoneError");
  const input = document.getElementById("myProfilePhoneCode");
  const code = (input.value || "").trim();

  errorDiv.textContent = "";
  if (!/^\d{6}$/.test(code)) {
    errorDiv.textContent = "Enter all 6 digits.";
    return;
  }

  try {
    await api.verifyOwnPhone(code);
    await loadAdminInfo();
    loadMyProfile();
  } catch (error) {
    // The API writes these for an admin to read, so show them as-is.
    errorDiv.textContent = error.message || "Could not confirm that number.";
    input.value = "";
    input.focus();
  }
}

async function resendMyProfilePhoneCode(button) {
  const errorDiv = document.getElementById("myProfilePhoneError");
  errorDiv.textContent = "";
  button.disabled = true;
  button.textContent = "Sending...";
  try {
    await api.resendOwnPhoneCode();
    button.textContent = "Code sent";
  } catch (error) {
    errorDiv.textContent = error.message || "Could not resend the code.";
    button.textContent = "Resend code";
  } finally {
    setTimeout(() => {
      button.disabled = false;
      button.textContent = "Resend code";
    }, 30000);
  }
}

// Load my profile
async function loadMyProfile() {
  document.querySelectorAll(".page-content").forEach((p) => {
    p.style.display = "none";
  });

  const myProfilePage = document.getElementById("myProfilePage");
  const myProfileContent = document.getElementById("myProfileContent");

  myProfilePage.style.display = "block";
  document.getElementById("pageTitle").textContent = "My Profile";
  myProfileContent.innerHTML = '<div class="loading">Loading profile...</div>';

  try {
    const admin = await api.getCurrentAdmin();

    const storedPhone = admin.phone_number || "";
    const phoneVerified = Boolean(admin.phone_number_verified);

    myProfileContent.innerHTML = `
            <div class="profile-layout">
                <div class="host-detail-section">
                    <h3>Profile Photo</h3>
                    <div class="avatar-uploader">
                        <div class="profile-avatar profile-avatar-lg" id="myProfileAvatar"></div>
                        <div class="avatar-uploader-actions">
                            <input type="file" id="myProfileAvatarInput" accept="image/*" style="display:none;" onchange="onAdminAvatarSelected(event)">
                            <div style="display:flex; gap:10px; flex-wrap:wrap;">
                                <button type="button" class="btn btn-primary" onclick="triggerAdminAvatarUpload()">Upload photo</button>
                                <button type="button" class="btn btn-secondary" id="myProfileAvatarRemove" onclick="removeAdminAvatarPhoto()">Remove</button>
                            </div>
                            <div class="avatar-uploader-hint">Saved on this device only. Square images look best (max ~5&nbsp;MB).</div>
                            <div id="myProfileAvatarError" style="color:#d32f2f; margin-top:8px;"></div>
                        </div>
                    </div>
                </div>
                <div class="host-detail-section">
                    <h3>Profile Information</h3>
                    <form id="myProfileForm" class="profile-form is-locked" onsubmit="saveMyProfile(event)">
                        <div class="form-grid">
                            <div class="form-group">
                                <label for="myProfileFullName">Full Name *</label>
                                <input type="text" id="myProfileFullName" value="${escapeHtmlAttr(admin.full_name || "")}" required maxlength="255" readonly>
                            </div>
                            <div class="form-group">
                                <label for="myProfileEmail">Email *</label>
                                <input type="email" id="myProfileEmail" value="${escapeHtmlAttr(admin.email || "")}" required readonly>
                            </div>
                            <div class="form-group">
                                <label for="myProfileMobile">Mobile Number</label>
                                <input type="tel" id="myProfileMobile" value="${escapeHtmlAttr(storedPhone)}" placeholder="+254 7XX XXX XXX" maxlength="20" autocomplete="tel" readonly>
                                <div class="field-hint">Sign-in codes are sent to this number and to your email. International format, e.g. +254712345678.</div>
                                <div id="myProfilePhoneState" class="field-hint">${phoneStateMarkup(storedPhone, phoneVerified)}</div>
                                <div id="myProfilePhoneConfirm" style="display:${storedPhone && !phoneVerified ? "block" : "none"}; margin-top:10px;">
                                    <label for="myProfilePhoneCode">Enter the 6-digit code we sent to that number</label>
                                    <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
                                        <input type="text" id="myProfilePhoneCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456" style="max-width:140px; letter-spacing:4px;">
                                        <button type="button" class="btn btn-primary" onclick="confirmMyProfilePhone()">Confirm number</button>
                                        <button type="button" class="btn btn-secondary" onclick="resendMyProfilePhoneCode(this)">Resend code</button>
                                    </div>
                                    <div id="myProfilePhoneError" style="color:#d32f2f; margin-top:8px;"></div>
                                </div>
                            </div>
                            <div class="form-group">
                                <label>Role</label>
                                <div class="detail-value" style="padding: 10px 0;">${roleBadge(admin.role)}</div>
                            </div>
                            <div class="form-group">
                                <label>Status</label>
                                <div style="padding: 10px 0;">
                                    <span class="status-badge ${admin.is_active ? "active" : "inactive"}">
                                        ${admin.is_active ? "Active" : "Inactive"}
                                    </span>
                                </div>
                            </div>
                        </div>
                        <div id="myProfileError" style="color: #d32f2f; margin-bottom: 15px;"></div>
                        <div class="action-buttons">
                            <button type="button" class="btn btn-primary profile-view-only" onclick="setMyProfileEditing(true)">Edit</button>
                            <button type="button" class="btn btn-secondary profile-view-only" onclick="showChangeOwnPasswordModal()">Change Password</button>
                            <button type="submit" class="btn btn-primary profile-edit-only">Save changes</button>
                            <button type="button" class="btn btn-secondary profile-edit-only" onclick="setMyProfileEditing(false)">Cancel</button>
                        </div>
                    </form>
                </div>
            </div>
        `;

    refreshMyProfileAvatar(admin);
  } catch (error) {
    console.error("Error loading profile:", error);
    myProfileContent.innerHTML = `<div class="empty-state">Error loading profile: ${error.message}</div>`;
  }
}

// Render the My Profile avatar preview and toggle the Remove button.
function refreshMyProfileAvatar(admin) {
  const el = document.getElementById("myProfileAvatar");
  if (!el) return;
  const a = admin || currentAdminInfo();
  renderAdminAvatar(el, a ? a.full_name || a.email : "A", a);
  const removeBtn = document.getElementById("myProfileAvatarRemove");
  if (removeBtn)
    removeBtn.style.display = getStoredAdminAvatar(a) ? "inline-block" : "none";
}

function triggerAdminAvatarUpload() {
  const input = document.getElementById("myProfileAvatarInput");
  if (input) input.click();
}

function onAdminAvatarSelected(event) {
  const errEl = document.getElementById("myProfileAvatarError");
  if (errEl) errEl.textContent = "";
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  processAdminAvatarFile(file, 256, (dataUrl, errMsg) => {
    // Allow re-selecting the same file later.
    event.target.value = "";
    if (!dataUrl) {
      if (errEl) errEl.textContent = errMsg || "Could not use that image.";
      return;
    }
    const admin = currentAdminInfo();
    if (!setStoredAdminAvatar(dataUrl, admin)) {
      if (errEl)
        errEl.textContent =
          "Couldn't save — this browser's storage is full. Try a smaller image.";
      return;
    }
    refreshMyProfileAvatar(admin);
    refreshHeaderAvatar();
  });
}

function removeAdminAvatarPhoto() {
  const admin = currentAdminInfo();
  removeStoredAdminAvatar(admin);
  refreshMyProfileAvatar(admin);
  refreshHeaderAvatar();
}

// The details are read-only until the admin presses Edit. Cancel puts the
// saved values back.
const MY_PROFILE_FIELDS = ["myProfileFullName", "myProfileEmail", "myProfileMobile"];

function setMyProfileEditing(on) {
  const form = document.getElementById("myProfileForm");
  if (!form) return;
  form.classList.toggle("is-locked", !on);
  MY_PROFILE_FIELDS.forEach((id) => {
    const input = document.getElementById(id);
    if (!input) return;
    if (on) {
      input.dataset.saved = input.value;
      input.readOnly = false;
    } else {
      if (input.dataset.saved !== undefined) input.value = input.dataset.saved;
      input.readOnly = true;
    }
  });
  const err = document.getElementById("myProfileError");
  if (err) err.textContent = "";
  if (on) document.getElementById("myProfileFullName")?.focus();
}

// Save my profile
async function saveMyProfile(event) {
  event.preventDefault();
  if (event.target.classList.contains("is-locked")) return;

  const errorDiv = document.getElementById("myProfileError");
  const saveBtn = event.target.querySelector('button[type="submit"]');

  const fullName = document.getElementById("myProfileFullName").value.trim();
  const email = document.getElementById("myProfileEmail").value.trim();
  const mobile = document.getElementById("myProfileMobile").value.trim();

  if (!fullName || !email) {
    errorDiv.textContent = "Please fill in all required fields.";
    return;
  }

  // Optional leading "+", then 7-15 digits (E.164). Empty is allowed — the
  // admin then only receives sign-in codes by email.
  if (mobile && !/^\+?\d{7,15}$/.test(mobile.replace(/[\s-]/g, ""))) {
    errorDiv.textContent =
      "Enter a valid mobile number in international format, e.g. +254712345678.";
    return;
  }

  saveBtn.disabled = true;
  saveBtn.textContent = "Updating...";
  errorDiv.textContent = "";

  try {
    const normalizedMobile = mobile.replace(/[\s-]/g, "");
    const updated = await api.updateOwnProfile({
      full_name: fullName,
      email: email,
      phone_number: normalizedMobile || null,
    });
    // Saving a *new* number sends a code to it and leaves it unverified. Say so
    // here rather than letting "Profile updated" imply SMS codes now work.
    if (normalizedMobile && !updated.phone_number_verified) {
      alert(
        "Profile updated. We sent a 6-digit code to " +
          normalizedMobile +
          " — enter it below to start receiving sign-in codes by SMS.",
      );
    } else {
      alert("Profile updated successfully");
    }
    await loadAdminInfo();
    loadMyProfile();
  } catch (error) {
    errorDiv.textContent = error.message || "Error updating profile";
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Save changes";
  }
}

// Setup modal close on outside click
document.addEventListener("DOMContentLoaded", () => {
  const adminModal = document.getElementById("adminModal");
  const passwordModal = document.getElementById("passwordModal");

  if (adminModal) {
    adminModal.addEventListener("click", (e) => {
      if (e.target === adminModal) {
        closeAdminModal();
      }
    });
  }

  if (passwordModal) {
    passwordModal.addEventListener("click", (e) => {
      if (e.target === passwordModal) {
        closePasswordModal();
      }
    });
  }
});
