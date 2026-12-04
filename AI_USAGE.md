# AI Usage Report – StockFlow

## 1. How I Used AI

I developed the StockFlow project independently, including its structure, features, user interface, business logic, and overall functionality.

During development, I used **Claude (Anthropic)** as a supporting AI assistant whenever I faced technical difficulties, encountered bugs, or needed clarification about specific implementation details.

I was responsible for writing, organizing, integrating, and testing the project code. When I encountered an issue, I described the problem to the AI, reviewed its suggested solutions, and applied the necessary changes to my project.

My main development workflow involved:

1. Setting up the project structure and development environment.
2. Building the HTML structure and designing the user interface.
3. Implementing the core JavaScript functionality.
4. Developing the Product Management module.
5. Implementing Inventory Management.
6. Developing Order Management and its business rules.
7. Building the Dashboard and Activity Log.
8. Implementing CSV import/export functionality and testing the application.
9. Fixing bugs, improving responsiveness, and preparing the project for submission.

**AI was used as a problem-solving and learning assistant, not as a replacement for my development work.**

Other tools I used: VS Code, Live Server, Chrome DevTools (Console, Application tab, and Device Mode), Git, and GitHub.

## 2. Prompts I Used

My prompts were mainly written in a mix of Bengali and English. Below are some examples of how I used AI during development.

1. **Understanding technical requirements:**

   "Explain this requirement clearly and help me understand how I should implement it in my project."

   *Result:* The AI helped clarify specific project requirements, business rules, and technical restrictions.

2. **Planning and implementation guidance:**

   "I am developing this project myself. Guide me step by step on how to implement this feature and explain the necessary code."

   *Result:* I received implementation guidance, code examples, and explanations of different approaches.

3. **Solving JavaScript issues:**

   "I am facing this problem in my current implementation. Identify the reason and suggest a solution without changing unrelated functionality."

   *Result:* The AI helped identify errors and suggested fixes for specific parts of the application.

4. **Fixing the quantity input issue:**

   "The up/down arrow next to the quantity field does not increase or decrease the number when I click it. I always have to type the number by hand."

   *Result:* The AI helped me implement custom − / + buttons for quantity adjustments while respecting the available stock.

5. **Reviewing screenshots and testing results:**

   I shared screenshots of the product list, browser Console, and Dashboard to get feedback on specific issues and verify the displayed results.

   *Result:* The AI helped me identify potential inconsistencies and understand whether the displayed calculations matched the business rules.

6. **Reviewing CSV exports:**

   I shared the exported CSV files to check their structure, data consistency, and formatting.

   *Result:* The AI helped me review the exported data and identify possible issues with stock history and product records.

## 3. AI-Assisted Code and Solutions

The following are examples of specific technical problems where I used AI assistance during development.

**a) Preventing duplicate stock restoration** (`js/modules/orders.js`)

```js
// Rule 4: a cancelled order must never restore stock a second time.
if (order.status === "Cancelled" || order.stockRestored) {
  return fail(
    null,
    `Order ${order.orderNumber} is already cancelled. Stock was not restored again.`
  );
}
```

*How AI helped:* I used AI assistance to understand how to prevent stock from being restored multiple times when an already-cancelled order is cancelled again.

**b) Preventing negative stock** (`js/modules/inventory.js`)

```js
const newStock =
  type === "increase" ? previousStock + amount : previousStock - amount;

if (newStock < 0) {
  return fail(
    "quantity",
    `Cannot remove ${amount} units. Only ${previousStock} in stock.`
  );
}
```

*How AI helped:* AI helped me identify the necessary validation to prevent users from reducing inventory below zero.

**c) Enforcing order status transitions** (`js/modules/orders.js`)

```js
const ALLOWED_TRANSITIONS = {
  Pending: ["Processing", "Completed", "Cancelled"],
  Processing: ["Completed", "Cancelled"],
  Completed: [],
  Cancelled: [],
};
```

*How AI helped:* I used AI to clarify how to enforce valid order status transitions and prevent completed or cancelled orders from moving into invalid states.

**d) Preventing HTML injection** (`js/utils.js`)

```js
export function escapeHtml(value) {
  const map = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  };

  return String(value ?? "").replace(/[&<>"']/g, (char) => map[char]);
}
```

*How AI helped:* AI explained the potential risks of inserting user-provided values through `innerHTML` and helped me implement HTML escaping.

Other areas where I received AI assistance included debugging the router and theme functionality (`js/app.js`), modal and confirmation dialog behavior (`js/ui.js`), CSV parsing and exporting (`js/csv.js`), and demo data generation (`js/seed.js`).

## 4. Changes and Decisions I Made During Development

Throughout development, I reviewed the suggested solutions and made implementation decisions based on the actual requirements of my project.

Some examples include:

- **Desktop menu button:** I identified an issue where the mobile menu button was appearing on desktop and used AI assistance to understand and fix the CSS specificity problem.
- **Quantity controls:** I decided to improve the quantity input experience by using custom − / + buttons instead of relying on the browser's default number input arrows.
- **Testing with custom data:** I used my own products and customer information during development to test different functionalities.
- **Code integration:** I reviewed and integrated the suggested fixes into the existing project structure rather than blindly replacing unrelated code.
- **Feature verification:** I tested the updated functionality in the browser to ensure that the changes worked as expected.

All final implementation decisions and project integrations were made as part of my own development process.

## 5. How I Tested the Project

I tested the application throughout development using Live Server and Chrome DevTools. I checked the browser Console for errors and verified the behavior of individual features.

My testing included:

- **Form validation:** Tested empty fields, negative or zero prices, prices with three decimal places, decimal stock quantities, and duplicate SKUs with different letter cases.
- **Security:** Created a product named `<b>Test</b>` and checked that it appeared as plain text instead of being interpreted as HTML.
- **Inventory management:** Created orders and verified stock changes. Also tested ordering more than the available stock and removing more inventory than available.
- **Order business rules:** Tested cancelling an already-cancelled order and attempting to move a Completed order back to Pending.
- **Stock restoration:** Cancelled an order and checked the stock history to verify that the quantity was restored only once.
- **Deletion protection:** Checked that products associated with Pending orders could not be deleted.
- **Dashboard calculations:** Manually recalculated revenue, available stock, and top-selling product quantities.
- **Live updates:** Created and cancelled orders to verify that Dashboard information updated accordingly.
- **CSV exports:** Downloaded all four reports and checked their columns, special-character handling, and consistency between stock history and product records.
- **CSV import:** Tested importing CSV files and checked whether the application correctly processed the imported records and handled the data.
- **Demo data:** Tested the demo data functionality and verified that the sample products, customers, orders, and related information appeared correctly in the application.
- **Responsive design:** Checked the application using Chrome DevTools Device Mode at 390 px width.
- **Dark mode:** Checked the application's appearance and functionality in dark mode.

## 6. An Incorrect AI Suggestion and How I Handled It

During development, I encountered an issue related to the mobile menu button.

**Problem:**

In the initial CSS implementation, the AI-assisted suggestion was:

```css
.menu-btn {
  display: none;
}
```

However, another CSS rule appeared later:

```css
.icon-btn {
  display: inline-flex;
}
```

Both selectors had the same specificity. Since the `.icon-btn` rule appeared later, it overrode the earlier rule, causing the mobile menu button to remain visible on desktop.

**How I identified the problem:**

While checking the application on desktop, I noticed that the hamburger menu button was appearing next to the Dashboard title. I inspected the behavior and reported the issue.

**How I fixed it:**

With AI assistance, I identified the CSS specificity conflict and updated the selector to:

```css
.icon-btn.menu-btn {
  display: none;
}
```

I also applied the appropriate styling inside the mobile media query. After saving the changes, I checked the application again and confirmed that the button was hidden on desktop and visible below 900 px.

**What I learned:**

This experience helped me understand CSS specificity and the importance of checking the actual browser output instead of relying only on code suggestions. I also learned that AI-generated suggestions must be reviewed, tested, and verified before being integrated into a project.

---

## 7. Conclusion

I used AI as a supporting tool throughout the development of StockFlow, mainly for debugging, technical explanations, and solving specific implementation challenges.

The project development, feature integration, testing, and final implementation were carried out by me. AI assistance helped me overcome technical difficulties, understand unfamiliar concepts, and improve the reliability of the application.

This experience also helped me improve my debugging skills, problem-solving ability, and understanding of JavaScript, CSS, and application business logic.