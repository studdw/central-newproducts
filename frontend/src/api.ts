const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let csrfToken = "";
export function setCsrf(t: string) {
  csrfToken = t;
}
function readCsrf(): string {
  if (csrfToken) return csrfToken;
  const m = document.cookie.match(/(?:^|;\s*)nph_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

/* ---------- atividade de rede: alimenta a barra de progresso do topo ---------- */
let pending = 0;
const listeners = new Set<(n: number) => void>();
export function onNetworkActivity(fn: (n: number) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function track(delta: number) {
  pending = Math.max(0, pending + delta);
  listeners.forEach((fn) => fn(pending));
}

const TIMEOUT_MS = 90000; // Render gratuito pode levar ~1 min para acordar

async function request<T>(method: string, path: string, body?: unknown, isForm = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (method !== "GET") headers["X-CSRF-Token"] = readCsrf();
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  track(1);
  try {
    let res: Response;
    try {
      res = await fetch(BASE + path, {
        method,
        headers,
        credentials: "include",
        signal: ctrl.signal,
        body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new ApiError(0, "O servidor demorou demais para responder. Tente novamente em instantes.");
      throw new ApiError(0, "Sem conexão com o servidor. Verifique sua internet ou tente em instantes.");
    }
    if (res.status === 401 && !path.startsWith("/api/auth/")) onUnauthorized();
    if (!res.ok) {
      let msg = "Algo deu errado. Tente novamente.";
      if (res.status === 429) msg = "Muitas tentativas seguidas. Aguarde um pouco.";
      if (res.status >= 500) msg = "O servidor teve um problema. Tente novamente em instantes.";
      try {
        const j = await res.json();
        if (typeof j.detail === "string") msg = j.detail;
      } catch {
        /* resposta sem corpo */
      }
      throw new ApiError(res.status, msg);
    }
    const ct = res.headers.get("content-type") || "";
    return (ct.includes("application/json") ? await res.json() : (res as unknown)) as T;
  } finally {
    window.clearTimeout(timer);
    track(-1);
  }
}

export const api = {
  get: <T = any>(p: string) => request<T>("GET", p),
  post: <T = any>(p: string, b?: unknown) => request<T>("POST", p, b ?? {}),
  put: <T = any>(p: string, b: unknown) => request<T>("PUT", p, b),
  patch: <T = any>(p: string, b: unknown) => request<T>("PATCH", p, b),
  del: <T = any>(p: string) => request<T>("DELETE", p),
  upload: <T = any>(p: string, form: FormData) => request<T>("POST", p, form, true),
};

export async function download(path: string, fallbackName: string) {
  track(1);
  try {
    const res = (await request<Response>("GET", path)) as Response;
    const blob = await res.blob();
    const cd = res.headers.get("content-disposition") || "";
    const m = cd.match(/filename="?([^"]+)"?/);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = m ? m[1] : fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } finally {
    track(-1);
  }
}

export function qs(params: Record<string, string | number | undefined | null>) {
  const u = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  });
  const s = u.toString();
  return s ? "?" + s : "";
}
