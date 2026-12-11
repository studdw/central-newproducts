import { FormEvent, KeyboardEvent as RKeyboardEvent, PointerEvent as RPointerEvent, ReactNode, useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../context";
import ErrorBoundary from "./ErrorBoundary";
import Icon from "./Icon";
import PageHelp, { helpFor } from "./PageHelp";

const TIMELINE_URL = import.meta.env.VITE_TIMELINE_URL as string | undefined;
const PREF_KEY = "nph_sidebar_collapsed";
const WIDTH_KEY = "nph_sidebar_width";
const MOBILE = "(max-width: 960px)";
const MIN_W = 190, MAX_W = 360, DEF_W = 232;
const clampW = (n: number) => Math.round(Math.min(MAX_W, Math.max(MIN_W, n)));

export default function Layout({ children }: { children: ReactNode }) {
  const { user, logout, alertCount, meta } = useApp();
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE).matches);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(PREF_KEY) === "1");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [width, setWidth] = useState(() => clampW(Number(localStorage.getItem(WIDTH_KEY)) || DEF_W));
  const [resizing, setResizing] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  const loc = useLocation();
  const searchRef = useRef<HTMLInputElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const open = isMobile ? mobileOpen : !collapsed;

  const toggle = () => {
    if (isMobile) setMobileOpen((v) => !v);
    else setCollapsed((v) => { localStorage.setItem(PREF_KEY, v ? "0" : "1"); return !v; });
  };

  useEffect(() => {
    const mq = window.matchMedia(MOBILE);
    const h = () => { setIsMobile(mq.matches); setMobileOpen(false); };
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);
  useEffect(() => { setMobileOpen(false); setHelpOpen(false); }, [loc.pathname]);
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
  useEffect(() => {
    document.body.style.overflow = isMobile && mobileOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isMobile, mobileOpen]);

  /* ---------- ajuste da largura da barra lateral com o mouse ---------- */
  const saveWidth = (w: number) => { setWidth(w); localStorage.setItem(WIDTH_KEY, String(w)); };
  const startResize = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startW = width;
    setResizing(true);
    document.documentElement.classList.add("is-resizing");
    const move = (ev: PointerEvent) => setWidth(clampW(startW + ev.clientX - startX));
    const up = (ev: PointerEvent) => {
      saveWidth(clampW(startW + ev.clientX - startX));
      setResizing(false);
      document.documentElement.classList.remove("is-resizing");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keyResize = (e: RKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      saveWidth(clampW(width + (e.key === "ArrowRight" ? 16 : -16)));
    }
    if (e.key === "Home") saveWidth(MIN_W);
    if (e.key === "End") saveWidth(MAX_W);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length >= 2) { nav(`/assistente?q=${encodeURIComponent(q.trim())}`); setQ(""); }
  };

  const L = ({ to, icon, label, count }: { to: string; icon: string; label: string; count?: number }) => (
    <NavLink to={to} end={to === "/"} className={({ isActive }) => (isActive ? "active" : "")} tabIndex={open ? 0 : -1} title={label}>
      <Icon name={icon} size={17} /> <span className="nav-label">{label}</span>
      {!!count && <span className="count">{count}</span>}
    </NavLink>
  );

  return (
    <div className={`app ${!isMobile && collapsed ? "collapsed" : ""} ${resizing ? "resizing" : ""}`}
      style={!isMobile ? ({ ["--sidebar" as any]: `${width}px` }) : undefined}>
      <aside id="sidebar" className={`sidebar ${isMobile && mobileOpen ? "open" : ""}`} aria-label="Navegação principal" aria-hidden={!open}>
        <div className="app-name">New Products Hub<span>Novos Produtos Varejo</span></div>
        <nav className="nav">
          <L to="/" icon="home" label="Visão geral" />
          <L to="/assistente" icon="spark" label="Assistente de IA" />
          <div className="nav-group">Portfólio Libbs</div>
          <L to="/pipeline" icon="board" label="Pipeline" />
          <L to="/ativos" icon="list" label="Ativos" />
          <L to="/radar" icon="radar" label="Radar" />
          <L to="/estrategia" icon="target" label="Estratégia" />
          <div className="nav-group">Mercado</div>
          <L to="/inteligencia" icon="pill" label="Inteligência Competitiva" />
          <L to="/mercado" icon="chart" label="Análises de Mercado" />
          <L to="/monitoramento" icon="activity" label="Monitoramento Regulatório" />
          <div className="nav-group">Dados e documentos</div>
          <L to="/central-de-dados" icon="database" label="Central de Dados" />
          <L to="/documentos" icon="doc" label="Documentos" />
          <L to="/alertas" icon="bell" label="Alertas" count={alertCount} />
          <L to="/historico" icon="clock" label="Histórico" />
          {TIMELINE_URL && (
            <a href={TIMELINE_URL} target="_blank" rel="noopener noreferrer" tabIndex={open ? 0 : -1}><Icon name="timeline" size={17} /> <span className="nav-label">Timelines</span></a>
          )}
          {user?.role === "admin" && <>
            <div className="nav-group">Administração</div>
            <L to="/treinamento" icon="spark" label="Treinar assistente" />
            <L to="/usuarios" icon="users" label="Usuários" />
          </>}
          <div className="nav-group">Ajuda</div>
          <L to="/como-usar" icon="help" label="Como usar" />
        </nav>
        <div className="foot">
          <strong>{user?.name}</strong>
          {user?.role === "admin" ? "Administrador" : "Membro da equipe"}
          {meta?.demo_mode && <div style={{ marginTop: 4 }}>Ambiente de demonstração com dados fictícios</div>}
        </div>
        {!isMobile && open && (
          <div className="sidebar-resizer" role="separator" aria-orientation="vertical" aria-label="Ajustar largura do menu"
            aria-valuemin={MIN_W} aria-valuemax={MAX_W} aria-valuenow={width} tabIndex={0}
            title="Arraste para ajustar a largura. Clique duas vezes para voltar ao padrão."
            onPointerDown={startResize} onDoubleClick={() => saveWidth(DEF_W)} onKeyDown={keyResize} />
        )}
      </aside>

      {isMobile && <div className={`sidebar-backdrop ${mobileOpen ? "show" : ""}`} onClick={() => setMobileOpen(false)} aria-hidden="true" />}

      <div className="main">
        <header className="topbar">
          <button ref={menuBtnRef} type="button" className={`hamburger ${open ? "is-open" : ""}`} onClick={toggle}
            aria-label={open ? "Fechar menu" : "Abrir menu"} aria-expanded={open} aria-controls="sidebar" title={`${open ? "Fechar" : "Abrir"} menu (Ctrl B)`}>
            <span /><span /><span />
          </button>
          <form className="search" onSubmit={submit} role="search">
            <Icon name="search" size={16} />
            <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={300}
              placeholder="Pergunte ao assistente ou busque..." aria-label="Buscar no Hub" />
            <span className="kbd">Ctrl K</span>
          </form>
          <div className="user">
            {helpFor(loc.pathname) && (
              <button type="button" className="icon-btn help-btn" onClick={() => setHelpOpen(true)} aria-label="O que é esta página?" title="O que é esta página?">
                <Icon name="help" size={18} />
              </button>
            )}
            <NavLink to="/conta" className="avatar" title="Minha conta" aria-label="Minha conta">{(user?.name || "?").slice(0, 1).toUpperCase()}</NavLink>
            <button type="button" className="btn ghost sm" onClick={logout}><Icon name="logout" size={15} /> Sair</button>
          </div>
        </header>
        <PageHelp path={loc.pathname} forceOpen={helpOpen} onClose={() => setHelpOpen(false)} />
        <main key={loc.pathname} className="page">
          <ErrorBoundary resetKey={loc.pathname}>{children}</ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
