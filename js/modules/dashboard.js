// Dashboard: every number is calculated from the saved products and orders.

import { getProducts, getOrders } from "../storage.js";
import { formatCurrency, formatDate, escapeHtml } from "../utils.js";
import { emptyStateHtml } from "../ui.js";
import { getStockStatus, stockBadgeHtml } from "./products.js";
import { statusBadgeHtml } from "./orders.js";

const RECENT_LIMIT = 5;
const TOP_LIMIT = 5;
const LOW_STOCK_LIMIT = 8;

// Money is added in cents so decimal rounding errors cannot appear.
const toCents = (amount) => Math.round(Number(amount || 0) * 100);

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/* ---------- Calculations ---------- */

export function calculateDashboard(products, orders) {
  // Cancelled orders do not count as sales.
  const countedOrders = orders.filter((order) => order.status !== "Cancelled");

  const revenueCents = countedOrders.reduce(
    (sum, order) => sum + toCents(order.total),
    0
  );

  const openOrders = orders.filter(
    (order) => order.status === "Pending" || order.status === "Processing"
  ).length;
  const completedOrders = orders.filter((order) => order.status === "Completed").length;
  const cancelledOrders = orders.filter((order) => order.status === "Cancelled").length;

  const totalUnits = products.reduce((sum, product) => sum + product.stock, 0);

  // Low-stock and out-of-stock products. Out of stock comes first.
  const lowStock = products
    .filter((product) => getStockStatus(product).key !== "ok")
    .sort((a, b) => {
      const rankA = getStockStatus(a).key === "out" ? 0 : 1;
      const rankB = getStockStatus(b).key === "out" ? 0 : 1;
      return rankA - rankB || a.stock - b.stock || a.name.localeCompare(b.name);
    });
  const outCount = lowStock.filter((product) => getStockStatus(product).key === "out").length;

  // Newest orders first.
  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, RECENT_LIMIT);

  // Top-selling products: units sold in orders that are not cancelled.
  const sales = new Map();
  countedOrders.forEach((order) => {
    if (!Array.isArray(order.items)) return;

    order.items.forEach((item) => {
      const entry = sales.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        units: 0,
        revenueCents: 0,
      };
      entry.units += item.quantity;
      entry.revenueCents += toCents(item.price) * item.quantity;
      sales.set(item.productId, entry);
    });
  });

  const topSelling = [...sales.values()]
    .sort((a, b) => b.units - a.units || b.revenueCents - a.revenueCents)
    .slice(0, TOP_LIMIT);

  return {
    totalProducts: products.length,
    totalUnits,
    totalOrders: orders.length,
    openOrders,
    completedOrders,
    cancelledOrders,
    revenue: revenueCents / 100,
    lowStock,
    outCount,
    recentOrders,
    topSelling,
  };
}

/* ---------- HTML pieces ---------- */

function statCardHtml({ icon, tone, label, value, note }) {
  return `
    <div class="stat-card">
      <div class="stat-icon ${tone}"><i class="bi ${icon}"></i></div>
      <div>
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
        <div class="text-muted" style="font-size: 12px">${note}</div>
      </div>
    </div>
  `;
}

function cardHtml({ title, linkHref, linkText, body }) {
  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">${title}</h3>
        ${
          linkHref
            ? `<a href="${linkHref}" class="btn btn-outline btn-sm" style="text-decoration: none">${linkText}</a>`
            : ""
        }
      </div>
      ${body}
    </div>
  `;
}

function statsHtml(d) {
  return `
    <div class="stats-grid">
      ${statCardHtml({
        icon: "bi-box-seam",
        tone: "",
        label: "Total products",
        value: d.totalProducts.toLocaleString("en-US"),
        note: `${d.totalUnits.toLocaleString("en-US")} units in stock`,
      })}
      ${statCardHtml({
        icon: "bi-cart-check",
        tone: "info",
        label: "Total orders",
        value: d.totalOrders.toLocaleString("en-US"),
        note: `${d.openOrders} open · ${d.completedOrders} completed · ${d.cancelledOrders} cancelled`,
      })}
      ${statCardHtml({
        icon: "bi-currency-dollar",
        tone: "success",
        label: "Total revenue",
        value: formatCurrency(d.revenue),
        note: "Cancelled orders not included",
      })}
      ${statCardHtml({
        icon: "bi-exclamation-triangle",
        tone: d.outCount > 0 ? "danger" : "warning",
        label: "Low-stock products",
        value: d.lowStock.length.toLocaleString("en-US"),
        note: `${d.outCount} out of stock`,
      })}
    </div>
  `;
}

function recentOrdersHtml(orders) {
  if (orders.length === 0) {
    return emptyStateHtml({
      icon: "bi-cart",
      title: "No orders yet",
      text: "New orders will appear here.",
    });
  }

  const items = orders
    .map(
      (order) => `
        <li class="list-item">
          <div style="min-width: 0">
            <strong>${escapeHtml(order.orderNumber)}</strong>
            <div class="text-muted" style="font-size: 12px; overflow-wrap: anywhere">
              ${escapeHtml(order.customerName)} · ${formatDate(order.createdAt)}
            </div>
          </div>
          <div style="text-align: right; flex-shrink: 0">
            <strong>${formatCurrency(order.total)}</strong>
            <div>${statusBadgeHtml(order.status)}</div>
          </div>
        </li>`
    )
    .join("");

  return `<ul class="list">${items}</ul>`;
}

function topSellingHtml(list) {
  if (list.length === 0) {
    return emptyStateHtml({
      icon: "bi-graph-up",
      title: "No sales yet",
      text: "Top-selling products will appear after the first order.",
    });
  }

  const items = list
    .map(
      (entry, index) => `
        <li class="list-item">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
            <span class="timeline-dot" style="flex-shrink: 0">${index + 1}</span>
            <div style="min-width: 0">
              <strong style="overflow-wrap: anywhere">${escapeHtml(entry.name)}</strong>
              <div class="text-muted" style="font-size: 12px">${escapeHtml(entry.sku)}</div>
            </div>
          </div>
          <div style="text-align: right; flex-shrink: 0">
            <strong>${entry.units} sold</strong>
            <div class="text-muted" style="font-size: 12px">
              ${formatCurrency(entry.revenueCents / 100)}
            </div>
          </div>
        </li>`
    )
    .join("");

  return `<ul class="list">${items}</ul>`;
}

function lowStockHtml(list, hasProducts) {
  if (!hasProducts) {
    return emptyStateHtml({
      icon: "bi-box-seam",
      title: "No products yet",
      text: "Add products to start tracking stock levels.",
    });
  }

  if (list.length === 0) {
    return emptyStateHtml({
      icon: "bi-check-circle",
      title: "All products are well stocked",
      text: "Products that run low will be listed here.",
    });
  }

  const shown = list.slice(0, LOW_STOCK_LIMIT);

  const items = shown
    .map(
      (product) => `
        <li class="list-item">
          <div style="min-width: 0">
            <strong style="overflow-wrap: anywhere">${escapeHtml(product.name)}</strong>
            <div class="text-muted" style="font-size: 12px">
              ${escapeHtml(product.sku)} · Stock ${product.stock} (alert at ${product.threshold})
            </div>
          </div>
          <div style="flex-shrink: 0">${stockBadgeHtml(product)}</div>
        </li>`
    )
    .join("");

  const extra =
    list.length > shown.length
      ? `<p class="text-muted" style="margin: 12px 0 0">
           +${list.length - shown.length} more. See all in Inventory.
         </p>`
      : "";

  return `<ul class="list">${items}</ul>${extra}`;
}

/* ---------- Page rendering ---------- */

export function render(container) {
  const products = getProducts();
  const orders = getOrders();
  const d = calculateDashboard(products, orders);

  container.innerHTML = `
    ${statsHtml(d)}

    <div class="grid-2" style="margin-bottom: 16px">
      ${cardHtml({
        title: "Recent orders",
        linkHref: "#/orders",
        linkText: "View all",
        body: recentOrdersHtml(d.recentOrders),
      })}
      ${cardHtml({
        title: "Top-selling products",
        body: topSellingHtml(d.topSelling),
      })}
    </div>

    ${cardHtml({
      title: `Low-stock products (${d.lowStock.length})`,
      linkHref: "#/inventory",
      linkText: "Manage stock",
      body: lowStockHtml(d.lowStock, products.length > 0),
    })}
  `;
}