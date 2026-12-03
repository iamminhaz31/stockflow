import { emptyStateHtml } from "../ui.js";

export function render(container) {
  container.innerHTML = emptyStateHtml({
    icon: "bi-speedometer2",
    title: "Dashboard",
    text: "This section is coming soon.",
  });
}