import { FormEvent, useEffect, useState } from "react";
import { api, setCsrf } from "../api";
import { useApp } from "../context";
import Icon from "../components/Icon";
import { Field } from "../components/ui";
import "./login.css";

export default function Login() {
  const { setUser } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  /* trava a rolagem da janela enquanto a tela de login estiver aberta */
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("fit-login");
    window.scrollTo(0, 0);
    return () => root.classList.remove("fit-login");
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = await api.post("/api/auth/login", { email: email.trim(), password });
      setCsrf(r.csrf);
      setUser(r.user);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login static">
      <section className="form-side">
        <img src="/img/libbs-logo.png" alt="Libbs" className="logo" />
        <div className="stack" style={{ gap: 12 }}>
          <h1 className="display">Tudo de Novos Produtos em um só lugar.</h1>
          <p className="lead">Pipeline, estratégia, inteligência competitiva e documentos da área, com busca em segundos.</p>
        </div>
        <form onSubmit={submit} className="stack" style={{ maxWidth: 420 }} noValidate>
          <Field label="E-mail corporativo">
            <input type="email" autoComplete="username" required value={email} maxLength={254}
              onChange={(e) => setEmail(e.target.value)} placeholder="nome.sobrenome@libbs.com.br" />
          </Field>
          <Field label="Senha">
            <div style={{ position: "relative" }}>
              <input type={show ? "text" : "password"} autoComplete="current-password" required value={password} maxLength={128}
                onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 84 }} />
              <button type="button" className="btn link small" onClick={() => setShow(!show)}
                style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)" }}>{show ? "Ocultar" : "Mostrar"}</button>
            </div>
          </Field>
          {err && <div className="error-text" role="alert">{err}</div>}
          <button className="btn primary" disabled={busy || !email || !password} style={{ height: 50 }}>
            {busy ? <Icon name="refresh" className="spin" /> : <Icon name="arrow" />} Entrar
          </button>
          <p className="muted small help-text" style={{ margin: 0 }}>Esqueceu a senha ou ainda não tem acesso? Fale com o administrador do Hub na sua equipe.</p>
        </form>
      </section>
      <section className="img-side" aria-hidden="true">
        <img src="/img/hero-lab.webp" alt="" />
        <div className="overlay">
          <h2>Menos tempo procurando, mais tempo decidindo.</h2>
          <p style={{ margin: 0 }}>Uso interno e confidencial. O acesso é liberado pelo administrador e todas as alterações ficam registradas.</p>
        </div>
      </section>
    </div>
  );
}
