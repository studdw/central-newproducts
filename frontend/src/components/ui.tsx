import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import Icon from "./Icon";

/* Reveal: anima elementos quando entram na tela */
export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setShown(true);
        io.disconnect();
      }
    }, { threshold: 0.08 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${shown ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/* Contador animado */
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

/* Toasts */
type Toast = { id: number; text: string; kind: "ok" | "error" };
const ToastCtx = createContext<(text: string, kind?: "ok" | "error") => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), kind === "error" ? 6500 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-zone" role="status" aria-live="polite">
        {items.map((t) => <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

/* Modal */
export function Modal({ title, children, onClose, size }: { title: string; children: ReactNode; onClose: () => void; size?: "lg" }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size || ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="row" style={{ marginBottom: 18 }}>
          <h2 className="h2">{title}</h2>
          <span className="spacer" />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Confirm({ title, text, onYes, onClose, danger }: { title: string; text: string; onYes: () => void; onClose: () => void; danger?: boolean }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="muted">{text}</p>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <button type="button" className="btn ghost" onClick={onClose}>Cancelar</button>
        <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={() => { onYes(); onClose(); }}>Confirmar</button>
      </div>
    </Modal>
  );
}

/* Badges */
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
export const STATUS_COLOR: Record<string, string> = { Ausente: "#d9483b", Parcial: "#e8a317", "Em construção": "#3a7bd5", Forte: "#23c12e" };
export const DECISION_COLOR: Record<string, string> = { Atacar: "#23c12e", Expandir: "#148a52", Defender: "#3a7bd5", Diferir: "#e8a317", Despriorizar: "#8a9490" };

export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3 className="h3">{title}</h3>
      <p className="muted" style={{ margin: "4px 0 14px" }}>{text}</p>
      {action}
    </div>
  );
}

export const Skeleton = ({ h = 20, w = "100%" }: { h?: number; w?: number | string }) => <div className="skeleton" style={{ height: h, width: w }} />;

export function Loading({ rows = 4 }: { rows?: number }) {
  return <div className="stack" aria-busy="true">{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} h={i === 0 ? 34 : 56} />)}</div>;
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className}`}>
      <span className="lbl">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}
