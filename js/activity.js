// Activity log: records important actions with a description and a timestamp.

import { load, save, remove, KEYS } from "./storage.js";
import { generateId } from "./utils.js";

const MAX_ENTRIES = 500;

// Icon and label for each activity type (used by the Activity Log page and the dashboard).
export const ACTIVITY_META = {
  product_created: { icon: "bi-plus-circle", label: "Product created" },
  product_updated: { icon: "bi-pencil-square", label: "Product updated" },
  product_deleted: { icon: "bi-trash", label: "Product deleted" },
  stock_adjusted: { icon: "bi-arrow-left-right", label: "Stock adjusted" },
  threshold_updated: { icon: "bi-sliders", label: "Threshold updated" },
  order_created: { icon: "bi-cart-plus", label: "Order created" },
  order_status_changed: { icon: "bi-arrow-repeat", label: "Order status changed" },
  order_cancelled: { icon: "bi-x-octagon", label: "Order cancelled" },
  system: { icon: "bi-info-circle", label: "System" },
};

export function logActivity(type, description) {
  const activities = load(KEYS.activities);
  activities.unshift({
    id: generateId("act"),
    type,
    description,
    timestamp: new Date().toISOString(),
  });
  save(KEYS.activities, activities.slice(0, MAX_ENTRIES));
}

// Newest first.
export function getActivities() {
  return load(KEYS.activities);
}

export function clearActivities() {
  remove(KEYS.activities);
}