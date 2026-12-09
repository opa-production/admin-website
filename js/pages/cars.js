// Row action icons: the eye shows the car's current visibility (click to flip
// it), the bin deletes.
const CAR_ICON_EYE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
const CAR_ICON_EYE_OFF = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.5 6.5C3.8 8.3 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.5-1.5"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path><path d="M2 2l20 20"></path></svg>';
const CAR_ICON_BIN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"></path><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6M14 11v6"></path></svg>';

// js/pages/cars.js — extracted from dashboard.js during the per-page refactor.
// Classic script (not a module): top-level functions and vars are global by design.


// Car management state
let currentCarSearch = "";
let currentCarStatusFilter = "";
let carSearchTimeout = null;
let currentCarPage = 1;
const CARS_PAGE_SIZE = 50;

/** Escape for use inside HTML attribute values */
function normalizeCarImageUrls(mediaData) {
  if (!mediaData || typeof mediaData !== "object") return [];
  const raw =
    mediaData.image_urls ??
    mediaData.imageUrls ??
    mediaData.urls ??
    mediaData.images;
  if (Array.isArray(raw)) {
    return raw.filter((u) => typeof u === "string" && u.trim());
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((u) => typeof u === "string" && u.trim());
      }
    } catch (_) {
      /* not JSON */
    }
    return [raw.trim()];
  }
  return [];
}

function normalizeCarVideoUrls(mediaData) {
  if (!mediaData || typeof mediaData !== "object") return [];
  const raw = mediaData.video_urls ?? mediaData.videoUrls ?? mediaData.videos;
  if (Array.isArray(raw)) {
    return raw.filter((u) => typeof u === "string" && u.trim());
  }
  if (typeof raw === "string" && raw.trim()) {
    return [raw.trim()];
  }
  return [];
}

function buildCarMediaLists(mediaData) {
  let images = normalizeCarImageUrls(mediaData);
  const videos = normalizeCarVideoUrls(mediaData);
  const cover = mediaData.cover_image_url ?? mediaData.coverImageUrl ?? null;
  if (cover && typeof cover === "string" && cover.trim()) {
    const c = cover.trim();
    if (!images.includes(c)) {
      images = [c, ...images];
    }
  }
  // Dedupe while preserving order
  images = [...new Set(images)];
  return { images, videos };
}

function renderCarMediaLoadingHtml() {
  return `
        <div class="host-detail-section car-media-section">
            <h3>Car Media <span class="car-media-count">(loading...)</span></h3>
            <div class="car-media-grid">
                <div class="car-media-skeleton"></div>
                <div class="car-media-skeleton"></div>
                <div class="car-media-skeleton"></div>
                <div class="car-media-skeleton"></div>
            </div>
        </div>
    `;
}

// The cover customers see, with a button to upload an edited replacement
// (e.g. background removed in another tool). POST /admin/cars/{id}/cover.
function renderCarCoverHtml(mediaData, carId) {
  const cover = (mediaData && mediaData.cover_image) || null;
  const safe = cover ? escapeHtmlAttr(cover) : "";
  return `
        <div class="host-detail-section car-cover-section">
            <h3>Cover photo</h3>
            <div style="display: flex; gap: 16px; align-items: flex-start; flex-wrap: wrap;">
                ${
                  cover
                    ? `<a href="${safe}" target="_blank" rel="noopener noreferrer" title="Open cover photo">
                        <img src="${safe}" alt="Cover photo" style="width: 320px; max-width: 100%; aspect-ratio: 4 / 3; object-fit: contain; border-radius: var(--radius); border: 1px solid var(--border); background: #fff; display: block;" />
                      </a>`
                    : '<div class="detail-value" style="color: #666;">This car has no cover photo.</div>'
                }
                <div style="max-width: 360px;">
                    <p class="detail-value" style="color: #666; margin: 0 0 10px;">
                        Upload an edited version (JPEG, PNG or WebP, up to 15 MB). It becomes the cover
                        renters see, kept apart from the host's photo gallery, and the host's photo edits
                        won't replace it. Transparent PNGs are placed on white. To hand the cover back to
                        the host, delete it below.
                    </p>
                    ${
                      mediaData && mediaData.cover_image_source === "admin"
                        ? '<p class="detail-value" style="margin: 0 0 10px;"><strong>Set by an admin.</strong></p>'
                        : ""
                    }
                    <input type="file" id="carCoverFileInput" accept="image/jpeg,image/png,image/webp" style="display: none;"
                        onchange="replaceCarCover(${Number(carId)}, this)" />
                    <button type="button" class="btn btn-primary" id="carCoverReplaceBtn"
                        onclick="document.getElementById('carCoverFileInput').click()">
                        ${cover ? "Replace cover photo" : "Upload cover photo"}
                    </button>
                </div>
            </div>
        </div>`;
}

async function replaceCarCover(carId, input) {
  const file = input && input.files && input.files[0];
  if (input) input.value = "";
  if (!file) return;
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    uiToast("Choose a JPEG, PNG or WebP photo.", "error");
    return;
  }
  if (file.size > 15 * 1024 * 1024) {
    uiToast("That photo is over 15 MB.", "error");
    return;
  }
  if (
    !(await uiConfirm(
      `Make "${file.name}" this car's cover photo? Renters will see it straight away.`,
    ))
  ) {
    return;
  }
  const btn = document.getElementById("carCoverReplaceBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Uploading...";
  }
  try {
    await api.replaceCarCover(carId, file);
    uiToast("Cover photo updated.", "success");
    await loadCarMediaSection(carId);
  } catch (error) {
    uiToast(`Couldn't update the cover: ${error.message}`, "error");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Replace cover photo";
    }
  }
}

async function deleteCarPhoto(carId, url, isCover) {
  if (!url) return;
  const msg = isCover
    ? "Delete the cover photo? The host's first photo becomes the cover. The file is removed from storage and can't be recovered."
    : "Delete this photo? It's removed from the listing and from storage, and can't be recovered.";
  if (!(await uiConfirm(msg))) return;
  try {
    const res = await api.deleteCarPhotos(carId, [url]);
    if (res && res.files_not_deleted && res.files_not_deleted.length) {
      uiToast("Photo removed from the listing, but the file couldn't be deleted from storage.", "error");
    } else {
      uiToast("Photo deleted.", "success");
    }
    await loadCarMediaSection(carId);
  } catch (error) {
    uiToast(`Couldn't delete the photo: ${error.message}`, "error");
  }
}

function renderCarMediaHtml(mediaData, carId) {
  const { images: mediaImages, videos: mediaVideos } = buildCarMediaLists(
    mediaData || {},
  );
  return `${carId != null ? renderCarCoverHtml(mediaData, carId) : ""}
        <div class="host-detail-section car-media-section">
            <h3>Car Media <span class="car-media-count">(${mediaImages.length} photo${mediaImages.length === 1 ? "" : "s"})</span></h3>
            ${
              mediaImages.length > 0
                ? `
                <div class="car-media-grid" style="margin-bottom: ${mediaVideos.length > 0 ? "16px" : "0"};">
                    ${mediaImages
                      .map((url, index) => {
                        const safe = escapeHtmlAttr(url);
                        const isCover = !!(mediaData && mediaData.cover_image === url);
                        return `
                        <div style="position: relative;">
                        <a href="${safe}" target="_blank" rel="noopener noreferrer" title="Open image ${index + 1}">
                            <img
                                src="${safe}"
                                alt="Car image ${index + 1}"
                                class="car-media-thumb"
                                style="width: 100%; height: 130px; object-fit: cover; border-radius: var(--radius); border: 1px solid var(--border); background: var(--app-bg); display: block;"
                                loading="lazy"
                            />
                        </a>
                        ${isCover ? '<span style="position: absolute; left: 6px; top: 6px; background: rgba(0,0,0,0.65); color: #fff; font-size: 11px; padding: 2px 6px; border-radius: 4px;">Cover</span>' : ""}
                        ${
                          carId != null
                            ? `<button type="button" class="car-photo-delete" data-url="${safe}" title="Delete this photo" aria-label="Delete photo ${index + 1}"
                                onclick="deleteCarPhoto(${Number(carId)}, this.dataset.url, ${isCover})"
                                style="position: absolute; right: 6px; top: 6px; width: 28px; height: 28px; border-radius: 50%; border: none; background: rgba(0,0,0,0.65); color: #fff; font-size: 16px; line-height: 28px; cursor: pointer;">&times;</button>`
                            : ""
                        }
                        </div>`;
                      })
                      .join("")}
                </div>
            `
                : '<div class="detail-value" style="color: #666;">No car images found.</div>'
            }
            ${
              mediaVideos.length > 0
                ? `
                <div style="display: grid; gap: 12px;">
                    ${mediaVideos
                      .map((url, index) => {
                        const safe = escapeHtmlAttr(url);
                        return `
                        <div>
                            <div class="detail-label" style="margin-bottom: 6px;">Video ${index + 1}</div>
                            <video controls preload="metadata" style="width: 100%; max-width: 520px; border-radius: var(--radius); border: 1px solid #e5e7eb;">
                                <source src="${safe}" />
                                Your browser does not support the video tag.
                            </video>
                        </div>`;
                      })
                      .join("")}
                </div>
            `
                : ""
            }
        </div>
    `;
}

async function loadCarMediaSection(carId) {
  const mediaContainer = document.getElementById("carMediaContainer");
  if (!mediaContainer) return;
  try {
    const mediaData = await api.getCarMedia(carId);
    mediaContainer.innerHTML = renderCarMediaHtml(mediaData, carId);
  } catch (error) {
    console.warn("Unable to load car media from Supabase:", error);
    mediaContainer.innerHTML = `
            <div class="host-detail-section car-media-section">
                <h3>Car Media</h3>
                <div class="detail-value" style="color: #666;">Unable to load car media right now.</div>
            </div>
        `;
  }
}

// Setup car search and filter
// Cars ticked for a bulk decision. Kept across reloads of the list so a
// selection survives a search, and cleared once a bulk action lands.
const selectedCarIds = new Set();

// The status filter's values, as the review-queue endpoints name them.
const CAR_REVIEW_QUEUES = { awaiting: "awaiting", verified: "verified", denied: "rejected" };

function toggleCarSelected(carId, checked) {
  if (checked) selectedCarIds.add(carId);
  else selectedCarIds.delete(carId);
  renderCarsBulkBar();
}

function toggleAllCarsSelected(checked) {
  document.querySelectorAll(".car-select").forEach((box) => {
    box.checked = checked;
    const id = Number(box.value);
    if (checked) selectedCarIds.add(id);
    else selectedCarIds.delete(id);
  });
  renderCarsBulkBar();
}

function clearCarSelection() {
  selectedCarIds.clear();
  document.querySelectorAll(".car-select, #carSelectAll").forEach((box) => {
    box.checked = false;
  });
  renderCarsBulkBar();
}

function renderCarsBulkBar() {
  const bar = document.getElementById("carsBulkBar");
  if (!bar) return;
  const count = selectedCarIds.size;
  if (!count) {
    bar.innerHTML = "";
    return;
  }
  bar.innerHTML = `
        <div class="bulk-bar">
            <span class="bulk-bar-count">${count} car${count === 1 ? "" : "s"} selected</span>
            <button class="btn btn-primary btn-small" onclick="bulkSetCarStatus('verified')">Approve</button>
            <button class="btn btn-secondary btn-small" onclick="bulkSetCarStatus('denied')">Reject</button>
            <button class="btn btn-secondary btn-small" onclick="bulkSetCarStatus('awaiting')">Back to awaiting</button>
            <button class="btn btn-secondary btn-small" onclick="clearCarSelection()">Clear</button>
        </div>`;
}

// One decision for every ticked car. A rejection needs a reason, because the
// reason is what each host is shown.
async function bulkSetCarStatus(status) {
  const ids = Array.from(selectedCarIds);
  if (!ids.length) return;
  const many = `${ids.length} car${ids.length === 1 ? "" : "s"}`;

  let reason = null;
  if (status === "denied") {
    reason = await uiPrompt(`Why are these ${many} being rejected? Each host sees this reason.`, {
      title: "Reject cars",
      confirmText: "Reject",
      multiline: true,
      danger: true,
    });
    if (reason === null) return;
    reason = reason.trim();
    if (!reason) {
      uiToast("A rejection needs a reason.", "error");
      return;
    }
  } else {
    const verb = status === "verified" ? "Approve" : "Move back to awaiting";
    const ok = await uiConfirm(`${verb} ${many}?`, { title: verb, confirmText: verb, danger: false });
    if (!ok) return;
  }

  try {
    await api.bulkUpdateCarStatus(ids, status, reason);
    uiToast(`${many} updated.`, "success");
    selectedCarIds.clear();
    loadCars();
  } catch (error) {
    uiToast(`Bulk update failed: ${error.message}`, "error");
  }
}

function setupCarSearch() {
  const searchInput = document.getElementById("carSearch");
  const statusFilter = document.getElementById("carStatusFilter");

  if (searchInput && !searchInput.oninput) {
    searchInput.oninput = (e) => {
      clearTimeout(carSearchTimeout);
      carSearchTimeout = setTimeout(() => {
        currentCarSearch = e.target.value.trim();
        currentCarPage = 1;
        loadCars();
      }, 300);
    };
  }

  if (statusFilter && !statusFilter.onchange) {
    statusFilter.onchange = (e) => {
      currentCarStatusFilter = e.target.value;
      currentCarPage = 1;
      loadCars();
    };
  }
}

// Load cars
async function loadCars() {
  const content = document.getElementById("carsContent");

  // Setup search and filter if not already done
  setupCarSearch();

  // Keep the sidebar "awaiting verification" badge in sync after actions.
  if (typeof refreshNavBadges === "function") refreshNavBadges();

  try {
    const params = { limit: CARS_PAGE_SIZE, page: currentCarPage };
    if (currentCarSearch) {
      params.search = currentCarSearch;
    }
    if (currentCarStatusFilter) {
      params.status = currentCarStatusFilter;
    }

    // A status on its own is one of the review queues, each with its own
    // endpoint; a search goes through the general list, which is the only one
    // that takes a search term.
    const queue = CAR_REVIEW_QUEUES[currentCarStatusFilter];
    const data =
      queue && !currentCarSearch
        ? await api.getCarsByReviewQueue(queue, {
            limit: CARS_PAGE_SIZE,
            page: currentCarPage,
          })
        : await api.getCars(params);
    // A page past the end (e.g. after deleting the last car on it) steps back.
    if (
      (!data.cars || data.cars.length === 0) &&
      currentCarPage > 1 &&
      data.total > 0
    ) {
      currentCarPage = Math.max(1, data.total_pages || 1);
      return loadCars();
    }
    const cars = data.cars || [];
    const first = (currentCarPage - 1) * CARS_PAGE_SIZE + 1;
    renderListPagination(
      "carsPagination",
      currentCarPage,
      cars.length,
      CARS_PAGE_SIZE,
      data.total,
      "goToCarsPage",
    );
    if (cars.length > 0) {
      content.innerHTML = `
                <div style="margin-bottom: 10px; color: var(--text-secondary, #666); font-size: 13px;">
                  Showing ${first}–${first + cars.length - 1} of ${data.total ?? cars.length} cars
                </div>
                <div id="carsBulkBar"></div>
                <div class="table-container">
                    <table>
                        <thead>
                            <tr>
                                <th style="width: 32px;"><input type="checkbox" id="carSelectAll" aria-label="Select all cars on this page" onchange="toggleAllCarsSelected(this.checked)"></th>
                                <th>Name</th>
                                <th>Model</th>
                                <th>Year</th>
                                <th>Status</th>
                                <th>Host</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${data.cars
                              .map(
                                (car) => `
                                <tr>
                                    <td><input type="checkbox" class="car-select" value="${car.id}" aria-label="Select this car" ${selectedCarIds.has(car.id) ? "checked" : ""} onchange="toggleCarSelected(${car.id}, this.checked)"></td>
                                    <td>${car.name || "N/A"}</td>
                                    <td>${car.model || "N/A"}</td>
                                    <td>${car.year || "N/A"}</td>
                                    <td>
                                        <span class="status-badge ${car.verification_status === "verified" ? "active" : car.verification_status === "denied" ? "inactive" : ""}">
                                            ${car.verification_status || "N/A"}
                                        </span>
                                    </td>
                                    <td>${car.host_name || "N/A"}</td>
                                    <td>
                                        <button class="btn btn-primary btn-small" onclick="viewCarDetails(${car.id})">View</button>
                                        ${
                                          car.verification_status === "awaiting"
                                            ? `
                                            <button class="btn btn-primary btn-small" onclick="approveCar(${car.id})">Approve</button>
                                            <button class="btn btn-secondary btn-small" onclick="rejectCarPrompt(${car.id})">Reject</button>
                                        `
                                            : ""
                                        }
                                        ${
                                          car.is_hidden
                                            ? `<button type="button" class="icon-action is-off" onclick="showCar(${car.id})" title="Hidden — click to show" aria-label="Show car">${CAR_ICON_EYE_OFF}</button>`
                                            : `<button type="button" class="icon-action" onclick="hideCar(${car.id})" title="Visible — click to hide" aria-label="Hide car">${CAR_ICON_EYE}</button>`
                                        }
                                        <button type="button" class="icon-action icon-action--danger" onclick="deleteCarConfirm(${car.id}, '${car.name || car.model || "Car"}')" title="Delete car" aria-label="Delete car">${CAR_ICON_BIN}</button>
                                    </td>
                                </tr>
                            `,
                              )
                              .join("")}
                        </tbody>
                    </table>
                </div>
            `;
      renderCarsBulkBar();
    } else {
      content.innerHTML = '<div class="empty-state">No cars found</div>';
    }
  } catch (error) {
    console.error("Error loading cars:", error);
    content.innerHTML = '<div class="empty-state">Error loading cars</div>';
    const pager = document.getElementById("carsPagination");
    if (pager) pager.innerHTML = "";
  }
}

function goToCarsPage(page) {
  currentCarPage = Math.max(1, page);
  loadCars();
  document.getElementById("carsContent")?.scrollIntoView({ block: "start" });
}

// Back to cars list
function backToCarsList() {
  loadPage("cars");
}

// View car details
async function viewCarDetails(carId) {
  // Hide all pages
  document.querySelectorAll(".page-content").forEach((p) => {
    p.style.display = "none";
  });

  // Show car detail page
  const carDetailPage = document.getElementById("carDetailPage");
  const carDetailContent = document.getElementById("carDetailContent");
  const carDetailTitle = document.getElementById("carDetailTitle");

  carDetailPage.style.display = "block";
  document.getElementById("pageTitle").textContent = "Car Details";
  carDetailContent.innerHTML =
    '<div class="loading">Loading car details...</div>';

  try {
    const car = await api.getCar(carId);
    carDetailTitle.textContent = car.name || car.model || "Car Details";

    carDetailContent.innerHTML = `
            <div id="carMediaContainer">${renderCarMediaLoadingHtml()}</div>
            
            <div class="responsive-detail-grid">
                <div class="host-detail-section">
                    <h3>Basic Information</h3>
                    <div class="detail-row">
                        <div class="detail-label">Name:</div>
                        <div class="detail-value">${car.name || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Model:</div>
                        <div class="detail-value">${car.model || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Year:</div>
                        <div class="detail-value">${car.year || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Body Type:</div>
                        <div class="detail-value">${car.body_type || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Color:</div>
                        <div class="detail-value">${car.color || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Status:</div>
                        <div class="detail-value">
                            <span class="status-badge ${car.verification_status === "verified" ? "active" : car.verification_status === "denied" ? "inactive" : ""}">
                                ${car.verification_status || "N/A"}
                            </span>
                        </div>
                    </div>
                    ${
                      car.rejection_reason
                        ? `
                    <div class="detail-row">
                        <div class="detail-label">Rejection Reason:</div>
                        <div class="detail-value" style="color: #d32f2f;">${car.rejection_reason}</div>
                    </div>
                    `
                        : ""
                    }
                </div>
                
                <div class="host-detail-section">
                    <h3>Host Information</h3>
                    <div class="detail-row">
                        <div class="detail-label">Host Name:</div>
                        <div class="detail-value">${car.host_name || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Host Email:</div>
                        <div class="detail-value">${car.host_email || "N/A"}</div>
                    </div>
                </div>
            </div>
            
            <div class="responsive-detail-grid">
                <div class="host-detail-section">
                    <h3>Specifications</h3>
                    <div class="detail-row">
                        <div class="detail-label">Seats:</div>
                        <div class="detail-value">${car.seats || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Fuel Type:</div>
                        <div class="detail-value">${car.fuel_type || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Transmission:</div>
                        <div class="detail-value">${car.transmission || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Mileage:</div>
                        <div class="detail-value">${car.mileage ? car.mileage.toLocaleString() + " km" : "N/A"}</div>
                    </div>
                    ${
                      car.features && car.features.length > 0
                        ? `
                    <div class="detail-row">
                        <div class="detail-label">Features:</div>
                        <div class="detail-value">${car.features.join(", ")}</div>
                    </div>
                    `
                        : ""
                    }
                </div>
                
                <div class="host-detail-section">
                    <h3>Pricing</h3>
                    <div class="detail-row">
                        <div class="detail-label">Daily Rate:</div>
                        <div class="detail-value">${car.daily_rate ? "ksh " + car.daily_rate.toFixed(2) : "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Weekly Rate:</div>
                        <div class="detail-value">${car.weekly_rate ? "ksh " + car.weekly_rate.toFixed(2) : "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Monthly Rate:</div>
                        <div class="detail-value">${car.monthly_rate ? "ksh " + car.monthly_rate.toFixed(2) : "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Min Rental Days:</div>
                        <div class="detail-value">${car.min_rental_days || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Max Rental Days:</div>
                        <div class="detail-value">${car.max_rental_days || "N/A"}</div>
                    </div>
                    <div class="detail-row">
                        <div class="detail-label">Min Age:</div>
                        <div class="detail-value">${car.min_age_requirement ? car.min_age_requirement + " years" : "N/A"}</div>
                    </div>
                </div>
            </div>
            
            <div class="host-detail-section">
                <h3>Description</h3>
                <div class="detail-value" style="padding: 12px; background-color: var(--app-bg); border-radius: var(--radius); min-height: 60px;">
                    ${car.description || "No description provided"}
                </div>
            </div>
            
            ${
              car.rules
                ? `
            <div class="host-detail-section">
                <h3>Rules</h3>
                <div class="detail-value" style="padding: 12px; background-color: var(--app-bg); border-radius: var(--radius); min-height: 60px;">
                    ${car.rules}
                </div>
            </div>
            `
                : ""
            }
            
            ${
              car.location_name
                ? `
            <div class="host-detail-section">
                <h3>Location</h3>
                <div class="detail-row">
                    <div class="detail-label">Location:</div>
                    <div class="detail-value">${car.location_name}</div>
                </div>
                ${
                  car.latitude && car.longitude
                    ? `
                <div class="detail-row">
                    <div class="detail-label">Coordinates:</div>
                    <div class="detail-value">${car.latitude}, ${car.longitude}</div>
                </div>
                `
                    : ""
                }
            </div>
            `
                : ""
            }
            
            <div class="host-detail-section">
                <h3>Account Information</h3>
                <div class="detail-row">
                    <div class="detail-label">Listing Created:</div>
                    <div class="detail-value">${new Date(car.created_at).toLocaleString()}</div>
                </div>
                ${
                  car.updated_at
                    ? `
                <div class="detail-row">
                    <div class="detail-label">Last Updated:</div>
                    <div class="detail-value">${new Date(car.updated_at).toLocaleString()}</div>
                </div>
                `
                    : ""
                }
                <div class="detail-row">
                    <div class="detail-label">Complete:</div>
                    <div class="detail-value">${car.is_complete ? "Yes" : "No"}</div>
                </div>
                <div class="detail-row">
                    <div class="detail-label">Hidden:</div>
                    <div class="detail-value">${car.is_hidden ? "Yes" : "No"}</div>
                </div>
            </div>
            
            <div class="action-buttons" style="margin-top: 32px; padding-top: 24px; border-top: 1px solid #eee;">
                ${
                  car.verification_status === "awaiting"
                    ? `
                    <button class="btn btn-primary" onclick="approveCar(${car.id}, true)">Approve</button>
                    <button class="btn btn-secondary" onclick="rejectCarPrompt(${car.id}, true)">Reject</button>
                `
                    : car.verification_status === "denied"
                      ? `
                    <button class="btn btn-primary" onclick="approveCar(${car.id}, true)">Approve</button>
                `
                      : ""
                }
                ${
                  car.is_hidden
                    ? `<button class="btn btn-primary" onclick="showCar(${car.id}, true)">Show Car</button>`
                    : `<button class="btn btn-secondary" onclick="hideCar(${car.id}, true)">Hide Car</button>`
                }
                <button class="btn btn-danger" onclick="deleteCarConfirm(${car.id}, '${car.name || car.model || "Car"}', true)">Delete Car</button>
            </div>
        `;

    loadCarMediaSection(carId);
  } catch (error) {
    console.error("Error loading car details:", error);
    carDetailContent.innerHTML = `<div class="empty-state">Error loading car details: ${error.message}</div>`;
  }
}

// Approve car
async function approveCar(carId, reloadAfter = false) {
  if (!(await uiConfirm("Are you sure you want to approve this car listing?"))) {
    return;
  }

  try {
    await api.approveCar(carId);
    alert("Car approved successfully");
    if (reloadAfter) {
      viewCarDetails(carId);
    } else {
      loadCars();
    }
  } catch (error) {
    alert("Error approving car: " + error.message);
  }
}

// Reject car prompt
async function rejectCarPrompt(carId, reloadAfter = false) {
  const reason = await uiPrompt("Please provide a reason for rejection:", {
    title: "Reject car",
    placeholder: "Reason for rejection",
    confirmText: "Reject car",
    multiline: true,
  });
  if (reason && reason.trim()) {
    rejectCar(carId, reason.trim(), reloadAfter);
  } else if (reason !== null) {
    alert("Rejection reason is required");
  }
}

// Reject car
async function rejectCar(carId, rejectionReason, reloadAfter = false) {
  try {
    await api.rejectCar(carId, rejectionReason);
    alert("Car rejected successfully");
    if (reloadAfter) {
      viewCarDetails(carId);
    } else {
      loadCars();
    }
  } catch (error) {
    alert("Error rejecting car: " + error.message);
  }
}

// Hide car
async function hideCar(carId, reloadAfter = false) {
  if (!(await uiConfirm("Are you sure you want to hide this car from public listing?"))) {
    return;
  }

  try {
    await api.hideCar(carId);
    alert("Car hidden successfully");
    if (reloadAfter) {
      viewCarDetails(carId);
    } else {
      loadCars();
    }
  } catch (error) {
    alert("Error hiding car: " + error.message);
  }
}

// Show car
async function showCar(carId, reloadAfter = false) {
  try {
    await api.showCar(carId);
    alert("Car shown successfully");
    if (reloadAfter) {
      viewCarDetails(carId);
    } else {
      loadCars();
    }
  } catch (error) {
    alert("Error showing car: " + error.message);
  }
}

// Delete car confirmation
async function deleteCarConfirm(carId, carName, reloadAfter = false) {
  if (
    !(await uiConfirm(
      `Are you sure you want to permanently delete car "${carName}"? This action cannot be undone.`,
    ))
  ) {
    return;
  }

  deleteCar(carId, reloadAfter);
}

// Delete car
async function deleteCar(carId, reloadAfter = false) {
  try {
    await api.deleteCar(carId);
    alert("Car deleted successfully");
    if (reloadAfter) {
      backToCarsList();
    } else {
      loadCars();
    }
  } catch (error) {
    alert("Error deleting car: " + error.message);
  }
}
