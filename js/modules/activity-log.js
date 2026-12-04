// Activity Log: every important action with a description and a timestamp.

import { getActivities, ACTIVITY_META } from "../activity.js";
import { formatDate, escapeHtml, debounce } from "../utils.js";
import { emptyStateHtml, showToast } from "../ui.js";
import { exportActivitiesCsv } from "../csv.js";

const PAGE_SIZE = 25;

const GROUPS = {
  all: null,
  products: ["product_created", "product_updated", "product_deleted"],
  inventory: ["stock_adjusted", "threshold_updated"],
  orders: ["order_created", "order_status_changed", "order_cancelled"],
};

const TONES = {
  product_created: "success",
  order_created: "success",
  stock_adjusted: "info",
  product_deleted: "danger",
  order_cancelled: "danger",
};

const TONE_STYLES = {
  success: "background: var(--success-soft); color: var(--success)",
  info: "background: var(--info-soft); color: var(--info)",
  danger: "background: var(--danger-soft); color: var(--danger)",
};

const state = {
  search: "",
  group: "all",
  limit: PAGE_SIZE,
};

function timeAgo(isoString) {
  const seconds = Math.round((Date.now() - new Date(isoString).getTime()) / 1000);
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return "just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;

  return "";
}

function getVisible(activities) {
  const term = state.search.trim().toLowerCase();
  const types = GROUPS[state.group];

  return activities.filter((activity) => {
    const matchesGroup = !types || types.includes(activity.type);
    const matchesSearch = !term || activity.description.toLowerCase().includes(term);
    return matchesGroup && matchesSearch;
  });
}

function itemHtml(activity) {
  const meta = ACTIVITY_META[activity.type] || ACTIVITY_META.system;
  const toneStyle = TONE_STYLES[TONES[activity.type]] || "";
  const ago = timeAgo(activity.timestamp);

  return `
    <div class="timeline-item">
      <div class="timeline-dot" style="${toneStyle}">
        <i class="bi ${meta.icon}"></i>
      </div>
      <div style="min-width: 0">
        <span class="badge badge-neutral">${escapeHtml(meta.label)}</span>
        <div style="margin-top: 4px; overflow-wrap: anywhere">${escapeHtml(activity.description)}</div>
        <div class="timeline-time">${formatDate(activity.timestamp)}${ago ? ` · ${ago}` : ""}</div>
      </div>
    </div>
  `;
}

export function render(container) {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h2 class="card-title">Activity log</h2>
        <p class="text-muted" id="activityCount" style="margin: 0"></p>
      </div>
      <button class="btn btn-outline" id="exportActivityBtn">
        <i class="bi bi-download"></i> Export CSV
      </button>
    </div>

    <div class="toolbar">
      <input class="input grow" id="activitySearch" type="search"
        placeholder="Search activity..." value="${escapeHtml(state.search)}" />
      <select class="select" id="activityGroup" aria-label="Filter by area">
        <option value="all">All activity</option>
        <option value="products">Products</option>
        <option value="inventory">Inventory</option>
        <option value="orders">Orders</option>
      </select>
    </div>

    <div id="activityList"></div>
  `;

  const searchInput = container.querySelector("#activitySearch");
  const groupSelect = container.querySelector("#activityGroup");
  const countEl = container.querySelector("#activityCount");
  const listEl = container.querySelector("#activityList");

  groupSelect.value = state.group;

  function refresh() {
    const all = getActivities();
    const visible = getVisible(all);
    const shown = visible.slice(0, state.limit);

    if (all.length === 0) {
      countEl.textContent = "";
      listEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-clock-history",
        title: "No activity yet",
        text: "Product, stock and order actions will be recorded here.",
      })}</div>`;
      return;
    }

    const noun = all.length === 1 ? "entry" : "entries";
    countEl.textContent = `Showing ${shown.length} of ${visible.length} ${noun}`;

    if (visible.length === 0) {
      listEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-search",
        title: "No matching activity",
        text: "Try a different search term or filter.",
      })}</div>`;
      return;
    }

    listEl.innerHTML = `
      <div class="card">${shown.map(itemHtml).join("")}</div>
      ${
        visible.length > shown.length
          ? `<div style="text-align: center; margin-top: 12px">
               <button class="btn btn-outline" id="activityMore">Show more</button>
             </div>`
          : ""
      }
    `;
  }

  searchInput.addEventListener(
    "input",
    debounce(() => {
      state.search = searchInput.value;
      state.limit = PAGE_SIZE;
      refresh();
    }, 250)
  );

  groupSelect.addEventListener("change", () => {
    state.group = groupSelect.value;
    state.limit = PAGE_SIZE;
    refresh();
  });

  listEl.addEventListener("click", (event) => {
    if (event.target.closest("#activityMore")) {
      state.limit += PAGE_SIZE;
      refresh();
    }
  });

  container.querySelector("#exportActivityBtn").addEventListener("click", () => {
    const { count } = exportActivitiesCsv();
    if (count === 0) {
      showToast("There is no activity to export yet.", "info");
    } else {
      showToast(`Activity log exported (${count} entries).`, "success");
    }
  });

  refresh();
}