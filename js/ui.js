// Reusable UI pieces: toast, modal, confirm dialog, loader, empty state.

import { escapeHtml } from "./utils.js";

const TOAST_ICONS = {
  success: "bi-check-circle-fill",
  error: "bi-x-circle-fill",
  warning: "bi-exclamation-triangle-fill",
  info: "bi-info-circle-fill",
};

/* ---------- Toast ---------- */

export function showToast(message, type = "info", duration = 3500) {
  const root = document.getElementById("toastRoot");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  toast.innerHTML = `
    <i class="bi ${TOAST_ICONS[type] || TOAST_ICONS.info}"></i>
    <span>${escapeHtml(message)}</span>
  `;
  root.appendChild(toast);

  setTimeout(() => {
    toast.style.transition = "opacity 0.25s";
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 250);
  }, duration);
}

/* ---------- Modal ---------- */

const modalStack = [];

function setContent(element, content) {
  if (typeof content === "string") {
    element.innerHTML = content;
  } else if (content instanceof Node) {
    element.appendChild(content);
  }
}

function updateBodyScroll() {
  document.body.style.overflow = modalStack.length ? "hidden" : "";
}

// Press Escape to close the top-most modal.
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modalStack.length) {
    modalStack[modalStack.length - 1].close();
  }
});

export function openModal({
  title = "",
  body = "",
  footer = "",
  size = "",
  onClose = null,
} = {}) {
  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal ${size === "lg" ? "modal-lg" : ""}" role="dialog" aria-modal="true">
      <div class="modal-header">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        <button class="icon-btn" data-close aria-label="Close">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>
      <div class="modal-body"></div>
      <div class="modal-footer"></div>
    </div>
  `;

  const bodyEl = overlay.querySelector(".modal-body");
  const footerEl = overlay.querySelector(".modal-footer");

  setContent(bodyEl, body);
  if (footer) {
    setContent(footerEl, footer);
  } else {
    footerEl.remove();
  }

  const modal = { el: overlay, body: bodyEl, footer: footer ? footerEl : null };

  modal.close = () => {
    const index = modalStack.indexOf(modal);
    if (index === -1) return; // already closed
    modalStack.splice(index, 1);
    overlay.remove();
    updateBodyScroll();
    if (onClose) onClose();
  };

  // Close when clicking the dark background or any [data-close] element.
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay || event.target.closest("[data-close]")) {
      modal.close();
    }
  });

  document.getElementById("modalRoot").appendChild(overlay);
  modalStack.push(modal);
  updateBodyScroll();

  const firstField = bodyEl.querySelector("input, select, textarea");
  if (firstField) firstField.focus();

  return modal;
}

/* ---------- Confirm dialog ---------- */

// Returns a Promise: true if confirmed, false if cancelled.
export function confirmDialog({
  title = "Are you sure?",
  message = "",
  confirmText = "Confirm",
  cancelText = "Cancel",
  danger = false,
} = {}) {
  return new Promise((resolve) => {
    let settled = false;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      modal.close();
      resolve(value);
    };

    const modal = openModal({
      title,
      body: `<p style="margin:0">${escapeHtml(message)}</p>`,
      footer: `
        <button class="btn btn-outline" data-cancel>${escapeHtml(cancelText)}</button>
        <button class="btn ${danger ? "btn-danger" : ""}" data-confirm>${escapeHtml(confirmText)}</button>
      `,
      onClose: () => finish(false),
    });

    const cancelBtn = modal.footer.querySelector("[data-cancel]");
    const confirmBtn = modal.footer.querySelector("[data-confirm]");

    cancelBtn.addEventListener("click", () => finish(false));
    confirmBtn.addEventListener("click", () => finish(true));

    // For destructive actions, focus "Cancel" so Enter does not delete by accident.
    (danger ? cancelBtn : confirmBtn).focus();
  });
}

/* ---------- Loading / empty / error states (HTML strings) ---------- */

export function loaderHtml(text = "Loading...") {
  return `
    <div class="loader">
      <div class="spinner"></div>
      <span>${escapeHtml(text)}</span>
    </div>
  `;
}

export function emptyStateHtml({
  icon = "bi-inbox",
  title = "Nothing here yet",
  text = "",
} = {}) {
  return `
    <div class="empty-state">
      <i class="bi ${icon}"></i>
      <h3>${escapeHtml(title)}</h3>
      ${text ? `<p>${escapeHtml(text)}</p>` : ""}
    </div>
  `;
}

export function errorStateHtml(message = "Something went wrong.") {
  return `
    <div class="empty-state">
      <i class="bi bi-exclamation-triangle text-danger"></i>
      <h3>Something went wrong</h3>
      <p>${escapeHtml(message)}</p>
    </div>
  `;
}