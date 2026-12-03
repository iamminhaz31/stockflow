import { emptyStateHtml } from "../ui.js";

export function render(container) {
  container.innerHTML = emptyStateHtml({
    icon: "bi-box-seam",
    title: "Products",
    text: "This section is coming soon.",
  });
}