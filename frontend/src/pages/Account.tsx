import { FormEvent, useState } from "react";
import { api, setCsrf } from "../api";
import { useApp } from "../context";
import { Field, useToast } from "../components/ui";

export default function Account({ forced = false }: { forced?: boolean }) {
  const { user, setUser, logout } = useApp();
  const toast = useToast();
  const [cur, setCur] = useState("");
  const [n1, setN1] = useState("");
  const [n2, setN2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const rules = [
    { ok: n1.length >= 10, t: "Pelo menos 10 caracteres" },
    { ok: /[A-Za-z]/.test(n1) && /\d/.test(n1), t: "Letras e números" },
    { ok: n1.length > 0 && n1 === n2, t: "As duas senhas são iguais" },
  ];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await api.post("/api/auth/change-password", { current_password: cur, new_password: n1 });
      setCsrf(r.csrf);
      setUser(r.user);
      toast("Senha alterada. Outras sessões abertas foram encerradas.");
      setCur(""); setN1(""); setN2("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const form = (
    <form onSubmit={submit} className="card stack" style={{ maxWidth: 520 }}>
      <Field label={forced ? "Senha temporária" : "Senha atual"}>
        <input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} maxLength={128} />
      </Field>
      <Field label="Nova senha">
        <input type="password" autoComplete="new-password" value={n1} onChange={(e) => setN1(e.target.value)} maxLength={128} />
      </Field>
      <Field label="Repita a nova senha">
        <input type="password" autoComplete="new-password" value={n2} onChange={(e) => setN2(e.target.value)} maxLength={128} />
      </Field>
      <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
        {rules.map((r) => <li key={r.t} style={{ color: r.ok ? "#516D7F" : "var(--muted)", fontWeight: r.ok ? 700 : 400 }}>{r.t}</li>)}
      </ul>
      {err && <div className="error-text" role="alert">{err}</div>}
      <div className="row">
        <button className="btn primary" disabled={busy || !rules.every((r) => r.ok) || !cur}>Salvar nova senha</button>
        {forced && <button type="button" className="btn ghost" onClick={logout}>Sair</button>}
      </div>
    </form>
  );

  if (forced) {
    return (
      <div className="login">
        <section className="form-side">
          <img src="/img/libbs-logo.png" alt="Libbs" className="logo" />
          <div className="stack" style={{ gap: 10 }}>
            <h1 className="h1">Olá, {user?.name.split(" ")[0]}. Crie sua senha pessoal.</h1>
            <p className="lead">Por segurança, a senha temporária enviada pelo administrador precisa ser trocada no primeiro acesso.</p>
          </div>
          {form}
        </section>
        <section className="img-side" aria-hidden="true"><img src="/img/hero-molecule.webp" alt="" /></section>
      </div>
    );
  }
  return (
    <section className="section">
      <div className="wrap split-5-7">
        <div className="stack">
          <h1 className="h1">Minha conta</h1>
          <p className="lead">{user?.name} · {user?.email}</p>
          <p className="muted">Ao trocar a senha, todas as outras sessões abertas em outros computadores são encerradas.</p>
        </div>
        {form}
      </div>
    </section>
  );
}
