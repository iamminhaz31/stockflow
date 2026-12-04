// App entry point: router, theme and sidebar.

import { load, save, KEYS } from "./storage.js";
import { sleep } from "./utils.js";
import {
  loaderHtml,
  errorStateHtml,
  showToast,
  openModal,
  confirmDialog,
} from "./ui.js";
import { logActivity, getActivities } from "./activity.js";
import { seedIfFirstRun } from "./seed.js";

import * as dashboard from "./modules/dashboard.js";
import * as products from "./modules/products.js";
import * as inventory from "./modules/inventory.js";
import * as orders from "./modules/orders.js";
import * as activityLog from "./modules/activity-log.js";
import * as dataPage from "./modules/data.js";

/* ---------- Elements ---------- */

const viewEl = document.getElementById("view");
const titleEl = document.getElementById("pageTitle");
const sidebarEl = document.getElementById("sidebar");
const backdropEl = document.getElementById("backdrop");
const menuBtn = document.getElementById("menuBtn");
const themeBtn = document.getElementById("themeBtn");
const themeIcon = themeBtn.querySelector("i");

/* ---------- Routes ---------- */

const routes = {
  dashboard: { title: "Dashboard", module: dashboard },
  products: { title: "Products", module: products },
  inventory: { title: "Inventory", module: inventory },
  orders: { title: "Orders", module: orders },
  activity: { title: "Activity Log", module: activityLog },
  data: { title: "Data & Reports", module: dataPage },
};

const DEFAULT_ROUTE = "dashboard";

// Used to ignore an old page render if the user already clicked another page.
let renderToken = 0;

function getRouteName() {
  const name = location.hash.replace(/^#\/?/, "").split("/")[0];
  return routes[name] ? name : DEFAULT_ROUTE;
}

function setActiveNav(name) {
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.route === name);
  });
}

async function renderRoute() {
  const name = getRouteName();
  const route = routes[name];
  const token = ++renderToken;

  titleEl.textContent = route.title;
  document.title = `${route.title} – StockFlow`;
  setActiveNav(name);
  closeSidebar();
  window.scrollTo(0, 0);

  // Short loading state so the page change feels smooth.
  viewEl.innerHTML = loaderHtml();
  await sleep(250);
  if (token !== renderToken) return;

  try {
    await route.module.render(viewEl);
  } catch (error) {
    console.error(`Failed to render "${name}":`, error);
    viewEl.innerHTML = errorStateHtml("This page could not be loaded.");
  }
}

window.addEventListener("hashchange", renderRoute);

/* ---------- Sidebar (mobile and tablet) ---------- */

function openSidebar() {
  sidebarEl.classList.add("open");
  backdropEl.classList.add("show");
}

function closeSidebar() {
  sidebarEl.classList.remove("open");
  backdropEl.classList.remove("show");
}

menuBtn.addEventListener("click", () => {
  if (sidebarEl.classList.contains("open")) {
    closeSidebar();
  } else {
    openSidebar();
  }
});

backdropEl.addEventListener("click", closeSidebar);

/* ---------- Theme (dark mode) ---------- */

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  themeIcon.className = theme === "dark" ? "bi bi-sun" : "bi bi-moon";
}

function initTheme() {
  const saved = load(KEYS.theme, null);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(saved || (prefersDark ? "dark" : "light"));
}

themeBtn.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
  save(KEYS.theme, next);
});

/* ---------- Start ---------- */

initTheme();

// On the very first visit with no data, load the demo data once.
// Delete this block if you do not want demo data to load by itself.
try {
  seedIfFirstRun();
} catch (error) {
  console.error("Demo data could not be loaded:", error);
}

if (!location.hash || !routes[getRouteName()]) {
  history.replaceState(null, "", `#/${DEFAULT_ROUTE}`);
}

renderRoute();

// TEMPORARY: only for testing in the browser console. We will remove this in Part 8.
window.__sf = { showToast, openModal, confirmDialog, logActivity, getActivities };