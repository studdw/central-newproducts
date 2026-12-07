import { Link } from "react-router-dom";
import { Reveal } from "../components/ui";

const STEPS = [
  { t: "Pergunte", d: "Use a barra no topo ou o Assistente. Escreva como falaria com um colega: quais ativos de SNC estão em viabilidade?", to: "/assistente", cta: "Abrir assistente" },
  { t: "Encontre e edite", d: "Cada ativo tem uma ficha com visão geral, movimentos competitivos, resumo da FV, documentos e histórico.", to: "/ativos", cta: "Ver ativos" },
  { t: "Mova no pipeline", d: "Arraste o card para outra fase. Fica registrado quem mudou e quando.", to: "/pipeline", cta: "Abrir pipeline" },
  { t: "Mantenha a estratégia", d: "Preencha o one page de cada especialidade e gere o PowerPoint para a reunião.", to: "/estrategia", cta: "Abrir estratégia" },
  { t: "Alimente a base", d: "Importe as planilhas que a equipe já usa e envie documentos. Tudo vira fonte de busca.", to: "/importar", cta: "Importar planilha" },
];

export default function HowTo() {
  return (
    <>
      <section className="hero">
        <div className="copy">
          <h1 className="display">Cinco coisas para dominar o Hub em dez minutos.</h1>
          <p className="lead">Não precisa de treinamento. Se algo não estiver claro, a pergunta provavelmente vale para mais gente: avise o administrador.</p>
        </div>
        <div className="visual"><img src="/img/hero-lab.webp" alt="" /></div>
      </section>
      <section className="section alt">
        <div className="wrap bento">
          {STEPS.map((s, i) => (
            <Reveal key={s.t} delay={i * 70} className={["b-hero", "b-wide", "b-wide", "b-four", "b-mid"][i]}>
              <div className={`card ${i === 0 ? "dark" : i === 3 ? "brand" : ""}`} style={{ height: "100%" }}>
                <div className="num" style={{ fontSize: i === 0 ? "4rem" : "2.2rem", opacity: 0.9 }}>{i + 1}</div>
                <h2 className={i === 0 ? "h1" : "h3"} style={{ marginTop: 10 }}>{s.t}</h2>
                <p className={i === 0 ? "" : "small"} style={{ margin: "8px 0 14px" }}>{s.d}</p>
                <Link to={s.to} className={`btn sm ${i === 0 ? "primary" : "ghost"}`}>{s.cta}</Link>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
      <section className="section">
        <div className="wrap split-5-7">
          <h2 className="h1">Regras de convivência</h2>
          <div className="stack">
            {["Um ativo por molécula, empresa e especialidade. O Hub avisa quando já existe.", "Para tirar algo do pipeline, mova para Descontinuado em vez de excluir.",
              "Preencha a próxima revisão. É ela que gera os alertas.", "Se alguém editou ao mesmo tempo que você, o Hub avisa e não sobrescreve.",
              "Nunca compartilhe sua senha. Se suspeitar de acesso indevido, troque em Minha conta."].map((t, i) => (
              <Reveal key={t} delay={i * 60} className="card flat"><p style={{ margin: 0 }}>{t}</p></Reveal>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
