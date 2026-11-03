// js/pages/fuel-prices.js — pump prices behind the renter's fuel estimate.
// Classic script (not a module): top-level functions and vars are global by design.
//
// EPRA sets Kenyan pump prices on the 14th of each month, effective the 15th.
// Someone enters them here each month. A price with no town is the national
// price; a town price overrides it for cars in that town, one fuel type at a
// time. The app (car details, then "Going far?") reads GET /fuel-prices and
// keeps its built-in figures for any fuel type with no price here.
//
// Entering a price for the same fuel type, town and start date again corrects
// that entry instead of adding a second one, so "Edit" is just a re-post.

const FUEL_TYPES = [
  { key: "Petrol", unit: "per litre" },
  { key: "Diesel", unit: "per litre" },
  { key: "CNG", unit: "per litre" },
  { key: "Electric", unit: "per kWh" },
];

let fuelPriceTown = "";

function fuelPriceUnit(fuel) {
  const type = FUEL_TYPES.find((t) => t.key === fuel);
  return type ? type.unit : "";
}

function fuelPriceKes(value) {
  return `KES ${Number(value).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// The 15th of the current month in Nairobi: the date this month's EPRA prices
// take effect, entered on the 14th or soon after.
function fuelPriceDefaultDate() {
  const nairobi = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const y = nairobi.getUTCFullYear();
  const m = String(nairobi.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-15`;
}

function fuelPriceTodayIso() {
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function initFuelPricesPage() {
  const townInput = document.getElementById("fuelPricesTown");
  if (townInput && !townInput.dataset.bound) {
    townInput.dataset.bound = "true";
    townInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") checkFuelPricesTown();
    });
  }
  loadFuelPricesLive();
  loadFuelPricesHistory();
}

function checkFuelPricesTown() {
  const townInput = document.getElementById("fuelPricesTown");
  fuelPriceTown = townInput ? townInput.value.trim() : "";
  loadFuelPricesLive();
}

// What renters see right now: the same public endpoint the app calls.
async function loadFuelPricesLive() {
  const el = document.getElementById("fuelPricesLive");
  const note = document.getElementById("fuelPricesLiveNote");
  if (!el) return;
  try {
    el.innerHTML = '<div class="loading">Loading prices...</div>';
    const data = await api.getFuelPrices(fuelPriceTown);
    const prices = data.prices || {};
    el.innerHTML = FUEL_TYPES.map((t) => {
      const has = prices[t.key] != null;
      return `
        <div class="mod-stat-card">
            <div class="mod-stat-label">${t.key}</div>
            <div class="mod-stat-value">${has ? fuelPriceKes(prices[t.key]) : "Not set"}</div>
            <div class="mod-stat-sub">${has ? t.unit : "the app uses its built-in figure"}</div>
        </div>`;
    }).join("");

    if (note) {
      const where =
        data.source === "town"
          ? `${escapeHtml(data.town)} prices (fuel types without a ${escapeHtml(data.town)} price use the national one)`
          : fuelPriceTown
            ? `No prices for "${escapeHtml(fuelPriceTown)}", so renters there see the national prices`
            : "National prices";
      const since = data.effective_from ? `, in effect since ${fmtDate(data.effective_from)}` : "";
      const stale =
        data.effective_from && data.effective_from < fuelPriceDefaultDate() && fuelPriceTodayIso() >= fuelPriceDefaultDate()
          ? ' <span class="status-badge pending">This month\'s EPRA prices haven\'t been entered yet</span>'
          : !data.effective_from
            ? ' <span class="status-badge pending">No prices entered yet</span>'
            : "";
      note.innerHTML = `${where}${since}.${stale}`;
    }
  } catch (error) {
    console.error("Error loading live fuel prices:", error);
    el.innerHTML = `<div class="empty-state">Error loading prices: ${escapeHtml(error.message)}</div>`;
    if (note) note.textContent = "";
  }
}

async function loadFuelPricesHistory() {
  const el = document.getElementById("fuelPricesHistory");
  if (!el) return;
  try {
    el.innerHTML = '<div class="loading">Loading entries...</div>';
    const rows = await api.getAdminFuelPrices({ limit: 300 });
    if (!rows.length) {
      el.innerHTML =
        '<div class="empty-state">No prices have been entered. Use "Enter prices" to add this month\'s EPRA prices.</div>';
      return;
    }
    const today = fuelPriceTodayIso();
    const body = rows
      .map((p) => {
        const upcoming = p.effective_from > today;
        const town = p.town ? escapeHtml(p.town) : "<em>National</em>";
        return `
            <tr>
                <td>${fmtDate(p.effective_from)}${upcoming ? ' <span class="status-badge pending">Upcoming</span>' : ""}</td>
                <td>${town}</td>
                <td>${escapeHtml(p.fuel_type)}</td>
                <td>${fuelPriceKes(p.price_per_unit)} <small>${fuelPriceUnit(p.fuel_type)}</small></td>
                <td>${p.created_at ? fmtDateTime(p.created_at) : "—"}</td>
                <td style="white-space: nowrap;">
                    <button class="btn btn-secondary btn-small" onclick="editFuelPrice(${p.id})">Edit</button>
                    <button class="btn btn-danger btn-small" onclick="deleteFuelPrice(${p.id})">Delete</button>
                </td>
            </tr>`;
      })
      .join("");
    el.innerHTML = `
        <div class="table-container">
            <table class="mod-table">
                <thead>
                    <tr>
                        <th>Effective from</th>
                        <th>Town</th>
                        <th>Fuel</th>
                        <th>Price</th>
                        <th>Entered</th>
                        <th></th>
                    </tr>
                </thead>
                <tbody>${body}</tbody>
            </table>
        </div>`;
    window._fuelPriceRows = rows;
  } catch (error) {
    console.error("Error loading fuel prices:", error);
    el.innerHTML = `<div class="empty-state">Error loading entries: ${escapeHtml(error.message)}</div>`;
  }
}

function fuelPriceProblem(value) {
  if (value === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return "Use a number with at most 2 decimal places, like 177.24.";
  const n = Number(value);
  if (n <= 0) return "Prices must be above zero.";
  if (n > 999999.99) return "That price is too high.";
  return null;
}

// One form for a month's prices: a town (or national) and a start date, then
// any of the four fuel types. Each filled one is saved as its own entry.
async function enterFuelPrices() {
  const values = await uiForm({
    title: "Enter fuel prices",
    message:
      "EPRA publishes prices on the 14th, effective the 15th. Leave Town empty for the national price. Leave a fuel type empty to keep its current price.",
    confirmText: "Save prices",
    fields: [
      { name: "town", label: "Town", maxLength: 100, placeholder: "Empty = national, or e.g. Nakuru" },
      { name: "effective_from", label: "Effective from", type: "date", required: true, value: fuelPriceDefaultDate() },
      ...FUEL_TYPES.map((t) => ({
        name: t.key,
        label: `${t.key} (KES ${t.unit})`,
        type: "number",
        min: 0,
        step: "0.01",
      })),
    ],
    validate: (v) => {
      const filled = FUEL_TYPES.filter((t) => v[t.key] !== "");
      if (!filled.length) return "Enter at least one price.";
      for (const t of filled) {
        const problem = fuelPriceProblem(v[t.key]);
        if (problem) return `${t.key}: ${problem}`;
      }
      return null;
    },
  });
  if (!values) return;

  const town = values.town || null;
  const saved = [];
  const failed = [];
  for (const t of FUEL_TYPES) {
    if (values[t.key] === "") continue;
    try {
      await api.createFuelPrice({
        fuel_type: t.key,
        price_per_unit: Number(values[t.key]),
        town,
        effective_from: values.effective_from,
      });
      saved.push(t.key);
    } catch (error) {
      failed.push(`${t.key} (${error.message})`);
    }
  }
  if (saved.length) {
    uiToast(`Saved ${saved.join(", ")}${town ? ` for ${town}` : " (national)"}.`, "success");
  }
  if (failed.length) {
    uiToast(`Couldn't save ${failed.join(", ")}`, "error");
  }
  loadFuelPricesLive();
  loadFuelPricesHistory();
}

async function editFuelPrice(id) {
  const row = (window._fuelPriceRows || []).find((p) => p.id === id);
  if (!row) return;
  const values = await uiForm({
    title: `Correct ${row.fuel_type} price`,
    message: `${row.town || "National"}, effective from ${fmtDate(row.effective_from)}.`,
    confirmText: "Save",
    fields: [
      {
        name: "price",
        label: `${row.fuel_type} (KES ${fuelPriceUnit(row.fuel_type)})`,
        type: "number",
        required: true,
        min: 0,
        step: "0.01",
        value: row.price_per_unit,
      },
    ],
    validate: (v) => fuelPriceProblem(v.price),
  });
  if (!values) return;
  try {
    await api.createFuelPrice({
      fuel_type: row.fuel_type,
      price_per_unit: Number(values.price),
      town: row.town,
      effective_from: row.effective_from,
    });
    uiToast("Price corrected.", "success");
    loadFuelPricesLive();
    loadFuelPricesHistory();
  } catch (error) {
    uiToast(`Couldn't save the price: ${error.message}`, "error");
  }
}

async function deleteFuelPrice(id) {
  const ok = await uiConfirm(
    "Delete this price? Do this only for one entered by mistake. Renters then see the previous price for this fuel type and town, or the national price.",
    { title: "Delete price", confirmText: "Delete", danger: true },
  );
  if (!ok) return;
  try {
    await api.deleteFuelPrice(id);
    uiToast("Price deleted.", "success");
    loadFuelPricesLive();
    loadFuelPricesHistory();
  } catch (error) {
    uiToast(`Couldn't delete the price: ${error.message}`, "error");
  }
}
