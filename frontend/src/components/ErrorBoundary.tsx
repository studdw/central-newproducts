import { Component, ReactNode } from "react";

type Props = { children: ReactNode; resetKey?: string };
type State = { error: Error | null; copied: boolean };

/** Captura erros de uma página: em vez da tela branca, mostra o erro e mantém o menu funcionando. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("Erro na página:", error, info?.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, copied: false });
  }

  copy = () => {
    const e = this.state.error;
    const text = `${e?.name}: ${e?.message}\nPágina: ${window.location.pathname}${window.location.search}\n${e?.stack || ""}`;
    navigator.clipboard?.writeText(text).then(() => this.setState({ copied: true })).catch(() => {});
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <section className="section">
        <div className="wrap">
          <div className="empty error-state" role="alert" style={{ maxWidth: 720 }}>
            <h2 className="h2">Esta página encontrou um erro</h2>
            <p className="muted" style={{ margin: "6px 0 14px" }}>
              O restante do Hub continua funcionando. Recarregue a página ou volte ao início. Se o erro se repetir, copie os detalhes e envie para o administrador.
            </p>
            <pre className="small" style={{ whiteSpace: "pre-wrap", background: "#fff", border: "1px solid var(--line)", borderRadius: 10, padding: 12, maxHeight: 160, overflow: "auto", margin: "0 0 14px" }}>
              {error.name}: {error.message}
            </pre>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => window.location.reload()}>Recarregar página</button>
              <a href="/" className="btn ghost">Voltar ao início</a>
              <button type="button" className="btn link" onClick={this.copy}>{copied ? "Detalhes copiados" : "Copiar detalhes do erro"}</button>
            </div>
          </div>
        </div>
      </section>
    );
  }
}