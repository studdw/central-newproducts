import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import ImportAssets from "../components/ImportAssets";
import { useToast } from "../components/ui";
import AssetForm, { EMPTY } from "./AssetForm";

export default function AssetNew() {
  const nav = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const mode = params.get("modo") === "importar" ? "importar" : "manual";
  const setMode = (m: string) => setParams(m === "importar" ? { modo: "importar" } : {}, { replace: true });

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Novo ativo</h1>
            <p className="lead" style={{ margin: 0 }}>
              {mode === "manual"
                ? "Só especialidade e nome são obrigatórios. O restante pode ser completado depois por qualquer pessoa da equipe."
                : "Traga vários ativos de uma vez a partir de uma planilha Excel. Você confere a prévia antes de gravar."}
            </p>
          </div>
          <div className="actions">
            <div className="view-toggle" role="tablist" aria-label="Como cadastrar">
              <button type="button" role="tab" aria-selected={mode === "manual"} className={mode === "manual" ? "on" : ""} onClick={() => setMode("manual")}>Cadastrar um</button>
              <button type="button" role="tab" aria-selected={mode === "importar"} className={mode === "importar" ? "on" : ""} onClick={() => setMode("importar")}>Importar Excel</button>
            </div>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div key={mode} className="wrap page">
          {mode === "manual" ? (
            <AssetForm initial={EMPTY} submitLabel="Cadastrar ativo" onCancel={() => nav(-1)}
              onSubmit={async (d) => {
                const a = await api.post("/api/assets", d);
                toast("Ativo cadastrado");
                nav(`/ativos/${a.id}`, { replace: true });
              }} />
          ) : <ImportAssets />}
        </div>
      </section>
    </>
  );
}
