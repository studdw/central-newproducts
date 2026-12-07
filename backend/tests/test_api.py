import io

from openpyxl import Workbook, load_workbook
from pptx import Presentation

from conftest import login


def test_requires_login(client):
    c2 = client.__class__(client.app)
    assert c2.get("/api/meta").status_code == 401
    assert c2.get("/api/assets").status_code == 401


def test_security_headers(client):
    r = client.get("/api/health")
    assert r.headers["x-frame-options"] == "DENY"
    assert "default-src 'none'" in r.headers["content-security-policy"]


def test_generic_login_error(client):
    c2 = client.__class__(client.app)
    r1 = c2.post("/api/auth/login", json={"email": "naoexiste@libbs.com.br", "password": "x"})
    r2 = c2.post("/api/auth/login", json={"email": "admin@libbs.com.br", "password": "errada"})
    assert r1.status_code == r2.status_code == 401
    assert r1.json()["detail"] == r2.json()["detail"]


def test_csrf_required(admin):
    token = admin.headers.pop("X-CSRF-Token")
    r = admin.post("/api/assets", json={"specialty_id": 1, "name": "Sem CSRF"})
    assert r.status_code == 403
    admin.headers["X-CSRF-Token"] = token


def test_crud_history_and_version(admin):
    r = admin.post("/api/assets", json={"specialty_id": 1, "name": "Teste Ativo", "molecule": "Molecula Teste",
                                        "libbs_phase": "Mapeamento", "priority": "P1"})
    assert r.status_code == 200, r.text
    a = r.json()
    r = admin.patch(f"/api/assets/{a['id']}", json={"version": a["version"], "libbs_phase": "Viabilidade"})
    assert r.status_code == 200 and r.json()["version"] == 2
    r = admin.patch(f"/api/assets/{a['id']}", json={"version": 1, "notes": "conflito"})
    assert r.status_code == 409
    d = admin.get(f"/api/assets/{a['id']}").json()
    assert any(h["field"] == "Fase Libbs" and h["new_value"] == "Viabilidade" for h in d["history"])
    r = admin.post("/api/assets", json={"specialty_id": 1, "name": "Outro", "molecule": "molécula teste"})
    assert r.status_code == 409
    r = admin.patch(f"/api/assets/{a['id']}", json={"version": 2, "libbs_phase": "Fase Inventada"})
    assert r.status_code == 422


def test_pipeline_and_home(admin):
    p = admin.get("/api/assets/pipeline").json()
    assert "Viabilidade" in p["columns"]
    h = admin.get("/api/home").json()
    assert h["totals"]["assets"] >= 12


def test_assistant_intents(admin):
    r = admin.post("/api/assistant", json={"q": "Quais produtos temos para obesidade?"}).json()
    assert r["intent"] == "find" and len(r["assets"]) >= 2
    r = admin.post("/api/assistant", json={"q": "O que temos em pré-viabilidade no SNC?"}).json()
    assert r["filters"]["fase"] == "Pré-Viabilidade" and r["filters"]["especialidade"] == "SNC"
    assert all(a["libbs_phase"] == "Pré-Viabilidade" for a in r["assets"])
    r = admin.post("/api/assistant", json={"q": "Me explique nossa estratégia em cardio"}).json()
    assert r["intent"] == "strategy" and r["blocks"][0]["type"] == "strategy"
    r = admin.post("/api/assistant", json={"q": "Compare Projeto Aurora e Projeto Brisa"}).json()
    assert r["intent"] == "compare" and r["blocks"][0]["type"] == "compare"
    r = admin.post("/api/assistant", json={"q": "Quais são nossos principais gaps em Cardio?"}).json()
    assert r["intent"] == "gaps" and r["blocks"][0]["type"] == "gaps"
    r = admin.post("/api/assistant", json={"q": "Resuma tudo que sabemos sobre Projeto Duna"}).json()
    assert r["intent"] == "summary" and r["blocks"][0]["type"] == "asset"
    r = admin.post("/api/assistant", json={"q": "Quais projetos parecem atrasados?"}).json()
    assert r["intent"] == "late" and len(r["assets"]) >= 1


def test_strategy_and_ppt(admin):
    s = admin.get("/api/strategy/CARDIO").json()
    s["problem"] = "Problema atualizado"
    body = {k: s[k] for k in ("version", "headline", "problem", "choice", "action", "kpis", "journey", "territories", "triggers", "source_note")}
    r = admin.put("/api/strategy/CARDIO", json=body)
    assert r.status_code == 200, r.text
    r = admin.get("/api/strategy/CARDIO/ppt")
    assert r.status_code == 200
    prs = Presentation(io.BytesIO(r.content))
    text = " ".join(sh.text_frame.text for sh in prs.slides[0].shapes if sh.has_text_frame)
    assert "Problema atualizado" in text and "Warzone Cardio" in text


def _xlsx(rows):
    wb = Workbook()
    ws = wb.active
    ws.title = "Wish List"
    for r in rows:
        ws.append(r)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def test_import_flow(admin):
    data = _xlsx([["Wish List - SNC"], [],
                  ["Molécula", "Empresa", "Status", "País", "Pipeline Libbs - Fase", "Indicação", "Temos interesse? (Sim/Não)"],
                  ["Molecula Import A", "Bio X", "Fase 2", "EUA", "Viabilidade", "Depressão", "Sim"],
                  ["Molecula Import B", "Bio Y", "Fase 1", "China", None, "Ansiedade", "Não"]])
    r = admin.post("/api/io/import/preview", files={"file": ("snc.xlsx", data)}, data={"specialty": "SNC"})
    assert r.status_code == 200, r.text
    p = r.json()
    assert p["total"] == 2 and p["new"] == 2
    r = admin.post("/api/io/import/commit", json={"token": p["token"], "mode": "fill_blanks"})
    assert r.json()["created"] == 2
    lst = admin.get("/api/assets", params={"q": "import"}).json()["items"]
    by = {x["molecule"]: x for x in lst}
    assert by["Molecula Import A"]["libbs_phase"] == "Viabilidade"
    assert by["Molecula Import B"]["libbs_phase"] == "Wish list"
    assert by["Molecula Import A"]["territory"] is None
    r = admin.post("/api/io/import/commit", json={"token": p["token"], "mode": "fill_blanks"})
    assert r.status_code == 410


def test_upload_validation_and_search(admin):
    r = admin.post("/api/documents", files={"file": ("x.pdf", b"nao sou pdf")}, data={"title": "Falso"})
    assert r.status_code == 400
    r = admin.post("/api/documents", files={"file": ("x.exe", b"MZ")})
    assert r.status_code == 400
    txt = "Plano estratégico. A tese para obesidade prioriza prevenção primária e parcerias.".encode()
    r = admin.post("/api/documents", files={"file": ("plano.txt", txt)}, data={"title": "Plano Demo", "specialty_id": "1"})
    assert r.status_code == 200, r.text
    assert r.json()["chunk_count"] == 1
    r = admin.post("/api/documents", files={"file": ("plano2.txt", txt)})
    assert r.status_code == 409
    ans = admin.post("/api/assistant", json={"q": "prevenção primária obesidade"}).json()
    assert ans["documents"] and ans["documents"][0]["title"] == "Plano Demo"


def test_export_formula_injection(admin):
    a = admin.post("/api/assets", json={"specialty_id": 3, "name": "=HYPERLINK(\"http://x\")", "molecule": "Inj"}).json()
    r = admin.get("/api/io/export", params={"q": "inj"})
    ws = load_workbook(io.BytesIO(r.content)).active
    names = [c.value for c in ws["C"]]
    assert any(isinstance(v, str) and v.startswith("'=") for v in names)
    assert admin.get(f"/api/io/asset/{a['id']}/ppt").status_code == 200


def test_users_admin(admin):
    r = admin.post("/api/users", json={"email": "fora@gmail.com", "name": "Fora"})
    assert r.status_code == 400
    r = admin.post("/api/users", json={"email": "membro@libbs.com.br", "name": "Membro Teste"})
    assert r.status_code == 200
    pw = r.json()["temporary_password"]
    c2 = admin.__class__(admin.app)
    login(c2, "membro@libbs.com.br", pw)
    assert c2.get("/api/assets").status_code == 403
    r = c2.post("/api/auth/change-password", json={"current_password": pw, "new_password": "curta"})
    assert r.status_code == 400
    r = c2.post("/api/auth/change-password", json={"current_password": pw, "new_password": "Azul2026Verde"})
    assert r.status_code == 200
    c2.headers["X-CSRF-Token"] = r.json()["csrf"]
    assert c2.get("/api/assets").status_code == 200
    assert c2.get("/api/users").status_code == 403
    a = c2.get("/api/assets").json()["items"][0]
    assert c2.delete(f"/api/assets/{a['id']}").status_code == 403


def test_alerts(admin):
    al = admin.get("/api/alerts").json()
    assert any(a["kind"] == "Revisão vencida" for a in al)
    k = al[0]["key"]
    assert admin.post("/api/alerts/dismiss", json={"key": k}).status_code == 200
    assert all(a["key"] != k for a in admin.get("/api/alerts").json())
