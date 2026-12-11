import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import Icon from "./Icon";

/** Explicação de cada página: aparece no topo na primeira visita e pode ser reaberta pelo botão "?" da barra superior. */
type Help = { title: string; what: string; steps: string[]; tip?: string; links?: [string, string][] };

export const HELP: { match: (p: string) => boolean; help: Help }[] = [
  { match: (p) => p === "/", help: { title: "Visão geral",
    what: "Resumo do portfólio, o que precisa de atenção e o que mudou recentemente.",
    steps: ["Faça uma pergunta na caixa central para ir direto ao Assistente.", "Clique em um alerta para abrir o ativo ou a estratégia relacionada.", "Use o menu lateral para entrar em cada área."] } },
  { match: (p) => p.startsWith("/assistente"), help: { title: "Assistente de IA",
    what: "Responde perguntas usando só os dados cadastrados no Hub. Sempre mostra a fonte e diz quando não há dados suficientes.",
    steps: ["Escreva como falaria com um colega: \"Quais laboratórios concorrem em rosuvastatina?\".", "Filtre por especialidade no topo se quiser restringir a resposta.", "Marque Sim ou Não no fim da resposta: isso alimenta o treinamento."],
    tip: "Nenhuma informação é enviada para IA externa." } },
  { match: (p) => p.startsWith("/pipeline"), help: { title: "Pipeline",
    what: "Os ativos da Libbs organizados por fase, do Wish list ao Lançado.",
    steps: ["Arraste um card para mudar a fase.", "Clique no card para abrir a ficha completa.", "Se mover por engano, use Desfazer no aviso que aparece."] } },
  { match: (p) => p === "/ativos/novo", help: { title: "Novo ativo",
    what: "Cadastre um ativo do pipeline manualmente ou importe vários de uma planilha.",
    steps: ["Cadastrar um: só especialidade e nome são obrigatórios.", "Importar Excel: o Hub mostra uma prévia antes de gravar.", "Ativos repetidos (mesma molécula, empresa e especialidade) são avisados."] } },
  { match: (p) => p.startsWith("/ativos/"), help: { title: "Ficha do ativo",
    what: "Tudo sobre um ativo do pipeline: dados, concorrência, viabilidade, documentos e histórico.",
    steps: ["Editar altera os dados; Ctrl S salva.", "Na aba Competitivo, registre ou importe movimentos de concorrentes.", "Gerar ficha PPT cria um slide pronto para reunião."] } },
  { match: (p) => p.startsWith("/ativos"), help: { title: "Ativos",
    what: "Lista de todos os ativos e oportunidades do pipeline da Libbs.",
    steps: ["Filtre por especialidade, fase ou prioridade.", "Clique em uma linha para abrir a ficha.", "Exportar Excel baixa a lista com os filtros atuais."] } },
  { match: (p) => p.startsWith("/radar"), help: { title: "Radar estratégico",
    what: "Cruza a decisão por território do one page com os ativos cadastrados.",
    steps: ["Quanto mais perto do centro, maior a prioridade.", "Bolha com contorno vermelho tracejado é lacuna: território para atacar sem ativo.", "Clique em uma bolha para ver os ativos daquele território."] } },
  { match: (p) => p.startsWith("/estrategia"), help: { title: "Estratégia",
    what: "One page de cada especialidade: tese, jornada do paciente, territórios, prioridades e gatilhos.",
    steps: ["Preencha e salve com Ctrl S.", "Gatilhos com data geram alertas 30 dias antes.", "Gerar PowerPoint cria o slide no modelo Warzone."] } },
  { match: (p) => p.startsWith("/inteligencia"), help: { title: "Inteligência Competitiva",
    what: "Produtos registrados no mercado (concorrentes e Libbs), apresentações, comparação e painéis.",
    steps: ["Produtos: busque e filtre; clique para ver apresentações, preços, eventos e histórico.", "Comparar: escolha de 2 a 5 produtos.", "Painéis: indicadores calculados só com dados cadastrados."],
    tip: "O selo Fictício indica dado de demonstração. Não use em decisões.", links: [["/central-de-dados?aba=importar", "Importar dados"]] } },
  { match: (p) => p.startsWith("/mercado"), help: { title: "Análises de Mercado",
    what: "Estudos preliminares: concorrência por princípio ativo, estudo de preços e avaliação de oportunidades.",
    steps: ["Escolha o princípio ativo no campo de busca.", "Em Estudo de preços, filtre forma e concentração para comparar apresentações equivalentes.", "Cenários de preço são estimativas e ficam separados dos preços observados."],
    tip: "A pontuação das oportunidades apoia a discussão; não é recomendação de investimento." } },
  { match: (p) => p.startsWith("/monitoramento"), help: { title: "Monitoramento Regulatório",
    what: "Rotinas automáticas que consultam fontes públicas e avisam sobre novos registros e mudanças de situação.",
    steps: ["Lista monitorada: cadastre as substâncias e empresas que interessam.", "Automações: veja a última execução ou rode agora (administrador).", "Eventos: registre ciência depois de ler."] } },
  { match: (p) => p.startsWith("/central-de-dados"), help: { title: "Central de Dados",
    what: "Porta de entrada dos dados de mercado. Nada entra nas análises sem fonte, data e validação de uma pessoa.",
    steps: ["Importar: envie Excel ou CSV; vira um lote em validação.", "Dicionário: confirme nomes parecidos que o sistema não ligou sozinho.", "Lotes: um administrador aprova e só então os dados entram."],
    tip: "Qualidade mostra duplicidades e inconsistências encontradas." } },
  { match: (p) => p.startsWith("/documentos"), help: { title: "Documentos",
    what: "Planos, pareceres, FVs e apresentações. Tudo vira fonte para o Assistente.",
    steps: ["Envie arquivos (o conteúdo é lido) ou cole links do SharePoint.", "Em links, escreva um resumo: é ele que fica pesquisável.", "Não envie dados pessoais de pacientes."] } },
  { match: (p) => p.startsWith("/alertas"), help: { title: "Alertas",
    what: "Revisões vencidas, ativos parados, gatilhos próximos e eventos regulatórios sem ciência.",
    steps: ["Clique em Abrir para ir direto ao assunto.", "Adiar esconde o alerta só para você por 7 dias."] } },
  { match: (p) => p.startsWith("/historico"), help: { title: "Histórico",
    what: "Registro de todas as criações, edições, importações e exclusões, com autor e horário.",
    steps: ["Filtre pelo tipo de registro.", "O histórico não pode ser apagado pela interface."] } },
  { match: (p) => p.startsWith("/treinamento"), help: { title: "Treinar assistente",
    what: "Veja as perguntas da equipe, o que o assistente respondeu e ensine termos novos.",
    steps: ["Revisar: clique na pergunta para ver a resposta.", "Ensinar grava a pergunta como exemplo e, se quiser, um sinônimo.", "Testar mostra como ele entende uma pergunta antes e depois do ajuste."] } },
  { match: (p) => p.startsWith("/usuarios"), help: { title: "Usuários",
    what: "Quem pode acessar o Hub e com qual perfil.",
    steps: ["Liberar acesso gera uma senha temporária, que deve ser trocada no primeiro login.", "Envie a senha por canal privado.", "Bloquear encerra as sessões da pessoa na hora."] } },
];

export function helpFor(path: string): Help | null {
  return HELP.find((h) => h.match(path))?.help || null;
}

const KEY = "nph_help_seen";
const EXIT_MS = 220;
function seen(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

/** Popup de boas-vindas da página: abre centralizado sobre a tela com animação e some ao clicar em "Entendi". */
export default function PageHelp({ path, forceOpen, onClose }: { path: string; forceOpen: boolean; onClose: () => void }) {
  const help = helpFor(path);
  const id = help?.title || "";
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setLeaving(false);
    if (!help || seen()[id]) { setOpen(false); return; }
    const t = window.setTimeout(() => setOpen(true), 350);   // deixa a página aparecer antes
    return () => window.clearTimeout(t);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (forceOpen && help) { setLeaving(false); setOpen(true); } }, [forceOpen, help]);

  const close = useCallback(() => {
    localStorage.setItem(KEY, JSON.stringify({ ...seen(), [id]: true }));
    setLeaving(true);
    window.setTimeout(() => { setOpen(false); setLeaving(false); onClose(); }, EXIT_MS);
  }, [id, onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    btn.current?.focus();
    document.documentElement.classList.add("modal-open");
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", h);
    return () => {
      window.removeEventListener("keydown", h);
      document.documentElement.classList.remove("modal-open");
      opener?.focus?.();
    };
  }, [open, close]);

  if (!help || !open) return null;
  return createPortal(
    <div className={`ph-back ${leaving ? "out" : ""}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="ph-card" role="dialog" aria-modal="true" aria-labelledby="ph-title">
        <div className="ph-top">
          <span className="ph-badge"><Icon name="help" size={22} /></span>
          <div style={{ minWidth: 0 }}>
            <span className="ph-kicker">Como funciona esta página</span>
            <h2 id="ph-title">{help.title}</h2>
          </div>
          <button type="button" className="ph-x" onClick={close} aria-label="Fechar"><Icon name="x" size={18} /></button>
        </div>
        <p className="ph-what">{help.what}</p>
        <ol className="ph-steps">
          {help.steps.map((s, i) => (
            <li key={s} style={{ animationDelay: `${120 + i * 70}ms` }}><span className="ph-n">{i + 1}</span><span>{s}</span></li>
          ))}
        </ol>
        {help.tip && <div className="ph-tip"><Icon name="spark" size={16} /> {help.tip}</div>}
        <div className="ph-actions">
          {help.links?.map(([to, l]) => <Link key={to} to={to} className="btn ghost" onClick={close}>{l}</Link>)}
          <span style={{ flex: 1 }} />
          <span className="ph-hint">Reabra pelo botão ? no topo</span>
          <button ref={btn} type="button" className="btn primary" onClick={close}><Icon name="check" size={16} /> Entendi</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
