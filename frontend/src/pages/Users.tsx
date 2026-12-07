import { FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { useApp } from "../context";
import { fmtDateTime } from "../format";
import Icon from "../components/Icon";
import { Field, Loading, Modal, useToast } from "../components/ui";
import { User } from "../types";

export default function Users() {
  const { user: me } = useApp();
  const toast = useToast();
  const [list, setList] = useState<User[] | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "member" });
  const [secret, setSecret] = useState<{ email: string; pw: string } | null>(null);
  const load = () => api.get<User[]>("/api/users").then(setList).catch((e) => toast(e.message, "error"));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.post("/api/users", form);
      setSecret({ email: r.user.email, pw: r.temporary_password });
      setOpen(false); setForm({ name: "", email: "", role: "member" }); load();
    } catch (e: any) { toast(e.message, "error"); }
  };
  const patch = async (u: User, body: any) => { try { await api.patch(`/api/users/${u.id}`, body); toast("Usuário atualizado"); load(); } catch (e: any) { toast(e.message, "error"); } };
  const reset = async (u: User) => {
    if (!window.confirm(`Gerar nova senha temporária para ${u.name}? A sessão atual dele será encerrada.`)) return;
    try { const r = await api.post(`/api/users/${u.id}/reset-password`); setSecret({ email: u.email, pw: r.temporary_password }); load(); } catch (e: any) { toast(e.message, "error"); }
  };

  return (
    <>
      <section className="section tight alt">
        <div className="wrap page-head">
          <div className="stack" style={{ gap: 8 }}><h1 className="h1">Usuários</h1><p className="lead" style={{ margin: 0 }}>Só quem for cadastrado aqui acessa o Hub. Todos leem e editam; administradores também gerenciam acessos e excluem ativos.</p></div>
          <div className="actions"><button type="button" className="btn primary" onClick={() => setOpen(true)}><Icon name="plus" size={18} /> Liberar acesso</button></div>
        </div>
      </section>
      <section className="section tight">
        <div className="wrap">
          {!list ? <Loading /> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Nome</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead>
              <tbody>{list.map((u) => (
                <tr key={u.id}>
                  <td><strong style={{ color: "var(--ink)" }}>{u.name}</strong><div className="muted small">{u.email}</div></td>
                  <td><select value={u.role} disabled={u.id === me?.id} onChange={(e) => patch(u, { role: e.target.value })} style={{ width: 150, height: 36 }} aria-label="Perfil"><option value="member">Membro</option><option value="admin">Administrador</option></select></td>
                  <td>{!u.is_active ? <span className="badge red">Bloqueado</span> : u.must_change_password ? <span className="badge amber">Aguardando 1º acesso</span> : <span className="badge green">Ativo</span>}</td>
                  <td className="small">{fmtDateTime(u.last_login_at) || "Nunca"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <button type="button" className="btn ghost sm" onClick={() => reset(u)}><Icon name="key" size={15} /> Nova senha</button>{" "}
                    {u.id !== me?.id && <button type="button" className={`btn sm ${u.is_active ? "danger" : "ghost"}`} onClick={() => patch(u, { is_active: !u.is_active })}>{u.is_active ? "Bloquear" : "Reativar"}</button>}
                  </td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      </section>
      {open && (
        <Modal title="Liberar acesso" onClose={() => setOpen(false)}>
          <form onSubmit={create} className="stack">
            <Field label="Nome completo"><input type="text" required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="E-mail corporativo"><input type="email" required maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Perfil"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="member">Membro</option><option value="admin">Administrador</option></select></Field>
            <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancelar</button><button className="btn primary">Criar e gerar senha</button></div>
          </form>
        </Modal>
      )}
      {secret && (
        <Modal title="Senha temporária" onClose={() => setSecret(null)}>
          <p className="muted">Envie para <strong>{secret.email}</strong> por um canal privado, como chat individual no Teams. Ela aparece só agora e precisa ser trocada no primeiro acesso.</p>
          <div className="card soft flat row"><code style={{ fontSize: "1.3rem", fontWeight: 800, color: "var(--ink)" }}>{secret.pw}</code><span className="spacer" />
            <button type="button" className="btn ghost sm" onClick={() => navigator.clipboard.writeText(secret.pw).then(() => toast("Copiada"))}>Copiar</button></div>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}><button type="button" className="btn primary" onClick={() => setSecret(null)}>Já enviei</button></div>
        </Modal>
      )}
    </>
  );
}
