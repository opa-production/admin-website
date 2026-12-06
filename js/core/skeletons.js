// js/core/skeletons.js — shared loading-skeleton builders.
// Classic script: top-level functions are global by design.
//
// Every skeleton mirrors the real layout of the thing it stands in for — the
// table skeletons reuse the page's own <table> markup and column headers, so
// the placeholder occupies exactly the space the loaded content will.
//
// The highlight sweep lives on the .skeleton wrapper, not on each block, so a
// card shimmers as one surface instead of every block pulsing independently.

// One flat grey block. `width` accepts any CSS length/percentage.
function skLine(width, height) {
  const style = [
    width ? `width: ${width}` : "",
    height ? `height: ${height}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  return `<span class="sk-line"${style ? ` style="${style}"` : ""}></span>`;
}

// Varied but fixed widths, so rows look natural without reshuffling on every
// re-render the way Math.random() would.
const SK_CELL_WIDTHS = [
  ["72%", "84%", "56%", "48%", "38%", "64%", "58%"],
  ["58%", "76%", "62%", "54%", "44%", "52%", "58%"],
  ["80%", "68%", "50%", "60%", "36%", "70%", "58%"],
  ["64%", "88%", "58%", "46%", "42%", "58%", "58%"],
  ["76%", "72%", "54%", "56%", "40%", "66%", "58%"],
];

// A table skeleton that reuses the page's own headers, so the column widths
// and paddings match the loaded table exactly.
function skTable(headers, rowCount = 8) {
  const head = headers.map((h) => `<th>${h}</th>`).join("");
  let rows = "";
  for (let r = 0; r < rowCount; r++) {
    const widths = SK_CELL_WIDTHS[r % SK_CELL_WIDTHS.length];
    const cells = headers
      .map((_, c) => `<td>${skLine(widths[c % widths.length])}</td>`)
      .join("");
    rows += `<tr>${cells}</tr>`;
  }
  return `
    <div class="table-container skeleton" aria-hidden="true">
        <table class="sk-table">
            <thead><tr>${head}</tr></thead>
            <tbody>${rows}</tbody>
        </table>
    </div>`;
}

// A text-sized bar. It sits inside the REAL element it stands in for
// (.stat-value, .graph-subtitle, ...), so the line keeps that element's own
// font size and line height and the placeholder is exactly as tall as the text.
function skText(width) {
  return `<span class="sk-text" style="width: ${width}"></span>`;
}

// Stat tiles for the overview and revenue grids: the real .stat-card markup
// with bars in place of the text, so tiles don't change size when data lands.
function skStatCards(count = 4) {
  const widths = [
    ["46%", "34%", "72%"],
    ["38%", "44%", "64%"],
    ["30%", "38%", "70%"],
    ["54%", "30%", "60%"],
  ];
  let out = "";
  for (let i = 0; i < count; i++) {
    const [l, v, sub] = widths[i % widths.length];
    out += `
    <div class="stat-card sk-card skeleton" aria-hidden="true">
        <div class="stat-label">${skText(l)}</div>
        <div class="stat-value">${skText(v)}</div>
        <div class="stat-subvalue">${skText(sub)}</div>
    </div>`;
  }
  return out;
}

// Plot placeholder: a few faint bars over a baseline, absolutely filling the
// chart's own canvas box (so it is exactly the plot's size).
function skChartBody() {
  const bars = [46, 62, 38, 70, 54, 80, 58, 66, 44, 74]
    .map((h) => `<span style="height:${h}%"></span>`)
    .join("");
  return `<div class="sk-chart skeleton" aria-hidden="true"><div class="sk-plot">${bars}</div></div>`;
}

// Cover each chart area inside `root` with a plot placeholder. Cards built on
// .viz-canvas get the placeholder inside that box; older cards get it in
// place of their canvas.
function skShowCharts(root) {
  document.querySelectorAll(`${root} .graph-container`).forEach((container) => {
    if (container.querySelector(".sk-chart") || !container.querySelector("canvas")) return;
    container.classList.add("is-loading");
    container.setAttribute("aria-busy", "true");
    const boxes = container.querySelectorAll(".viz-canvas");
    if (boxes.length) {
      boxes.forEach((box) => box.insertAdjacentHTML("beforeend", skChartBody()));
    } else {
      container.insertAdjacentHTML("beforeend", skChartBody());
    }
  });
}

function skHideCharts(root) {
  document.querySelectorAll(`${root} .graph-container`).forEach((container) => {
    container.classList.remove("is-loading");
    container.removeAttribute("aria-busy");
    container.querySelectorAll(".sk-chart").forEach((el) => el.remove());
  });
}

// Support inbox rows: square avatar, name + preview lines, badge.
function skConversationRows(count = 7) {
  let rows = "";
  const nameWidths = ["58%", "44%", "66%", "50%", "60%", "40%", "54%"];
  const previewWidths = ["84%", "72%", "90%", "64%", "78%", "86%", "70%"];
  for (let i = 0; i < count; i++) {
    rows += `
        <div class="sk-conv-row skeleton" aria-hidden="true">
            <span class="sk-conv-avatar"></span>
            <div class="sk-conv-body">
                <div class="sk-conv-top">
                    ${skLine(nameWidths[i % nameWidths.length], "11px")}
                    ${skLine("34px", "9px")}
                </div>
                ${skLine(previewWidths[i % previewWidths.length], "9px")}
            </div>
        </div>`;
  }
  return rows;
}

// Chat transcript: bubbles alternating sides, mirroring .support-msg-row.
function skMessageBubbles(count = 5) {
  const shapes = [
    { side: "host", w: "46%", h: "44px" },
    { side: "admin", w: "38%", h: "32px" },
    { side: "host", w: "54%", h: "56px" },
    { side: "admin", w: "44%", h: "40px" },
    { side: "host", w: "34%", h: "32px" },
  ];
  let out = "";
  for (let i = 0; i < count; i++) {
    const s = shapes[i % shapes.length];
    out += `
        <div class="sk-msg-row sk-msg-${s.side} skeleton" aria-hidden="true">
            <span class="sk-msg-avatar"></span>
            <span class="sk-msg-bubble" style="width: ${s.w}; height: ${s.h};"></span>
        </div>`;
  }
  return out;
}

// First paint, before the app has booted and fetched anything: give the chart
// pages their plot placeholders straight away, so cards aren't blank while the
// session loads. Each page's loader clears them with skHideCharts().
document.addEventListener("DOMContentLoaded", () => {
  ["#dashboardPage", "#revenuePage", "#b2bRevenuePage"].forEach(skShowCharts);
});
