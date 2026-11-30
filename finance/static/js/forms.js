import { state } from "./state.js";
import { api } from "./api.js";
import {
  CATEGORY_LIST,
  capitalize,
  categoryMeta,
  esc,
  formatCents,
  formatDateBR,
  formatMonthFull,
  isoInMonth,
  monthAdd,
  todayISO,
} from "./format.js";
import {
  categoryIcon,
  copyText,
  icon,
  openConfirm,
  openModal,
  setButtonLoading,
  toast,
} from "./ui.js";
import {
  categoryGridHtml,
  datePreview,
  formErrorHtml,
  getCurrencyCents,
  hideFormError,
  installmentPreviewHtml,
  markInvalid,
  monthYearSelectHtml,
  paymentSegmentHtml,
  setupCurrencyInput,
  showFormError,
} from "./form-utils.js";

const isCurrentMonth = (month) => month === state.meta.current_month;

function monthFromParts(form) {
  const month = form.querySelector('[name="start_month_part"]').value;
  const year = form.querySelector('[name="start_year_part"]').value;
  return `${year}-${month}`;
}

function defaultDueDate(month) {
  if (isCurrentMonth(month)) return todayISO();
  return isoInMonth(month, 1);
}

function kindLabel(kind) {
  return kind === "fixed" ? "Gasto fixo" : "Gasto único";
}

/* --------------------------------------------------------------- novo gasto */
function expenseFormBody(kind, month) {
  const fixed = kind === "fixed";
  const dueDate = defaultDueDate(month);
  return `
    <form id="expense-form" class="form" novalidate autocomplete="off">
      ${formErrorHtml()}
      <div class="field">
        <label class="field-label" for="expense-description">Descrição</label>
        <input id="expense-description" name="description" type="text" maxlength="120"
               placeholder="${fixed ? "Ex.: Aluguel, internet, escola" : "Ex.: Mercado da semana"}"
               autocomplete="off" autofocus>
      </div>

      <div class="field">
        <label class="field-label" for="expense-amount">Valor ${fixed ? "mensal" : "total"}</label>
        <input id="expense-amount" name="amount" class="input-currency" type="text"
               inputmode="numeric" placeholder="R$ 0,00" autocomplete="off">
        <span class="field-hint">${fixed
          ? "O valor se repete todo mês, a partir do início escolhido."
          : "Para compras parceladas, informe o valor total da compra."}</span>
      </div>

      <div class="field">
        <span class="field-label">Categoria</span>
        ${categoryGridHtml(null)}
      </div>

      <div class="field">
        <span class="field-label">Forma de pagamento</span>
        ${paymentSegmentHtml("credito")}
      </div>

      ${fixed
        ? `<div class="field-row">
             <div class="field">
               <label class="field-label" for="expense-day">Dia da cobrança</label>
               <input id="expense-day" name="day_of_charge" type="number" min="1" max="31"
                      inputmode="numeric" placeholder="Ex.: 10" value="${Math.min(Number(todayISO().slice(8, 10)), 28)}">
               <span class="field-hint">Em meses sem esse dia, usamos o último dia do mês.</span>
             </div>
             <div class="field">
               <span class="field-label">Mês de início</span>
               ${monthYearSelectHtml(month)}
             </div>
           </div>`
        : `<div class="field">
             <label class="field-label" for="expense-date">Data ${isCurrentMonth(month) ? "do gasto" : "do gasto no mês"}</label>
             <input id="expense-date" name="due_date" class="input-date" type="date" value="${dueDate}">
             <span class="field-hint" data-date-preview>${esc(datePreview(dueDate))}</span>
           </div>

           <div class="switch-row">
             <div class="switch-copy">
               <strong>Compra parcelada</strong>
               <span>Divida o valor total em várias parcelas mensais.</span>
             </div>
             <label class="switch">
               <input type="checkbox" name="installments_enabled">
               <span class="switch-track"></span>
             </label>
           </div>

           <div class="installment-box" data-installment-box hidden>
             <div class="field-row">
               <div class="field">
                 <label class="field-label" for="expense-count">Parcelas</label>
                 <input id="expense-count" name="installments_count" type="number" min="2" max="60"
                        inputmode="numeric" value="2">
               </div>
               <div class="field">
                 <label class="field-label" for="expense-paid">Já pagas</label>
                 <input id="expense-paid" name="paid_installments" type="number" min="0" max="2"
                        inputmode="numeric" value="1">
                 <span class="field-hint">As primeiras ficam como realizadas.</span>
               </div>
             </div>
             <div class="preview-box" data-installment-preview></div>
           </div>`}
    </form>`;
}

export function openAddExpense() {
  const month = state.month;
  const entry = openModal({
    label: "Cadastrar despesa",
    size: "modal-lg",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">Cadastrar despesa</h2>
          <p class="modal-sub">Escolha como esse gasto acontece.</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <div class="type-choices">
          <button type="button" class="type-choice" data-type="fixed">
            <span class="type-choice-icon">${icon("repeat")}</span>
            <span class="type-choice-text">
              <strong>Gasto fixo</strong>
              <span>Se repete todo mês. Ideal para aluguel, internet e assinaturas.</span>
            </span>
            ${icon("chevron-right")}
          </button>
          <button type="button" class="type-choice" data-type="single">
            <span class="type-choice-icon">${icon("receipt")}</span>
            <span class="type-choice-text">
              <strong>Gasto único</strong>
              <span>Acontece uma vez. Pode ser uma compra à vista ou parcelada no cartão.</span>
            </span>
            ${icon("chevron-right")}
          </button>
        </div>
      </div>`,
    onMount(modal, close) {
      modal.querySelectorAll("[data-type]").forEach((button) => {
        button.addEventListener("click", () => {
          const kind = button.dataset.type;
          close();
          openExpenseForm(kind, month);
        });
      });
    },
  });
  return entry;
}

function openExpenseForm(kind, month) {
  const fixed = kind === "fixed";
  const entry = openModal({
    label: `Cadastrar ${kindLabel(kind).toLowerCase()}`,
    size: "modal-lg",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">${kindLabel(kind)}</h2>
          <p class="modal-sub">Em ${esc(capitalize(formatMonthFull(month)))}.</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">${expenseFormBody(kind, month)}</div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost btn-auto" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary" form="expense-form" data-submit>
          ${icon("plus")}Cadastrar
        </button>
      </div>`,
    onMount(modal, close) {
      const form = modal.querySelector("#expense-form");
      const amountInput = form.querySelector('[name="amount"]');
      setupCurrencyInput(amountInput, 0);

      let category = null;
      let payment = "credito";

      form.querySelectorAll("[data-category]").forEach((button) => {
        button.addEventListener("click", () => {
          category = button.dataset.category;
          form.querySelectorAll("[data-category]").forEach((item) => {
            const active = item.dataset.category === category;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", String(active));
          });
        });
      });

      const installmentsSwitch = form.querySelector('[name="installments_enabled"]');
      const box = form.querySelector("[data-installment-box]");
      const countInput = form.querySelector('[name="installments_count"]');
      const paidInput = form.querySelector('[name="paid_installments"]');
      const preview = form.querySelector("[data-installment-preview]");
      const dateInput = form.querySelector('[name="due_date"]');
      const dateHint = form.querySelector("[data-date-preview]");

      const paintPreview = () => {
        if (!preview) return;
        preview.innerHTML = installmentPreviewHtml(
          getCurrencyCents(amountInput),
          Number(countInput?.value || 0),
          dateInput?.value,
        );
      };

      form.querySelectorAll("[data-payment]").forEach((button) => {
        button.addEventListener("click", () => {
          if (button.disabled) return;
          payment = button.dataset.payment;
          form.querySelectorAll("[data-payment]").forEach((item) => {
            const active = item.dataset.payment === payment;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", String(active));
          });
          if (!fixed && payment === "debito") {
            installmentsSwitch.checked = false;
            installmentsSwitch.disabled = true;
            installmentsSwitch.closest(".switch-row").style.opacity = "0.55";
            box.hidden = true;
          } else if (!fixed) {
            installmentsSwitch.disabled = false;
            installmentsSwitch.closest(".switch-row").style.opacity = "";
          }
        });
      });

      amountInput.addEventListener("input", paintPreview);

      if (!fixed) {
        const toggleBox = () => {
          box.hidden = !installmentsSwitch.checked;
          paidInput.max = countInput.value;
          if (Number(paidInput.value) > Number(countInput.value)) paidInput.value = countInput.value;
          paintPreview();
        };
        installmentsSwitch.addEventListener("change", toggleBox);
        countInput.addEventListener("input", () => {
          const max = Math.max(2, Number(countInput.value) || 2);
          paidInput.max = max;
          if (Number(paidInput.value) > max) paidInput.value = max;
          paintPreview();
        });
        paidInput.addEventListener("input", paintPreview);
        dateInput.addEventListener("input", () => {
          dateHint.textContent = datePreview(dateInput.value);
          paintPreview();
        });
        paintPreview();
      }

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        hideFormError(form);

        const description = form.querySelector('[name="description"]').value.trim();
        if (description.length < 2) {
          markInvalid(form.querySelector('[name="description"]'));
          showFormError(form, "Dê um nome para esta despesa (mínimo 2 letras).");
          return;
        }
        const amount = getCurrencyCents(amountInput);
        if (amount <= 0) {
          markInvalid(amountInput);
          showFormError(form, "Informe um valor maior que zero.");
          return;
        }
        if (!category) {
          showFormError(form, "Escolha uma categoria para a despesa.");
          form.querySelector("[data-category]")?.focus();
          return;
        }

        const payload = {
          kind,
          description,
          amount_cents: amount,
          category,
          payment_method: payment,
        };

        if (fixed) {
          const day = Number(form.querySelector('[name="day_of_charge"]').value);
          if (!Number.isInteger(day) || day < 1 || day > 31) {
            markInvalid(form.querySelector('[name="day_of_charge"]'));
            showFormError(form, "Informe um dia de cobrança entre 1 e 31.");
            return;
          }
          payload.day_of_charge = day;
          payload.start_month = monthFromParts(form);
        } else {
          const dueDate = dateInput.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
            markInvalid(dateInput);
            showFormError(form, "Escolha a data do gasto.");
            return;
          }
          payload.due_date = dueDate;
          if (installmentsSwitch.checked) {
            const count = Number(countInput.value);
            const paid = Number(paidInput.value || 0);
            if (!Number.isInteger(count) || count < 2 || count > 60) {
              markInvalid(countInput);
              showFormError(form, "Escolha de 2 a 60 parcelas.");
              return;
            }
            if (!Number.isInteger(paid) || paid < 0 || paid > count) {
              markInvalid(paidInput);
              showFormError(form, "As parcelas pagas não podem passar do total.");
              return;
            }
            payload.installments_count = count;
            payload.paid_installments = paid;
          }
        }

        const submit = modal.querySelector("[data-submit]");
        setButtonLoading(submit, true, "Cadastrando…");
        try {
          await api.createExpense(payload);
          close();
          toast(fixed ? "Gasto fixo cadastrado." : "Despesa cadastrada.");
          await state.refresh();
        } catch (error) {
          showFormError(form, error.message || "Não foi possível cadastrar.");
          setButtonLoading(submit, false);
        }
      });
    },
  });
  return entry;
}

/* --------------------------------------------------------------- detalhes */
function entryStatusPill(status) {
  const done = status === "realizado";
  return `<span class="status-btn ${done ? "is-realizado" : "is-previsto"}">${icon(done ? "check" : "clock")}${done ? "Realizado" : "Previsto"}</span>`;
}

function detailHistory(detail) {
  if (Number(detail.installments_count) <= 1) return "";
  return `
    <div class="detail-divider"></div>
    <span class="field-label">Parcelas</span>
    <div class="entry-history">
      ${detail.entries.map((entry) => `
        <div class="entry-history-row">
          <span class="entry-history-index">${entry.installment_index || 1}</span>
          <span class="entry-history-date">${formatDateBR(entry.due_date)}</span>
          <span class="entry-history-amount">${formatCents(entry.amount_cents)}</span>
          ${entryStatusPill(entry.status)}
        </div>`).join("")}
    </div>`;
}

function detailMarkup(detail, current, entryId) {
  const fixed = detail.kind === "fixed";
  const installment = Number(detail.installments_count) > 1;
  const meta = categoryMeta(detail.category);
  const month = current?.month || detail.start_month || state.month;
  return `
    <div class="modal-body">
      <div class="detail-hero">
        ${categoryIcon(detail.category)}
        <div class="detail-hero-main">
          <h3>${esc(detail.description)}</h3>
          <p>${esc(detail.category_label || meta.label)} · ${fixed ? "gasto fixo" : installment ? "compra parcelada" : "gasto único"}</p>
        </div>
        <button type="button" class="btn btn-icon" data-close aria-label="Fechar">${icon("close")}</button>
      </div>

      <div class="detail-amount">${formatCents(current?.amount_cents ?? detail.current_amount_cents ?? detail.total_amount_cents)}</div>
      <div class="detail-amount-meta">
        ${entryStatusPill(current?.status || "previsto")}
        ${installment ? `<span class="tag tag-installment">${current?.installment_index || 1} de ${detail.installments_count}</span>` : ""}
        ${fixed ? '<span class="tag tag-fixed">Fixo</span>' : ""}
      </div>

      <div class="detail-grid">
        <div class="detail-item">
          <span>${installment ? "Parcela" : "Vencimento"}</span>
          <strong>${formatDateBR(current?.due_date)}</strong>
        </div>
        <div class="detail-item">
          <span>Mês</span>
          <strong>${esc(capitalize(formatMonthFull(month)))}</strong>
        </div>
        <div class="detail-item">
          <span>Pagamento</span>
          <strong>${detail.payment_method === "credito" ? "Crédito" : "Débito"}</strong>
        </div>
        <div class="detail-item">
          <span>${fixed ? "Cobrança" : installment ? "Total da compra" : "Tipo"}</span>
          <strong>${fixed
            ? `Todo dia ${detail.day_of_charge}`
            : installment
              ? formatCents(detail.total_amount_cents)
              : "Uma vez"}</strong>
        </div>
        ${fixed ? `<div class="detail-item"><span>Início</span><strong>${esc(capitalize(formatMonthFull(detail.start_month)))}</strong></div>` : ""}
        ${installment ? `<div class="detail-item"><span>Primeira parcela</span><strong>${formatDateBR(detail.first_due_date)}</strong></div>` : ""}
      </div>

      ${detailHistory(detail)}

      <div class="detail-actions">
        <button type="button" class="btn btn-primary" data-detail-toggle>
          ${icon(current?.status === "realizado" ? "clock" : "check")}
          ${current?.status === "realizado" ? "Marcar como previsto" : "Marcar como realizado"}
        </button>
        <div class="detail-actions-row">
          <button type="button" class="btn btn-ghost" data-edit>${icon("edit")}Editar</button>
          ${fixed && current?.status === "previsto"
            ? `<button type="button" class="btn btn-ghost" data-skip>${icon("skip")}Pular este mês</button>`
            : `<span></span>`}
        </div>
        ${fixed
          ? `<button type="button" class="btn btn-danger" data-end>${icon("trash")}Encerrar recorrência</button>
             <button type="button" class="btn btn-text" data-delete-all>Excluir todo o histórico</button>`
          : `<button type="button" class="btn btn-danger" data-delete-all>${icon("trash")}Excluir despesa</button>`}
      </div>
    </div>`;
}

export async function openEntryDetail(entryId, templateId) {
  let detail;
  try {
    detail = await api.getExpense(templateId || entryId);
  } catch (error) {
    toast(error.message || "Não foi possível abrir a despesa.", "error");
    return;
  }

  let current = detail.entries.find((entry) => entry.id === entryId)
    || detail.entries.find((entry) => entry.month === state.month)
    || detail.entries[0];

  const entry = openModal({
    label: "Detalhes da despesa",
    size: "modal-lg",
    html: `<div class="modal-body"><div class="detail-loading"><span class="spinner"></span></div></div>`,
    onMount(modal, close) {
      const paint = () => {
        modal.innerHTML = detailMarkup(detail, current, entryId);
        bind();
      };

      const bind = () => {
        modal.querySelectorAll("[data-close]").forEach((button) => {
          button.addEventListener("click", () => close());
        });
        modal.querySelector("[data-detail-toggle]")?.addEventListener("click", async (event) => {
          const button = event.currentTarget;
          const next = current.status === "realizado" ? "previsto" : "realizado";
          button.disabled = true;
          try {
            await api.setEntryStatus(current.id, next);
            current.status = next;
            paint();
            toast(next === "realizado" ? "Marcado como realizado." : "Voltou para previsto.");
            state.refresh();
          } catch (error) {
            button.disabled = false;
            toast(error.message || "Não foi possível atualizar.", "error");
          }
        });
        modal.querySelector("[data-edit]")?.addEventListener("click", () => {
          openEditExpense(detail, () => {
            close();
            state.refresh();
          });
        });
        modal.querySelector("[data-end]")?.addEventListener("click", async () => {
          const ok = await openConfirm({
            title: "Encerrar recorrência?",
            message: `O gasto fixo <strong>${esc(detail.description)}</strong> deixa de ser lançado nos próximos meses. O histórico já registrado fica preservado.`,
            confirmLabel: "Encerrar",
            iconName: "skip",
          });
          if (!ok) return;
          try {
            await api.deleteExpense(detail.id, "end");
            close();
            toast("Recorrência encerrada.");
            state.refresh();
          } catch (error) {
            toast(error.message || "Não foi possível encerrar.", "error");
          }
        });
        modal.querySelector("[data-skip]")?.addEventListener("click", async () => {
          const ok = await openConfirm({
            title: "Pular este mês?",
            message: `Este mês não terá o lançamento de <strong>${esc(detail.description)}</strong>. Nos meses seguintes ele continua normalmente.`,
            confirmLabel: "Pular mês",
            iconName: "skip",
          });
          if (!ok) return;
          try {
            await api.skipEntry(current.id);
            close();
            toast("Mês pulado neste gasto fixo.");
            state.refresh();
          } catch (error) {
            toast(error.message || "Não foi possível pular.", "error");
          }
        });
        modal.querySelector("[data-delete-all]")?.addEventListener("click", async () => {
          const fixed = detail.kind === "fixed";
          const ok = await openConfirm({
            title: fixed ? "Excluir todo o histórico?" : "Excluir despesa?",
            message: fixed
              ? `Todos os lançamentos de <strong>${esc(detail.description)}</strong>, inclusive os já realizados, serão apagados. Essa ação não pode ser desfeita.`
              : `A despesa <strong>${esc(detail.description)}</strong> e ${Number(detail.installments_count) > 1 ? "todas as suas parcelas" : "seu lançamento"} serão apagados. Essa ação não pode ser desfeita.`,
            confirmLabel: "Excluir",
            danger: true,
          });
          if (!ok) return;
          try {
            await api.deleteExpense(detail.id, "all");
            close();
            toast("Despesa excluída.");
            state.refresh();
          } catch (error) {
            toast(error.message || "Não foi possível excluir.", "error");
          }
        });
      };

      paint();
    },
  });
  return entry;
}

/* --------------------------------------------------------------- edição */
function editFormBody(detail) {
  const fixed = detail.kind === "fixed";
  const count = Number(detail.installments_count);
  const installment = count > 1;
  const locked = installment && !detail.can_restructure;
  const amount = fixed ? detail.current_amount_cents : detail.total_amount_cents;
  const dueDate = detail.first_due_date || detail.entries?.[0]?.due_date || todayISO();

  return `
    <form id="edit-expense-form" class="form" novalidate autocomplete="off">
      ${formErrorHtml()}
      <div class="field">
        <label class="field-label" for="edit-description">Descrição</label>
        <input id="edit-description" name="description" type="text" maxlength="120"
               value="${esc(detail.description)}" autocomplete="off" autofocus>
      </div>

      <div class="field">
        <label class="field-label" for="edit-amount">${fixed ? "Valor mensal" : "Valor total"}</label>
        <input id="edit-amount" name="amount" class="input-currency" type="text"
               inputmode="numeric" value="${formatCents(amount)}" ${locked ? "disabled" : ""}>
        ${locked ? '<span class="field-hint">Valor e parcelas ficam travados depois de registrar parcelas pagas.</span>' : ""}
      </div>

      <div class="field">
        <span class="field-label">Categoria</span>
        ${categoryGridHtml(detail.category)}
      </div>

      <div class="field">
        <span class="field-label">Forma de pagamento</span>
        ${paymentSegmentHtml(detail.payment_method)}
      </div>

      ${fixed
        ? `<div class="field-row">
             <div class="field">
               <label class="field-label" for="edit-day">Dia da cobrança</label>
               <input id="edit-day" name="day_of_charge" type="number" min="1" max="31"
                      inputmode="numeric" value="${detail.day_of_charge}">
             </div>
             <div class="field">
               <span class="field-label">Início</span>
               <div class="preview-box">Desde ${esc(capitalize(formatMonthFull(detail.start_month)))}.</div>
             </div>
           </div>
           <div class="apply-options" data-apply-options hidden>
             <label class="apply-option is-active">
               <input type="radio" name="apply_from" value="now" checked>
               <span><strong>Aplicar a partir deste mês</strong><span>Só os lançamentos previstos deste mês em diante mudam.</span></span>
             </label>
             <label class="apply-option">
               <input type="radio" name="apply_from" value="next">
               <span><strong>Aplicar a partir do próximo mês</strong><span>Este mês mantém o valor atual.</span></span>
             </label>
           </div>`
        : `<div class="field">
             <label class="field-label" for="edit-date">Data da primeira parcela</label>
             <input id="edit-date" name="due_date" class="input-date" type="date"
                    value="${dueDate}" ${locked ? "disabled" : ""}>
             <span class="field-hint" data-date-preview>${esc(datePreview(dueDate))}</span>
           </div>
           ${installment
             ? `<div class="field-row">
                  <div class="field">
                    <label class="field-label" for="edit-count">Parcelas</label>
                    <input id="edit-count" name="installments_count" type="number" min="2" max="60"
                           value="${count}" ${locked ? "disabled" : ""}>
                  </div>
                  <div class="field">
                    <label class="field-label" for="edit-paid">Parcelas pagas</label>
                    <input id="edit-paid" name="paid_installments" type="number" min="0" max="${count}"
                           value="${detail.paid_installments}" ${locked ? "disabled" : ""}>
                  </div>
                </div>`
             : ""}`}
    </form>`;
}

export function openEditExpense(detail, onSaved) {
  const fixed = detail.kind === "fixed";
  const entry = openModal({
    label: "Editar despesa",
    size: "modal-lg",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">Editar despesa</h2>
          <p class="modal-sub">${fixed ? "Gasto fixo" : Number(detail.installments_count) > 1 ? "Compra parcelada" : "Gasto único"}</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">${editFormBody(detail)}</div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost btn-auto" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary" form="edit-expense-form" data-submit>
          ${icon("check")}Salvar
        </button>
      </div>`,
    onMount(modal, close) {
      const form = modal.querySelector("#edit-expense-form");
      const amountInput = form.querySelector('[name="amount"]');
      if (amountInput) setupCurrencyInput(amountInput, Number(amountInput.value.replace(/\D/g, "")) || 0);
      const applyOptions = form.querySelector("[data-apply-options]");
      if (applyOptions && amountInput) {
        const original = amountInput.dataset.cents;
        amountInput.addEventListener("input", () => {
          applyOptions.hidden = amountInput.dataset.cents === original;
        });
      }

      let category = detail.category;
      let payment = detail.payment_method;

      form.querySelectorAll("[data-category]").forEach((button) => {
        button.addEventListener("click", () => {
          category = button.dataset.category;
          form.querySelectorAll("[data-category]").forEach((item) => {
            const active = item.dataset.category === category;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", String(active));
          });
        });
      });

      form.querySelectorAll("[data-payment]").forEach((button) => {
        button.addEventListener("click", () => {
          if (button.disabled) return;
          payment = button.dataset.payment;
          form.querySelectorAll("[data-payment]").forEach((item) => {
            const active = item.dataset.payment === payment;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", String(active));
          });
        });
      });

      form.querySelectorAll(".apply-option").forEach((option) => {
        option.addEventListener("click", () => {
          form.querySelectorAll(".apply-option").forEach((item) => item.classList.remove("is-active"));
          option.classList.add("is-active");
        });
      });

      const dateInput = form.querySelector('[name="due_date"]');
      if (dateInput) {
        dateInput.addEventListener("input", () => {
          form.querySelector("[data-date-preview]").textContent = datePreview(dateInput.value);
        });
      }

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        hideFormError(form);

        const description = form.querySelector('[name="description"]').value.trim();
        if (description.length < 2) {
          markInvalid(form.querySelector('[name="description"]'));
          showFormError(form, "Dê um nome para esta despesa.");
          return;
        }
        if (!category) {
          showFormError(form, "Escolha uma categoria.");
          return;
        }

        const payload = { description, category, payment_method: payment };
        const locked = !fixed && Number(detail.installments_count) > 1 && !detail.can_restructure;

        if (!locked && amountInput) {
          const amount = getCurrencyCents(amountInput);
          if (amount <= 0) {
            markInvalid(amountInput);
            showFormError(form, "Informe um valor maior que zero.");
            return;
          }
          payload.amount_cents = amount;
        }

        if (fixed) {
          const day = Number(form.querySelector('[name="day_of_charge"]').value);
          if (!Number.isInteger(day) || day < 1 || day > 31) {
            markInvalid(form.querySelector('[name="day_of_charge"]'));
            showFormError(form, "Informe um dia entre 1 e 31.");
            return;
          }
          payload.day_of_charge = day;
          if (payload.amount_cents !== undefined && payload.amount_cents !== Number(detail.current_amount_cents)) {
            payload.apply_from = form.querySelector('[name="apply_from"]:checked')?.value || "now";
          }
        } else {
          if (!locked) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) {
              markInvalid(dateInput);
              showFormError(form, "Escolha a data da primeira parcela.");
              return;
            }
            if (Number(detail.installments_count) > 1) {
              payload.first_due_date = dateInput.value;
              const count = Number(form.querySelector('[name="installments_count"]').value);
              const paid = Number(form.querySelector('[name="paid_installments"]').value || 0);
              if (!Number.isInteger(count) || count < 2 || count > 60) {
                showFormError(form, "Escolha de 2 a 60 parcelas.");
                return;
              }
              if (paid < 0 || paid > count) {
                showFormError(form, "As parcelas pagas não podem passar do total.");
                return;
              }
              payload.installments_count = count;
              payload.paid_installments = paid;
            } else {
              payload.due_date = dateInput.value;
            }
          } else if (Number(detail.installments_count) > 1) {
            const paid = Number(form.querySelector('[name="paid_installments"]').value || 0);
            payload.paid_installments = paid;
          }
        }

        const submit = modal.querySelector("[data-submit]");
        setButtonLoading(submit, true, "Salvando…");
        try {
          await api.updateExpense(detail.id, payload);
          close();
          toast("Despesa atualizada.");
          if (onSaved) onSaved();
          else state.refresh();
        } catch (error) {
          showFormError(form, error.message || "Não foi possível salvar.");
          setButtonLoading(submit, false);
        }
      });
    },
  });
  return entry;
}

/* --------------------------------------------------------------- salário */
export function openSalary(userId) {
  const dashboard = state.dashboard;
  const member = dashboard?.members.find((item) => item.user_id === Number(userId))
    || state.members.find((item) => item.id === Number(userId))
    || state.user;

  const isSelf = member.user_id === state.user.id || member.id === state.user.id;
  const current = Number(member.salary_cents || 0);

  const entry = openModal({
    label: `Salário de ${member.name}`,
    size: "modal-sm",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">${isSelf ? "Seu salário" : `Salário de ${esc(member.name)}`}</h2>
          <p class="modal-sub">O valor vale apenas para ${esc(capitalize(formatMonthFull(state.month)))}.</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <form id="salary-form" class="form" novalidate>
          ${formErrorHtml()}
          <div class="field">
            <label class="field-label" for="salary-amount">Valor recebido</label>
            <input id="salary-amount" name="amount" class="input-currency" type="text"
                   inputmode="numeric" placeholder="R$ 0,00" autofocus>
            <span class="field-hint">Deixe em branco ou R$ 0,00 para indicar que ainda não recebeu.</span>
          </div>
        </form>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost btn-auto" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary" form="salary-form" data-submit>${icon("check")}Salvar</button>
      </div>`,
    onMount(modal, close) {
      const form = modal.querySelector("#salary-form");
      const input = form.querySelector('[name="amount"]');
      setupCurrencyInput(input, current);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        hideFormError(form);
        const amount = getCurrencyCents(input);
        const submit = modal.querySelector("[data-submit]");
        setButtonLoading(submit, true);
        try {
          await api.setSalary({
            user_id: member.user_id || member.id,
            month: state.month,
            amount_cents: amount,
          });
          close();
          toast("Salário atualizado.");
          await state.refresh();
        } catch (error) {
          showFormError(form, error.message || "Não foi possível salvar.");
          setButtonLoading(submit, false);
        }
      });
    },
  });
  return entry;
}

/* --------------------------------------------------------------- perfil */
export function openProfile() {
  const entry = openModal({
    label: "Editar perfil",
    size: "modal-sm",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">Seu perfil</h2>
          <p class="modal-sub">O nome aparece para a outra pessoa do painel.</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">
        <form id="profile-form" class="form" novalidate>
          ${formErrorHtml()}
          <div class="field">
            <label class="field-label" for="profile-name">Nome</label>
            <input id="profile-name" name="name" type="text" maxlength="60"
                   value="${esc(state.me.user.name)}" autofocus>
          </div>
          <div class="field">
            <label class="field-label" for="profile-email">E-mail</label>
            <input id="profile-email" type="email" value="${esc(state.me.user.email)}" disabled>
            <span class="field-hint">O e-mail de acesso não pode ser alterado por aqui.</span>
          </div>
        </form>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn btn-ghost btn-auto" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary" form="profile-form" data-submit>${icon("check")}Salvar</button>
      </div>`,
    onMount(modal, close) {
      const form = modal.querySelector("#profile-form");
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        hideFormError(form);
        const name = form.querySelector('[name="name"]').value.trim();
        if (name.length < 2) {
          markInvalid(form.querySelector('[name="name"]'));
          showFormError(form, "Informe seu nome.");
          return;
        }
        const submit = modal.querySelector("[data-submit]");
        setButtonLoading(submit, true);
        try {
          const payload = await api.updateProfile({ name });
          state.me = payload;
          state.user = payload.user;
          state.members = payload.members;
          close();
          toast("Perfil atualizado.");
          await state.onMeUpdated();
        } catch (error) {
          showFormError(form, error.message || "Não foi possível salvar.");
          setButtonLoading(submit, false);
        }
      });
    },
  });
  return entry;
}

/* --------------------------------------------------------------- convite */
function inviteLink() {
  return `${window.location.origin}/?convite=${state.me.household.invite_code}`;
}

function inviteBody() {
  const isFull = state.members.length >= 2;
  return `
    <div class="onboarding-hero">
      <span class="onboarding-mark">${icon(isFull ? "check" : "user-plus")}</span>
      <h3>${isFull ? "Painel completo" : "Convide sua pessoa"}</h3>
      <p>${isFull
        ? "As duas pessoas já estão neste painel. Cada uma entra com o próprio e-mail e vê os mesmos dados."
        : "Envie o código ou o link. A outra pessoa cria o próprio acesso e passa a dividir este painel."}</p>
    </div>
    ${isFull
      ? ""
      : `<div class="invite-code-box">
           <span>Código do convite</span>
           <strong>${esc(state.me.household.invite_code)}</strong>
         </div>
         <div class="onboarding-link">${esc(inviteLink())}</div>
         <div class="onboarding-actions">
           <button type="button" class="btn btn-ghost btn-sm" data-copy-code>${icon("copy")}Copiar código</button>
           <button type="button" class="btn btn-ghost btn-sm" data-copy-link>${icon("link")}Copiar link</button>
         </div>`}`;
}

export function openInvite() {
  return openModal({
    label: "Convite do painel",
    size: "modal-sm",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">${state.members.length >= 2 ? "Painel a dois" : "Convite do painel"}</h2>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">${inviteBody()}</div>
      <div class="modal-foot">
        <button type="button" class="btn btn-primary" data-close>Entendi</button>
      </div>`,
    onMount(modal) {
      modal.querySelector("[data-copy-code]")?.addEventListener("click", async () => {
        const ok = await copyText(state.me.household.invite_code);
        toast(ok ? "Código copiado." : "Não foi possível copiar.", ok ? "success" : "error");
      });
      modal.querySelector("[data-copy-link]")?.addEventListener("click", async () => {
        const ok = await copyText(inviteLink());
        toast(ok ? "Link copiado." : "Não foi possível copiar.", ok ? "success" : "error");
      });
    },
  });
}

export function openOnboarding(payload) {
  state.me = payload;
  state.user = payload.user;
  state.members = payload.members;
  return openModal({
    label: "Painel criado",
    size: "modal-sm",
    html: `
      <div class="modal-head">
        <div class="modal-head-main">
          <h2 class="modal-title">Tudo pronto!</h2>
          <p class="modal-sub">Seu painel foi criado com sucesso.</p>
        </div>
        <button type="button" class="modal-close" data-close aria-label="Fechar">${icon("close")}</button>
      </div>
      <div class="modal-body">${inviteBody()}</div>
      <div class="modal-foot">
        <button type="button" class="btn btn-primary" data-close>${icon("arrow-right")}Ir para o painel</button>
      </div>`,
    onMount(modal) {
      modal.querySelector("[data-copy-code]")?.addEventListener("click", async () => {
        const ok = await copyText(state.me.household.invite_code);
        toast(ok ? "Código copiado." : "Não foi possível copiar.", ok ? "success" : "error");
      });
      modal.querySelector("[data-copy-link]")?.addEventListener("click", async () => {
        const ok = await copyText(inviteLink());
        toast(ok ? "Link copiado." : "Não foi possível copiar.", ok ? "success" : "error");
      });
    },
  });
}

export { CATEGORY_LIST, formatCents, monthAdd, categoryIcon };
