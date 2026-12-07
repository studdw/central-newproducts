import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context";
import Icon from "./Icon";

const TIMELINE_URL = import.meta.env.VITE_TIMELINE_URL as string | undefined;

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, alertCount, meta } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  const loc = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length >= 2) {
      nav(`/assistente?q=${encodeURIComponent(q.trim())}`);
      setQ("");
    }
  };

  const L = ({ to, icon, label, count }: { to: string; icon: string; label: string; count?: number }) => (
    <NavLink to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")}>
      <Icon name={icon} size={19} /> {label}
      {!!count && <span className="count">{count}</span>}
    </NavLink>
  );

  return (
    <div className="app">
      <aside className={`sidebar ${open ? "open" : ""}`} aria-label="Navegação principal">
        <img src="/img/libbs-logo-white.png" alt="Libbs" className="logo" />
        <div className="app-name">New Products Hub<span>Novos Produtos Varejo</span></div>
        <nav className="nav">
          <L to="/" icon="home" label="Início" />
          <L to="/assistente" icon="spark" label="Assistente" />
          <div className="nav-group">Portfólio</div>
          <L to="/pipeline" icon="board" label="Pipeline" />
          <L to="/ativos" icon="list" label="Ativos" />
          <L to="/radar" icon="radar" label="Radar" />
          <L to="/estrategia" icon="target" label="Estratégia" />
          <div className="nav-group">Conhecimento</div>
          <L to="/documentos" icon="doc" label="Documentos" />
          <L to="/importar" icon="upload" label="Importar planilha" />
          <L to="/alertas" icon="bell" label="Alertas" count={alertCount} />
          <L to="/historico" icon="clock" label="Histórico" />
          {TIMELINE_URL && (
            <a href={TIMELINE_URL} target="_blank" rel="noopener noreferrer"><Icon name="timeline" size={19} /> Timelines</a>
          )}
          <div className="nav-group">Ajuda</div>
          <L to="/como-usar" icon="help" label="Como usar" />
          {user?.role === "admin" && <L to="/usuarios" icon="users" label="Usuários" />}
        </nav>
        <div className="foot">
          <strong>{user?.name}</strong>
          {user?.role === "admin" ? "Administrador" : "Membro da equipe"}
          {meta?.demo_mode && <div style={{ marginTop: 6, color: "#ffd479" }}>Ambiente de demonstração com dados fictícios</div>}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button type="button" className="icon-btn menu-btn" onClick={() => setOpen(!open)} aria-label="Abrir menu"><Icon name="menu" /></button>
          <form className="search" onSubmit={submit} role="search">
            <Icon name="search" size={18} />
            <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300}
              placeholder="Pergunte ou busque: molécula, empresa, patologia, fase..." aria-label="Buscar no Hub" />
            <span className="kbd">Ctrl K</span>
          </form>
          <div className="user">
            <NavLink to="/conta" className="avatar" title="Minha conta" aria-label="Minha conta">{(user?.name || "?").slice(0, 1).toUpperCase()}</NavLink>
            <button type="button" className="btn ghost sm" onClick={logout}><Icon name="logout" size={16} /> Sair</button>
          </div>
        </header>
        <main key={loc.pathname} className="page">{children}</main>
      </div>
    </div>
  );
}
