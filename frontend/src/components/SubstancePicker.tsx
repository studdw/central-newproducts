import { useEffect, useRef, useState } from "react";
import { api, qs } from "../api";
import Icon from "./Icon";

export type Picked = { id: number; name: string };

/** Busca de substância (princípio ativo) no dicionário da Central de Dados. */
export default function SubstancePicker({ value, onChange, placeholder = "Buscar princípio ativo" }: { value: Picked | null; onChange: (v: Picked | null) => void; placeholder?: string }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Picked[]>([]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return; }
    const t = setTimeout(() => {
      api.get(`/api/ci/lookup${qs({ q: q.trim() })}`).then((r: any) => { setItems(r.substancias || []); setOpen(true); }).catch(() => setItems([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  if (value) {
    return <span className="ix-chip-x"><Icon name="pill" size={15} />{value.name}<button type="button" aria-label="Trocar substância" onClick={() => onChange(null)}><Icon name="x" size={14} /></button></span>;
  }
  return (
    <div className="ix-picker" ref={box}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => items.length && setOpen(true)} placeholder={placeholder} maxLength={100} aria-label={placeholder} />
      {open && (
        <div className="ix-picker-list" role="listbox">
          {items.length === 0 ? <div className="small muted" style={{ padding: 10 }}>Nenhuma substância encontrada no dicionário.</div> :
            items.map((s) => <button type="button" role="option" aria-selected={false} key={s.id} onClick={() => { onChange(s); setQ(""); setOpen(false); }}>{s.name}</button>)}
        </div>
      )}
    </div>
  );
}
