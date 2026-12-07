SPECIALTIES = [
    ("CARDIO", "Cardio"),
    ("SNC", "SNC"),
    ("DERMATO", "Dermato"),
    ("GOB", "Gineco/GOB"),
]

PHASES = [
    "Wish list",
    "Mapeamento",
    "Pré-Viabilidade",
    "Viabilidade",
    "Planejamento",
    "Execução",
    "Lançado",
    "Descontinuado",
]
ACTIVE_PHASES = ["Pré-Viabilidade", "Viabilidade", "Planejamento", "Execução"]

PRIORITIES = ["P0", "P0c", "P1", "P1c", "P2", "P3", "Sem prioridade"]
ROUTES = [
    "Licenciamento",
    "Similar via parceria",
    "Similar B2B",
    "Desenvolvimento interno",
    "Parceria externa",
    "Outro",
]
INTEREST = ["Sim", "Não", "Avaliar"]
DECISIONS = ["Atacar", "Expandir", "Defender", "Diferir", "Despriorizar"]
JOURNEY_STATUS = ["Ausente", "Parcial", "Em construção", "Forte"]
DEFAULT_JOURNEY = [
    "Prevenção primária",
    "Estratificação de risco",
    "Diagnóstico e tratamento inicial",
    "Intensificação",
    "Dano de órgão alvo",
    "Evento clínico",
    "Doença avançada",
]
EVENT_KINDS = [
    "Fila Anvisa",
    "Protocolo",
    "Deferimento",
    "Indeferimento",
    "Fila CMED",
    "Preço CMED",
    "Importação",
    "BQV",
    "Lançamento",
    "Estudo clínico",
    "Patente",
    "Outro",
]

# Campos editaveis do ativo: chave -> rotulo usado em telas, importacao e exportacao
ASSET_FIELDS = {
    "name": "Nome do projeto",
    "molecule": "Molécula",
    "brand_reference": "Marca / referência",
    "territory": "Território / patologia",
    "indication": "Indicação",
    "company": "Empresa",
    "country": "País",
    "clinical_phase": "Fase clínica",
    "libbs_phase": "Fase Libbs",
    "priority": "Prioridade",
    "route": "Rota",
    "business_model": "Modelo de negócio",
    "pharmaceutical_form": "Forma farmacêutica",
    "administration_route": "Via de administração",
    "mechanism": "Mecanismo de ação",
    "innovation_type": "Tipo de inovação",
    "patent": "Patente",
    "idea_origin": "Origem da ideia",
    "interest": "Temos interesse?",
    "interest_reason": "Motivo",
    "owner": "Responsável",
    "expected_launch": "Lançamento previsto",
    "next_review": "Próxima revisão",
    "status_note": "Status atual",
    "next_action": "Próxima ação",
    "notes": "Observações",
}
