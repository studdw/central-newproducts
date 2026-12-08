import { CSSProperties, KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type Option = string | { value: string; label: string; color?: string };
type Props = {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;       // texto quando value === "" (ex.: "Todas prioridades")
  allowEmpty?: boolean;       // inclui a opção vazia (placeholder) na lista
  ariaLabel?: string;
  size?: "sm" | "md";
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
};

const norm = (o: Option) => (typeof o === "string" ? { value: o, label: o, color: undefined as string | undefined } : o);

/** Lista de opções moderna: abre com animação, navega por teclado, busca ao digitar e nunca é cortada (renderiza no body). */
export default function Select({ value, onChange, options, placeholder = "Selecione", allowEmpty = true, ariaLabel, size = "md", disabled, style, className = "" }: Props) {
  const opts = [...(allowEmpty ? [{ value: "", label: placeholder, color: undefined }] : []), ...options.map(norm)];
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean }>({ top: 0, left: 0, width: 0, up: false });
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const current = opts.find((o) => o.value === value);

  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const h = Math.min(300, opts.length * 40 + 12);
    const up = r.bottom + h + 12 > window.innerHeight && r.top > h + 12;
    setPos({ top: up ? r.top - h - 6 : r.bottom + 6, left: Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8), width: Math.max(r.width, 180), up });
  };

  const openList = () => {
    if (disabled) return;
    place();
    setHl(Math.max(0, opts.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const choose = (v: string) => {
    setOpen(false);
    if (v !== value) onChange(v);
    btn.current?.focus();
  };

  useLayoutEffect(() => { if (open) place(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!btn.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) setOpen(false);
    };
    const reflow = () => place();
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", reflow);
    window.addEventListener("scroll", reflow, true);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("resize", reflow); window.removeEventListener("scroll", reflow, true); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) pop.current?.querySelector<HTMLElement>(`[data-i="${hl}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hl, open]);

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(e.key)) e.preventDefault();
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) openList();
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") setOpen(false);
    else if (e.key === "ArrowDown") setHl((h) => Math.min(opts.length - 1, h + 1));
    else if (e.key === "ArrowUp") setHl((h) => Math.max(0, h - 1));
    else if (e.key === "Home") setHl(0);
    else if (e.key === "End") setHl(opts.length - 1);
    else if (e.key === "Enter" || e.key === " ") choose(opts[hl].value);
    else if (e.key.length === 1) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const i = opts.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setHl(i);
    }
  };

  return (
    <div className={`sel ${size} ${open ? "open" : ""} ${value ? "active" : ""} ${disabled ? "disabled" : ""} ${className}`} style={style}
      onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
      <button ref={btn} type="button" className="sel-btn" disabled={disabled} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey}>
        {current?.color && <span className="sel-dot" style={{ background: current.color }} />}
        <span className={`sel-value ${!value ? "placeholder" : ""}`}>{current?.label ?? placeholder}</span>
        <svg className="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && createPortal(
        <div ref={pop} id={id} role="listbox" className={`sel-pop ${pos.up ? "up" : ""}`} style={{ top: pos.top, left: pos.left, width: pos.width }}
          onClick={(e) => e.stopPropagation()} onMouseDown={(e) => { e.stopPropagation(); e.preventDefault(); }}>
          {opts.map((o, i) => (
            <div key={o.value + i}>
              <div data-i={i} role="option" aria-selected={o.value === value} className={`sel-opt ${i === hl ? "hl" : ""} ${o.value === value ? "sel-on" : ""}`}
                onMouseEnter={() => setHl(i)} onClick={() => choose(o.value)}>
                {o.color && <span className="opt-dot" style={{ background: o.color }} />}
                <span className="opt-label">{o.label}</span>
                <svg className="opt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
              </div>
              {allowEmpty && i === 0 && opts.length > 1 && <div className="sel-sep" />}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
