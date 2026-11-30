import { state } from "./state.js";
import { api } from "./api.js";
import { esc } from "./format.js";
import { brandMark, icon, setButtonLoading, toast } from "./ui.js";

const app = () => document.getElementById("app");

function inviteBanner() {
  if (!state.inviteCode) return "";
  if (state.inviteError) {
    return `
      <div class="auth-invite-banner is-full">
        ${icon("alert")}
        <div><strong>Convite não encontrado</strong>Confira o código com quem enviou. Você ainda pode criar um painel novo.</div>
      </div>`;
  }
  if (!state.inviteInfo) return "";
  const info = state.inviteInfo;
  return `
    <div class="auth-invite-banner${info.full ? " is-full" : ""}">
      ${icon(info.full ? "alert" : "users")}
      <div>
        <strong>${info.full ? "Painel completo" : `Convite para ${esc(info.household_name)}`}</strong>
        ${info.full
          ? "Este painel já tem duas pessoas. Peça um novo convite ou crie outro painel."
          : "Ao criar seu acesso, você entra neste mesmo painel e passa a ver os mesmos dados."}
      </div>
    </div>`;
}

function loginForm() {
  return `
    <form class="auth-form" data-auth-form="login" novalidate autocomplete="on">
      <div class="auth-error" data-auth-error role="alert">${icon("alert")}<span></span></div>
      <div class="field">
        <label class="field-label" for="auth-email">E-mail</label>
        <input id="auth-email" name="email" type="email" inputmode="email" autocomplete="username"
               placeholder="voce@email.com" autofocus>
      </div>
      <div class="field">
        <label class="field-label" for="auth-password">Senha</label>
        <div class="password-wrap">
          <input id="auth-password" name="password" type="password" autocomplete="current-password"
                 placeholder="Sua senha">
          <button type="button" class="password-toggle" data-toggle-password aria-label="Mostrar senha">${icon("eye")}</button>
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block" data-submit>
        Entrar ${icon("arrow-right")}
      </button>
    </form>`;
}

function registerForm() {
  const joining = Boolean(state.inviteCode && state.inviteInfo && !state.inviteError);
  return `
    <form class="auth-form" data-auth-form="register" novalidate autocomplete="on">
      <div class="auth-error" data-auth-error role="alert">${icon("alert")}<span></span></div>
      <div class="field">
        <label class="field-label" for="auth-name">Seu nome</label>
        <input id="auth-name" name="name" type="text" maxlength="60" autocomplete="name"
               placeholder="Como quer ser chamado" autofocus>
      </div>
      <div class="field">
        <label class="field-label" for="auth-email">E-mail</label>
        <input id="auth-email" name="email" type="email" inputmode="email" autocomplete="username"
               placeholder="voce@email.com">
      </div>
      <div class="field">
        <label class="field-label" for="auth-password">Senha</label>
        <div class="password-wrap">
          <input id="auth-password" name="password" type="password" autocomplete="new-password"
                 placeholder="Mínimo de 8 caracteres">
          <button type="button" class="password-toggle" data-toggle-password aria-label="Mostrar senha">${icon("eye")}</button>
        </div>
        <span class="field-hint">${icon("lock")}Use pelo menos 8 caracteres.</span>
      </div>
      ${joining
        ? `<div class="field">
             <span class="field-label">Código do convite</span>
             <input type="text" value="${esc(state.inviteCode)}" disabled>
           </div>`
        : `<div class="field">
             <label class="field-label" for="auth-household">Nome do painel <span class="optional">opcional</span></label>
             <input id="auth-household" name="household_name" type="text" maxlength="60"
                    placeholder="Ex.: Casa da Ana &amp; Bruno">
           </div>`}
      <button type="submit" class="btn btn-primary btn-block" data-submit>
        ${joining ? "Entrar no painel" : "Criar nosso painel"} ${icon("arrow-right")}
      </button>
    </form>`;
}

function authMarkup() {
  const register = state.authMode === "register";
  return `
    <div class="auth-shell">
      <aside class="auth-visual">
        <a class="auth-brand" href="/" aria-label="Nosso Mês">
          ${brandMark()}
          <span class="brand-text">Nosso <em>Mês</em></span>
        </a>

        <div class="auth-visual-center">
          <span class="auth-kicker"><span class="dot"></span>Finanças a dois</span>
          <h1>O mês de vocês, <em>em equilíbrio.</em></h1>
          <p class="auth-visual-copy">
            Salários, gastos fixos, compras parceladas e o que sobra no fim do mês — tudo em um painel só de vocês.
          </p>
        </div>

        <div class="auth-preview">
          <div class="auth-preview-head">
            <span class="auth-preview-label">${icon("wallet")}Dinheiro livre em novembro</span>
            <span class="auth-preview-badge">Sobrou</span>
          </div>
          <div class="auth-preview-value">
            <small>R$</small>
            <strong>2.430,00</strong>
          </div>
          <div class="auth-preview-bar"><span></span></div>
          <div class="auth-preview-foot">
            <div class="auth-preview-note">
              <strong>61% da renda livre</strong>
              Depois de todas as despesas do mês
            </div>
            <div class="auth-preview-avatars">
              <span class="avatar accent-fern">A</span>
              <span class="avatar accent-clay">B</span>
            </div>
          </div>
        </div>

        <div class="auth-footnote">${icon("lock")}Seus dados ficam no seu próprio servidor, protegidos por login.</div>
      </aside>

      <main class="auth-panel">
        <div class="auth-card">
          <a class="auth-brand auth-mobile-brand" href="/" aria-label="Nosso Mês">
            ${brandMark()}
            <span class="brand-text">Nosso <em>Mês</em></span>
          </a>

          <div class="eyebrow"><span class="dot"></span>${register ? "Criar acesso" : "Bem-vindo de volta"}</div>
          <h2>${register ? "Comece o painel de vocês" : "Entrar no painel"}</h2>
          <p class="auth-sub">${register
            ? "Crie o painel e depois convide a outra pessoa para dividir os mesmos dados."
            : "Use seu e-mail e senha. Os dois acessos veem o mesmo painel."}</p>

          ${inviteBanner()}
          ${register ? registerForm() : loginForm()}

          <div class="auth-divider">ou</div>
          ${state.meta.demo_available
            ? `<button type="button" class="demo-btn" data-demo>
                 ${icon("sparkle")}Entrar no painel de demonstração
               </button>`
            : `<button type="button" class="demo-btn" data-mode="register">
                 ${icon("plus")}Criar um painel novo
               </button>`}

          <p class="auth-switch">
            ${register
              ? `Já tem acesso? <button type="button" class="link-button" data-mode="login">Entrar</button>`
              : `Ainda não tem acesso? <button type="button" class="link-button" data-mode="register">Criar conta</button>`}
          </p>

          <p class="auth-legal">${icon("info")}Um painel por casal · até duas pessoas · dados compartilhados em tempo real</p>
        </div>
      </main>
    </div>`;
}

function showError(form, message) {
  const box = form.querySelector("[data-auth-error]");
  if (!box) return;
  box.querySelector("span").textContent = message;
  box.classList.add("is-visible");
}

function clearError(form) {
  form.querySelector("[data-auth-error]")?.classList.remove("is-visible");
  form.querySelectorAll(".is-invalid").forEach((element) => element.classList.remove("is-invalid"));
}

function invalid(input) {
  input?.classList.add("is-invalid");
  input?.focus();
}

async function doDemo(button) {
  const email = "ana@demo.com";
  const password = "demo1234";
  setButtonLoading(button, true, "Entrando…");
  try {
    const payload = await api.login({ email, password });
    await state.onAuthed(payload);
  } catch (error) {
    toast(error.message || "A demonstração não está disponível.", "error");
    setButtonLoading(button, false);
  }
}

export async function mountAuth() {
  const root = app();
  if (!root) return;
  root.innerHTML = `<div class="auth-boot"><span class="spinner"></span><span>Abrindo o painel…</span></div>`;

  if (state.inviteCode && !state.inviteInfo && !state.inviteError) {
    try {
      state.inviteInfo = await api.invite(state.inviteCode);
    } catch {
      state.inviteError = true;
    }
  }

  root.innerHTML = authMarkup();
  const form = root.querySelector("[data-auth-form]");

  root.querySelectorAll("[data-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      state.authMode = button.dataset.mode;
      mountAuth();
    });
  });

  root.querySelector("[data-demo]")?.addEventListener("click", (event) => {
    doDemo(event.currentTarget);
  });

  root.querySelector("[data-toggle-password]")?.addEventListener("click", (event) => {
    const button = event.currentTarget;
    const input = form.querySelector('[name="password"]');
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.innerHTML = icon(show ? "eye-off" : "eye");
    button.setAttribute("aria-label", show ? "Ocultar senha" : "Mostrar senha");
    input.focus();
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError(form);

    const mode = form.dataset.authForm;
    const emailInput = form.querySelector('[name="email"]');
    const passwordInput = form.querySelector('[name="password"]');
    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      invalid(emailInput);
      showError(form, "Informe um e-mail válido.");
      return;
    }
    if (!password) {
      invalid(passwordInput);
      showError(form, "Informe sua senha.");
      return;
    }

    let payload;
    if (mode === "register") {
      const name = form.querySelector('[name="name"]').value.trim();
      if (name.length < 2) {
        invalid(form.querySelector('[name="name"]'));
        showError(form, "Informe seu nome.");
        return;
      }
      if (password.length < 8) {
        invalid(passwordInput);
        showError(form, "A senha precisa ter pelo menos 8 caracteres.");
        return;
      }
      if (state.inviteInfo?.full && state.inviteCode) {
        showError(form, "Este painel já está completo. Peça um novo convite.");
        return;
      }
      payload = { name, email, password };
      if (state.inviteCode && !state.inviteError) payload.invite_code = state.inviteCode;
      else {
        const household = form.querySelector('[name="household_name"]')?.value.trim();
        if (household) payload.household_name = household;
      }
    } else {
      payload = { email, password };
    }

    const submit = form.querySelector("[data-submit]");
    setButtonLoading(submit, true, mode === "register" ? "Criando…" : "Entrando…");
    try {
      const response = mode === "register" ? await api.register(payload) : await api.login(payload);
      await state.onAuthed(response);
    } catch (error) {
      showError(form, error.message || "Não foi possível continuar. Tente novamente.");
      setButtonLoading(submit, false);
      if (error.status === 409 && error.code === "email_taken") {
        emailInput.focus();
      }
    }
  });

  const autofocus = root.querySelector("[autofocus]");
  if (autofocus) requestAnimationFrame(() => autofocus.focus());
}
