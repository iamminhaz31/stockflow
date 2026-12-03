import { emptyStateHtml } from "../ui.js";

export function render(container) {
  container.innerHTML = emptyStateHtml({
    icon: "bi-clock-history",
    title: "Activity Log",
    text: "This section is coming soon.",
  });
}