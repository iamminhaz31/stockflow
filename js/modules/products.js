// Product Management: add, edit, delete, search, filter, sort and validation.

import { getProducts, saveProducts, getOrders } from "../storage.js";
import { generateId, formatCurrency, escapeHtml, debounce } from "../utils.js";
import { showToast, openModal, confirmDialog, emptyStateHtml } from "../ui.js";
import { logActivity } from "../activity.js";

/* ---------- Page state (kept while the user moves between pages) ---------- */

const state = {
  search: "",
  category: "all",
  sort: "newest",
};

const DEFAULT_CATEGORIES = [
  "Electronics",
  "Clothing",
  "Home & Kitchen",
  "Accessories",
  "Groceries",
];

const ACTIVE_ORDER_STATUSES = ["Pending", "Processing"];

/* ---------- Shared helpers (also used by Inventory and Dashboard) ---------- */

export function getStockStatus(product) {
  if (product.stock <= 0) {
    return { key: "out", label: "Out of stock", badge: "badge-danger" };
  }
  if (product.stock <= product.threshold) {
    return { key: "low", label: "Low stock", badge: "badge-warning" };
  }
  return { key: "ok", label: "In stock", badge: "badge-success" };
}

export function stockBadgeHtml(product) {
  const status = getStockStatus(product);
  return `<span class="badge ${status.badge}">${status.label}</span>`;
}

export function getCategories(products) {
  return [...new Set(products.map((p) => p.category))].sort((a, b) =>
    a.localeCompare(b)
  );
}

/* ---------- Search, filter and sort ---------- */

const SORTERS = {
  newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  "name-asc": (a, b) => a.name.localeCompare(b.name),
  "price-asc": (a, b) => a.price - b.price,
  "price-desc": (a, b) => b.price - a.price,
  "stock-asc": (a, b) => a.stock - b.stock,
  "stock-desc": (a, b) => b.stock - a.stock,
};

function getVisibleProducts(products) {
  const term = state.search.trim().toLowerCase();

  const filtered = products.filter((product) => {
    const matchesSearch =
      !term ||
      product.name.toLowerCase().includes(term) ||
      product.sku.toLowerCase().includes(term);
    const matchesCategory =
      state.category === "all" || product.category === state.category;
    return matchesSearch && matchesCategory;
  });

  return filtered.sort(SORTERS[state.sort] || SORTERS.newest);
}

/* ---------- Validation ---------- */

const MAX_VALUE = 1000000;

export function validateProduct(values, products, { editingId = null, isEdit = false }) {
  const errors = {};

  // Name
  const name = values.name.trim().replace(/\s+/g, " ");
  if (!name) errors.name = "Product name is required.";
  else if (name.length < 2) errors.name = "Name must be at least 2 characters.";
  else if (name.length > 80) errors.name = "Name must be 80 characters or less.";

  // SKU
  const sku = values.sku.trim().toUpperCase();
  if (!sku) {
    errors.sku = "SKU is required.";
  } else if (!/^[A-Z0-9][A-Z0-9_-]{1,29}$/.test(sku)) {
    errors.sku = "Use 2-30 letters, numbers, hyphens or underscores.";
  } else if (products.some((p) => p.id !== editingId && p.sku === sku)) {
    errors.sku = "This SKU is already used by another product.";
  }

  // Category (reuse the existing spelling if the category already exists)
  let category = values.category.trim().replace(/\s+/g, " ");
  if (!category) {
    errors.category = "Category is required.";
  } else if (category.length < 2 || category.length > 40) {
    errors.category = "Category must be 2-40 characters.";
  } else {
    const existing = products.find(
      (p) => p.category.toLowerCase() === category.toLowerCase()
    );
    if (existing) category = existing.category;
  }

  // Price
  const priceText = values.price.trim();
  let price = 0;
  if (!priceText) {
    errors.price = "Price is required.";
  } else if (!/^\d+(\.\d{1,2})?$/.test(priceText)) {
    errors.price = "Enter a valid price (up to 2 decimal places).";
  } else {
    price = Number(priceText);
    if (price <= 0) errors.price = "Price must be greater than 0.";
    else if (price > MAX_VALUE) errors.price = "Price is too large.";
  }

  // Stock (only when creating; edits go through the Inventory page)
  let stock = 0;
  if (!isEdit) {
    const stockText = values.stock.trim();
    if (!stockText) {
      errors.stock = "Stock quantity is required.";
    } else if (!/^\d+$/.test(stockText)) {
      errors.stock = "Stock must be a whole number (0 or more).";
    } else {
      stock = Number(stockText);
      if (stock > MAX_VALUE) errors.stock = "Stock quantity is too large.";
    }
  }

  // Low-stock threshold
  const thresholdText = values.threshold.trim();
  let threshold = 0;
  if (!thresholdText) {
    errors.threshold = "Low-stock threshold is required.";
  } else if (!/^\d+$/.test(thresholdText)) {
    errors.threshold = "Threshold must be a whole number (0 or more).";
  } else {
    threshold = Number(thresholdText);
    if (threshold > MAX_VALUE) errors.threshold = "Threshold is too large.";
  }

  return {
    errors,
    data: { name, sku, category, price, stock, threshold },
  };
}

function clearFormErrors(form) {
  form.querySelectorAll(".is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  form.querySelectorAll("[data-error-for]").forEach((el) => (el.textContent = ""));
}

function showFormErrors(form, errors) {
  clearFormErrors(form);
  let firstInvalid = null;

  Object.entries(errors).forEach(([field, message]) => {
    const input = form.querySelector(`[name="${field}"]`);
    const errorEl = form.querySelector(`[data-error-for="${field}"]`);
    if (input) {
      input.classList.add("is-invalid");
      if (!firstInvalid) firstInvalid = input;
    }
    if (errorEl) errorEl.textContent = message;
  });

  if (firstInvalid) firstInvalid.focus();
}

/* ---------- Add / edit form ---------- */

function productFormHtml(product, categories) {
  const isEdit = Boolean(product);
  const value = (key) => (isEdit ? escapeHtml(product[key]) : "");

  const categoryOptions = [...new Set([...categories, ...DEFAULT_CATEGORIES])]
    .sort((a, b) => a.localeCompare(b))
    .map((c) => `<option value="${escapeHtml(c)}"></option>`)
    .join("");

  return `
    <form id="productForm" class="form-grid" novalidate>
      <div class="field full">
        <label for="pf-name">Product name</label>
        <input class="input" id="pf-name" name="name" type="text" maxlength="80"
          placeholder="e.g. Wireless Mouse" value="${value("name")}" />
        <div class="field-error" data-error-for="name"></div>
      </div>

      <div class="field">
        <label for="pf-sku">SKU</label>
        <input class="input" id="pf-sku" name="sku" type="text" maxlength="30"
          placeholder="e.g. WM-1001" value="${value("sku")}" />
        <div class="field-error" data-error-for="sku"></div>
      </div>

      <div class="field">
        <label for="pf-category">Category</label>
        <input class="input" id="pf-category" name="category" type="text" maxlength="40"
          list="categoryList" placeholder="Choose or type a category" value="${value("category")}" />
        <datalist id="categoryList">${categoryOptions}</datalist>
        <div class="field-error" data-error-for="category"></div>
      </div>

      <div class="field">
        <label for="pf-price">Price (USD)</label>
        <input class="input" id="pf-price" name="price" type="number" step="0.01" min="0"
          placeholder="0.00" value="${value("price")}" />
        <div class="field-error" data-error-for="price"></div>
      </div>

      <div class="field">
        <label for="pf-stock">Stock quantity</label>
        <input class="input" id="pf-stock" name="stock" type="number" step="1" min="0"
          placeholder="0" value="${value("stock")}" ${isEdit ? "disabled" : ""} />
        ${
          isEdit
            ? '<div class="field-hint">Change stock from the Inventory page.</div>'
            : ""
        }
        <div class="field-error" data-error-for="stock"></div>
      </div>

      <div class="field full">
        <label for="pf-threshold">Low-stock threshold</label>
        <input class="input" id="pf-threshold" name="threshold" type="number" step="1" min="0"
          placeholder="e.g. 10" value="${isEdit ? product.threshold : "10"}" />
        <div class="field-hint">A product is marked "Low stock" when its stock is at or below this number.</div>
        <div class="field-error" data-error-for="threshold"></div>
      </div>
    </form>
  `;
}

function openProductForm(productId, onDone) {
  const products = getProducts();
  const product = productId ? products.find((p) => p.id === productId) : null;

  if (productId && !product) {
    showToast("This product no longer exists.", "error");
    onDone();
    return;
  }

  const isEdit = Boolean(product);

  const modal = openModal({
    title: isEdit ? "Edit product" : "Add product",
    body: productFormHtml(product, getCategories(products)),
    footer: `
      <button type="button" class="btn btn-outline" data-close>Cancel</button>
      <button type="submit" form="productForm" class="btn">
        <i class="bi bi-check-lg"></i> ${isEdit ? "Save changes" : "Add product"}
      </button>
    `,
  });

  const form = modal.body.querySelector("#productForm");

  // Remove the red error as soon as the user starts fixing a field.
  form.addEventListener("input", (event) => {
    const input = event.target;
    input.classList.remove("is-invalid");
    const errorEl = form.querySelector(`[data-error-for="${input.name}"]`);
    if (errorEl) errorEl.textContent = "";
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const values = {
      name: String(formData.get("name") ?? ""),
      sku: String(formData.get("sku") ?? ""),
      category: String(formData.get("category") ?? ""),
      price: String(formData.get("price") ?? ""),
      stock: String(formData.get("stock") ?? ""),
      threshold: String(formData.get("threshold") ?? ""),
    };

    const allProducts = getProducts();
    const { errors, data } = validateProduct(values, allProducts, {
      editingId: product ? product.id : null,
      isEdit,
    });

    if (Object.keys(errors).length > 0) {
      showFormErrors(form, errors);
      return;
    }

    if (isEdit) {
      saveEditedProduct(allProducts, product.id, data, modal, onDone);
    } else {
      saveNewProduct(allProducts, data, modal, onDone);
    }
  });
}

function saveNewProduct(products, data, modal, onDone) {
  const now = new Date().toISOString();
  const product = {
    id: generateId("prod"),
    name: data.name,
    sku: data.sku,
    category: data.category,
    price: data.price,
    stock: data.stock,
    threshold: data.threshold,
    createdAt: now,
    updatedAt: now,
  };

  products.push(product);

  if (!saveProducts(products)) {
    showToast("Could not save the product. Browser storage may be full.", "error");
    return;
  }

  logActivity(
    "product_created",
    `Product "${product.name}" (SKU ${product.sku}) created with ${product.stock} units in stock`
  );

  modal.close();
  showToast(`"${product.name}" was added successfully.`, "success");
  onDone();
}

function saveEditedProduct(products, productId, data, modal, onDone) {
  const index = products.findIndex((p) => p.id === productId);

  if (index === -1) {
    showToast("This product no longer exists.", "error");
    modal.close();
    onDone();
    return;
  }

  const before = products[index];
  const changes = [];

  if (before.name !== data.name) changes.push(`name: "${before.name}" → "${data.name}"`);
  if (before.sku !== data.sku) changes.push(`SKU: ${before.sku} → ${data.sku}`);
  if (before.category !== data.category) changes.push(`category: ${before.category} → ${data.category}`);
  if (before.price !== data.price) {
    changes.push(`price: ${formatCurrency(before.price)} → ${formatCurrency(data.price)}`);
  }
  if (before.threshold !== data.threshold) {
    changes.push(`low-stock threshold: ${before.threshold} → ${data.threshold}`);
  }

  if (changes.length === 0) {
    modal.close();
    showToast("No changes to save.", "info");
    return;
  }

  products[index] = {
    ...before,
    name: data.name,
    sku: data.sku,
    category: data.category,
    price: data.price,
    threshold: data.threshold,
    updatedAt: new Date().toISOString(),
  };

  if (!saveProducts(products)) {
    showToast("Could not save the changes. Browser storage may be full.", "error");
    return;
  }

  logActivity("product_updated", `Product "${data.name}" updated (${changes.join(", ")})`);

  modal.close();
  showToast(`"${data.name}" was updated.`, "success");
  onDone();
}

/* ---------- Delete ---------- */

function hasActiveOrders(productId) {
  return getOrders().some(
    (order) =>
      ACTIVE_ORDER_STATUSES.includes(order.status) &&
      Array.isArray(order.items) &&
      order.items.some((item) => item.productId === productId)
  );
}

async function deleteProduct(productId, onDone) {
  const products = getProducts();
  const product = products.find((p) => p.id === productId);

  if (!product) {
    showToast("This product no longer exists.", "error");
    onDone();
    return;
  }

  if (hasActiveOrders(productId)) {
    showToast(
      `"${product.name}" is part of a Pending or Processing order and cannot be deleted.`,
      "error",
      5000
    );
    return;
  }

  const confirmed = await confirmDialog({
    title: "Delete product?",
    message: `"${product.name}" will be permanently deleted. This cannot be undone.`,
    confirmText: "Delete",
    danger: true,
  });
  if (!confirmed) return;

  const remaining = getProducts().filter((p) => p.id !== productId);

  if (!saveProducts(remaining)) {
    showToast("Could not delete the product. Please try again.", "error");
    return;
  }

  logActivity("product_deleted", `Product "${product.name}" (SKU ${product.sku}) deleted`);
  showToast(`"${product.name}" was deleted.`, "success");
  onDone();
}

/* ---------- Page rendering ---------- */

function rowHtml(product) {
  const id = escapeHtml(product.id);
  return `
    <tr>
      <td><strong>${escapeHtml(product.name)}</strong></td>
      <td>${escapeHtml(product.sku)}</td>
      <td>${escapeHtml(product.category)}</td>
      <td class="text-right">${formatCurrency(product.price)}</td>
      <td class="text-right">${product.stock}</td>
      <td>${stockBadgeHtml(product)}</td>
      <td>
        <div class="row-actions">
          <button class="btn btn-outline btn-sm" data-action="edit" data-id="${id}">
            <i class="bi bi-pencil"></i> Edit
          </button>
          <button class="btn btn-danger btn-sm" data-action="delete" data-id="${id}">
            <i class="bi bi-trash"></i> Delete
          </button>
        </div>
      </td>
    </tr>
  `;
}

function tableHtml(visible) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>SKU</th>
            <th>Category</th>
            <th class="text-right">Price</th>
            <th class="text-right">Stock</th>
            <th>Status</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>${visible.map(rowHtml).join("")}</tbody>
      </table>
    </div>
  `;
}

export function render(container) {
  container.innerHTML = `
    <div class="page-head">
      <div>
        <h2 class="card-title">Product catalog</h2>
        <p class="text-muted" id="productCount" style="margin: 0"></p>
      </div>
      <button class="btn" id="addProductBtn">
        <i class="bi bi-plus-lg"></i> Add product
      </button>
    </div>

    <div class="toolbar">
      <input class="input grow" id="searchInput" type="search"
        placeholder="Search by name or SKU..." value="${escapeHtml(state.search)}" />
      <select class="select" id="categoryFilter" aria-label="Filter by category"></select>
      <select class="select" id="sortSelect" aria-label="Sort products">
        <option value="newest">Newest first</option>
        <option value="name-asc">Name: A to Z</option>
        <option value="price-asc">Price: low to high</option>
        <option value="price-desc">Price: high to low</option>
        <option value="stock-asc">Stock: low to high</option>
        <option value="stock-desc">Stock: high to low</option>
      </select>
    </div>

    <div id="productTable"></div>
  `;

  const searchInput = container.querySelector("#searchInput");
  const categorySelect = container.querySelector("#categoryFilter");
  const sortSelect = container.querySelector("#sortSelect");
  const countEl = container.querySelector("#productCount");
  const tableEl = container.querySelector("#productTable");

  sortSelect.value = state.sort;

  function refresh() {
    const products = getProducts();
    const categories = getCategories(products);

    // Reset the category filter if that category no longer exists.
    if (state.category !== "all" && !categories.includes(state.category)) {
      state.category = "all";
    }

    categorySelect.innerHTML =
      `<option value="all">All categories</option>` +
      categories
        .map(
          (c) =>
            `<option value="${escapeHtml(c)}" ${c === state.category ? "selected" : ""}>${escapeHtml(c)}</option>`
        )
        .join("");

    const visible = getVisibleProducts(products);
    const noun = products.length === 1 ? "product" : "products";
    countEl.textContent = `Showing ${visible.length} of ${products.length} ${noun}`;

    if (products.length === 0) {
      tableEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-box-seam",
        title: "No products yet",
        text: 'Click "Add product" to create your first product.',
      })}</div>`;
    } else if (visible.length === 0) {
      tableEl.innerHTML = `<div class="card">${emptyStateHtml({
        icon: "bi-search",
        title: "No matching products",
        text: "Try a different search term or category.",
      })}</div>`;
    } else {
      tableEl.innerHTML = tableHtml(visible);
    }
  }

  searchInput.addEventListener(
    "input",
    debounce(() => {
      state.search = searchInput.value;
      refresh();
    }, 250)
  );

  categorySelect.addEventListener("change", () => {
    state.category = categorySelect.value;
    refresh();
  });

  sortSelect.addEventListener("change", () => {
    state.sort = sortSelect.value;
    refresh();
  });

  container.querySelector("#addProductBtn").addEventListener("click", () => {
    openProductForm(null, refresh);
  });

  tableEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const { action, id } = button.dataset;
    if (action === "edit") openProductForm(id, refresh);
    if (action === "delete") deleteProduct(id, refresh);
  });

  refresh();
}