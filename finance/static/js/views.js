import { state } from "./state.js";
import {
  CATEGORY_META,
  PAYMENT_LABELS,
  capitalize,
  categoryMeta,
  esc,
  formatCents,
  formatDateBR,
  formatMonthFull,
  formatSignedNumber,
  monthAbbr,
  plural,
} from "./format.js";
import {
  animateSignedCents,
  avatar,
  categoryIcon,
  emptyIllustration,
  icon,
  monthPickerMarkup,
} from "./ui.js";

function pageHead(title, subtitle, month) {
  const household = state.household?.name || "Painel compartilhado";
  return `
    <header class="page-head">
      <div class="page-head-copy">
        <div class="eyebrow"><span class="dot"></span>${esc(household)}</div>
        <h1>${title}</h1>
        <p class="page-sub">${subtitle}</p>
      </div>
      ${month ? monthPickerMarkup(month) : ""}
    </header>`;
}

function salaryCard(member, month) {
  const salary = Number(member.salary_cents) || 0;
  const empty = salary <= 0;
  const isSelf = member.user_id === state.user?.id;
  const short = monthAbbr(month);
  return `
    <article class="salary-card${empty ? " is-empty" : ""}">
      <div class="salary-top">
        ${avatar({ name: member.name, accent: member.accent })}
        <div class="salary-person">
          <div class="salary-name">${esc(member.name)}</div>
          <div class="salary-caption">${isSelf ? "Seu salário" : "Salário"} · ${short.label}/${short.year}</div>
        </div>
        <button type="button" class="salary-edit" data-action="edit-salary" data-user-id="${member.user_id}"
                aria-label="Editar salário de ${esc(member.name)}">
          ${icon("edit")}
        </button>
      </div>
      <div>
        ${empty
          ? `<div class="salary-amount is-empty">Ainda não informado</div>
             <button type="button" class="salary-empty-action" data-action="edit-salary" data-user-id="${member.user_id}">
               ${icon("plus")}Adicionar salário
             </button>`
          : `<div class="salary-amount">${formatCents(salary)}</div>`}
      </div>
    </article>`;
}

function partnerPlaceholder() {
  return `
    <article class="salary-card is-empty">
      <div class="salary-top">
        <span class="avatar accent-ocean" aria-hidden="true">${icon("user-plus")}</span>
        <div class="salary-person">
          <div class="salary-name">Convide sua pessoa</div>
          <div class="salary-caption">O painel fica completo a dois</div>
        </div>
      </div>
      <button type="button" class="salary-empty-action" data-action="open-invite">
        ${icon("link")}Enviar convite
      </button>
    </article>`;
}

function expenseRow(entry) {
  const meta = categoryMeta(entry.category);
  const isInstallment = Number(entry.installment_total) > 1;
  const busy = state.busyEntries.has(entry.id);
  const isDone = entry.status === "realizado";
  const tags = [
    entry.kind === "fixed" ? '<span class="tag tag-fixed">Fixo</span>' : "",
    isInstallment
      ? `<span class="tag tag-installment">${entry.installment_index} de ${entry.installment_total}</span>`
      : "",
  ].join("");
  return `
    <div class="expense-row">
      <span class="expense-date">${formatDateBR(entry.due_date)}</span>
      ${categoryIcon(entry.category)}
      <button type="button" class="expense-body" data-action="open-entry" data-entry-id="${entry.id}"
              data-template-id="${entry.template_id}"
              aria-label="Ver detalhes de ${esc(entry.description)}">
        <span class="expense-title">${esc(entry.description)}${tags ? `<span class="expense-tags">${tags}</span>` : ""}</span>
        <span class="expense-meta">
          ${esc(meta.label)}<span class="sep"></span>${PAYMENT_LABELS[entry.payment_method] || ""}
          <span class="sep mobile-date-sep"></span><span class="mobile-date">${formatDateBR(entry.due_date)}</span>
        </span>
      </button>
      <span class="expense-amount">${formatCents(entry.amount_cents)}</span>
      <button type="button" class="status-btn ${isDone ? "is-realizado" : "is-previsto"}"
              data-action="toggle-entry" data-entry-id="${entry.id}" data-status="${entry.status}"
              aria-pressed="${isDone}" ${busy ? "disabled" : ""}
              title="${isDone ? "Marcar como previsto" : "Marcar como realizado"}"
              aria-label="${isDone ? "Marcar como previsto" : "Marcar como realizado"}: ${esc(entry.description)}">
        ${icon(isDone ? "check" : "clock")}${isDone ? "Realizado" : "Previsto"}
      </button>
    </div>`;
}

export function dashboardView(data) {
  const month = data.month;
  const income = data.income_cents;
  const total = data.total_expenses_cents;
  const free = data.free_cents;
  const negative = free < 0;
  const noIncome = income <= 0;
  const percent = income > 0 ? Math.round((total / income) * 100) : total > 0 ? 100 : 0;
  const width = Math.min(Math.max(percent, 0), 100);
  const monthName = capitalize(formatMonthFull(month));
  const shortMonth = monthAbbr(month);
  const hasPartner = state.members.length >= 2;

  let badge = "Sobrou";
  if (negative) badge = noIncome ? "Sem renda" : "Acima da renda";
  else if (free === 0) badge = "Zerado";

  let caption;
  if (noIncome && total > 0) {
    caption = `Ainda não há renda informada neste mês. As despesas somam <strong>${formatCents(total)}</strong>.`;
  } else if (noIncome) {
    caption = "Informem os salários para descobrir quanto sobra neste mês.";
  } else if (negative) {
    caption = `As despesas passaram da renda em <strong>${formatCents(Math.abs(free))}</strong>. Vale revisar o que ainda está previsto.`;
  } else {
    caption = `Sobrou <strong>${formatCents(free)}</strong> depois de todas as despesas do mês, incluindo as previstas.`;
  }

  const filter = state.entryFilter;
  const filtered = data.expenses.filter((entry) => {
    if (filter === "previsto") return entry.status === "previsto";
    if (filter === "realizado") return entry.status === "realizado";
    return true;
  });

  let listContent;
  if (!data.expenses.length) {
    listContent = `
      <div class="empty-state">
        ${emptyIllustration()}
        <h3>Nenhuma despesa neste mês</h3>
        <p>Comecem registrando os gastos fixos e as compras de ${esc(monthName.toLowerCase())}.</p>
        <button type="button" class="btn btn-accent" data-action="add-expense">${icon("plus")}Cadastrar despesa</button>
      </div>`;
  } else if (!filtered.length) {
    listContent = `<div class="list-empty">Nenhum lançamento com esse status neste mês.</div>`;
  } else {
    listContent = filtered.map(expenseRow).join("");
  }

  return `
    <div class="view view-animate" data-view="dashboard">
      ${pageHead("O mês de <em>vocês</em>", "Tudo o que entra, sai e sobra — no mesmo lugar.", month)}

      <section aria-labelledby="salarios-titulo">
        <div class="section-head">
          <div>
            <h2 id="salarios-titulo">Salários de ${esc(shortMonth.label)} de ${month.slice(0, 4)}</h2>
            <p>Cada valor vale só para este mês.</p>
          </div>
          <div class="income-pill"><span>Renda total</span><strong>${formatCents(income)}</strong></div>
        </div>
        <div class="salaries-row">
          <div class="salary-cards">
            ${data.members.map((member) => salaryCard(member, month)).join("")}
            ${hasPartner ? "" : partnerPlaceholder()}
          </div>
          <button type="button" class="add-expense" data-action="add-expense" aria-label="Cadastrar despesa">
            <span class="add-expense-icon">${icon("plus")}</span>
            <span class="add-expense-text">
              <strong>Cadastrar despesa</strong>
              <span>Fixa, única ou parcelada</span>
            </span>
          </button>
        </div>
      </section>

      <section class="free-card${negative ? " is-negative" : ""}" aria-labelledby="livre-titulo">
        <div class="free-head">
          <div class="free-label" id="livre-titulo">${icon("wallet")}Dinheiro livre em ${esc(shortMonth.label)}</div>
          <span class="free-badge">${badge}</span>
        </div>
        <div class="free-value">
          <span class="free-currency">R$</span>
          <span class="free-number" data-free-number="${free}">${formatSignedNumber(free)}</span>
        </div>
        <p class="free-caption">${caption}</p>
        <div class="free-foot">
          <div>
            <div class="free-bar" role="img" aria-label="${percent}% da renda comprometida com despesas">
              <span style="width:${width}%"></span>
            </div>
            <div class="free-progress-labels">
              <span>Comprometido <strong>${formatCents(total)}</strong></span>
              <span>${income > 0 ? `${percent}% da renda` : "Sem renda informada"}</span>
            </div>
          </div>
          <div class="free-stats">
            <div class="free-stat">
              <span>Despesas do mês</span>
              <strong>${formatCents(total)}</strong>
            </div>
            <div class="free-stat">
              <span>Ainda previsto</span>
              <strong>${formatCents(data.forecast_cents)}</strong>
            </div>
          </div>
        </div>
      </section>

      <section class="expenses-card" aria-labelledby="despesas-titulo">
        <div class="expenses-head">
          <div>
            <h2 id="despesas-titulo">Despesas de ${esc(shortMonth.label)}</h2>
            <p>${plural(data.expense_count, "lançamento", "lançamentos")} · ${data.forecast_count} ${data.forecast_count === 1 ? "previsto" : "previstos"}</p>
          </div>
          <div class="expense-total">
            <span>Total do mês</span>
            <strong>${formatCents(total)}</strong>
          </div>
        </div>
        <div class="filters" role="group" aria-label="Filtrar despesas">
          <button type="button" class="filter-chip${filter === "all" ? " is-active" : ""}" data-action="filter" data-filter="all">Todas <span>${data.expense_count}</span></button>
          <button type="button" class="filter-chip${filter === "previsto" ? " is-active" : ""}" data-action="filter" data-filter="previsto">Previstas <span>${data.forecast_count}</span></button>
          <button type="button" class="filter-chip${filter === "realizado" ? " is-active" : ""}" data-action="filter" data-filter="realizado">Realizadas <span>${data.realized_count}</span></button>
        </div>
        <div class="expense-list">${listContent}</div>
      </section>
    </div>`;
}

export function categoriesView(data) {
  const total = data.total_cents;
  const rows = data.categories || [];
  const radius = 76;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = rows.map((row) => {
    const meta = categoryMeta(row.category);
    const fraction = total > 0 ? row.total_cents / total : 0;
    const dash = Math.max(fraction * circumference - 2.5, 0);
    const element = `<circle class="donut-segment" cx="100" cy="100" r="${radius}"
      stroke="${meta.color}" stroke-dasharray="${dash} ${circumference - dash}"
      stroke-dashoffset="${-offset}"></circle>`;
    offset += fraction * circumference;
    return element;
  }).join("");

  const best = rows[0];
  const monthName = capitalize(formatMonthFull(data.month));

  return `
    <div class="view view-animate" data-view="categories">
      ${pageHead("Para onde vai o <em>dinheiro</em>", "A distribuição de cada real gasto no mês.", data.month)}

      <div class="category-layout">
        <section class="donut-card" aria-labelledby="categoria-total">
          <div class="donut-card-head">
            <div>
              <h2 id="categoria-total">Gastos por categoria</h2>
              <p>${esc(monthName)} · inclui previstas</p>
            </div>
          </div>
          <div class="donut-wrap">
            <svg class="donut-svg" viewBox="0 0 200 200" role="img" aria-label="Gráfico de gastos por categoria">
              <circle class="donut-track" cx="100" cy="100" r="${radius}"></circle>
              ${segments}
            </svg>
            <div class="donut-center">
              <span>Total do mês</span>
              <strong>${formatCents(total)}</strong>
              <small>${plural(data.categories.reduce((sum, row) => sum + row.count, 0), "lançamento", "lançamentos")}</small>
            </div>
          </div>
          ${best
            ? `<div class="donut-best">
                 ${categoryIcon(best.category)}
                 <div class="donut-best-text">
                   <span>Maior categoria</span>
                   <strong>${esc(best.label)}</strong>
                 </div>
                 <strong>${best.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</strong>
               </div>`
            : ""}
        </section>

        <section class="cat-list-card" aria-labelledby="categoria-lista">
          <div class="cat-list-head">
            <div>
              <h2 id="categoria-lista">Cada categoria</h2>
              <p>Os valores do mês, do maior para o menor.</p>
            </div>
          </div>
          ${rows.length
            ? `<div class="cat-list">
                ${rows.map((row) => {
                  const meta = categoryMeta(row.category);
                  return `<div class="cat-row" style="--cat-ink:${meta.ink}">
                    <div class="cat-row-top">
                      ${categoryIcon(row.category)}
                      <div class="cat-row-name">
                        <strong>${esc(row.label)}</strong>
                        <span>${plural(row.count, "lançamento", "lançamentos")}</span>
                      </div>
                      <div class="cat-row-value">
                        <strong>${formatCents(row.total_cents)}</strong>
                        <span>${row.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%</span>
                      </div>
                    </div>
                    <div class="cat-progress"><span style="width:${Math.min(row.percent, 100)}%"></span></div>
                  </div>`;
                }).join("")}
               </div>`
            : `<div class="empty-state">
                 ${emptyIllustration()}
                 <h3>Sem gastos por categoria</h3>
                 <p>Assim que houver despesas em ${esc(monthName.toLowerCase())}, a divisão aparece aqui.</p>
                 <button type="button" class="btn btn-accent" data-action="add-expense">${icon("plus")}Cadastrar despesa</button>
               </div>`}
        </section>
      </div>
    </div>`;
}

export function monthsView(data) {
  const months = data.months || [];
  const max = Math.max(1, ...months.flatMap((month) => [month.income_cents, month.expenses_cents]));
  const totalCount = data.count;
  const current = state.meta.current_month;

  const chart = months.map((month) => {
    const abbr = monthAbbr(month.month);
    const incomeHeight = Math.max(month.income_cents > 0 ? 2 : 1, (month.income_cents / max) * 100);
    const expensesHeight = Math.max(month.expenses_cents > 0 ? 2 : 1, (month.expenses_cents / max) * 100);
    const freeLabel = formatCents(month.free_cents);
    return `
      <button type="button" class="bar-month${month.month === state.month ? " is-selected" : ""}"
              data-action="open-month" data-month="${month.month}"
              aria-label="Abrir os lançamentos de ${esc(formatMonthFull(month.month))}">
        <span class="bars-area">
          <span class="bar-tip">
            <strong>${esc(capitalize(formatMonthFull(month.month)))}</strong>
            Despesas: ${formatCents(month.expenses_cents)}<br>
            Renda: ${formatCents(month.income_cents)}<br>
            Livre: ${freeLabel}
          </span>
          <span class="bar bar-income" style="height:${incomeHeight}%"></span>
          <span class="bar bar-expense" style="height:${expensesHeight}%"></span>
        </span>
        <span class="bar-label">${abbr.label}<strong>${abbr.year}</strong></span>
      </button>`;
  }).join("");

  const rows = [...months].reverse().map((month) => {
    const freeClass = month.free_cents < 0 ? "is-negative" : "is-positive";
    const isCurrent = month.month === current;
    return `
      <button type="button" class="month-row" data-action="open-month" data-month="${month.month}">
        <span class="month-name">${isCurrent ? '<span class="current-dot" aria-label="Mês atual"></span>' : ""}${esc(capitalize(formatMonthFull(month.month)))}</span>
        <span class="month-figure is-income"><span>Renda</span><strong>${formatCents(month.income_cents)}</strong></span>
        <span class="month-figure is-expenses"><span>Despesas</span><strong>${formatCents(month.expenses_cents)}</strong></span>
        <span class="month-figure is-free"><span>Livre</span><strong class="${freeClass}">${formatCents(month.free_cents)}</strong></span>
        <span class="month-open">${icon("chevron-right")}</span>
      </button>`;
  }).join("");

  return `
    <div class="view view-animate" data-view="months">
      ${pageHead("Meses <em>lado a lado</em>", "Compare o ritmo de vocês e abra qualquer período.", state.month)}

      <div class="months-stats">
        <div class="stat-card">
          <span>Renda ${totalCount === 1 ? "no mês" : `nos ${totalCount} meses`}</span>
          <strong>${formatCents(data.total_income_cents)}</strong>
        </div>
        <div class="stat-card">
          <span>Despesas ${totalCount === 1 ? "no mês" : `nos ${totalCount} meses`}</span>
          <strong>${formatCents(data.total_expenses_cents)}</strong>
        </div>
        <div class="stat-card">
          <span>Média de despesas por mês</span>
          <strong>${formatCents(data.average_expenses_cents)}</strong>
        </div>
      </div>

      <section class="chart-card" aria-labelledby="comparativo-titulo">
        <div class="chart-head">
          <div>
            <h2 id="comparativo-titulo">Renda e despesas</h2>
            <p>${esc(capitalize(formatMonthFull(data.start)))} a ${esc(formatMonthFull(data.end))} · toque em um mês para abrir.</p>
          </div>
          <div class="chart-legend">
            <span><i></i>Despesas</span>
            <span><i class="legend-income"></i>Renda</span>
          </div>
        </div>
        <div class="chart-scroll">
          <div class="bar-chart">${chart}</div>
        </div>
      </section>

      <section class="months-card" aria-labelledby="periodos-titulo">
        <div class="months-card-head">
          <div>
            <h2 id="periodos-titulo">Lançamentos por período</h2>
            <p>Escolha um mês para consultar cada gasto.</p>
          </div>
        </div>
        ${rows || `<div class="list-empty">Nenhum período para mostrar.</div>`}
      </section>
    </div>`;
}

export function settingsView() {
  const me = state.me;
  if (!me) return "";
  const members = me.members || [];
  const code = me.household.invite_code;
  const link = `${window.location.origin}/?convite=${code}`;
  const isFull = members.length >= 2;
  const isDemo = members.every((member) => member.email.endsWith("@demo.com"));

  return `
    <div class="view view-animate" data-view="settings">
      ${pageHead("Tudo <em>combinado</em>", "O acesso, as pessoas e as regras do painel de vocês.", null)}

      <div class="settings-grid">
        <section class="settings-card" aria-labelledby="acesso-titulo">
          <h2 id="acesso-titulo">Seu acesso</h2>
          <p>Seu nome aparece para a outra pessoa do painel.</p>
          <div class="profile-row">
            ${avatar(state.user, "avatar-lg")}
            <div class="profile-row-main">
              <strong>${esc(me.user.name)}</strong>
              <span>${esc(me.user.email)}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-action="edit-profile">${icon("edit")}Editar</button>
          </div>
          <div class="settings-actions">
            <button type="button" class="btn btn-ghost" data-action="logout">${icon("logout")}Sair da conta</button>
          </div>
          <div class="settings-note" style="margin-top:13px">
            ${icon("lock")}<span>Sua sessão fica protegida por login. Só as contas vinculadas a este painel veem os dados.</span>
          </div>
          ${isDemo ? `<div class="demo-strip">${icon("sparkle")}<span>Você está no painel de demonstração. Sinta-se em casa para testar tudo.</span></div>` : ""}
        </section>

        <section class="settings-card" aria-labelledby="painel-titulo">
          <h2 id="painel-titulo">${esc(me.household.name)}</h2>
          <p>${isFull ? "As duas pessoas já estão aqui." : "Convide sua pessoa para dividir este painel."}</p>
          <div class="member-list">
            ${members.map((member) => `
              <div class="member-row">
                ${avatar(member, "avatar-sm")}
                <div class="member-row-main">
                  <strong>${esc(member.name)}</strong>
                  <span>${esc(member.email)}</span>
                </div>
                ${member.is_self ? '<span class="member-you">Você</span>' : ""}
              </div>`).join("")}
          </div>
          ${isFull
            ? `<div class="settings-note" style="margin-top:14px">${icon("check")}<span>Painel completo com duas pessoas. Cada uma entra pelo próprio e-mail e vê as mesmas informações.</span></div>`
            : `<div class="invite-box">
                 <div class="invite-box-head">
                   ${icon("user-plus")}
                   <div><strong>Convite do painel</strong><span>A outra pessoa cria o próprio acesso com este código.</span></div>
                 </div>
                 <div class="invite-code">${esc(code)}</div>
                 <div class="invite-actions">
                   <button type="button" class="btn btn-ghost btn-sm" data-action="copy-code">${icon("copy")}Copiar código</button>
                   <button type="button" class="btn btn-ghost btn-sm" data-action="copy-link">${icon("link")}Copiar link</button>
                 </div>
               </div>`}
        </section>

        <section class="settings-card settings-formula" aria-labelledby="regras-titulo">
          <h2 id="regras-titulo">Como o dinheiro livre é calculado</h2>
          <p>A conta é simples e transparente — e inclui o que ainda está previsto.</p>
          <div class="formula">
            <div class="formula-row"><span class="num-badge">1</span><span><strong>Somamos os salários</strong> de cada pessoa no mês selecionado.</span></div>
            <div class="formula-row"><span class="num-badge">2</span><span><strong>Somamos todas as despesas do mês</strong>, realizadas e previstas, incluindo a parcela de cada compra parcelada.</span></div>
            <div class="formula-row"><span class="num-badge">3</span><span><strong>Subtraímos as despesas da renda.</strong> O resultado é o dinheiro livre do casal.</span></div>
          </div>
          <div class="settings-note" style="margin-top:15px">
            ${icon("info")}<span>Gastos fixos entram automaticamente todo mês. Em meses sem o dia escolhido, usamos o último dia do mês.</span>
          </div>
        </section>
      </div>
    </div>`;
}

export function skeletonView(view) {
  if (view === "settings") {
    return `<div class="view"><div class="loading-wrap"><div class="skeleton loading-list" style="margin-top:20px"></div></div></div>`;
  }
  if (view === "categories") {
    return `
      <div class="view">
        <div class="loading-wrap">
          <div class="skeleton skeleton-line" style="width:180px;height:14px"></div>
          <div class="skeleton skeleton-line" style="width:320px;height:36px;margin-bottom:10px"></div>
          <div class="loading-cards" style="grid-template-columns:1fr 1fr">
            <div class="skeleton" style="min-height:360px;border-radius:30px"></div>
            <div class="skeleton" style="min-height:360px;border-radius:30px"></div>
          </div>
        </div>
      </div>`;
  }
  if (view === "months") {
    return `
      <div class="view">
        <div class="loading-wrap">
          <div class="skeleton skeleton-line" style="width:180px;height:14px"></div>
          <div class="skeleton skeleton-line" style="width:320px;height:36px;margin-bottom:10px"></div>
          <div class="loading-cards">
            <div class="skeleton skeleton-card"></div>
            <div class="skeleton skeleton-card"></div>
            <div class="skeleton skeleton-card"></div>
          </div>
          <div class="skeleton loading-list" style="min-height:250px;border-radius:30px"></div>
        </div>
      </div>`;
  }
  return `
    <div class="view">
      <div class="loading-wrap">
        <div class="skeleton skeleton-line" style="width:180px;height:14px"></div>
        <div class="skeleton skeleton-line" style="width:360px;height:38px;margin-bottom:10px"></div>
        <div class="loading-cards">
          <div class="skeleton skeleton-card"></div>
          <div class="skeleton skeleton-card"></div>
          <div class="skeleton skeleton-card"></div>
        </div>
        <div class="skeleton loading-hero"></div>
        <div class="skeleton loading-list"></div>
      </div>
    </div>`;
}

export function afterRender(view) {
  if (view !== "dashboard" || !state.dashboard) return;
  const freeElement = document.querySelector("[data-free-number]");
  if (!freeElement) return;
  const target = state.dashboard.free_cents;
  const sameMonth = state.lastFreeMonth === state.month;
  const from = sameMonth && state.lastFreeCents !== null ? state.lastFreeCents : 0;
  animateSignedCents(freeElement, from, target);
  state.lastFreeCents = target;
  state.lastFreeMonth = state.month;
}

export { CATEGORY_META, formatCents, formatMonthFull };
