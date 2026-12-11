"""Catálogo de fontes e conectores.

Somente fontes públicas e abertas têm conector automático. Fontes licenciadas ou que exigem
credencial ficam identificadas como pendentes e entram por arquivo autorizado (Central de Dados > Importar).
"""
from sqlalchemy.orm import Session

from ...intel_models import DataSource

SOURCES = [
    {"code": "ANVISA_MED", "name": "Anvisa: medicamentos registrados (dados abertos)", "kind": "api", "status": "ativo",
     "url": "https://dados.anvisa.gov.br/dados/DADOS_ABERTOS_MEDICAMENTOS.csv",
     "requires": "Nenhuma credencial. Arquivo público de dados abertos, atualizado diariamente pela Anvisa.",
     "notes": "Conector automático: monitora apenas substâncias e empresas da lista monitorada."},
    {"code": "CMED", "name": "CMED: lista de preços de medicamentos (PMC/PF/PMVG)", "kind": "arquivo", "status": "ativo",
     "url": "https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/cmed/precos",
     "requires": "Lista pública mensal. O link do arquivo muda a cada edição: baixe e importe em Central de Dados.",
     "notes": "Importação por arquivo (tipo 'Apresentações e preços'). Salve como .xlsx se vier em .xls."},
    {"code": "ANVISA_FILA", "name": "Anvisa: situação da fila de análise", "kind": "api", "status": "planejado",
     "url": "https://dados.anvisa.gov.br/dados/CONSULTA_SITUCAO_FILA.csv",
     "requires": "Público. Conector ainda não implementado: falta mapear o layout e definir a regra de vínculo com produtos.",
     "notes": None},
    {"code": "IQVIA", "name": "IQVIA (PMB, INTE e outras bases)", "kind": "arquivo", "status": "pendente_licenca",
     "url": None, "requires": "Base licenciada. Integração automática depende de contrato e autorização. Hoje: extração autorizada por arquivo.",
     "notes": "Use a importação 'Dados de mercado'."},
    {"code": "GLOBALDATA", "name": "GlobalData", "kind": "arquivo", "status": "pendente_licenca", "url": None,
     "requires": "Base licenciada. API depende de contrato e credencial fornecida pela TI.", "notes": None},
    {"code": "SIASG", "name": "SIASG / Compras.gov.br", "kind": "api", "status": "pendente_autorizacao", "url": None,
     "requires": "Avaliar com a TI a API de dados abertos de compras públicas e os termos de uso antes de implementar.", "notes": None},
    {"code": "BPS", "name": "BPS: Banco de Preços em Saúde", "kind": "arquivo", "status": "pendente_autorizacao", "url": None,
     "requires": "Avaliar forma de acesso autorizada. Até lá, importar relatórios exportados manualmente.", "notes": None},
    {"code": "TRANSPARENCIA", "name": "Portal da Transparência", "kind": "api", "status": "pendente_autorizacao", "url": None,
     "requires": "API exige cadastro e chave de acesso. Avaliar com a TI antes de implementar.", "notes": None},
    {"code": "MANUAL", "name": "Cadastro manual da equipe", "kind": "manual", "status": "ativo", "url": None, "requires": None, "notes": None},
    {"code": "PLANILHA", "name": "Planilhas internas da área", "kind": "arquivo", "status": "ativo", "url": None, "requires": None, "notes": None},
    {"code": "DEMO", "name": "Dados de demonstração (fictícios)", "kind": "demo", "status": "ativo", "url": None,
     "requires": None, "notes": "Registros inventados para apresentação. Podem ser removidos em bloco."},
]


def ensure_sources(db: Session) -> dict[str, DataSource]:
    existing = {s.code: s for s in db.query(DataSource)}
    for spec in SOURCES:
        if spec["code"] not in existing:
            s = DataSource(**spec)
            db.add(s)
            existing[spec["code"]] = s
    db.flush()
    return existing
