// All LocalStorage access goes through this file.

export const KEYS = {
  products: "stockflow_products",
  orders: "stockflow_orders",
  adjustments: "stockflow_adjustments",
  activities: "stockflow_activities",
  theme: "stockflow_theme",
};

export function load(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.error(`Failed to read "${key}" from LocalStorage:`, error);
    return fallback;
  }
}

// Returns true when saved, false when it failed (for example, storage is full).
export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Failed to save "${key}" to LocalStorage:`, error);
    return false;
  }
}

export function remove(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.error(`Failed to remove "${key}" from LocalStorage:`, error);
  }
}

// Shortcuts used by the feature modules.
export const getProducts = () => load(KEYS.products);
export const saveProducts = (products) => save(KEYS.products, products);

export const getOrders = () => load(KEYS.orders);
export const saveOrders = (orders) => save(KEYS.orders, orders);

export const getAdjustments = () => load(KEYS.adjustments);
export const saveAdjustments = (adjustments) =>
  save(KEYS.adjustments, adjustments);