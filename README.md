# StockFlow – Smart Inventory & Order Management System

A working inventory and order management system for a fictional e-commerce business. It is built with **HTML5, CSS3 and vanilla JavaScript (ES6+)**, with no frontend framework. All data is saved in the browser with **LocalStorage**.

- **Live demo:** https://stockflow-delta-nine.vercel.app
- **Repository:** https://github.com/iamminhaz31/stockflow
- **AI usage report:** [AI_USAGE.md](AI_USAGE.md)

> The first time the app opens with no saved data, it loads **demo data** (fictional products and customers) so every page has content. To start empty, open **Data & Reports** and choose **Reset all data**.

## Screenshots

| Dashboard | Products |
|---|---|
| ![Dashboard](screenshots/dashboard.png) | ![Products](screenshots/products.png) |

| Inventory | Orders |
|---|---|
| ![Inventory](screenshots/inventory.png) | ![Orders](screenshots/orders.png) |

| Order details | Activity log |
|---|---|
| ![Order details](screenshots/order-details.png) | ![Activity log](screenshots/activity-log.png) |

| Data & Reports | Mobile and dark mode |
|---|---|
| ![Data and Reports](screenshots/data-reports.png) | ![Mobile dark mode](screenshots/mobile-dark.png) |

## Features

**Dashboard**
- Total products, total orders, total revenue and low-stock products
- Recent orders and top-selling products
- Every number is calculated from the saved data each time the page opens

**Product management**
- Add, edit and delete products (unique ID, name, unique SKU, category, price, stock, low-stock threshold)
- Search by name or SKU, filter by category, sort by price, stock, name or date
- Full validation, with clear messages under each field
- A product that is part of a Pending or Processing order cannot be deleted

**Inventory management**
- View current stock with In stock, Low stock and Out of stock status
- Increase or decrease stock with a reason, and set low-stock thresholds
- Stock adjustment history (manual changes, orders and cancellations)
- **Stock can never become negative**
- Smart alert at the top listing products that need attention

**Order management**
- Create orders with several products, view details, search, filter and sort
- Update status and cancel orders
- Prices are saved inside the order, so later price changes do not change old orders

**Activity log**
- Records product changes, stock adjustments, order creation, status changes and cancellations
- Every entry has a description and a timestamp; search and filter by area

**UI and UX**
- Responsive on desktop, tablet and mobile
- Loading, empty, error and success states, plus confirmation before destructive actions
- Dark mode (remembered between visits)

**Bonus features**
- Smart low-stock alerts (Inventory page and Dashboard)
- CSV export for products, orders, stock history and the activity log
- CSV product import with a preview, row-by-row validation and a template file
- Dark mode

## Business rules

| # | Rule | How it is enforced |
|---|---|---|
| 1 | Creating an order reduces stock | `createOrder()` in `js/modules/orders.js` |
| 2 | An order is not created if stock is not enough | All lines are checked first. If one fails, nothing is changed |
| 3 | Cancelling an order restores its stock | `cancelOrder()` returns the quantities and records them in the stock history |
| 4 | Cancelling the same order again does not restore stock again | The order has a `stockRestored` flag, checked inside `cancelOrder()` |
| 5 | A completed order cannot go back to Pending | A status transition table is checked inside `changeOrderStatus()` |
| 6 | Stock never becomes negative | Checked inside `applyManualAdjustment()` and again when creating orders |

**Order status flow**

| From | Allowed next status |
|---|---|
| Pending | Processing, Completed, Cancelled |
| Processing | Completed, Cancelled |
| Completed | none |
| Cancelled | none |

Revenue counts every order except Cancelled ones. Stock, orders and history are saved together, and if one save fails the earlier ones are undone, so the data never ends up half changed.

## Tech stack

- HTML5, CSS3 (CSS variables, flexbox, grid, media queries)
- Vanilla JavaScript (ES6+ modules, no frameworks, no build step)
- LocalStorage for persistence
- [Bootstrap Icons](https://icons.getbootstrap.com/) loaded from a CDN (icons only)
- Git and GitHub

## Project structure

```
stockflow/
├── index.html
├── README.md
├── AI_USAGE.md
├── css/
│   └── style.css
├── js/
│   ├── app.js            router, theme, sidebar
│   ├── storage.js        LocalStorage access
│   ├── utils.js          ids, formatting, HTML escaping
│   ├── ui.js             toast, modal, confirm dialog, empty/loading states
│   ├── activity.js       activity logger
│   ├── csv.js            CSV build, parse, download and exports
│   ├── seed.js           demo data and reset
│   └── modules/
│       ├── dashboard.js
│       ├── products.js
│       ├── inventory.js
│       ├── orders.js
│       ├── activity-log.js
│       └── data.js       exports, import, demo data
└── screenshots/
```

## Setup (run locally)

The app uses JavaScript modules, so it must be opened through a local web server. Opening `index.html` by double-clicking will not work.

**Option 1: VS Code Live Server**
1. Clone the repository and open the folder in VS Code.
2. Install the **Live Server** extension.
3. Right-click `index.html` and choose **Open with Live Server**.

**Option 2: any static server**
```bash
git clone https://github.com/iamminhaz31/stockflow.git
cd stockflow
npx serve
```
Then open the address shown in the terminal. (`python -m http.server 5500` also works.)

No installation, build step, API key or real data is needed.

## How the data is stored

| LocalStorage key | Content |
|---|---|
| `stockflow_products` | Products |
| `stockflow_orders` | Orders (with item snapshots and the `stockRestored` flag) |
| `stockflow_adjustments` | Stock adjustment history (latest 1000) |
| `stockflow_activities` | Activity log (latest 500) |
| `stockflow_theme` | Light or dark mode |
| `stockflow_seeded` | Remembers that demo data was already offered |

Data stays in each browser. Clearing site data removes it.

## CSV import format

Required columns: `name, sku, category, price, stock`. Optional: `threshold` (default 10). A template can be downloaded from **Data & Reports**.

```csv
name,sku,category,price,stock,threshold
Bluetooth Speaker,BS-5001,Electronics,45.00,30,8
Phone Case,PC-5002,Accessories,12.50,100,
```

Rows use the same validation as the product form. Duplicate SKUs (in the app or inside the file) and invalid rows are listed in the preview and skipped. Limit: 500 rows and 1 MB per file.

## Quick way to check the business rules

1. Open **Orders → Create order**, add a product and check that its stock goes down in **Inventory**.
2. Try to order more units than are in stock. The order is refused and no stock changes.
3. Cancel an order. Stock returns and the stock history shows the change.
4. Open the same cancelled order in another tab and try to cancel it again. It is refused and stock stays the same.
5. Move an order to **Completed**. It can no longer be changed or cancelled.
6. In **Inventory**, try to decrease stock by more than is available. It is refused.

## Notes and limitations

- Single user, no login (as the assignment describes an internal admin tool).
- Data is local to the browser because the assignment requires LocalStorage.
- Prices are in USD.
- All customers, emails and products in the demo data are fictional.