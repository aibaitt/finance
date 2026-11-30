import {
  CATEGORY_LIST,
  MONTHS,
  capitalize,
  categoryMeta,
  esc,
  formatCents,
  formatDateBR,
  formatMonthFull,
} from "./format.js";
import { categoryIcon, icon } from "./ui.js";

export function setupCurrencyInput(input, cents = 0) {
  if (!input) return;
  input.value = cents > 0 ? formatCents(cents) : "";
  input.dataset.cents = String(cents || 0);
  const refresh = () => {
    const digits = input.value.replace(/\D/g, "").slice(0, 12);
    const value = Number(digits || 0);
    input.dataset.cents = String(value);
    input.value = value > 0 ? formatCents(value) : "";
  };
  input.addEventListener("input", refresh);
  input.addEventListener("focus", () => {
    requestAnimationFrame(() => input.select());
  });
}

export function getCurrencyCents(input) {
  return Number(input?.dataset.cents || 0);
}

export function showFormError(form, message) {
  const box = form.querySelector("[data-form-error]");
  if (!box) return;
  box.querySelector("span").textContent = message;
  box.classList.add("is-visible");
}

export function hideFormError(form) {
  form.querySelector("[data-form-error]")?.classList.remove("is-visible");
  form.querySelectorAll(".is-invalid").forEach((element) => element.classList.remove("is-invalid"));
}

export function markInvalid(element) {
  if (!element) return;
  element.classList.add("is-invalid");
  element.focus({ preventScroll: false });
}

export function categoryGridHtml(selected) {
  return `<div class="category-grid" role="group" aria-label="Categoria">
    ${CATEGORY_LIST.map((category) => `
      <button type="button" class="category-option${category.key === selected ? " is-active" : ""}"
              data-category="${category.key}" aria-pressed="${category.key === selected}">
        ${categoryIcon(category.key)}
        <span>${esc(category.label)}</span>
      </button>`).join("")}
  </div>`;
}

export function paymentSegmentHtml(selected, debitDisabled = false) {
  return `<div class="segmented" role="group" aria-label="Forma de pagamento">
    <button type="button" class="${selected === "credito" ? "is-active" : ""}" data-payment="credito"
            aria-pressed="${selected === "credito"}">${icon("card")}Crédito</button>
    <button type="button" class="${selected === "debito" ? "is-active" : ""}" data-payment="debito"
            aria-pressed="${selected === "debito"}" ${debitDisabled ? "disabled" : ""}>${icon("card")}Débito</button>
  </div>`;
}

export function monthYearSelectHtml(selectedMonth) {
  const selectedYear = Number(selectedMonth.slice(0, 4));
  const currentYear = Number(new Date().getFullYear());
  const years = new Set();
  for (let year = currentYear - 5; year <= currentYear + 3; year += 1) years.add(year);
  years.add(selectedYear);
  return `<div class="field-row">
    <select name="start_month_part" aria-label="Mês de início">
      ${MONTHS.map((name, index) => `<option value="${String(index + 1).padStart(2, "0")}" ${Number(selectedMonth.slice(5, 7)) === index + 1 ? "selected" : ""}>${capitalize(name)}</option>`).join("")}
    </select>
    <select name="start_year_part" aria-label="Ano de início">
      ${[...years].sort((a, b) => a - b).map((year) => `<option value="${year}" ${year === selectedYear ? "selected" : ""}>${year}</option>`).join("")}
    </select>
  </div>`;
}

export function splitInstallments(totalCents, count) {
  const safeCount = Math.max(1, Number(count) || 1);
  const base = Math.floor(totalCents / safeCount);
  const amounts = Array(safeCount - 1).fill(base);
  amounts.push(totalCents - base * (safeCount - 1));
  return amounts;
}

export function installmentPreviewHtml(totalCents, count, firstDate) {
  if (!totalCents || count < 2 || !firstDate) {
    return "Informe o valor, a quantidade de parcelas e a data da primeira parcela.";
  }
  const amounts = splitInstallments(totalCents, count);
  const base = amounts[0];
  const last = amounts[amounts.length - 1];
  const firstMonth = firstDate.slice(0, 7);
  const lastMonth = `${Number(firstMonth.slice(0, 4)) + Math.floor((Number(firstMonth.slice(5, 7)) - 1 + count - 1) / 12)}-${String(((Number(firstMonth.slice(5, 7)) - 1 + count - 1) % 12) + 1).padStart(2, "0")}`;
  const same = base === last;
  return `<strong>${count}x de ${formatCents(base)}</strong>${same ? "" : ` · última de ${formatCents(last)}`}
    <br>Parcelas de ${esc(formatMonthFull(firstMonth))} a ${esc(formatMonthFull(lastMonth))}.`;
}

export function datePreview(iso) {
  return iso ? formatDateBR(iso) : "Escolha uma data";
}

export function formErrorHtml() {
  return `<div class="form-error" data-form-error role="alert">${icon("alert")}<span></span></div>`;
}
