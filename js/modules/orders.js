// Order Management: create orders, view details, search, filter, update status and cancel.

import { getProducts, saveProducts, getOrders, saveOrders } from "../storage.js";
import {
  generateId,
  formatCurrency,
  formatDate,
  escapeHtml,
  debounce,
} from "../utils.js";
import { showToast, openModal, confirmDialog, emptyStateHtml } from "../ui.js";
import { logActivity } from "../activity.js";
import { createAdjustmentRecord, prependAdjustments } from "./inventory.js";

/* ---------- Constants and page state ---------- */

export const ORDER_STATUSES = ["Pending", "Processing", "Completed", "Cancelled"];

const STATUS_BADGES = {
  Pending: "badge-warning",
  Processing: "badge-info",
  Completed: "badge-success",
  Cancelled: "badge-danger",
};

// Which statuses an order may move to. Completed and Cancelled are final.
const ALLOWED_TRANSITIONS = {
  Pending: ["Processing", "Completed", "Cancelled"],
  Processing: ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
};

const MAX_QUANTITY = 10000;
const MAX_LINES = 20;

const state = {
  search: "",
  status: "all",
  sort: "newest",
};

export function statusBadgeHtml(status) {
  return `<span class="badge ${STATUS_BADGES[status] || "badge-neutral"}">${escapeHtml(status)}</span>`;
}

/* ---------- Small helpers ---------- */

const fail = (field, message, extra = {}) => ({ ok: false, field, message, ...extra });

const toCents = (amount) => Math.round(Number(amount) * 100);

function nextOrderNumber(orders) {
  const highest = orders.reduce((max, order) => {
    const number = Number(String(order.orderNumber).replace(/\D/g, ""));
    return Number.isFinite(number) && number > max ? number : max;
  }, 0);
  return `ORD-${String(highest + 1).padStart(4, "0")}`;
}

function canCancel(order) {
  return (ALLOWED_TRANSITIONS[order.status] || []).includes("Cancelled");
}

/* ---------- Business logic ---------- */

// Rules 1 and 2: creating an order reduces stock, and it fails if stock is not enough.
export function createOrder({ customerName, customerEmail, items }) {
  const name = String(customerName ?? "").trim().replace(/\s+/g, " ");
  if (!name) return fail("customerName", "Customer name is required.");
  if (name.length < 2) return fail("customerName", "Name must be at least 2 characters.");
  if (name.length > 60) return fail("customerName", "Name must be 60 characters or less.");

  const email = String(customerEmail ?? "").trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail("customerEmail", "Enter a valid email address.");
  }

  if (!Array.isArray(items) || items.length === 0) {
    return fail("items", "Add at least one product to the order.");
  }
  if (items.length > MAX_LINES) {
    return fail("items", `An order can have at most ${MAX_LINES} items.`);
  }

  // Check every line. The same product on two rows is merged into one.
  const requested = new Map();
  for (let index = 0; index < items.length; index += 1) {
    const productId = String(items[index].productId ?? "");
    const quantityText = String(items[index].quantity ?? "").trim();

    if (!productId) {
      return fail("items", "Select a product for every row.", { index });
    }
    if (!/^\d+$/.test(quantityText) || Number(quantityText) < 1) {
      return fail("items", "Quantity must be a whole number of at least 1.", { index });
    }
    requested.set(productId, (requested.get(productId) || 0) + Number(quantityText));
  }

  // Always read the latest data from storage before changing it.
  const products = getProducts();
  const orders = getOrders();

  // Check ALL lines first. If any line fails, nothing is changed.
  const lines = [];
  for (const [productId, quantity] of requested) {
    const product = products.find((p) => p.id === productId);

    if (!product) {
      return fail("items", "A selected product no longer exists.", { productId });
    }
    if (quantity > MAX_QUANTITY) {
      return fail("items", `Quantity for "${product.name}" is too large.`, { productId });
    }
    if (product.stock < quantity) {
      return fail(
        "items",
        `Not enough stock for "${product.name}". Available: ${product.stock}, requested: ${quantity}.`,
        { productId }
      );
    }
    lines.push({ product, quantity });
  }

  const now = new Date().toISOString();
  const orderNumber = nextOrderNumber(orders);

  const orderItems = lines.map(({ product, quantity }) => ({
    productId: product.id,
    name: product.name,
    sku: product.sku,
    price: product.price,
    quantity,
  }));

  const totalCents = orderItems.reduce(
    (sum, item) => sum + toCents(item.price) * item.quantity,
    0
  );

  const order = {
    id: generateId("ord"),
    orderNumber,
    customerName: name,
    customerEmail: email,
    items: orderItems,
    total: totalCents / 100,
    status: "Pending",
    stockRestored: false,
    createdAt: now,
    updatedAt: now,
    cancelledAt: null,
  };

  const updatedProducts = products.map((product) => {
    const line = lines.find((l) => l.product.id === product.id);
    return line
      ? { ...product, stock: product.stock - line.quantity, updatedAt: now }
      : product;
  });

  const records = lines.map(({ product, quantity }) =>
    createAdjustmentRecord({
      product,
      previousStock: product.stock,
      newStock: product.stock - quantity,
      reason: `Order ${orderNumber}`,
      source: "order",
    })
  );

  // Save everything. If a later step fails, undo the earlier ones.
  if (!saveProducts(updatedProducts)) {
    return fail(null, "Could not save the order. Browser storage may be full.");
  }
  if (!saveOrders([order, ...orders])) {
    saveProducts(products);
    return fail(null, "Could not save the order. No changes were made.");
  }
  if (!prependAdjustments(records)) {
    saveProducts(products);
    saveOrders(orders);
    return fail(null, "Could not save the stock history. No changes were made.");
  }

  logActivity(
    "order_created",
    `Order ${orderNumber} created for ${name}: ${orderItems.length} product(s), total ${formatCurrency(order.total)}`
  );

  return { ok: true, order };
}

// Rules 3 and 4: cancelling restores stock, but only once.
export function cancelOrder(orderId) {
  const orders = getOrders();
  const order = orders.find((o) => o.id === orderId);

  if (!order) return fail(null, "This order no longer exists.");

  // Rule 4: a cancelled order must never restore stock a second time.
  if (order.status === "Cancelled" || order.stockRestored) {
    return fail(
      null,
      `Order ${order.orderNumber} is already cancelled. Stock was not restored again.`
    );
  }

  if (!canCancel(order)) {
    return fail(null, `A ${order.status.toLowerCase()} order cannot be cancelled.`);
  }

  const products = getProducts();
  const now = new Date().toISOString();
  const restoredLines = [];

  const updatedProducts = products.map((product) => {
    const item = order.items.find((i) => i.productId === product.id);
    if (!item) return product;
    restoredLines.push({ product, quantity: item.quantity });
    return { ...product, stock: product.stock + item.quantity, updatedAt: now };
  });

  const records = restoredLines.map(({ product, quantity }) =>
    createAdjustmentRecord({
      product,
      previousStock: product.stock,
      newStock: product.stock + quantity,
      reason: `Order ${order.orderNumber} cancelled`,
      source: "cancellation",
    })
  );

  const updatedOrders = orders.map((o) =>
    o.id === orderId
      ? { ...o, status: "Cancelled", stockRestored: true, cancelledAt: now, updatedAt: now }
      : o
  );

  // Stock and the stockRestored flag are saved together; if one fails, undo the other.
  if (!saveProducts(updatedProducts)) {
    return fail(null, "Could not cancel the order. Browser storage may be full.");
  }
  if (!saveOrders(updatedOrders)) {
    saveProducts(products);
    return fail(null, "Could not cancel the order. No changes were made.");
  }
  if (records.length > 0 && !prependAdjustments(records)) {
    saveProducts(products);
    saveOrders(orders);
    return fail(null, "Could not save the stock history. No changes were made.");
  }

  const restoredText = restoredLines
    .map(({ product, quantity }) => `${product.name} ×${quantity}`)
    .join(", ");

  logActivity(
    "order_cancelled",
    `Order ${order.orderNumber} cancelled. Stock restored: ${restoredText || "none"}`
  );

  return { ok: true, order: updatedOrders.find((o) => o.id === orderId) };
}

// Rule 5: a completed order can never move back. Cancelling has its own function.
export function changeOrderStatus(orderId, newStatus) {
  if (!ORDER_STATUSES.includes(newStatus)) {
    return fail(null, "Unknown order status.");
  }
  if (newStatus === "Cancelled") {
    return fail(null, 'Use "Cancel order" to cancel an order and return its stock.');
  }

  const orders = getOrders();
  const order = orders.find((o) => o.id === orderId);
  if (!order) return fail(null, "This order no longer exists.");

  if (order.status === newStatus) {
    return { ok: true, unchanged: true, order };
  }

  const allowed = ALLOWED_TRANSITIONS[order.status] || [];
  if (!allowed.includes(newStatus)) {
    if (order.status === "Completed") {
      return fail(null, `A completed order cannot be moved back to ${newStatus}.`);
    }
    if (order.status === "Cancelled") {
      return fail(null, "A cancelled order cannot be changed.");
    }
    return fail(null, `Cannot change an order from ${order.status} to ${newStatus}.`);
  }

  const previousStatus = order.status;
  const updatedOrder = {
    ...order,
    status: newStatus,
    updatedAt: new Date().toISOString(),
  };

  if (!saveOrders(orders.map((o) => (o.id === orderId ? updatedOrder : o)))) {
    return fail(null, "Could not save the change. Browser storage may be full.");
  }

  logActivity(
    "order_status_changed",
    `Order ${order.orderNumber} status changed: ${previousStatus} → ${newStatus}`
  );

  return { ok: true, order: updatedOrder };
}

/* ---------- Search, filter and sort ---------- */

const SORTERS = {
  newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  oldest: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
  "total-desc": (a, b) => b.total - a.total,
  "total-asc": (a, b) => a.total - b.total,
};

function getVisibleOrders(orders) {
  const term = state.search.trim().toLowerCase();

  return orders
    .filter((order) => {
      const matchesSearch =
        !term ||
        order.orderNumber.toLowerCase().includes(term) ||
        order.customerName.toLowerCase().includes(term) ||
        (order.customerEmail || "").toLowerCase().includes(term);
      const matchesStatus = state.status === "all" || order.status === state.status;
      return matchesSearch && matchesStatus;
    })
    .sort(SORTERS[state.sort] || SORTERS.newest);
}

/* ---------- Cancel flow (used by the list and the details modal) ---------- */

async function requestCancel(orderId, onDone) {
  const order = getOrders().find((o) => o.id === orderId);

  if (!order) {
    showToast("This order no longer exists.", "error");
    onDone();
    return;
  }

  const confirmed = await confirmDialog({
    title: "Cancel order?",
    message: `Order ${order.orderNumber} will be cancelled and its stock will be returned to inventory. This cannot be undone.`,
    confirmText: "Cancel order",
    cancelText: "Keep order",
    danger: true,
  });
  if (!confirmed) return;

  const result = cancelOrder(orderId);

  if (!result.ok) {
    showToast(result.message, "error", 5000);
    onDone(); // refresh the screen in case it was showing old data
    return;
  }

  showToast(`Order ${order.orderNumber} was cancelled. Stock has been restored.`, "success");
  onDone();
}

/* ---------- Order details modal ---------- */

function detailsItemsHtml(order) {
  const rows = order.items
    .map(
      (item) => `
        <tr>
          <td><strong>${escapeHtml(item.name)}</strong></td>
          <td>${escapeHtml(item.sku)}</td>
          <td class="text-right">${formatCurrency(item.price)}</td>
          <td class="text-right">${item.quantity}</td>
          <td class="text-right">${formatCurrency((toCents(item.price) * item.quantity) / 100)}</td>
        </tr>`
    )
    .join("");

  return `
    <div class="table-wrap">
      <table style="min-width: 520px">
        <thead>
          <tr>
            <th>Product</th>
            <th>SKU</th>
            <th class="text-right">Price</th>
            <th class="text-right">Qty</th>
            <th class="text-right">Subtotal</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr>
            <td colspan="4" class="text-right"><strong>Total</strong></td>
            <td class="text-right"><strong>${formatCurrency(order.total)}</strong></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

function statusControlsHtml(order) {
  if (order.status === "Cancelled") {
    return `
      <div class="alert alert-danger" style="margin-top: 16px; margin-bottom: 0">
        <i class="bi bi-x-octagon-fill"></i>
        <div>
          This order was cancelled on ${formatDate(order.cancelledAt || order.updatedAt)}.
          Its stock was returned to inventory.
        </div>
      </div>
    `;
  }

  const allowed = ALLOWED_TRANSITIONS[order.status] || [];
  const canUpdate = allowed.some((status) => status !== "Cancelled");

  const options = ["Pending", "Processing", "Completed"]
    .map((status) => {
      const selected = status === order.status ? "selected" : "";
      const disabled = status !== order.status && !allowed.includes(status) ? "disabled" : "";
      return `<option value="${status}" ${selected} ${disabled}>${status}</option>`;
    })
    .join("");

  const hint = canUpdate
    ? 'To cancel the order and return its stock, use the "Cancel order" button.'
    : "This order is completed. It cannot be moved back to Pending or Processing, and it cannot be cancelled.";

  return `
    <div class="field" style="margin-top: 16px">
      <label for="ord-status">Order status</label>
      <div style="display: flex; gap: 8px; flex-wrap: wrap">
        <select class="select" id="ord-status" style="max-width: 220px" ${canUpdate ? "" : "disabled"}>
          ${options}
        </select>
        <button class="btn" id="updateStatusBtn" ${canUpdate ? "" : "disabled"}>
          <i class="bi bi-check-lg"></i> Update status
        </button>
      </div>
      <div class="field-hint">${hint}</div>
    </div>
  `;
}

function openDetailsModal(orderId, onDone) {
  const order = getOrders().find((o) => o.id === orderId);

  if (!order) {
    showToast("This order no longer exists.", "error");
    onDone();
    return;
  }

  const cancellable = canCancel(order);

  const modal = openModal({
    title: `Order ${order.orderNumber}`,
    size: "lg",
    body: `
      <div class="form-grid" style="margin-bottom: 16px">
        <div>
          <div class="text-muted" style="font-size: 12px">Customer</div>
          <strong>${escapeHtml(order.customerName)}</strong>
          <div class="text-muted">${order.customerEmail ? escapeHtml(order.customerEmail) : "No email provided"}</div>
        </div>
        <div>
          <div class="text-muted" style="font-size: 12px">Order date</div>
          <strong>${formatDate(order.createdAt)}</strong>
          <div style="margin-top: 4px">${statusBadgeHtml(order.status)}</div>
        </div>
      </div>
      ${detailsItemsHtml(order)}
      ${statusControlsHtml(order)}
    `,
    footer: `
      <button type="button" class="btn btn-outline" data-close>Close</button>
      ${
        cancellable
          ? '<button type="button" class="btn btn-danger" id="cancelOrderBtn"><i class="bi bi-x-octagon"></i> Cancel order</button>'
          : ""
      }
    `,
  });

  const updateBtn = modal.body.querySelector("#updateStatusBtn");
  if (updateBtn) {
    updateBtn.addEventListener("click", () => {
      const newStatus = modal.body.querySelector("#ord-status").value;
      const result = changeOrderStatus(order.id, newStatus);

      if (!result.ok) {
        showToast(result.message, "error", 5000);
        return;
      }
      if (result.unchanged) {
        showToast(`Order is already ${newStatus}.`, "info");
        return;
      }

      modal.close();
      showToast(`Order ${order.orderNumber} is now ${newStatus}.`, "success");
      onDone();
    });
  }

  const cancelBtn = modal.footer.querySelector("#cancelOrderBtn");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", () => {
      requestCancel(order.id, () => {
        modal.close();
        onDone();
      });
    });
  }
}

/* ---------- Create order modal ---------- */

function openCreateModal(onDone) {
  const available = getProducts()
    .filter((product) => product.stock > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  if (available.length === 0) {
    showToast("No products are in stock. Add products or restock first.", "error");
    return;
  }

  const productOptions =
    `<option value="">Select a product</option>` +
    available
      .map(
        (p) =>
          `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.sku)}) — ${formatCurrency(p.price)} — ${p.stock} in stock</option>`
      )
      .join("");

  const rowHtml = () => `
    <div class="item-row" data-row>
      <select class="select" name="productId" aria-label="Product" style="min-width: 0">
        ${productOptions}
      </select>
      <div class="qty-stepper">
        <button type="button" class="qty-btn" data-qty="-1" aria-label="Decrease quantity">
          <i class="bi bi-dash"></i>
        </button>
        <input class="input" name="quantity" type="number" min="1" step="1" value="1"
          aria-label="Quantity" />
        <button type="button" class="qty-btn" data-qty="1" aria-label="Increase quantity">
          <i class="bi bi-plus"></i>
        </button>
      </div>
      <button type="button" class="icon-btn" data-remove-row aria-label="Remove item">
        <i class="bi bi-trash"></i>
      </button>
    </div>
  `;

  const modal = openModal({
    title: "Create order",
    size: "lg",
    body: `
      <form id="orderForm" novalidate>
        <div class="form-grid">
          <div class="field">
            <label for="ord-name">Customer name</label>
            <input class="input" id="ord-name" name="customerName" type="text"
              maxlength="60" placeholder="e.g. Rahim Uddin" />
            <div class="field-error" data-error-for="customerName"></div>
          </div>
          <div class="field">
            <label for="ord-email">Customer email (optional)</label>
            <input class="input" id="ord-email" name="customerEmail" type="email"
              placeholder="e.g. rahim@example.com" />
            <div class="field-error" data-error-for="customerEmail"></div>
          </div>
        </div>

        <div style="margin-top: 18px">
          <div class="card-header" style="margin-bottom: 8px">
            <h4 class="card-title">Order items</h4>
            <button type="button" class="btn btn-outline btn-sm" id="addRowBtn">
              <i class="bi bi-plus-lg"></i> Add item
            </button>
          </div>

          <div id="itemRows">${rowHtml()}</div>

          <div class="field-error" data-error-for="items"></div>
          <div class="field-hint" id="orderHint"></div>

          <div style="text-align: right; margin-top: 12px; font-size: 18px">
            Total: <strong id="orderTotal">$0.00</strong>
          </div>
        </div>
      </form>
    `,
    footer: `
      <button type="button" class="btn btn-outline" data-close>Cancel</button>
      <button type="submit" form="orderForm" class="btn">
        <i class="bi bi-check-lg"></i> Create order
      </button>
    `,
  });

  const form = modal.body.querySelector("#orderForm");
  const rowsEl = form.querySelector("#itemRows");
  const addRowBtn = form.querySelector("#addRowBtn");
  const hintEl = form.querySelector("#orderHint");
  const totalEl = form.querySelector("#orderTotal");
  const itemsErrorEl = form.querySelector('[data-error-for="items"]');

  const getRows = () => [...rowsEl.querySelectorAll("[data-row]")];

  function updateRowButtons() {
    const rows = getRows();
    rows.forEach((row) => {
      row.querySelector("[data-remove-row]").disabled = rows.length === 1;
    });
    addRowBtn.disabled = rows.length >= MAX_LINES;
  }

  // Updates the total and warns early when a quantity is more than the stock.
  function updateSummary() {
    const requested = new Map();
    let totalCents = 0;

    getRows().forEach((row) => {
      const productId = row.querySelector('[name="productId"]').value;
      const quantity = Number(row.querySelector('[name="quantity"]').value);
      const product = available.find((p) => p.id === productId);

      if (!product || !Number.isInteger(quantity) || quantity < 1) return;

      totalCents += toCents(product.price) * quantity;
      requested.set(productId, (requested.get(productId) || 0) + quantity);
    });

    totalEl.textContent = formatCurrency(totalCents / 100);

    let hint = "";
    for (const [productId, quantity] of requested) {
      const product = available.find((p) => p.id === productId);
      if (product && quantity > product.stock) {
        hint = `Only ${product.stock} units of "${product.name}" are available.`;
        break;
      }
    }

    hintEl.textContent = hint;
    hintEl.className = hint ? "field-hint text-danger" : "field-hint";
  }

  function clearErrors() {
    form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
    form.querySelectorAll("[data-error-for]").forEach((el) => (el.textContent = ""));
  }

  function showError(result) {
    clearErrors();

    if (result.field === "items") {
      itemsErrorEl.textContent = result.message;
      const rows = getRows();

      if (result.index !== undefined && rows[result.index]) {
        rows[result.index]
          .querySelectorAll("select, input")
          .forEach((el) => el.classList.add("is-invalid"));
      }
      if (result.productId) {
        rows.forEach((row) => {
          if (row.querySelector('[name="productId"]').value === result.productId) {
            row.querySelectorAll("select, input").forEach((el) => el.classList.add("is-invalid"));
          }
        });
      }
      return;
    }

    const input = form.querySelector(`[name="${result.field}"]`);
    const errorEl = form.querySelector(`[data-error-for="${result.field}"]`);
    if (input) {
      input.classList.add("is-invalid");
      input.focus();
    }
    if (errorEl) errorEl.textContent = result.message;
  }

  function handleFieldChange(event) {
    const target = event.target;
    target.classList.remove("is-invalid");

    if (target.closest("[data-row]")) {
      itemsErrorEl.textContent = "";
    } else {
      const errorEl = form.querySelector(`[data-error-for="${target.name}"]`);
      if (errorEl) errorEl.textContent = "";
    }

    updateSummary();
  }

  form.addEventListener("input", handleFieldChange);
  form.addEventListener("change", handleFieldChange);

  addRowBtn.addEventListener("click", () => {
    if (getRows().length >= MAX_LINES) return;
    rowsEl.insertAdjacentHTML("beforeend", rowHtml());
    updateRowButtons();
    updateSummary();
  });

  rowsEl.addEventListener("click", (event) => {
    // − / + buttons
    const qtyBtn = event.target.closest("[data-qty]");
    if (qtyBtn) {
      const row = qtyBtn.closest("[data-row]");
      const input = row.querySelector('[name="quantity"]');
      const product = available.find(
        (p) => p.id === row.querySelector('[name="productId"]').value
      );

      // A row can never go above the product's stock (or the order limit).
      const max = product ? Math.min(product.stock, MAX_QUANTITY) : MAX_QUANTITY;
      const current = Number.parseInt(input.value, 10);
      const base = Number.isInteger(current) && current >= 1 ? current : 0;

      input.value = Math.max(1, Math.min(max, base + Number(qtyBtn.dataset.qty)));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }

    // Remove row button
    const removeBtn = event.target.closest("[data-remove-row]");
    if (!removeBtn || getRows().length === 1) return;
    removeBtn.closest("[data-row]").remove();
    itemsErrorEl.textContent = "";
    updateRowButtons();
    updateSummary();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const items = getRows().map((row) => ({
      productId: row.querySelector('[name="productId"]').value,
      quantity: row.querySelector('[name="quantity"]').value,
    }));

    const result = createOrder({
      customerName: form.querySelector('[name="customerName"]').value,
      customerEmail: form.querySelector('[name="customerEmail"]').value,
      items,
    });

    if (!result.ok) {
      if (result.field) showError(result);
      else showToast(result.message, "error", 5000);
      return;
    }

    modal.close();
    showToast(
      `Order ${result.order.orderNumber} created. Stock has been updated.`,
      "success"
    );
    onDone();
  });

  updateRowButtons();
  updateSummary();
}

/* ---------- Page rendering ---------- */

function orderRowHtml(order) {
  const id = escapeHtml(order.id);
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return `
    <tr>
      <td><strong>${escapeHtml(order.orderNumber)}</strong></td>
      <td>${escapeHtml(order.customerName)}</td>
      <td class="text-right">${units}</td>
      <td class="text-right">${formatCurrency(order.total)}</td>
      <td>${statusBadgeHtml(order.status)}</td>
      <td>${formatDate(order.createdAt)}</td>
      <td>
        <div class="row-actions">
          <button class="btn btn-outline btn-sm" data-action="view" data-id="${id}">
            <i class="bi bi-eye"></i> View
          </button>
          ${
            canCancel(order)
              ? `<button class="btn btn-danger btn-sm" data-action="cancel" data-id="${id}">
                   <i class="bi bi-x-octagon"></i> Cancel
                 </button>`
              : ""
          }
        </div>
      </td>
    </tr>
  `;
}

function ordersTableHtml(visible) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Customer</th>
            <th class="text-right">Units</th>
            <th class="text-right">Total</th>
            <th>Status</th>
            <th>Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${visible.map(orderRowHtml).join("")}</tbody>
      </table>
    </div>
  `;
}

export function render(container) {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h2 class="card-title">Customer orders</h2>
        <p class="text-muted" id="orderCount" style="margin: 0"></p>
      </div>
      <button class="btn" id="createOrderBtn">
        <i class="bi bi-plus-lg"></i> Create order
      </button>
    </div>

    <div class="toolbar">
      <input class="input grow" id="orderSearch" type="search"
        placeholder="Search by order number, customer name or email..."
        value="${escapeHtml(state.search)}" />
      <select class="select" id="orderStatus" aria-label="Filter by status">
        <option value="all">All statuses</option>
        ${ORDER_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join("")}
      </select>
      <select class="select" id="orderSort" aria-label="Sort orders">
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="total-desc">Total: high to low</option>
        <option value="total-asc">Total: low to high</option>
      </select>
    </div>

    <div id="orderTable"></div>
  `;

  const searchInput = container.querySelector("#orderSearch");
  const statusSelect = container.querySelector("#orderStatus");
  const sortSelect = container.querySelector("#orderSort");
  const countEl = container.querySelector("#orderCount");
  const tableEl = container.querySelector("#orderTable");

  statusSelect.value = state.status;
  sortSelect.value = state.sort;

  function refresh() {
    const orders = getOrders();
    const visible = getVisibleOrders(orders);
    const noun = orders.length === 1 ? "order" : "orders";
    countEl.textContent = `Showing ${visible.length} of ${orders.length} ${noun}`;

    if (orders.length === 0) {
      tableEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-cart-check",
        title: "No orders yet",
        text: 'Click "Create order" to place your first order.',
      })}</div>`;
    } else if (visible.length === 0) {
      tableEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-search",
        title: "No matching orders",
        text: "Try a different search term or status.",
      })}</div>`;
    } else {
      tableEl.innerHTML = ordersTableHtml(visible);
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

  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value;
    refresh();
  });

  container.querySelector("#createOrderBtn").addEventListener("click", () => {
    openCreateModal(refresh);
  });

  tableEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;
    if (action === "view") openDetailsModal(id, refresh);
    if (action === "cancel") requestCancel(id, refresh);
  });

  refresh();
}