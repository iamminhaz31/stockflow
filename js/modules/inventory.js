// Inventory Management: stock adjustments, low-stock thresholds and adjustment history.

import {
  getProducts,
  saveProducts,
  getAdjustments,
  saveAdjustments,
} from "../storage.js";
import { generateId, formatDate, escapeHtml, debounce } from "../utils.js";
import { showToast, openModal, emptyStateHtml } from "../ui.js";
import { logActivity } from "../activity.js";
import { getStockStatus, stockBadgeHtml } from "./products.js";

/* ---------- Constants and page state ---------- */

const MAX_STOCK = 1000000;
const MAX_HISTORY = 1000;
const HISTORY_PAGE_SIZE = 20;

const REASON_SUGGESTIONS = [
  "Restock",
  "Supplier shipment received",
  "Customer return",
  "Damaged or lost",
  "Stock count correction",
];

const SOURCE_LABELS = {
  manual: "Manual",
  order: "Order",
  cancellation: "Order cancelled",
};

const STATUS_RANK = { out: 0, low: 1, ok: 2 };

const state = {
  search: "",
  status: "all",
  historyProduct: "all",
  historyLimit: HISTORY_PAGE_SIZE,
};

/* ---------- Adjustment history helpers (also used by Orders) ---------- */

export function createAdjustmentRecord({
  product,
  previousStock,
  newStock,
  reason,
  source = "manual",
}) {
  return {
    id: generateId("adj"),
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    type: newStock >= previousStock ? "increase" : "decrease",
    quantity: Math.abs(newStock - previousStock),
    previousStock,
    newStock,
    reason,
    source,
    createdAt: new Date().toISOString(),
  };
}

// Adds new records to the top of the history. Returns true if saved.
export function prependAdjustments(records) {
  const updated = [...records, ...getAdjustments()].slice(0, MAX_HISTORY);
  return saveAdjustments(updated);
}

/* ---------- Business logic ---------- */

const fail = (field, message) => ({ ok: false, field, message });

// The one place where manual stock changes happen. Stock can never go below 0.
export function applyManualAdjustment({ productId, type, quantity, reason }) {
  if (type !== "increase" && type !== "decrease") {
    return fail("type", "Choose increase or decrease.");
  }

  const quantityText = String(quantity ?? "").trim();
  if (!quantityText) return fail("quantity", "Quantity is required.");
  if (!/^\d+$/.test(quantityText)) {
    return fail("quantity", "Quantity must be a whole number.");
  }
  const amount = Number(quantityText);
  if (amount < 1) return fail("quantity", "Quantity must be at least 1.");
  if (amount > MAX_STOCK) return fail("quantity", "Quantity is too large.");

  const cleanReason = String(reason ?? "").trim().replace(/\s+/g, " ");
  if (cleanReason.length < 3) {
    return fail("reason", "Please enter a reason (at least 3 characters).");
  }
  if (cleanReason.length > 100) {
    return fail("reason", "Reason must be 100 characters or less.");
  }

  // Always read the latest data from storage before changing it.
  const products = getProducts();
  const product = products.find((p) => p.id === productId);
  if (!product) return fail(null, "This product no longer exists.");

  const previousStock = product.stock;
  const newStock =
    type === "increase" ? previousStock + amount : previousStock - amount;

  if (newStock < 0) {
    return fail(
      "quantity",
      `Cannot remove ${amount} units. Only ${previousStock} in stock.`
    );
  }
  if (newStock > MAX_STOCK) {
    return fail("quantity", `Stock cannot exceed ${MAX_STOCK.toLocaleString("en-US")} units.`);
  }

  const updatedProduct = {
    ...product,
    stock: newStock,
    updatedAt: new Date().toISOString(),
  };
  const updatedProducts = products.map((p) =>
    p.id === productId ? updatedProduct : p
  );

  const record = createAdjustmentRecord({
    product,
    previousStock,
    newStock,
    reason: cleanReason,
    source: "manual",
  });

  if (!saveProducts(updatedProducts)) {
    return fail(null, "Could not save the change. Browser storage may be full.");
  }

  // If the history cannot be saved, undo the stock change so both stay in sync.
  if (!prependAdjustments([record])) {
    saveProducts(products);
    return fail(null, "Could not save the adjustment history. No changes were made.");
  }

  const sign = type === "increase" ? "+" : "-";
  logActivity(
    "stock_adjusted",
    `Stock ${type === "increase" ? "increased" : "decreased"} for "${product.name}": ${previousStock} → ${newStock} (${sign}${amount}). Reason: ${cleanReason}`
  );

  return { ok: true, product: updatedProduct, record };
}

export function updateThreshold({ productId, threshold }) {
  const text = String(threshold ?? "").trim();
  if (!text) return fail("threshold", "Threshold is required.");
  if (!/^\d+$/.test(text)) {
    return fail("threshold", "Threshold must be a whole number (0 or more).");
  }
  const value = Number(text);
  if (value > MAX_STOCK) return fail("threshold", "Threshold is too large.");

  const products = getProducts();
  const product = products.find((p) => p.id === productId);
  if (!product) return fail(null, "This product no longer exists.");

  if (product.threshold === value) {
    return { ok: true, unchanged: true, product };
  }

  const updatedProduct = {
    ...product,
    threshold: value,
    updatedAt: new Date().toISOString(),
  };

  if (!saveProducts(products.map((p) => (p.id === productId ? updatedProduct : p)))) {
    return fail(null, "Could not save the change. Browser storage may be full.");
  }

  logActivity(
    "threshold_updated",
    `Low-stock threshold for "${product.name}" changed: ${product.threshold} → ${value}`
  );

  return { ok: true, product: updatedProduct };
}

/* ---------- Small form helpers ---------- */

function clearFieldErrors(form) {
  form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  form.querySelectorAll("[data-error-for]").forEach((el) => (el.textContent = ""));
}

function showFieldError(form, field, message) {
  clearFieldErrors(form);
  const input = form.querySelector(`[name="${field}"]`);
  const errorEl = form.querySelector(`[data-error-for="${field}"]`);
  if (input) {
    input.classList.add("is-invalid");
    input.focus();
  }
  if (errorEl) errorEl.textContent = message;
}

function clearErrorOnInput(form) {
  form.addEventListener("input", (event) => {
    const input = event.target;
    input.classList.remove("is-invalid");
    const errorEl = form.querySelector(`[data-error-for="${input.name}"]`);
    if (errorEl) errorEl.textContent = "";
  });
}

/* ---------- Adjust stock modal ---------- */

function openAdjustModal(productId, onDone) {
  const product = getProducts().find((p) => p.id === productId);

  if (!product) {
    showToast("This product no longer exists.", "error");
    onDone();
    return;
  }

  const reasonOptions = REASON_SUGGESTIONS.map(
    (reason) => `<option value="${escapeHtml(reason)}"></option>`
  ).join("");

  const modal = openModal({
    title: "Adjust stock",
    body: `
      <form id="adjustForm" class="form-grid" novalidate>
        <div class="field full">
          <div class="alert alert-info" style="margin: 0">
            <i class="bi bi-box-seam"></i>
            <div>
              <strong>${escapeHtml(product.name)}</strong> (${escapeHtml(product.sku)})<br />
              Current stock: <strong>${product.stock}</strong> units
            </div>
          </div>
        </div>

        <div class="field">
          <label for="adj-type">Action</label>
          <select class="select" id="adj-type" name="type">
            <option value="increase">Increase stock</option>
            <option value="decrease">Decrease stock</option>
          </select>
          <div class="field-error" data-error-for="type"></div>
        </div>

        <div class="field">
          <label for="adj-quantity">Quantity</label>
          <div class="qty-stepper">
            <button type="button" class="qty-btn" data-qty="-1" aria-label="Decrease quantity">
              <i class="bi bi-dash"></i>
            </button>
            <input class="input" id="adj-quantity" name="quantity" type="number"
              min="1" step="1" placeholder="e.g. 10" />
            <button type="button" class="qty-btn" data-qty="1" aria-label="Increase quantity">
              <i class="bi bi-plus"></i>
            </button>
          </div>
          <div class="field-error" data-error-for="quantity"></div>
        </div>

        <div class="field full">
          <label for="adj-reason">Reason</label>
          <input class="input" id="adj-reason" name="reason" type="text" maxlength="100"
            list="reasonList" placeholder="Choose or type a reason" />
          <datalist id="reasonList">${reasonOptions}</datalist>
          <div class="field-error" data-error-for="reason"></div>
        </div>

        <div class="field full">
          <div class="field-hint" id="stockPreview"></div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-outline" data-close>Cancel</button>
      <button type="submit" form="adjustForm" class="btn">
        <i class="bi bi-check-lg"></i> Save adjustment
      </button>
    `,
  });

  const form = modal.body.querySelector("#adjustForm");
  const typeSelect = form.querySelector('[name="type"]');
  const quantityInput = form.querySelector('[name="quantity"]');
  const previewEl = form.querySelector("#stockPreview");

  function updatePreview() {
    const text = quantityInput.value.trim();
    previewEl.className = "field-hint";

    if (!/^\d+$/.test(text) || Number(text) < 1) {
      previewEl.textContent = `Current stock: ${product.stock} units.`;
      return;
    }

    const amount = Number(text);
    const next =
      typeSelect.value === "increase" ? product.stock + amount : product.stock - amount;

    if (next < 0) {
      previewEl.className = "field-hint text-danger";
      previewEl.textContent = `Not enough stock. You can remove at most ${product.stock} units.`;
    } else {
      previewEl.textContent = `New stock will be ${next} units.`;
    }
  }

  updatePreview();
  typeSelect.addEventListener("change", updatePreview);
  quantityInput.addEventListener("input", updatePreview);

  form.querySelectorAll("[data-qty]").forEach((button) => {
    button.addEventListener("click", () => {
      // Decrease can never go above the current stock.
      const max = typeSelect.value === "decrease" ? product.stock : MAX_STOCK;
      const current = Number.parseInt(quantityInput.value, 10);
      const base = Number.isInteger(current) && current >= 1 ? current : 0;

      quantityInput.value = Math.max(1, Math.min(max, base + Number(button.dataset.qty)));
      quantityInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  clearErrorOnInput(form);

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const result = applyManualAdjustment({
      productId: product.id,
      type: String(formData.get("type") ?? ""),
      quantity: String(formData.get("quantity") ?? ""),
      reason: String(formData.get("reason") ?? ""),
    });

    if (!result.ok) {
      if (result.field) showFieldError(form, result.field, result.message);
      else showToast(result.message, "error");
      return;
    }

    modal.close();
    showToast(
      `Stock updated: "${result.product.name}" now has ${result.record.newStock} units.`,
      "success"
    );
    onDone();
  });
}

/* ---------- Threshold modal ---------- */

function openThresholdModal(productId, onDone) {
  const product = getProducts().find((p) => p.id === productId);

  if (!product) {
    showToast("This product no longer exists.", "error");
    onDone();
    return;
  }

  const modal = openModal({
    title: "Low-stock threshold",
    body: `
      <form id="thresholdForm" class="form-grid" novalidate>
        <div class="field full">
          <div class="alert alert-info" style="margin: 0">
            <i class="bi bi-box-seam"></i>
            <div>
              <strong>${escapeHtml(product.name)}</strong> (${escapeHtml(product.sku)})<br />
              Current stock: <strong>${product.stock}</strong> units
            </div>
          </div>
        </div>

        <div class="field full">
          <label for="th-value">Low-stock threshold</label>
          <input class="input" id="th-value" name="threshold" type="number"
            min="0" step="1" value="${product.threshold}" />
          <div class="field-hint">
            The product is marked "Low stock" when its stock is at or below this number.
          </div>
          <div class="field-error" data-error-for="threshold"></div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-outline" data-close>Cancel</button>
      <button type="submit" form="thresholdForm" class="btn">
        <i class="bi bi-check-lg"></i> Save threshold
      </button>
    `,
  });

  const form = modal.body.querySelector("#thresholdForm");
  clearErrorOnInput(form);

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const result = updateThreshold({
      productId: product.id,
      threshold: String(formData.get("threshold") ?? ""),
    });

    if (!result.ok) {
      if (result.field) showFieldError(form, result.field, result.message);
      else showToast(result.message, "error");
      return;
    }

    modal.close();

    if (result.unchanged) {
      showToast("No changes to save.", "info");
      return;
    }

    showToast(
      `Threshold for "${result.product.name}" is now ${result.product.threshold}.`,
      "success"
    );
    onDone();
  });
}

/* ---------- Page pieces (HTML) ---------- */

function getVisibleProducts(products) {
  const term = state.search.trim().toLowerCase();

  return products
    .filter((product) => {
      const matchesSearch =
        !term ||
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term);
      const matchesStatus =
        state.status === "all" || getStockStatus(product).key === state.status;
      return matchesSearch && matchesStatus;
    })
    .sort(
      (a, b) =>
        STATUS_RANK[getStockStatus(a).key] - STATUS_RANK[getStockStatus(b).key] ||
        a.name.localeCompare(b.name)
    );
}

function statCardHtml(icon, tone, label, value) {
  return `
    <div class="stat-card">
      <div class="stat-icon ${tone}"><i class="bi ${icon}"></i></div>
      <div>
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
      </div>
    </div>
  `;
}

function statsHtml(products) {
  const totalUnits = products.reduce((sum, p) => sum + p.stock, 0);
  const lowCount = products.filter((p) => getStockStatus(p).key === "low").length;
  const outCount = products.filter((p) => getStockStatus(p).key === "out").length;

  return (
    statCardHtml("bi-boxes", "info", "Total units in stock", totalUnits.toLocaleString("en-US")) +
    statCardHtml("bi-exclamation-triangle", "warning", "Low-stock products", lowCount) +
    statCardHtml("bi-x-octagon", "danger", "Out-of-stock products", outCount)
  );
}

function nameList(list) {
  const shown = list.slice(0, 3).map((p) => escapeHtml(p.name)).join(", ");
  const extra = list.length > 3 ? ` +${list.length - 3} more` : "";
  return shown + extra;
}

function alertHtml(products) {
  const out = products.filter((p) => getStockStatus(p).key === "out");
  const low = products.filter((p) => getStockStatus(p).key === "low");

  if (out.length === 0 && low.length === 0) return "";

  const parts = [];
  if (out.length) parts.push(`<strong>${out.length}</strong> out of stock (${nameList(out)})`);
  if (low.length) parts.push(`<strong>${low.length}</strong> low on stock (${nameList(low)})`);

  return `
    <div class="alert alert-warning">
      <i class="bi bi-exclamation-triangle-fill"></i>
      <div>Needs attention: ${parts.join(" and ")}.</div>
    </div>
  `;
}

function stockRowHtml(product) {
  const id = escapeHtml(product.id);
  const status = getStockStatus(product);

  return `
    <tr>
      <td><strong>${escapeHtml(product.name)}</strong></td>
      <td>${escapeHtml(product.sku)}</td>
      <td class="text-right ${status.key === "out" ? "text-danger" : ""}">
        <strong>${product.stock}</strong>
      </td>
      <td class="text-right">${product.threshold}</td>
      <td>${stockBadgeHtml(product)}</td>
      <td>
        <div class="row-actions">
          <button class="btn btn-sm" data-action="adjust" data-id="${id}">
            <i class="bi bi-arrow-left-right"></i> Adjust stock
          </button>
          <button class="btn btn-outline btn-sm" data-action="threshold" data-id="${id}">
            <i class="bi bi-sliders"></i> Threshold
          </button>
        </div>
      </td>
    </tr>
  `;
}

function stockTableHtml(visible) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Product</th>
            <th>SKU</th>
            <th class="text-right">Stock</th>
            <th class="text-right">Threshold</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${visible.map(stockRowHtml).join("")}</tbody>
      </table>
    </div>
  `;
}

function historyRowHtml(record) {
  const isIncrease = record.type === "increase";
  const badge = isIncrease ? "badge-success" : "badge-danger";
  const sign = isIncrease ? "+" : "-";

  return `
    <tr>
      <td>${formatDate(record.createdAt)}</td>
      <td>
        <strong>${escapeHtml(record.productName)}</strong>
        <div class="text-muted" style="font-size: 12px">${escapeHtml(record.sku)}</div>
      </td>
      <td><span class="badge ${badge}">${sign}${record.quantity}</span></td>
      <td>${record.previousStock} → ${record.newStock}</td>
      <td style="white-space: normal; min-width: 180px">${escapeHtml(record.reason)}</td>
      <td><span class="badge badge-neutral">${SOURCE_LABELS[record.source] || "Manual"}</span></td>
    </tr>
  `;
}

function historyTableHtml(shown, hasMore) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Product</th>
            <th>Change</th>
            <th>Stock (before → after)</th>
            <th>Reason</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>${shown.map(historyRowHtml).join("")}</tbody>
      </table>
    </div>
    ${
      hasMore
        ? `<div style="text-align: center; margin-top: 12px">
             <button class="btn btn-outline" id="historyMore">Show more</button>
           </div>`
        : ""
    }
  `;
}

/* ---------- Page rendering ---------- */

export function render(container) {
  container.innerHTML = `
    <div id="invStats" class="stats-grid"></div>
    <div id="invAlert"></div>

    <div class="page-head">
      <h2 class="card-title">Current stock</h2>
    </div>

    <div class="toolbar">
      <input class="input grow" id="invSearch" type="search"
        placeholder="Search by name or SKU..." value="${escapeHtml(state.search)}" />
      <select class="select" id="invStatus" aria-label="Filter by stock status">
        <option value="all">All statuses</option>
        <option value="low">Low stock</option>
        <option value="out">Out of stock</option>
        <option value="ok">In stock</option>
      </select>
    </div>

    <div id="invTable"></div>

    <div class="page-head" style="margin-top: 32px">
      <div>
        <h2 class="card-title">Stock adjustment history</h2>
        <p class="text-muted" id="historyCount" style="margin: 0"></p>
      </div>
      <select class="select" id="historyFilter" aria-label="Filter history by product"
        style="width: auto; min-width: 200px"></select>
    </div>

    <div id="historyTable"></div>
  `;

  const statsEl = container.querySelector("#invStats");
  const alertEl = container.querySelector("#invAlert");
  const searchInput = container.querySelector("#invSearch");
  const statusSelect = container.querySelector("#invStatus");
  const tableEl = container.querySelector("#invTable");
  const historyCountEl = container.querySelector("#historyCount");
  const historyFilter = container.querySelector("#historyFilter");
  const historyEl = container.querySelector("#historyTable");

  statusSelect.value = state.status;

  function refresh() {
    const products = getProducts();
    const adjustments = getAdjustments();

    statsEl.innerHTML = statsHtml(products);
    alertEl.innerHTML = alertHtml(products);

    /* Current stock table */
    const visible = getVisibleProducts(products);

    if (products.length === 0) {
      tableEl.innerHTML = `
        <div class="card">
          ${emptyStateHtml({
            icon: "bi-clipboard-data",
            title: "No products to manage",
            text: "Add products first, then manage their stock here.",
          })}
          <div style="text-align: center; padding-bottom: 16px">
            <a href="#/products" class="btn" style="text-decoration: none">Go to Products</a>
          </div>
        </div>`;
    } else if (visible.length === 0) {
      tableEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-search",
        title: "No matching products",
        text: "Try a different search term or status.",
      })}</div>`;
    } else {
      tableEl.innerHTML = stockTableHtml(visible);
    }

    /* History filter options (only products that appear in the history) */
    const historyProducts = new Map();
    adjustments.forEach((record) => {
      if (!historyProducts.has(record.productId)) {
        historyProducts.set(record.productId, record.productName);
      }
    });

    if (state.historyProduct !== "all" && !historyProducts.has(state.historyProduct)) {
      state.historyProduct = "all";
    }

    historyFilter.innerHTML =
      `<option value="all">All products</option>` +
      [...historyProducts.entries()]
        .sort((a, b) => a[1].localeCompare(b[1]))
        .map(
          ([id, name]) =>
            `<option value="${escapeHtml(id)}" ${id === state.historyProduct ? "selected" : ""}>${escapeHtml(name)}</option>`
        )
        .join("");

    /* History table */
    const filtered = adjustments.filter(
      (record) => state.historyProduct === "all" || record.productId === state.historyProduct
    );
    const shown = filtered.slice(0, state.historyLimit);
    const hasMore = filtered.length > shown.length;

    if (filtered.length === 0) {
      historyCountEl.textContent = "";
      historyEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-clock-history",
        title: "No adjustments yet",
        text: "Every stock change will be recorded here.",
      })}</div>`;
    } else {
      const noun = filtered.length === 1 ? "adjustment" : "adjustments";
      historyCountEl.textContent = `Showing ${shown.length} of ${filtered.length} ${noun}`;
      historyEl.innerHTML = historyTableHtml(shown, hasMore);
    }
  }

  searchInput.addEventListener(
    "input",
    debounce(() => {
      state.search = searchInput.value;
      refresh();
    }, 250)
  );

  statusSelect.addEventListener("change", () => {
    state.status = statusSelect.value;
    refresh();
  });

  historyFilter.addEventListener("change", () => {
    state.historyProduct = historyFilter.value;
    state.historyLimit = HISTORY_PAGE_SIZE;
    refresh();
  });

  tableEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;
    if (action === "adjust") openAdjustModal(id, refresh);
    if (action === "threshold") openThresholdModal(id, refresh);
  });

  historyEl.addEventListener("click", (event) => {
    if (event.target.closest("#historyMore")) {
      state.historyLimit += HISTORY_PAGE_SIZE;
      refresh();
    }
  });

  refresh();
}