// Formatação, categorias e utilidades de data/moeda.

export const CATEGORY_META = {
  mercado: { label: "Mercado", icon: "c-mercado", color: "#2f7d5b", bg: "#e6f2ea", ink: "#25664a" },
  roupas: { label: "Roupas", icon: "c-roupas", color: "#b4577a", bg: "#fbeaf0", ink: "#9a4467" },
  streaming: { label: "Streaming", icon: "c-streaming", color: "#6b5bd2", bg: "#eeecfb", ink: "#5949bd" },
  delivery: { label: "Delivery de Comida", icon: "c-delivery", color: "#c46a2d", bg: "#fcefe4", ink: "#a7561f" },
  telefone: { label: "Operadora de Telefone", icon: "c-telefone", color: "#3672b9", bg: "#e8f0fa", ink: "#2b5f9e" },
  internet: { label: "Operadora de Internet", icon: "c-internet", color: "#0e7c7b", bg: "#e2f4f3", ink: "#0b6766" },
  moradia: { label: "Moradia", icon: "c-moradia", color: "#9a6a2f", bg: "#f7eedd", ink: "#805622" },
  transporte: { label: "Transporte", icon: "c-transporte", color: "#52627a", bg: "#e9edf3", ink: "#435167" },
  saude: { label: "Saúde", icon: "c-saude", color: "#c0493b", bg: "#fbe9e7", ink: "#a53a2d" },
  educacao: { label: "Educação", icon: "c-educacao", color: "#5163c4", bg: "#eaedfb", ink: "#4050a8" },
  lazer: { label: "Lazer", icon: "c-lazer", color: "#b58a16", bg: "#fbf3d9", ink: "#97720f" },
  outros: { label: "Outros", icon: "c-outros", color: "#6c7470", bg: "#ecefed", ink: "#59605c" },
};

export const CATEGORY_LIST = Object.entries(CATEGORY_META).map(([key, meta]) => ({ key, ...meta }));
export const PAYMENT_LABELS = { credito: "Crédito", debito: "Débito" };
export const MONTHS = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
export const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberBR = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactBR = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatCents(cents) {
  return brl.format((Number(cents) || 0) / 100);
}

export function formatCentsNumber(cents) {
  return numberBR.format((Number(cents) || 0) / 100);
}

export function formatSignedNumber(cents) {
  const value = Number(cents) || 0;
  const sign = value < 0 ? "-" : "";
  return sign + numberBR.format(Math.abs(value) / 100);
}

export function formatCompact(cents) {
  return compactBR.format((Number(cents) || 0) / 100).replace(/\u00a0/g, " ");
}

export function formatDateBR(iso) {
  if (!iso || typeof iso !== "string" || iso.length < 10) return "—";
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export function formatMonthFull(month) {
  if (!month) return "";
  return `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
}

export function formatMonthShort(month) {
  if (!month) return "";
  return `${MONTHS_SHORT[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
}

export function monthAbbr(month) {
  return {
    label: MONTHS_SHORT[Number(month.slice(5, 7)) - 1],
    year: month.slice(2, 4),
  };
}

export function monthAdd(month, delta) {
  const year = Number(month.slice(0, 4));
  const mon = Number(month.slice(5, 7));
  const index = year * 12 + (mon - 1) + delta;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12 + 12) % 12 + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

export function currentMonthLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

export function isoInMonth(month, day) {
  const year = Number(month.slice(0, 4));
  const mon = Number(month.slice(5, 7));
  const last = daysInMonth(year, mon);
  const chosen = Math.min(Math.max(Number(day) || 1, 1), last);
  return `${month}-${String(chosen).padStart(2, "0")}`;
}

export function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
}

export function categoryMeta(key) {
  return CATEGORY_META[key] || CATEGORY_META.outros;
}

export function plural(count, singular, pluralForm) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
