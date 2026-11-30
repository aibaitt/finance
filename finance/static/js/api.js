// Cliente HTTP da API.

export class ApiError extends Error {
  constructor(status, message, code = "error") {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function request(method, path, { body, signal } = {}) {
  const headers = {
    Accept: "application/json",
    "X-Requested-With": "NossoMes",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError(0, "Não foi possível conectar. Confira sua internet e tente novamente.", "network");
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new CustomEvent("app:unauthorized"));
    }
    throw new ApiError(
      response.status,
      data?.error || "Algo deu errado. Tente novamente.",
      data?.code || "error",
    );
  }
  return data;
}

export const api = {
  meta: () => request("GET", "/api/meta"),
  invite: (code) => request("GET", `/api/invite?code=${encodeURIComponent(code)}`),
  login: (payload) => request("POST", "/api/auth/login", { body: payload }),
  register: (payload) => request("POST", "/api/auth/register", { body: payload }),
  logout: () => request("POST", "/api/auth/logout"),
  me: () => request("GET", "/api/me"),
  updateProfile: (payload) => request("PATCH", "/api/me", { body: payload }),
  dashboard: (month) => request("GET", `/api/dashboard?month=${encodeURIComponent(month)}`),
  categories: (month) => request("GET", `/api/categories?month=${encodeURIComponent(month)}`),
  overview: (end, count = 12) =>
    request("GET", `/api/overview?end=${encodeURIComponent(end)}&count=${count}`),
  getExpense: (id) => request("GET", `/api/expenses/${id}`),
  createExpense: (payload) => request("POST", "/api/expenses", { body: payload }),
  updateExpense: (id, payload) => request("PATCH", `/api/expenses/${id}`, { body: payload }),
  deleteExpense: (id, mode) =>
    request("DELETE", `/api/expenses/${id}?mode=${encodeURIComponent(mode)}`),
  setEntryStatus: (id, status) => request("PATCH", `/api/entries/${id}`, { body: { status } }),
  skipEntry: (id) => request("DELETE", `/api/entries/${id}`),
  setSalary: (payload) => request("PUT", "/api/salaries", { body: payload }),
};
