// Demo data: realistic products, orders, stock history and activity.
// Stock, orders and history are built together, so every number matches.

import {
  load,
  save,
  remove,
  KEYS,
  getProducts,
  saveProducts,
  getOrders,
  saveOrders,
  getAdjustments,
  saveAdjustments,
} from "./storage.js";
import { generateId, formatCurrency } from "./utils.js";
import { createAdjustmentRecord } from "./modules/inventory.js";
import { getActivities } from "./activity.js";

// Remembers that demo data was already offered, so it never loads twice by itself.
const SEED_FLAG = "stockflow_seeded";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const DEMO_PRODUCTS = [
  { name: "Wireless Mouse", sku: "WM-1001", category: "Electronics", price: 25.99, initial: 60, threshold: 15 },
  { name: "Mechanical Keyboard", sku: "KB-2002", category: "Electronics", price: 79.5, initial: 60, threshold: 10 },
  { name: "USB-C Hub 7-in-1", sku: "HB-2210", category: "Electronics", price: 34.9, initial: 45, threshold: 10 },
  { name: "27-inch Monitor", sku: "MN-2701", category: "Electronics", price: 189, initial: 20, threshold: 5 },
  { name: "Laptop Stand", sku: "LS-3105", category: "Accessories", price: 29.99, initial: 80, threshold: 12 },
  { name: "Cotton T-Shirt", sku: "TS-3003", category: "Clothing", price: 15, initial: 70, threshold: 10 },
  { name: "Denim Jacket", sku: "DJ-3210", category: "Clothing", price: 64, initial: 18, threshold: 5 },
  { name: "Steel Water Bottle", sku: "WB-4004", category: "Home & Kitchen", price: 18.75, initial: 90, threshold: 15 },
  { name: "Ceramic Coffee Mug", sku: "CM-4102", category: "Home & Kitchen", price: 9.5, initial: 150, threshold: 20 },
  { name: "Desk Lamp", sku: "DL-4310", category: "Home & Kitchen", price: 22, initial: 40, threshold: 8 },
];

// items: [product number in the list above, quantity]
// flow: [status, days ago, hours ago]
// Orders are listed from the oldest to the newest.
const DEMO_ORDERS = [
  { day: 26, name: "Rahim Uddin", email: "rahim.uddin@example.com", items: [[0, 10], [8, 12]], flow: [["Processing", 25], ["Completed", 24]] },
  { day: 24, name: "Nusrat Jahan", email: "nusrat.jahan@example.com", items: [[1, 6], [0, 4]], flow: [["Processing", 23], ["Completed", 22]] },
  { day: 21, name: "Karim Hasan", email: "karim.hasan@example.com", items: [[3, 3], [2, 4]], flow: [["Completed", 20]] },
  { day: 18, name: "Sadia Rahman", email: "sadia.rahman@example.com", items: [[5, 30], [6, 6]], flow: [["Processing", 17], ["Completed", 16]] },
  { day: 15, name: "Tanvir Ahmed", email: "tanvir.ahmed@example.com", items: [[7, 20], [8, 25], [9, 5]], flow: [["Completed", 13]] },
  { day: 12, name: "Mim Akter", email: "", items: [[4, 15], [0, 8]], flow: [["Cancelled", 11]] },
  { day: 10, name: "Hasan Mahmud", email: "hasan.mahmud@example.com", items: [[5, 38], [1, 5]], flow: [["Processing", 9], ["Completed", 8]] },
  { day: 8, name: "Farhana Islam", email: "farhana.islam@example.com", items: [[3, 8], [4, 10]], flow: [["Completed", 6]] },
  { day: 6, name: "Mustafizur Rahman", email: "mustafizur@example.com", items: [[1, 36], [2, 10]], flow: [["Processing", 5], ["Completed", 4]] },
  { day: 3, name: "Rakib Hossain", email: "rakib.hossain@example.com", items: [[5, 2], [6, 8], [7, 15]], flow: [["Processing", 2]] },
  { day: 2, name: "Jannat Ara", email: "jannat.ara@example.com", items: [[3, 6], [9, 12]], flow: [] },
  { day: 1, name: "Imran Khan", email: "", items: [[0, 25], [8, 40]], flow: [] },
  { day: 0, hour: 6, name: "Sumaiya Akter", email: "sumaiya.akter@example.com", items: [[1, 6], [4, 20]], flow: [["Cancelled", 0, 4]] },
];

const DEMO_ADJUSTMENTS = [
  { product: 0, type: "increase", quantity: 50, reason: "Supplier shipment received", day: 20 },
  { product: 7, type: "increase", quantity: 25, reason: "Restock", day: 9 },
  { product: 1, type: "decrease", quantity: 5, reason: "Damaged or lost", day: 5 },
  { product: 9, type: "decrease", quantity: 2, reason: "Stock count correction", day: 7 },
];

/* ---------- Build the demo data ---------- */

function buildDemoData() {
  const ago = (days, hours = 0) => Date.now() - days * DAY - hours * HOUR;

  const products = DEMO_PRODUCTS.map((p) => ({
    id: generateId("prod"),
    name: p.name,
    sku: p.sku,
    category: p.category,
    price: p.price,
    stock: p.initial,
    threshold: p.threshold,
    createdAt: "",
    updatedAt: "",
  }));

  const orders = DEMO_ORDERS.map((o, index) => ({
    id: generateId("ord"),
    orderNumber: `ORD-${String(index + 1).padStart(4, "0")}`,
    customerName: o.name,
    customerEmail: o.email,
    items: [],
    total: 0,
    status: "Pending",
    stockRestored: false,
    createdAt: "",
    updatedAt: "",
    cancelledAt: null,
  }));

  // Put everything that happens on one timeline, oldest first.
  const events = [];

  products.forEach((_, index) => {
    events.push({ at: ago(30, index), kind: "product", index });
  });

  DEMO_ORDERS.forEach((o, index) => {
    events.push({ at: ago(o.day, o.hour || 0), kind: "order", index });
    o.flow.forEach(([status, days, hours = 0]) => {
      events.push({ at: ago(days, hours), kind: "status", index, status });
    });
  });

  DEMO_ADJUSTMENTS.forEach((adjustment) => {
    events.push({ at: ago(adjustment.day), kind: "adjust", adjustment });
  });

  events.sort((a, b) => a.at - b.at);

  const adjustments = [];
  const activities = [];

  const log = (type, description, at) => {
    activities.push({
      id: generateId("act"),
      type,
      description,
      timestamp: new Date(at).toISOString(),
    });
  };

  const addRecord = (productIndex, previous, next, reason, source, at) => {
    adjustments.push({
      ...createAdjustmentRecord({
        product: products[productIndex],
        previousStock: previous,
        newStock: next,
        reason,
        source,
      }),
      createdAt: new Date(at).toISOString(),
    });
  };

  // Replay the timeline. Stock goes up and down exactly like in the real app.
  events.forEach((event) => {
    const iso = new Date(event.at).toISOString();

    if (event.kind === "product") {
      const product = products[event.index];
      product.createdAt = iso;
      product.updatedAt = iso;
      log(
        "product_created",
        `Product "${product.name}" (SKU ${product.sku}) created with ${product.stock} units in stock`,
        event.at
      );
      return;
    }

    if (event.kind === "order") {
      const order = orders[event.index];
      const lines = DEMO_ORDERS[event.index].items.map(([productIndex, quantity]) => ({
        productIndex,
        quantity,
      }));

      order.items = lines.map(({ productIndex, quantity }) => {
        const product = products[productIndex];
        return {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          price: product.price,
          quantity,
        };
      });

      const totalCents = order.items.reduce(
        (sum, item) => sum + Math.round(item.price * 100) * item.quantity,
        0
      );
      order.total = totalCents / 100;
      order.createdAt = iso;
      order.updatedAt = iso;

      lines.forEach(({ productIndex, quantity }) => {
        const product = products[productIndex];
        const previous = product.stock;
        product.stock -= quantity;
        product.updatedAt = iso;
        addRecord(productIndex, previous, product.stock, `Order ${order.orderNumber}`, "order", event.at);
      });

      log(
        "order_created",
        `Order ${order.orderNumber} created for ${order.customerName}: ${order.items.length} product(s), total ${formatCurrency(order.total)}`,
        event.at
      );
      return;
    }

    if (event.kind === "status") {
      const order = orders[event.index];
      const previousStatus = order.status;

      if (event.status === "Cancelled") {
        const restored = [];

        order.items.forEach((item) => {
          const productIndex = products.findIndex((p) => p.id === item.productId);
          const product = products[productIndex];
          const previous = product.stock;
          product.stock += item.quantity;
          product.updatedAt = iso;
          addRecord(
            productIndex,
            previous,
            product.stock,
            `Order ${order.orderNumber} cancelled`,
            "cancellation",
            event.at
          );
          restored.push(`${product.name} ×${item.quantity}`);
        });

        order.status = "Cancelled";
        order.stockRestored = true;
        order.cancelledAt = iso;
        order.updatedAt = iso;
        log(
          "order_cancelled",
          `Order ${order.orderNumber} cancelled. Stock restored: ${restored.join(", ")}`,
          event.at
        );
      } else {
        order.status = event.status;
        order.updatedAt = iso;
        log(
          "order_status_changed",
          `Order ${order.orderNumber} status changed: ${previousStatus} → ${event.status}`,
          event.at
        );
      }
      return;
    }

    if (event.kind === "adjust") {
      const { product: productIndex, type, quantity, reason } = event.adjustment;
      const product = products[productIndex];
      const previous = product.stock;

      product.stock = type === "increase" ? previous + quantity : previous - quantity;
      product.updatedAt = iso;
      addRecord(productIndex, previous, product.stock, reason, "manual", event.at);

      const sign = type === "increase" ? "+" : "-";
      log(
        "stock_adjusted",
        `Stock ${type === "increase" ? "increased" : "decreased"} for "${product.name}": ${previous} → ${product.stock} (${sign}${quantity}). Reason: ${reason}`,
        event.at
      );
    }
  });

  // Safety check: stock must never be negative.
  if (products.some((p) => p.stock < 0)) return null;

  // Newest first, like the real app.
  return {
    products,
    orders: orders.reverse(),
    adjustments: adjustments.reverse(),
    activities: activities.reverse(),
  };
}

/* ---------- Public functions ---------- */

export function isAppEmpty() {
  return (
    getProducts().length === 0 &&
    getOrders().length === 0 &&
    getAdjustments().length === 0 &&
    getActivities().length === 0
  );
}

function clearData() {
  [KEYS.products, KEYS.orders, KEYS.adjustments, KEYS.activities].forEach((key) =>
    remove(key)
  );
}

export function loadDemoData() {
  if (!isAppEmpty()) {
    return {
      ok: false,
      message: "Demo data can only be loaded when the app is empty. Reset all data first.",
    };
  }

  const demo = buildDemoData();
  if (!demo) return { ok: false, message: "Could not build the demo data." };

  const saved =
    saveProducts(demo.products) &&
    saveOrders(demo.orders) &&
    saveAdjustments(demo.adjustments) &&
    save(KEYS.activities, demo.activities);

  if (!saved) {
    clearData();
    return { ok: false, message: "Could not save the demo data. Browser storage may be full." };
  }

  save(SEED_FLAG, true);
  return { ok: true, products: demo.products.length, orders: demo.orders.length };
}

export function resetAllData() {
  clearData();
  // The app stays empty after a reset. Demo data will not load again by itself.
  save(SEED_FLAG, true);
}

// On the very first visit with no data, load the demo data once.
export function seedIfFirstRun() {
  if (load(SEED_FLAG, false)) return;

  if (isAppEmpty()) {
    loadDemoData();
  } else {
    save(SEED_FLAG, true); // the person already has their own data
  }
}