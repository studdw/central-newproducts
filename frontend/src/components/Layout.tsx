import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context";
import Icon from "./Icon";
import ErrorBoundary from "./ErrorBoundary";

const TIMELINE_URL = import.meta.env.VITE_TIMELINE_URL as string | undefined;
const PREF_KEY = "nph_sidebar_collapsed";
const MOBILE = "(max-width: 960px)";

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, alertCount, meta } = useApp();
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE).matches);
  // Desktop: lembra a preferência. Mobile: começa sempre fechado.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(PREF_KEY) === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  const loc = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  const open = isMobile ? mobileOpen : !collapsed;

  const toggle = () => {
    if (isMobile) setMobileOpen((v) => !v);
    else setCollapsed((v) => {
      localStorage.setItem(PREF_KEY, v ? "0" : "1");
      return !v;
    });
  };

  useEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const h = () => { setIsMobile(mq.matches); setMobileOpen(false); };
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);

  // No celular, fecha ao trocar de página
  useEffect(() => setMobileOpen(false), [loc.pathname]);

  // Atalhos: Ctrl K busca, Ctrl B abre/fecha o menu, Esc fecha no celular
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); searchRef.current?.focus(); }
      if ((e.ctrlKey || e.metaKey) && k === "b") { e.preventDefault(); toggle(); }
      if (e.key === "Escape" && mobileOpen) { setMobileOpen(false); menuBtnRef.current?.focus(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, mobileOpen]);

  // Trava a rolagem da página com o menu aberto no celular
  useEffect(() => {
    document.body.style.overflow = isMobile && mobileOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isMobile, mobileOpen]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length >= 2) {
      nav(`/assistente?q=${encodeURIComponent(q.trim())}`);
      setQ("");
    }
  };

  const L = ({ to, icon, label, count }: { to: string; icon: string; label: string; count?: number }) => (
    <NavLink to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")} tabIndex={open ? 0 : -1}>
      <Icon name={icon} size={19} /> {label}
      {!!count && <span className="count">{count}</span>}
    </NavLink>
  );

  return (
    <div className={`app ${!isMobile && collapsed ? "collapsed" : ""}`}>
      <aside id="sidebar" className={`sidebar ${isMobile && mobileOpen ? "open" : ""}`} aria-label="Navegação principal" aria-hidden={!open}>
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
            <a href={TIMELINE_URL} target="_blank" rel="noopener noreferrer" tabIndex={open ? 0 : -1}><Icon name="timeline" size={19} /> Timelines</a>
          )}
          <div className="nav-group">Ajuda</div>
          <L to="/como-usar" icon="help" label="Como usar" />
          {user?.role === "admin" && <L to="/treinamento" icon="spark" label="Treinar assistente" />}
          {user?.role === "admin" && <L to="/usuarios" icon="users" label="Usuários" />}
        </nav>
        <div className="foot">
          <strong>{user?.name}</strong>
          {user?.role === "admin" ? "Administrador" : "Membro da equipe"}
          {meta?.demo_mode && <div style={{ marginTop: 6, color: "#F7EF74" }}>Ambiente de demonstração com dados fictícios</div>}
        </div>
      </aside>

      {isMobile && <div className={`sidebar-backdrop ${mobileOpen ? "show" : ""}`} onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <div className="main">
        <header className="topbar">
          <button ref={menuBtnRef} type="button" className={`hamburger ${open ? "is-open" : ""}`} onClick={toggle}
            aria-label={open ? "Fechar menu" : "Abrir menu"} aria-expanded={open} aria-controls="sidebar"
            title={`${open ? "Fechar" : "Abrir"} menu (Ctrl B)`}>
            <span /><span /><span />
          </button>
          {!open && !isMobile && <img src="/img/libbs-logo.png" alt="Libbs" className="topbar-logo" />}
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
        <main key={loc.pathname} className="page">
          <ErrorBoundary resetKey={loc.pathname}>{children}</ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
