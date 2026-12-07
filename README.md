# New Products Intelligence Hub | MVP v0.1

Central de Novos Produtos Varejo da Libbs: pipeline, ativos, estratégia (One Page Warzone), radar,
documentos pesquisáveis, assistente de busca, importação de planilhas, alertas e histórico.

```
frontend/   React + Vite + TypeScript (sem bibliotecas de UI, CSS próprio)
backend/    FastAPI + SQLAlchemy + Alembic (PostgreSQL em produção, SQLite em dev)
docker-compose.yml   ambiente local completo com dados reais (Postgres + API + Web)
render.yaml / frontend/vercel.json   demo em nuvem com dados fictícios
```

## Decisões desta versão

| Tema | Como ficou |
|---|---|
| Dados reais | Somente local (Docker). Nuvem só com `SEED_DEMO=true` e dados fictícios |
| Assistente | Busca inteligente por regras, sem LLM e sem enviar dados para fora |
| Login | E-mail e senha. Microsoft (Entra ID) fica para a próxima fase |
| Permissões | Todos leem e editam. Admin libera acesso, redefine senha e exclui ativos |
| Timeline | Não incluída. Link no menu via `VITE_TIMELINE_URL` |
| Gráficos | Não incluídos |

## 1. Rodar local com dados reais (recomendado)

Pré-requisito: Docker Desktop.

```bash
cp .env.example .env
# edite .env: POSTGRES_PASSWORD, SECRET_KEY, ADMIN_PASSWORD (10+ caracteres, letras e números)
python -c "import secrets; print(secrets.token_urlsafe(48))"   # gera a SECRET_KEY
docker compose up -d --build
```

Abra http://localhost:8080, entre com `ADMIN_EMAIL` / `ADMIN_PASSWORD` e troque a senha.
A porta só escuta em `127.0.0.1`, então ninguém da rede acessa a sua máquina.

Backup do banco: `docker compose exec db pg_dump -U hub hub > backup.sql`

## 2. Desenvolvimento (sem Docker)

```bash
# terminal 1
cd backend
python -m venv .venv && .venv\Scripts\activate      # Windows (Linux/Mac: source .venv/bin/activate)
pip install -r requirements-dev.txt
set ADMIN_EMAIL=seu.email@libbs.com.br               # Linux/Mac: export
set ADMIN_PASSWORD=SenhaForte2026
set SEED_DEMO=true
uvicorn app.main:app --reload --port 8000

# terminal 2
cd frontend
npm install
npm run dev        # http://localhost:5173 (proxy /api -> 8000)
```

Testes do backend: `cd backend && python -m pytest -q`

## 3. Demo em nuvem gratuita (somente dados fictícios)

1. **Neon**: crie o projeto e copie a connection string.
2. **Render**: New > Blueprint > aponte para o repositório (usa `render.yaml`). Preencha:
   `DATABASE_URL` (Neon), `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `CORS_ORIGINS` (URL da Vercel).
3. **Vercel**: importe a pasta `frontend`. Antes, troque `SEU-BACKEND.onrender.com` em
   `frontend/vercel.json` pela URL do Render. O `/api` passa pela Vercel, então o cookie de sessão
   fica no mesmo domínio e não depende de cookie de terceiros.
4. Opcional: `VITE_TIMELINE_URL` nas variáveis da Vercel.

Limitações do plano gratuito do Render: o serviço dorme após inatividade (primeiro acesso demora)
e arquivos enviados se perdem a cada reinício. O texto indexado continua no banco.

## 4. Importar as bases da área

Menu **Importar planilha**. O Hub localiza o cabeçalho sozinho e mostra prévia antes de gravar.

| Planilha | Especialidade padrão |
|---|---|
| Mapeamento de Oportunidades - SNC (todas as abas) | SNC |
| Projetos_GOB (aba Plano de Novos) | Gineco/GOB |
| Compilado - Mapeamento de Longo Prazo | Ler da planilha (coluna Especialidade) |
| Modelo do Hub (botão Baixar modelo) | Ler da planilha |

Análise Competitiva por molécula (modelo Brexpiprazol): abra o ativo > aba **Competitivo** >
**Importar análise competitiva**.

Documentos (Warzone, planos, FVs, one pages): menu **Documentos**. Viram fonte do assistente.

Não importar: `NRT_DEZEMBRO_2019.xlsx` (2019, Non Retail) e `BASE DERMATO_2.xlsx` (base de mercado
de ~95 MB, sem oportunidades). Dermato começa pelo cadastro manual.

## 5. Segurança implementada

- Senhas com Argon2id; política mínima (10+ caracteres, letras e números, sem e-mail na senha)
- Senha temporária gerada pelo admin, exibida uma única vez, troca obrigatória no 1º acesso
- Sessão em cookie `HttpOnly` + `SameSite=Lax` + `Secure` em produção, expira em 8 h
- Proteção CSRF (token no cookie, conferido no cabeçalho e assinado dentro da sessão)
- Trocar senha, bloquear ou mudar perfil encerra todas as sessões do usuário
- Limite de tentativas por IP e por e-mail; bloqueio de 15 min após 8 erros; mensagem genérica
- Cadastro restrito ao domínio `ALLOWED_EMAIL_DOMAIN`
- Validação de todas as entradas (tamanho, listas fechadas de fase, prioridade, rota)
- Upload: lista de extensões, conferência do conteúdo real (PDF/ZIP Office), limite de tamanho,
  proteção contra zip bomb, nome aleatório no disco, download sempre como anexo
- Macros de `.xlsm` nunca são executadas
- Exportação Excel neutraliza fórmulas maliciosas (`=`, `+`, `-`, `@`)
- Controle de concorrência: edição simultânea não sobrescreve (versão do registro)
- Histórico completo de alterações, sem exclusão pela interface
- Cabeçalhos de segurança (CSP, X-Frame-Options, nosniff, HSTS, no-referrer), `noindex`
- Documentação da API desligada em produção; erros internos não expõem detalhes
- Segredos só em variáveis de ambiente; `.env` no `.gitignore`

Pendências antes de virar sistema oficial (levar para TI):
login Microsoft (Entra ID) com MFA, hospedagem aprovada, backup automático com retenção,
antivírus nos uploads, logs centralizados, limitador de tentativas compartilhado (Redis) se houver
mais de uma instância, teste de intrusão.

## 6. Ligar uma IA corporativa depois

`backend/app/services/smartsearch.py` já separa a recuperação (ativos + trechos de documentos)
da resposta. Quando houver IA aprovada, basta enviar só os trechos recuperados ao modelo e manter
a lista de fontes na resposta.
