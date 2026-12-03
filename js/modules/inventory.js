import { emptyStateHtml } from "../ui.js";

export function render(container) {
  container.innerHTML = emptyStateHtml({
    icon: "bi-clipboard-data",
    title: "Inventory",
    text: "This section is coming soon.",
  });
}