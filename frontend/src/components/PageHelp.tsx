import { useEffect, useState } from "react";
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
function seen(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

export default function PageHelp({ path, forceOpen, onClose }: { path: string; forceOpen: boolean; onClose: () => void }) {
  const help = helpFor(path);
  const id = help?.title || "";
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(!!help && !seen()[id]); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (forceOpen && help) setOpen(true); }, [forceOpen, help]);
  if (!help || !open) return null;
  const close = () => {
    localStorage.setItem(KEY, JSON.stringify({ ...seen(), [id]: true }));
    setOpen(false);
    onClose();
  };
  return (
    <aside className="page-help" aria-label={`Sobre a página ${help.title}`}>
      <span className="ph-icon"><Icon name="help" size={18} /></span>
      <div className="ph-body">
        <strong>{help.title}</strong>
        <p>{help.what}</p>
        <ol>{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
        {help.tip && <p className="ph-tip">{help.tip}</p>}
        {help.links && <div className="row" style={{ gap: 8 }}>{help.links.map(([to, l]) => <Link key={to} to={to} className="btn ghost sm">{l}</Link>)}</div>}
      </div>
      <button type="button" className="btn ghost sm" onClick={close}>Entendi</button>
    </aside>
  );
}
