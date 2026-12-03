import { emptyStateHtml } from "../ui.js";

export function render(container) {
  container.innerHTML = emptyStateHtml({
    icon: "bi-cart-check",
    title: "Orders",
    text: "This section is coming soon.",
  });
}