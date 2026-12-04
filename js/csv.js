// CSV helpers: build, download and read CSV files, plus the four report exports.

import { getProducts, getOrders, getAdjustments } from "./storage.js";
import { getActivities, ACTIVITY_META } from "./activity.js";
import { getStockStatus } from "./modules/products.js";

/* ---------- Building CSV ---------- */

// Text that starts with = + - @ can run as a formula in Excel, so we neutralise it.
function safeCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return String(value);

  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function escapeCell(value) {
  const text = safeCell(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// The BOM at the start makes Excel read the file as UTF-8.
export function toCsv(headers, rows) {
  const lines = [headers, ...rows].map((row) => row.map(escapeCell).join(","));
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

export function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function dateStamp() {
  const now = new Date();
  const pad = (number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ---------- Reading CSV ---------- */

// Returns an array of rows, and each row is an array of text cells.
export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, "");

  // Excel in some countries saves CSV with semicolons, so check the first line.
  const firstLine = source.split(/\r\n|\n|\r/)[0] || "";
  const commas = (firstLine.match(/,/g) || []).length;
  const semicolons = (firstLine.match(/;/g) || []).length;
  const delimiter = semicolons > commas ? ";" : ",";

  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"'; // a doubled quote means one real quote
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }

  // The last row may not end with a new line.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

/* ---------- Report exports (each returns how many records were exported) ---------- */

export function exportProductsCsv() {
  const products = getProducts();
  if (products.length === 0) return { count: 0 };

  const csv = toCsv(
    ["name", "sku", "category", "price", "stock", "threshold", "status", "created_at"],
    products.map((p) => [
      p.name,
      p.sku,
      p.category,
      Number(p.price).toFixed(2),
      p.stock,
      p.threshold,
      getStockStatus(p).label,
      p.createdAt,
    ])
  );

  downloadCsv(`stockflow-products-${dateStamp()}.csv`, csv);
  return { count: products.length };
}

export function exportOrdersCsv() {
  const orders = getOrders();
  if (orders.length === 0) return { count: 0 };

  const csv = toCsv(
    [
      "order_number",
      "customer_name",
      "customer_email",
      "status",
      "items",
      "units",
      "total",
      "created_at",
      "updated_at",
    ],
    orders.map((order) => [
      order.orderNumber,
      order.customerName,
      order.customerEmail || "",
      order.status,
      order.items.map((item) => `${item.name} x${item.quantity}`).join("; "),
      order.items.reduce((sum, item) => sum + item.quantity, 0),
      Number(order.total).toFixed(2),
      order.createdAt,
      order.updatedAt,
    ])
  );

  downloadCsv(`stockflow-orders-${dateStamp()}.csv`, csv);
  return { count: orders.length };
}

export function exportAdjustmentsCsv() {
  const records = getAdjustments();
  if (records.length === 0) return { count: 0 };

  const csv = toCsv(
    [
      "date",
      "product",
      "sku",
      "type",
      "quantity",
      "previous_stock",
      "new_stock",
      "reason",
      "source",
    ],
    records.map((r) => [
      r.createdAt,
      r.productName,
      r.sku,
      r.type,
      r.quantity,
      r.previousStock,
      r.newStock,
      r.reason,
      r.source,
    ])
  );

  downloadCsv(`stockflow-stock-history-${dateStamp()}.csv`, csv);
  return { count: records.length };
}

export function exportActivitiesCsv() {
  const activities = getActivities();
  if (activities.length === 0) return { count: 0 };

  const csv = toCsv(
    ["date", "type", "description"],
    activities.map((a) => [
      a.timestamp,
      (ACTIVITY_META[a.type] || ACTIVITY_META.system).label,
      a.description,
    ])
  );

  downloadCsv(`stockflow-activity-log-${dateStamp()}.csv`, csv);
  return { count: activities.length };
}