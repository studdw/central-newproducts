import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useToast } from "../components/ui";
import AssetForm, { EMPTY } from "./AssetForm";

export default function AssetNew() {
  const nav = useNavigate();
  const toast = useToast();
  return (
    <>
      <section className="section tight alt">
        <div className="wrap split-7-5">
          <div className="stack" style={{ gap: 8 }}>
            <h1 className="h1">Novo ativo</h1>
            <p className="lead" style={{ margin: 0 }}>Só especialidade e nome são obrigatórios. O restante pode ser completado depois por qualquer pessoa da equipe.</p>
          </div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap">
          <AssetForm initial={EMPTY} submitLabel="Cadastrar ativo" onCancel={() => nav(-1)}
            onSubmit={async (d) => {
              const a = await api.post("/api/assets", d);
              toast("Ativo cadastrado");
              nav(`/ativos/${a.id}`, { replace: true });
            }} />
        </div>
      </section>
    </>
  );
}
