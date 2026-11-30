// Estado compartilhado da aplicação (evita imports circulares entre módulos).

export const state = {
  meta: { current_month: null, demo_available: false },
  me: null,
  user: null,
  household: null,
  members: [],
  categories: [],
  month: null,
  view: "dashboard",
  dashboard: null,
  categoryData: null,
  overview: null,
  entryFilter: "all",
  sync: "connecting",
  authMode: "login",
  inviteCode: null,
  inviteInfo: null,
  inviteError: null,
  lastFreeCents: null,
  lastFreeMonth: null,
  busyEntries: new Set(),
  loadedOnce: false,
  // Callbacks registrados pelo app principal
  setMonth: async () => {},
  refresh: async () => {},
  navigate: () => {},
  onAuthed: async () => {},
  onMeUpdated: async () => {},
  handleUnauthorized: () => {},
  openSettings: () => {},
};

export function resetSession() {
  state.me = null;
  state.user = null;
  state.household = null;
  state.members = [];
  state.dashboard = null;
  state.categoryData = null;
  state.overview = null;
  state.loadedOnce = false;
}
