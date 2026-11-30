import { api } from "./api.js";
import { state, resetSession } from "./state.js";
import {
  capitalize,
  currentMonthLocal,
  esc,
  formatMonthFull,
  monthAdd,
} from "./format.js";
import {
  avatar,
  brandMark,
  closeAllModals,
  closeMonthPicker,
  copyText,
  errorView,
  icon,
  openMonthPicker,
  toast,
} from "./ui.js";
import {
  afterRender,
  categoriesView,
  dashboardView,
  monthsView,
  settingsView,
  skeletonView,
} from "./views.js";
import {
  openAddExpense,
  openEntryDetail,
  openInvite,
  openOnboarding,
  openProfile,
  openSalary,
} from "./forms.js";
import { mountAuth } from "./auth.js";

const app = () => document.getElementById("app");
const viewRoot = () => document.getElementById("view-root");

const PATHS = {
  dashboard: "painel",
  categories: "categorias",
  months: "meses",
  settings: "ajustes",
};
const VIEWS = {
  painel: "dashboard",
  dashboard: "dashboard",
  categorias: "categories",
  categories: "categories",
  meses: "months",
  months: "months",
  ajustes: "settings",
  settings: "settings",
};
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

let loadToken = 0;
let refreshTimer = null;
let eventSource = null;
let lastLoadAt = 0;

/* --------------------------------------------------------------- rotas */
function hashFor(view, month) {
  const path = PATHS[view] || "painel";
  if (view === "settings") return `#/${path}`;
  return `#/${path}?mes=${month}`;
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart = ""] = raw.split("?");
  const view = VIEWS[pathPart] || "dashboard";
  const params = new URLSearchParams(queryPart);
  const month = params.get("mes");
  return { view, month: month && MONTH_RE.test(month) ? month : null };
}

function navigate(view, month) {
  if (!state.me) return;
  if (month) state.month = month;
  closeMonthPicker();
  const hash = hashFor(view, state.month);
  if (location.hash === hash) {
    applyRoute();
    return;
  }
  location.hash = hash;
}

function applyRoute() {
  if (!state.me) return;
  const route = parseHash();
  const changed = route.view !== state.view;
  state.view = route.view;
  if (route.month) state.month = route.month;
  updateNav();
  if (changed) prepareView();
  loadView();
}

function prepareView() {
  const root = viewRoot();
  if (root) root.innerHTML = skeletonView(state.view);
}

/* --------------------------------------------------------------- shell */
function navLink(view, iconName, label) {
  const active = state.view === view;
  return `<a class="nav-link${active ? " is-active" : ""}" href="#/${PATHS[view] || "painel"}"
             data-nav-view="${view}"${active ? ' aria-current="page"' : ""}>
            ${icon(iconName)}<span>${label}</span>
          </a>`;
}

function bottomLink(view, iconName, label) {
  const active = state.view === view;
  return `<a class="bottom-link${active ? " is-active" : ""}" href="#/${PATHS[view] || "painel"}"
             data-nav-view="${view}"${active ? ' aria-current="page"' : ""}>
            ${icon(iconName)}<span>${label}</span>
          </a>`;
}

function syncMarkup() {
  return `<div class="sync-status is-live" data-sync>
            <span class="sync-dot"></span>
            <span data-sync-label>Sincronizado</span>
          </div>`;
}

function renderShell() {
  const user = state.me?.user;
  if (!user) return;
  const household = state.me.household?.name || "Nosso painel";
  const root = app();
  root.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <a class="brand" href="#/painel" aria-label="Nosso Mês — início">
          ${brandMark()}
          <span class="brand-text">Nosso <em>Mês</em></span>
        </a>
        <nav class="side-nav" aria-label="Navegação principal">
          <span class="nav-label">Painel</span>
          ${navLink("dashboard", "home", "Nosso mês")}
          ${navLink("categories", "pie", "Categorias")}
          ${navLink("months", "calendar", "Comparativo")}
          ${navLink("settings", "settings", "Ajustes")}
        </nav>
        <div class="sidebar-bottom">
          ${syncMarkup()}
          <button type="button" class="user-card" data-action="open-settings" aria-label="Abrir ajustes do perfil">
            ${avatar(user)}
            <span class="user-card-text">
              <span class="user-card-name">${esc(user.name)}</span>
              <span class="user-card-email">${esc(household)}</span>
            </span>
            ${icon("chevron-right", "icon-sm")}
          </button>
        </div>
      </aside>

      <div class="app-main">
        <header class="mobile-topbar">
          <a class="brand" href="#/painel" aria-label="Nosso Mês — início">
            ${brandMark()}
            <span class="brand-text">Nosso <em>Mês</em></span>
          </a>
          <div class="mobile-topbar-right">
            <span class="mobile-sync" data-mobile-sync aria-hidden="true"></span>
            <button type="button" class="mobile-user" data-action="open-settings" aria-label="Abrir ajustes">
              ${avatar(user)}
            </button>
          </div>
        </header>

        <main class="main" id="conteudo">
          <div id="view-root"></div>
        </main>

        <button type="button" class="fab-add" data-action="add-expense" aria-label="Cadastrar despesa">
          ${icon("plus")}
        </button>

        <nav class="bottom-nav" aria-label="Navegação">
          ${bottomLink("dashboard", "home", "Nosso mês")}
          ${bottomLink("categories", "pie", "Categorias")}
          ${bottomLink("months", "calendar", "Meses")}
          ${bottomLink("settings", "settings", "Ajustes")}
        </nav>
      </div>
    </div>`;
  setSync(state.sync);
}

function updateNav() {
  document.querySelectorAll("[data-nav-view]").forEach((link) => {
    const active = link.dataset.navView === state.view;
    link.classList.toggle("is-active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

/* --------------------------------------------------------------- dados */
async function loadView(showSkeleton = false) {
  if (!state.me) return;
  const root = viewRoot();
  if (!root) return;
  const token = ++loadToken;
  const hasData = state.view === "dashboard"
    ? state.dashboard
    : state.view === "categories"
      ? state.categoryData
      : state.view === "months"
        ? state.overview
        : true;

  if (showSkeleton || !hasData) {
    root.innerHTML = skeletonView(state.view);
  } else {
    root.setAttribute("aria-busy", "true");
  }

  try {
    if (state.view === "dashboard") {
      state.dashboard = await api.dashboard(state.month);
    } else if (state.view === "categories") {
      state.categoryData = await api.categories(state.month);
    } else if (state.view === "months") {
      state.overview = await api.overview(state.month, 12);
    }
    if (token !== loadToken) return;
    lastLoadAt = Date.now();
    renderView();
  } catch (error) {
    if (token !== loadToken) return;
    if (error.status === 401) {
      handleUnauthorized();
      return;
    }
    root.innerHTML = errorView(
      error.message || "Não foi possível carregar os dados.",
      error.status === 0 ? "Confira sua conexão e tente de novo." : "",
    );
  } finally {
    root.removeAttribute("aria-busy");
  }
}

function renderView() {
  const root = viewRoot();
  if (!root) return;
  let html = "";
  if (state.view === "dashboard") {
    html = state.dashboard ? dashboardView(state.dashboard) : skeletonView("dashboard");
  } else if (state.view === "categories") {
    html = state.categoryData ? categoriesView(state.categoryData) : skeletonView("categories");
  } else if (state.view === "months") {
    html = state.overview ? monthsView(state.overview) : skeletonView("months");
  } else if (state.view === "settings") {
    html = state.me ? settingsView() : skeletonView("settings");
  }
  root.innerHTML = html;
  updateNav();
  afterRender(state.view);
  const titles = {
    dashboard: "Nosso mês · finanças a dois",
    categories: "Categorias",
    months: "Comparativo",
    settings: "Ajustes",
  };
  document.title = state.view === "dashboard"
    ? titles.dashboard
    : `${titles[state.view] || "Painel"} · Nosso Mês`;
  updateFab();
}

function updateFab() {
  const fab = document.querySelector(".fab-add");
  if (!fab) return;
  const anchor = document.querySelector(".add-expense");
  if (!anchor) {
    fab.classList.remove("is-visible");
    return;
  }
  const rect = anchor.getBoundingClientRect();
  const visible = rect.bottom > 0 && rect.top < window.innerHeight;
  fab.classList.toggle("is-visible", !visible);
}

/* --------------------------------------------------------------- sync */
function setSync(status) {
  state.sync = status;
  const labels = {
    live: "Sincronizado ao vivo",
    connecting: "Conectando…",
    reconnecting: "Reconectando…",
    offline: "Sem conexão",
  };
  document.querySelectorAll("[data-sync]").forEach((element) => {
    element.classList.toggle("is-live", status === "live");
    element.classList.toggle("is-offline", status === "offline");
    element.classList.toggle("is-reconnecting", status === "reconnecting");
    const label = element.querySelector("[data-sync-label]");
    if (label) label.textContent = labels[status] || "Sincronizado";
  });
  document.querySelectorAll("[data-mobile-sync]").forEach((element) => {
    element.classList.toggle("is-offline", status === "offline");
    element.classList.toggle("is-reconnecting", status === "reconnecting");
    element.title = labels[status] || "";
  });
}

function connectSSE() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  setSync("connecting");
  try {
    eventSource = new EventSource("/api/events");
  } catch {
    setSync("offline");
    return;
  }

  eventSource.addEventListener("ready", () => {
    setSync("live");
    scheduleRefresh();
  });

  eventSource.addEventListener("update", (event) => {
    let data = null;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (data.actor_id && data.actor_id !== state.user?.id && data.actor_name) {
      toast(`${data.actor_name} ${data.action}.`, "info", "sync");
    }
    scheduleRefresh();
  });

  eventSource.onopen = () => setSync("live");
  eventSource.onerror = () => {
    setSync(navigator.onLine ? "reconnecting" : "offline");
  };
}

function disconnectSSE() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (state.me && document.visibilityState !== "hidden") loadView();
  }, 120);
}

/* --------------------------------------------------------------- auth */
async function handleAuthed(payload) {
  state.me = payload;
  state.user = payload.user;
  state.household = payload.household;
  state.members = payload.members || [];
  state.categories = payload.categories || [];

  const url = new URL(location.href);
  if (url.searchParams.has("convite")) {
    url.searchParams.delete("convite");
    history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
  state.inviteCode = null;
  state.inviteInfo = null;
  state.inviteError = false;

  const route = parseHash();
  const forceDashboard = payload.onboarding === "created";
  state.view = forceDashboard ? "dashboard" : route.view;
  state.month = route.month || state.meta.current_month || currentMonthLocal();
  if (!location.hash || forceDashboard) {
    history.replaceState(null, "", hashFor(state.view, state.month));
  }

  renderShell();
  await loadView(true);
  connectSSE();

  if (payload.onboarding === "created") openOnboarding(payload);
  else if (payload.onboarding === "joined") {
    toast(`Bem-vindo(a) ao painel ${payload.household.name}.`);
  }
}

function handleUnauthorized() {
  const hadSession = Boolean(state.me);
  disconnectSSE();
  closeMonthPicker();
  closeAllModals();
  resetSession();
  state.authMode = "login";
  mountAuth();
  if (hadSession) toast("Sua sessão expirou. Entre novamente.", "info", "lock");
}

async function doLogout() {
  try {
    await api.logout();
  } catch {
    /* encerra localmente de qualquer forma */
  }
  disconnectSSE();
  closeMonthPicker();
  closeAllModals();
  resetSession();
  state.authMode = "login";
  history.replaceState(null, "", location.pathname);
  mountAuth();
  toast("Você saiu da conta.");
}

/* --------------------------------------------------------------- ações */
async function toggleEntry(button) {
  const id = Number(button.dataset.entryId);
  const status = button.dataset.status;
  const next = status === "realizado" ? "previsto" : "realizado";
  button.disabled = true;
  try {
    await api.setEntryStatus(id, next);
    toast(next === "realizado" ? "Marcado como realizado." : "Voltou para previsto.");
    await loadView();
  } catch (error) {
    button.disabled = false;
    toast(error.message || "Não foi possível atualizar.", "error");
  }
}

async function copyInvite(link) {
  const text = link
    ? `${window.location.origin}/?convite=${state.me.household.invite_code}`
    : state.me.household.invite_code;
  const ok = await copyText(text);
  toast(ok ? (link ? "Link copiado." : "Código copiado.") : "Não foi possível copiar.", ok ? "success" : "error");
}

async function handleAction(event) {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  const action = trigger.dataset.action;

  if (action === "month-step") {
    const step = Number(trigger.dataset.step) || 0;
    changeMonth(monthAdd(state.month, step));
    return;
  }

  if (action === "open-month-picker") {
    event.preventDefault();
    openMonthPicker(trigger, state.month, (month) => changeMonth(month));
    return;
  }

  if (action === "add-expense") {
    event.preventDefault();
    openAddExpense();
    return;
  }

  if (action === "edit-salary") {
    event.preventDefault();
    openSalary(Number(trigger.dataset.userId));
    return;
  }

  if (action === "open-invite") {
    event.preventDefault();
    openInvite();
    return;
  }

  if (action === "open-entry") {
    event.preventDefault();
    openEntryDetail(Number(trigger.dataset.entryId), Number(trigger.dataset.templateId));
    return;
  }

  if (action === "toggle-entry") {
    event.preventDefault();
    await toggleEntry(trigger);
    return;
  }

  if (action === "filter") {
    event.preventDefault();
    state.entryFilter = trigger.dataset.filter || "all";
    renderView();
    return;
  }

  if (action === "open-month") {
    event.preventDefault();
    navigate("dashboard", trigger.dataset.month);
    return;
  }

  if (action === "open-settings") {
    event.preventDefault();
    navigate("settings");
    return;
  }

  if (action === "edit-profile") {
    event.preventDefault();
    openProfile();
    return;
  }

  if (action === "logout") {
    event.preventDefault();
    await doLogout();
    return;
  }

  if (action === "copy-code") {
    event.preventDefault();
    await copyInvite(false);
    return;
  }

  if (action === "copy-link") {
    event.preventDefault();
    await copyInvite(true);
    return;
  }

  if (action === "retry") {
    event.preventDefault();
    if (state.me) loadView(true);
    else location.reload();
  }
}

function changeMonth(month) {
  state.month = month;
  closeMonthPicker();
  if (state.view === "settings") {
    state.view = "dashboard";
    location.hash = hashFor("dashboard", month);
    return;
  }
  history.replaceState(null, "", hashFor(state.view, month));
  prependMonthAnimation();
  loadView();
}

function prependMonthAnimation() {
  const root = viewRoot();
  if (!root) return;
  root.classList.remove("month-changing");
  void root.offsetWidth;
  root.classList.add("month-changing");
}

/* --------------------------------------------------------------- boot */
function bindGlobal() {
  document.addEventListener("click", handleAction);

  window.addEventListener("hashchange", applyRoute);

  window.addEventListener("scroll", updateFab, { passive: true });
  window.addEventListener("resize", updateFab);

  window.addEventListener("app:unauthorized", handleUnauthorized);

  window.addEventListener("online", () => {
    setSync("reconnecting");
    if (state.me) connectSSE();
  });

  window.addEventListener("offline", () => setSync("offline"));

  document.addEventListener("visibilitychange", () => {
    if (!state.me || document.visibilityState !== "visible") return;
    if (Date.now() - lastLoadAt > 15000) loadView();
    if (!eventSource) connectSSE();
  });
}

async function boot() {
  bindGlobal();

  state.onAuthed = handleAuthed;
  state.refresh = () => loadView();
  state.onMeUpdated = async () => {
    renderShell();
    renderView();
    await loadView();
  };
  state.openSettings = () => navigate("settings");

  const params = new URLSearchParams(location.search);
  const invite = params.get("convite");
  if (invite) state.inviteCode = invite.trim().toUpperCase();

  try {
    state.meta = await api.meta();
  } catch {
    state.meta = {
      current_month: currentMonthLocal(),
      demo_available: false,
    };
  }

  const route = parseHash();
  state.view = route.view;
  state.month = route.month || state.meta.current_month || currentMonthLocal();
  if (!location.hash) history.replaceState(null, "", hashFor(state.view, state.month));

  try {
    const me = await api.me();
    await handleAuthed(me);
  } catch (error) {
    if (error.status === 401) {
      mountAuth();
      return;
    }
    const root = app();
    root.innerHTML = `<main class="main"><div class="view">${errorView(
      error.message || "Não foi possível abrir o painel.",
      "Confira se o servidor está rodando e tente de novo.",
    )}</div></main>`;
    state.me = null;
  }
}

boot();
