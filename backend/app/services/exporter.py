import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from ..constants import ASSET_FIELDS

DANGEROUS = ("=", "+", "-", "@", "\t", "\r")


def safe_cell(v):
    """Evita injecao de formulas quando a planilha for aberta no Excel."""
    if isinstance(v, str) and v.startswith(DANGEROUS):
        return "'" + v
    return v


def export_assets(rows: list[dict]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Ativos"
    headers = ["ID", "Especialidade"] + list(ASSET_FIELDS.values()) + ["Atualizado em"]
    keys = ["id", "specialty"] + list(ASSET_FIELDS.keys()) + ["updated_at"]
    ws.append(headers)
    for r in rows:
        line = []
        for k in keys:
            v = r.get(k)
            if v is not None and getattr(v, "tzinfo", None):
                v = v.replace(tzinfo=None)
            line.append(safe_cell(v))
        ws.append(line)
    fill = PatternFill("solid", fgColor="0F2A1C")
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF", name="Arial")
        c.fill = fill
        c.alignment = Alignment(vertical="center", wrap_text=True)
    for i, h in enumerate(headers, 1):
        ws.column_dimensions[get_column_letter(i)].width = max(12, min(40, len(h) + 6))
    ws.freeze_panes = "C2"
    ws.auto_filter.ref = ws.dimensions
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def template() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Modelo"
    headers = ["Especialidade"] + list(ASSET_FIELDS.values())
    ws.append(headers)
    ws.append(["Cardio", "Projeto Exemplo", "Molécula exemplo", "Marca referência", "Obesidade", "Obesidade em adultos",
               "Empresa exemplo", "Brasil", "Fase 3", "Mapeamento", "P1", "Licenciamento", "Parceria", "Comprimido",
               "Oral", "Mecanismo exemplo", "Incremental", "Vigente até 2030", "Congresso", "Sim", "Motivo exemplo",
               "Nome do responsável", "2029", "31/03/2027", "Em análise", "Contatar parceiro", "Linha de exemplo, apague antes de importar"])
    leg = wb.create_sheet("Como preencher")
    leg.append(["Coluna", "Regra"])
    leg.append(["Especialidade", "Cardio, SNC, Dermato ou Gineco/GOB"])
    leg.append(["Nome do projeto ou Molécula", "Pelo menos um dos dois é obrigatório"])
    leg.append(["Fase Libbs", "Wish list, Mapeamento, Pré-Viabilidade, Viabilidade, Planejamento, Execução, Lançado, Descontinuado"])
    leg.append(["Prioridade", "P0, P0c, P1, P1c, P2, P3 ou Sem prioridade"])
    leg.append(["Rota", "Licenciamento, Similar via parceria, Similar B2B, Desenvolvimento interno, Parceria externa, Outro"])
    leg.append(["Próxima revisão", "Data no formato dd/mm/aaaa"])
    for w in wb.worksheets:
        for c in w[1]:
            c.font = Font(bold=True, name="Arial")
        for i in range(1, w.max_column + 1):
            w.column_dimensions[get_column_letter(i)].width = 24
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
