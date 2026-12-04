// Data & Reports: CSV exports, CSV product import, demo data and reset.

import { getProducts, saveProducts, getOrders, getAdjustments } from "../storage.js";
import { getActivities, logActivity } from "../activity.js";
import { generateId, escapeHtml } from "../utils.js";
import { showToast, openModal, confirmDialog } from "../ui.js";
import { validateProduct } from "./products.js";
import {
  toCsv,
  downloadCsv,
  parseCsv,
  exportProductsCsv,
  exportOrdersCsv,
  exportAdjustmentsCsv,
  exportActivitiesCsv,
} from "../csv.js";
import { isAppEmpty, loadDemoData, resetAllData } from "../seed.js";

const MAX_FILE_BYTES = 1000000; // 1 MB
const MAX_ROWS = 500;

/* ---------- Export reports ---------- */

const REPORTS = [
  {
    key: "products",
    icon: "bi-box-seam",
    title: "Products",
    text: "Name, SKU, category, price, stock, threshold and status",
    count: () => getProducts().length,
    run: exportProductsCsv,
  },
  {
    key: "orders",
    icon: "bi-cart-check",
    title: "Orders",
    text: "One row per order with customer, items, total and status",
    count: () => getOrders().length,
    run: exportOrdersCsv,
  },
  {
    key: "adjustments",
    icon: "bi-clipboard-data",
    title: "Stock adjustment history",
    text: "Every stock change with reason and source",
    count: () => getAdjustments().length,
    run: exportAdjustmentsCsv,
  },
  {
    key: "activity",
    icon: "bi-clock-history",
    title: "Activity log",
    text: "All recorded actions with date and description",
    count: () => getActivities().length,
    run: exportActivitiesCsv,
  },
];

function reportRowHtml(report) {
  const count = report.count();

  return `
    <li class="list-item">
      <div style="display: flex; align-items: center; gap: 12px; min-width: 0">
        <span class="timeline-dot" style="flex-shrink: 0"><i class="bi ${report.icon}"></i></span>
        <div style="min-width: 0">
          <strong>${report.title}</strong>
          <div class="text-muted" style="font-size: 12px">
            ${report.text} · ${count.toLocaleString("en-US")} record${count === 1 ? "" : "s"}
          </div>
        </div>
      </div>
      <button class="btn btn-outline btn-sm" data-report="${report.key}"
        style="flex-shrink: 0" ${count === 0 ? "disabled" : ""}>
        <i class="bi bi-download"></i> Download CSV
      </button>
    </li>
  `;
}

/* ---------- Import products from CSV ---------- */

// Different spellings of a column name that we accept.
const HEADER_ALIASES = {
  name: "name",
  productname: "name",
  product: "name",
  sku: "sku",
  productsku: "sku",
  category: "category",
  price: "price",
  unitprice: "price",
  stock: "stock",
  stockquantity: "stock",
  quantity: "stock",
  qty: "stock",
  threshold: "threshold",
  lowstockthreshold: "threshold",
  lowstock: "threshold",
  reorderlevel: "threshold",
};

const REQUIRED_COLUMNS = ["name", "sku", "category", "price", "stock"];

const normalizeHeader = (header) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

function readProductRows(text) {
  const table = parseCsv(text);
  if (table.length === 0) return { error: "The file is empty." };

  const columns = table[0].map((header) => HEADER_ALIASES[normalizeHeader(header)] || null);
  const missing = REQUIRED_COLUMNS.filter((column) => !columns.includes(column));
  if (missing.length > 0) {
    return { error: `Missing required column(s): ${missing.join(", ")}.` };
  }

  const dataRows = table.slice(1);
  if (dataRows.length === 0) return { error: "The file has a header but no product rows." };
  if (dataRows.length > MAX_ROWS) {
    return { error: `The file has ${dataRows.length} rows. The limit is ${MAX_ROWS}.` };
  }

  const rows = dataRows.map((cells, index) => {
    const row = { line: index + 2, name: "", sku: "", category: "", price: "", stock: "", threshold: "" };
    columns.forEach((column, position) => {
      if (column) row[column] = (cells[position] ?? "").trim();
    });
    return row;
  });

  return { rows };
}

// Uses the same rules as the product form. Rows are checked against existing
// products and against the earlier rows of the same file.
function analyzeRows(rows) {
  const working = [...getProducts()];
  const valid = [];
  const invalid = [];

  rows.forEach((row) => {
    const values = {
      name: row.name,
      sku: row.sku,
      category: row.category,
      price: row.price,
      stock: row.stock,
      threshold: row.threshold === "" ? "10" : row.threshold,
    };

    const { errors, data } = validateProduct(values, working, {});
    const messages = Object.values(errors);

    if (messages.length > 0) {
      invalid.push({ line: row.line, messages });
      return;
    }

    const now = new Date().toISOString();
    const product = { id: generateId("prod"), ...data, createdAt: now, updatedAt: now };
    working.push(product);
    valid.push(product);
  });

  return { valid, invalid };
}

function previewBodyHtml(fileName, valid, invalid) {
  const sample = valid.slice(0, 5);
  const problems = invalid.slice(0, 10);

  const sampleHtml =
    sample.length > 0
      ? `
        <h4 class="card-title" style="margin: 16px 0 8px">Ready to import</h4>
        <div class="table-wrap">
          <table style="min-width: 0">
            <thead>
              <tr><th>Name</th><th>SKU</th><th class="text-right">Price</th><th class="text-right">Stock</th></tr>
            </thead>
            <tbody>
              ${sample
                .map(
                  (p) => `
                <tr>
                  <td style="white-space: normal">${escapeHtml(p.name)}</td>
                  <td>${escapeHtml(p.sku)}</td>
                  <td class="text-right">$${p.price.toFixed(2)}</td>
                  <td class="text-right">${p.stock}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
        ${valid.length > sample.length ? `<p class="text-muted" style="margin: 8px 0 0">+${valid.length - sample.length} more</p>` : ""}`
      : "";

  const problemsHtml =
    problems.length > 0
      ? `
        <h4 class="card-title" style="margin: 16px 0 8px">Rows with problems (skipped)</h4>
        <div class="table-wrap">
          <table style="min-width: 0">
            <thead><tr><th>Row</th><th>Problem</th></tr></thead>
            <tbody>
              ${problems
                .map(
                  (item) => `
                <tr>
                  <td>${item.line}</td>
                  <td style="white-space: normal">${escapeHtml(item.messages.join(" "))}</td>
                </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
        ${invalid.length > problems.length ? `<p class="text-muted" style="margin: 8px 0 0">+${invalid.length - problems.length} more rows with problems</p>` : ""}`
      : "";

  return `
    <div class="alert ${valid.length > 0 ? "alert-info" : "alert-danger"}" style="margin-bottom: 0">
      <i class="bi bi-file-earmark-spreadsheet"></i>
      <div>
        <strong>${escapeHtml(fileName)}</strong><br />
        ${valid.length} product${valid.length === 1 ? "" : "s"} ready to import${
          invalid.length > 0
            ? `, ${invalid.length} row${invalid.length === 1 ? "" : "s"} with problems`
            : ""
        }.
      </div>
    </div>
    ${sampleHtml}
    ${problemsHtml}
  `;
}

function openImportPreview(fileName, rows, onDone) {
  const { valid, invalid } = analyzeRows(rows);
  const shortName = fileName.length > 60 ? `${fileName.slice(0, 57)}...` : fileName;

  const modal = openModal({
    title: "Import products",
    size: "lg",
    body: previewBodyHtml(fileName, valid, invalid),
    footer: `
      <button type="button" class="btn btn-outline" data-close>Cancel</button>
      <button type="button" class="btn" id="importConfirmBtn" ${valid.length === 0 ? "disabled" : ""}>
        <i class="bi bi-check-lg"></i> Import ${valid.length} product${valid.length === 1 ? "" : "s"}
      </button>
    `,
  });

  modal.footer.querySelector("#importConfirmBtn").addEventListener("click", () => {
    // Check again against the latest data before saving.
    const latest = analyzeRows(rows);

    if (latest.valid.length === 0) {
      showToast("There are no valid products to import.", "error");
      return;
    }

    if (!saveProducts([...getProducts(), ...latest.valid])) {
      showToast("Could not import the products. Browser storage may be full.", "error");
      return;
    }

    logActivity(
      "product_created",
      `Imported ${latest.valid.length} product(s) from CSV file "${shortName}"`
    );

    modal.close();
    showToast(
      `${latest.valid.length} product${latest.valid.length === 1 ? "" : "s"} imported successfully.`,
      "success"
    );
    onDone();
  });
}

function handleFileChosen(file, onDone) {
  if (!file) return;

  if (!/\.csv$/i.test(file.name)) {
    showToast("Please choose a .csv file.", "error");
    return;
  }
  if (file.size === 0) {
    showToast("The file is empty.", "error");
    return;
  }
  if (file.size > MAX_FILE_BYTES) {
    showToast("The file is too large. The limit is 1 MB.", "error");
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    const result = readProductRows(String(reader.result));
    if (result.error) {
      showToast(result.error, "error", 5000);
      return;
    }
    openImportPreview(file.name, result.rows, onDone);
  };

  reader.onerror = () => showToast("Could not read the file.", "error");
  reader.readAsText(file);
}

function downloadTemplate() {
  const csv = toCsv(
    ["name", "sku", "category", "price", "stock", "threshold"],
    [
      ["Sample Product A", "SP-1001", "Accessories", "19.99", 40, 10],
      ["Sample Product B", "SP-1002", "Home & Kitchen", "7.50", 120, 20],
    ]
  );
  downloadCsv("stockflow-product-import-template.csv", csv);
}

/* ---------- Page rendering ---------- */

export function render(container) {
  const empty = isAppEmpty();

  container.innerHTML = `
    <div class="card" style="margin-bottom: 16px">
      <div class="card-header">
        <div>
          <h3 class="card-title">Export reports (CSV)</h3>
          <p class="text-muted" style="margin: 4px 0 0">
            Download your data as files that open in Excel or Google Sheets.
          </p>
        </div>
      </div>
      <ul class="list">${REPORTS.map(reportRowHtml).join("")}</ul>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Import products from CSV</h3>
        </div>
        <p class="text-muted" style="margin-top: 0">
          Required columns: <strong>name, sku, category, price, stock</strong>.
          Optional: <strong>threshold</strong> (default 10). You will see a preview before anything is saved.
        </p>
        <input type="file" id="importFile" accept=".csv,text/csv" hidden />
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button class="btn" id="chooseFileBtn">
            <i class="bi bi-upload"></i> Choose CSV file
          </button>
          <button class="btn btn-outline" id="templateBtn">
            <i class="bi bi-download"></i> Download template
          </button>
        </div>
        <div class="field-hint" style="margin-top: 10px">Maximum 500 rows and 1 MB per file.</div>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Demo data and reset</h3>
        </div>
        <p class="text-muted" style="margin-top: 0">
          Load sample products, orders, stock history and activity to explore the app.
          ${empty ? "" : "The app already has data, so reset it first to load the demo."}
        </p>
        <div style="display: flex; gap: 8px; flex-wrap: wrap">
          <button class="btn" id="loadDemoBtn" ${empty ? "" : "disabled"}>
            <i class="bi bi-database-add"></i> Load demo data
          </button>
          <button class="btn btn-danger" id="resetBtn" ${empty ? "disabled" : ""}>
            <i class="bi bi-trash"></i> Reset all data
          </button>
        </div>
      </div>
    </div>
  `;

  const refresh = () => render(container);

  // Export buttons
  container.querySelectorAll("[data-report]").forEach((button) => {
    button.addEventListener("click", () => {
      const report = REPORTS.find((item) => item.key === button.dataset.report);
      const { count } = report.run();

      if (count === 0) {
        showToast("There is nothing to export yet.", "info");
      } else {
        showToast(`${report.title}: ${count} record${count === 1 ? "" : "s"} exported.`, "success");
      }
    });
  });

  // Import
  const fileInput = container.querySelector("#importFile");

  container.querySelector("#chooseFileBtn").addEventListener("click", () => fileInput.click());
  container.querySelector("#templateBtn").addEventListener("click", downloadTemplate);

  fileInput.addEventListener("change", () => {
    const file = fileInput.files[0];
    fileInput.value = ""; // lets the same file be chosen again later
    handleFileChosen(file, refresh);
  });

  // Demo data and reset
  container.querySelector("#loadDemoBtn").addEventListener("click", () => {
    const result = loadDemoData();

    if (!result.ok) {
      showToast(result.message, "error", 5000);
      return;
    }

    showToast(
      `Demo data loaded: ${result.products} products and ${result.orders} orders.`,
      "success"
    );
    refresh();
  });

  container.querySelector("#resetBtn").addEventListener("click", async () => {
    const confirmed = await confirmDialog({
      title: "Reset all data?",
      message:
        "All products, orders, stock history and activity will be permanently deleted. This cannot be undone.",
      confirmText: "Reset everything",
      danger: true,
    });
    if (!confirmed) return;

    resetAllData();
    showToast("All data was deleted.", "success");
    refresh();
  });
}