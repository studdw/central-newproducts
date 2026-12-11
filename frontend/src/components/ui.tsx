import { ButtonHTMLAttributes, createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { onNetworkActivity } from "../api";
import Icon from "./Icon";

/* ---------- utilitários de tempo ---------- */

/** Fica true só se `active` continuar true por `ms`. Evita piscar loaders em respostas rápidas. */
export function useDelayed(active: boolean, ms = 300) {
  const [v, setV] = useState(false);
  useEffect(() => {
    if (!active) { setV(false); return; }
    const t = window.setTimeout(() => setV(true), ms);
    return () => window.clearTimeout(t);
  }, [active, ms]);
  return v;
}

/** Avisa o navegador antes de fechar ou recarregar a aba com alterações não salvas. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
}

/* ---------- Reveal: anima elementos quando entram na tela ---------- */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setShown(true); io.disconnect(); }
    }, { threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`reveal ${shown ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

/* ---------- Contador animado ---------- */
export function CountUp({ value, duration = 900 }: { value: number; duration?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || value === 0) { setV(value); return; }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setV(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{v.toLocaleString("pt-BR")}</>;
}

/* ---------- Spinner e botões com carregamento ---------- */
export function Spinner({ size = "md", label }: { size?: "sm" | "md" | "lg"; label?: string }) {
  return <span className={`spinner ${size}`} role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

type LoadingButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean; loadingText?: string; icon?: string };
/** Botão que trava contra clique duplo e mostra o spinner no lugar do ícone. */
export function LoadingButton({ loading, loadingText, icon, children, className = "btn primary", disabled, type = "button", ...rest }: LoadingButtonProps) {
  return (
    <button {...rest} type={type} className={`${className} ${loading ? "is-loading" : ""}`} disabled={disabled || loading} aria-busy={loading || undefined}>
      {loading ? <Spinner size="sm" /> : icon ? <Icon name={icon} size={16} /> : null}
      <span>{loading && loadingText ? loadingText : children}</span>
    </button>
  );
}

/** Indicador de salvamento: não salvo, salvando, salvo. */
export function SaveStatus({ dirty, saving, savedAt }: { dirty: boolean; saving: boolean; savedAt?: number | null }) {
  if (saving) return <span className="save-status" role="status"><Spinner size="sm" /> Salvando</span>;
  if (dirty) return <span className="save-status dirty" role="status"><span className="dot" /> Alterações não salvas</span>;
  if (savedAt) return <span className="save-status saved" role="status"><Icon name="check" size={16} /> Salvo</span>;
  return null;
}

/* ---------- Barra de progresso no topo (aparece só em esperas acima de 250 ms) ---------- */
export function TopProgress() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const shown = useRef(false);
  const showTimer = useRef<number | undefined>();
  const hideTimer = useRef<number | undefined>();
  useEffect(() => {
    const off = onNetworkActivity((n) => {
      if (n > 0) {
        window.clearTimeout(hideTimer.current);
        if (shown.current) { setState("busy"); return; }
        if (showTimer.current === undefined) {
          showTimer.current = window.setTimeout(() => { showTimer.current = undefined; shown.current = true; setState("busy"); }, 250);
        }
      } else {
        if (showTimer.current !== undefined) { window.clearTimeout(showTimer.current); showTimer.current = undefined; }
        if (shown.current) {
          setState("done");
          hideTimer.current = window.setTimeout(() => { shown.current = false; setState("idle"); }, 450);
        }
      }
    });
    return () => { off(); window.clearTimeout(showTimer.current); window.clearTimeout(hideTimer.current); };
  }, []);
  return <div className={`top-progress ${state}`} aria-hidden="true"><span /></div>;
}

/* ---------- Toasts (com ação opcional, ex.: Desfazer) ---------- */
type ToastKind = "ok" | "error";
type ToastOpts = { action?: { label: string; onClick: () => void }; duration?: number };
type Toast = { id: number; text: string; kind: ToastKind; leaving?: boolean } & ToastOpts;
type PushToast = (text: string, kind?: ToastKind, opts?: ToastOpts) => void;
const ToastCtx = createContext<PushToast>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => {
    setItems((s) => s.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    window.setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 280);
  }, []);
  const push = useCallback<PushToast>((text, kind = "ok", opts = {}) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { id, text, kind, ...opts }]);
    const ms = opts.duration ?? (opts.action ? 6500 : kind === "error" ? 7000 : 3500);
    window.setTimeout(() => dismiss(id), ms);
  }, [dismiss]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <TopProgress />
      <div className="toast-zone" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""} ${t.leaving ? "leaving" : ""}`} role={t.kind === "error" ? "alert" : "status"}>
            <span className="t-icon"><Icon name={t.kind === "error" ? "x" : "check"} size={14} /></span>
            <span className="t-text">{t.text}</span>
            {t.action && <button type="button" className="t-action" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
            <button type="button" className="t-close" aria-label="Fechar aviso" onClick={() => dismiss(t.id)}><Icon name="x" size={13} /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------- Modal ----------
   Renderizado direto no <body> (portal). Assim o fundo escurecido cobre a tela inteira,
   sem ser cortado por elementos animados da página, e a rolagem da página fica travada. */
let openModals = 0;
export function Modal({ title, children, onClose, size }: { title: string; children: ReactNode; onClose: () => void; size?: "lg" }) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("input, select, textarea, button:not(.icon-btn)")?.focus();
    const h = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", h);
    openModals += 1;
    document.documentElement.classList.add("modal-open");
    return () => {
      window.removeEventListener("keydown", h);
      openModals = Math.max(0, openModals - 1);
      if (!openModals) document.documentElement.classList.remove("modal-open");
      opener?.focus?.();
    };
  }, []);
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={`modal ${size || ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2 className="h2">{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ title, text, onYes, onClose, danger, confirmLabel = "Confirmar" }: { title: string; text: string; onYes: () => void | Promise<void>; onClose: () => void; danger?: boolean; confirmLabel?: string }) {
  const [busy, setBusy] = useState(false);
  const yes = async () => {
    setBusy(true);
    try { await onYes(); } finally { setBusy(false); onClose(); }
  };
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <p className="muted">{text}</p>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button type="button" className="btn ghost" onClick={onClose} disabled={busy}>Cancelar</button>
        <LoadingButton className={`btn ${danger ? "danger" : "primary"}`} loading={busy} onClick={yes}>{confirmLabel}</LoadingButton>
      </div>
    </Modal>
  );
}

/* ---------- Badges ---------- */
const PHASE_COLOR: Record<string, string> = {
  "Wish list": "gray", Mapeamento: "blue", "Pré-Viabilidade": "amber", Viabilidade: "amber",
  Planejamento: "green", "Execução": "green", "Lançado": "dark", Descontinuado: "red",
};
export const PhaseBadge = ({ phase }: { phase?: string | null }) => phase ? <span className={`badge ${PHASE_COLOR[phase] || "gray"}`}>{phase}</span> : null;
export const PriorityBadge = ({ p }: { p?: string | null }) => {
  if (!p || p === "Sem prioridade") return null;
  const cls = p.startsWith("P0") ? "dark" : p.startsWith("P1") ? "green" : "gray";
  return <span className={`badge ${cls}`} title={p.endsWith("c") ? "Condicionado a diligência" : undefined}>{p}</span>;
};
export const STATUS_COLOR: Record<string, string> = { Ausente: "#D82749", Parcial: "#F46B06", "Em construção": "#0049FF", Forte: "#23C02E" };
export const DECISION_COLOR: Record<string, string> = { Atacar: "#23C02E", Expandir: "#87D78A", Defender: "#0049FF", Diferir: "#F46B06", Despriorizar: "#8AA9B7" };

/* ---------- Estados vazios, de erro e de carregamento ---------- */
export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3 className="h3">{title}</h3>
      <p className="muted" style={{ margin: "4px 0 12px" }}>{text}</p>
      {action}
    </div>
  );
}

export function ErrorState({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="empty error-state" role="alert">
      <h3 className="h3">Não foi possível carregar</h3>
      <p className="muted" style={{ margin: "4px 0 12px" }}>{text}</p>
      {onRetry && <button type="button" className="btn ghost" onClick={onRetry}><Icon name="refresh" size={16} /> Tentar novamente</button>}
    </div>
  );
}

export const Skeleton = ({ h = 20, w = "100%" }: { h?: number; w?: number | string }) => <div className="skeleton" style={{ height: h, width: w }} />;

export function Loading({ rows = 4 }: { rows?: number }) {
  const show = useDelayed(true, 250);
  const minHeight = 30 + (rows - 1) * 60;
  if (!show) return <div aria-busy="true" style={{ minHeight }} />;
  return (
    <div className="stack skeleton-wrap" aria-busy="true" aria-label="Carregando" style={{ minHeight }}>
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} h={i === 0 ? 28 : 48} w={i === 0 ? "40%" : "100%"} />)}
    </div>
  );
}

export function Field({ label, hint, error, children, className = "" }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className} ${error ? "has-error" : ""}`}>
      <span className="lbl">{label}</span>
      {children}
      {error ? <span className="field-error" role="alert">{error}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** Ícone "?" com explicação curta ao passar o mouse ou focar. */
export function Hint({ text }: { text: string }) {
  return <span className="hint-dot" tabIndex={0} role="note" aria-label={text} data-tip={text}>?</span>;
}
