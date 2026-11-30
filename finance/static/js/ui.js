import {
  CATEGORY_META,
  MONTHS,
  MONTHS_SHORT,
  capitalize,
  categoryMeta,
  esc,
  formatMonthFull,
  formatSignedNumber,
  initials,
  monthAdd,
} from "./format.js";

const modalRoot = () => document.getElementById("modal-root");
const toastRoot = () => document.getElementById("toast-root");

/* --------------------------------------------------------------- ícones */
export function brandMark(className = "brand-mark") {
  return `
    <svg class="${className}" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="1.5" y="1.5" width="45" height="45" rx="14.5" fill="#0C5A43"/>
      <rect x="1.5" y="1.5" width="45" height="45" rx="14.5" stroke="rgba(255,255,255,0.14)"/>
      <path d="M14 31.2c0-8.6 5.6-13.6 15.4-14.6-.7 9.7-6.1 15.1-15.4 14.6Z" fill="#D7EF74"/>
      <path d="M15.6 33.8c2.9-6.4 7.2-10 12.8-12.2" stroke="#0C5A43" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="34.4" cy="13.6" r="2.1" fill="#D7EF74" fill-opacity="0.65"/>
    </svg>`;
}

export function icon(name, className = "") {
  return `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

export function categoryIcon(key, className = "") {
  const meta = categoryMeta(key);
  return `<span class="cat-icon ${className}" style="--cat-bg:${meta.bg};--cat-ink:${meta.ink}" aria-hidden="true"><svg class="icon" aria-hidden="true"><use href="#${meta.icon}"></use></svg></span>`;
}

export function avatar(member, size = "") {
  const accent = ["fern", "clay", "ocean", "plum"].includes(member?.accent) ? member.accent : "fern";
  return `<span class="avatar accent-${accent} ${size}" aria-hidden="true">${esc(initials(member?.name))}</span>`;
}

/* --------------------------------------------------------------- toast */
export function toast(message, type = "success", iconName) {
  const root = toastRoot();
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast${type === "error" ? " is-error" : ""}`;
  const chosen = iconName || (type === "error" ? "alert" : type === "info" ? "info" : "check");
  el.innerHTML = icon(chosen);
  const text = document.createElement("span");
  text.textContent = message;
  el.appendChild(text);
  root.appendChild(el);
  while (root.children.length > 3) root.firstElementChild.remove();
  setTimeout(() => {
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 250);
  }, 4200);
}

/* --------------------------------------------------------------- modais */
const modalStack = [];
let keysBound = false;

function focusable(container) {
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

function bindModalKeys() {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener("keydown", (event) => {
    if (!modalStack.length) return;
    const top = modalStack[modalStack.length - 1];
    if (event.key === "Escape") {
      event.preventDefault();
      top.close();
      return;
    }
    if (event.key === "Tab") {
      const items = focusable(top.modal);
      if (!items.length) {
        event.preventDefault();
        top.modal.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
}

export function openModal({ html, size = "", label = "Janela", onMount, onClose }) {
  bindModalKeys();
  const root = modalRoot();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.style.zIndex = String(100 + modalStack.length * 2);
  backdrop.innerHTML = `<section class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(label)}" tabindex="-1">${html}</section>`;
  root.appendChild(backdrop);
  document.body.classList.add("modal-open");
  const modal = backdrop.querySelector(".modal");
  const entry = { backdrop, modal, previous: document.activeElement, onClose };
  modalStack.push(entry);

  const close = (result) => {
    const index = modalStack.indexOf(entry);
    if (index === -1) return;
    modalStack.splice(index, 1);
    backdrop.remove();
    if (!modalStack.length) document.body.classList.remove("modal-open");
    if (entry.onClose) entry.onClose(result);
    const previous = entry.previous;
    if (previous && previous.isConnected && !backdrop.contains(previous)) {
      try { previous.focus({ preventScroll: true }); } catch { /* ignore */ }
    } else if (modalStack.length) {
      const top = modalStack[modalStack.length - 1];
      const first = top.modal.querySelector("[autofocus]") || focusable(top.modal)[0];
      if (first) first.focus({ preventScroll: true });
    }
  };
  entry.close = close;

  backdrop.addEventListener("mousedown", (event) => {
    if (event.target === backdrop) close();
  });
  backdrop.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => close());
  });

  requestAnimationFrame(() => {
    const preferred = modal.querySelector("[autofocus]") || focusable(modal)[0] || modal;
    try { preferred.focus({ preventScroll: true }); } catch { /* ignore */ }
  });

  if (onMount) onMount(modal, close, backdrop);
  return entry;
}

export function closeAllModals() {
  while (modalStack.length) {
    const entry = modalStack.pop();
    entry.backdrop.remove();
    if (entry.onClose) {
      try { entry.onClose(false); } catch { /* ignore */ }
    }
  }
  const root = modalRoot();
  if (root) root.replaceChildren();
  document.body.classList.remove("modal-open");
}

export function openConfirm({
  title,
  message,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  danger = false,
  iconName,
}) {
  return new Promise((resolve) => {
    const body = `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">${esc(title)}</h2>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="confirm-copy">${message}</div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost" data-close>${esc(cancelLabel)}</button>
        <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"}" data-confirm>
          ${icon(iconName || (danger ? "trash" : "check"))}${esc(confirmLabel)}
        </button>
      </div>`;
    openModal({
      html: body,
      size: "modal-sm",
      label: title,
      onMount(modal, close) {
        modal.querySelector("[data-confirm]").addEventListener("click", () => close(true));
      },
      onClose(result) {
        resolve(result === true);
      },
    });
  });
}

/* --------------------------------------------------------------- utilidades */
export function spinner() {
  return '<span class="spinner" aria-hidden="true"></span>';
}

export function setButtonLoading(button, loading, label = "Salvando…") {
  if (!button) return;
  if (loading) {
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `${spinner()}<span>${esc(label)}</span>`;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
  }
}

export function debounce(fn, wait = 140) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* usa fallback */ }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.cssText = "position:fixed;opacity:0;pointer-events:none;top:-100px;left:-100px";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

/* --------------------------------------------------------------- seletor de mês */
export function monthPickerMarkup(month) {
  return `
    <div class="month-nav" data-month-picker>
      <button type="button" class="month-arrow" data-action="month-step" data-step="-1" aria-label="Mês anterior">
        ${icon("chevron-left")}
      </button>
      <button type="button" class="month-picker-button" data-action="open-month-picker"
              aria-haspopup="dialog" aria-expanded="false" aria-label="Escolher mês. Mês atual: ${esc(capitalize(formatMonthFull(month)))}">
        <span>${esc(capitalize(formatMonthFull(month)))}</span>
        ${icon("chevron-down")}
      </button>
      <button type="button" class="month-arrow" data-action="month-step" data-step="1" aria-label="Próximo mês">
        ${icon("chevron-right")}
      </button>
    </div>`;
}

let activePicker = null;

export function closeMonthPicker() {
  if (!activePicker) return;
  const picker = activePicker;
  activePicker = null;
  picker.el.remove();
  picker.anchor?.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", picker.onOutside, true);
  document.removeEventListener("keydown", picker.onKey, true);
  window.removeEventListener("resize", picker.onClose, true);
  window.removeEventListener("scroll", picker.onClose, true);
}

export function openMonthPicker(anchor, selectedMonth, onSelect) {
  if (activePicker) {
    closeMonthPicker();
    return;
  }
  const currentMonth = new Date().getFullYear() + "-" + String(new Date().getMonth() + 1).padStart(2, "0");
  let year = Number(selectedMonth.slice(0, 4));
  const el = document.createElement("div");
  el.className = "month-popover";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Escolher mês");
  document.body.appendChild(el);
  anchor.setAttribute("aria-expanded", "true");

  const render = () => {
    el.innerHTML = `
      <div class="month-popover-head">
        <span class="month-popover-year">${year}</span>
        <div class="month-year-controls">
          <button type="button" data-picker-year="-1" aria-label="Ano anterior">${icon("chevron-left")}</button>
          <button type="button" data-picker-year="1" aria-label="Próximo ano">${icon("chevron-right")}</button>
        </div>
      </div>
      <div class="month-grid">
        ${MONTHS.map((name, index) => {
          const month = `${year}-${String(index + 1).padStart(2, "0")}`;
          const isSelected = month === selectedMonth;
          const isCurrent = month === currentMonth;
          return `<button type="button" class="month-cell${isSelected ? " is-selected" : ""}${isCurrent ? " is-current" : ""}"
            data-picker-month="${month}" aria-pressed="${isSelected}">${name}</button>`;
        }).join("")}
      </div>
      <div class="month-popover-foot">
        <button type="button" data-picker-today>Mês atual</button>
        <button type="button" data-picker-close>Fechar</button>
      </div>`;
  };
  render();

  const width = Math.min(306, window.innerWidth - 20);
  el.style.width = `${width}px`;
  const rect = anchor.getBoundingClientRect();
  const height = el.offsetHeight || 270;
  const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, 10), window.innerWidth - width - 10);
  let top = rect.bottom + 8;
  if (top + height > window.innerHeight - 10) top = Math.max(10, rect.top - height - 8);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;

  el.addEventListener("click", (event) => {
    const yearButton = event.target.closest("[data-picker-year]");
    if (yearButton) {
      year = Math.min(2100, Math.max(2000, year + Number(yearButton.dataset.pickerYear)));
      render();
      return;
    }
    const monthButton = event.target.closest("[data-picker-month]");
    if (monthButton) {
      const month = monthButton.dataset.pickerMonth;
      closeMonthPicker();
      onSelect(month);
      return;
    }
    if (event.target.closest("[data-picker-today]")) {
      closeMonthPicker();
      onSelect(currentMonth);
      return;
    }
    if (event.target.closest("[data-picker-close]")) closeMonthPicker();
  });

  const onOutside = (event) => {
    if (!el.contains(event.target) && !anchor.contains(event.target)) closeMonthPicker();
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeMonthPicker();
      anchor.focus();
    }
  };
  const onClose = () => closeMonthPicker();
  setTimeout(() => {
    document.addEventListener("pointerdown", onOutside, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onClose, true);
    window.addEventListener("scroll", onClose, true);
  }, 0);

  activePicker = { el, anchor, onOutside, onKey, onClose };
}

/* --------------------------------------------------------------- animação */
export function animateSignedCents(element, fromCents, toCents, duration = 700) {
  if (!element) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced || fromCents === toCents) {
    element.textContent = formatSignedNumber(toCents);
    return;
  }
  const start = performance.now();
  const delta = toCents - fromCents;
  const ease = (t) => 1 - Math.pow(1 - t, 3);
  const frame = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    element.textContent = formatSignedNumber(Math.round(fromCents + delta * ease(progress)));
    if (progress < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/* --------------------------------------------------------------- ilustrações */
export function emptyIllustration() {
  return `
    <svg class="empty-art" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle cx="60" cy="61" r="50" fill="#f1f8f4"/>
      <circle cx="88" cy="33" r="10" fill="#e2f1e9"/>
      <path d="M88 28v10M83 33h10" stroke="#117459" stroke-width="2" stroke-linecap="round"/>
      <rect x="31" y="43" width="58" height="39" rx="13" fill="#fffefa" stroke="#cddcd3" stroke-width="1.5"/>
      <path d="M31 56h58" stroke="#cddcd3" stroke-width="1.5"/>
      <rect x="40" y="65" width="17" height="4" rx="2" fill="#cfe0d5"/>
      <circle cx="80" cy="67" r="7.5" fill="#d7ef74"/>
      <path d="M80 64v6M77 67h6" stroke="#17231e" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M27 30l1.6 4.4 4.4 1.6-4.4 1.6L27 42l-1.6-4.4L21 36l4.4-1.6L27 30Z" fill="#f2ddb5"/>
      <path d="M92 80l1.2 3.3 3.3 1.2-3.3 1.2L92 89l-1.2-3.3-3.3-1.2 3.3-1.2L92 80Z" fill="#cfe6da"/>
    </svg>`;
}

export function errorView(message, detail = "") {
  return `
    <div class="error-card">
      <span class="cat-icon">${icon("alert")}</span>
      <h2>Não conseguimos abrir o painel</h2>
      <p>${esc(message)}</p>
      ${detail ? `<p>${esc(detail)}</p>` : ""}
      <button type="button" class="btn btn-primary" data-action="retry">${icon("refresh")}Tentar novamente</button>
    </div>`;
}

/* Reexporta utilitários usados com frequência pelos formulários. */
export { CATEGORY_META, MONTHS_SHORT, capitalize, esc, formatMonthFull, monthAdd };
