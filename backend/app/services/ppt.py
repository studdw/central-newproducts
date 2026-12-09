"""Geracao do One Page estrategico (modelo Warzone) e da ficha do ativo em PowerPoint."""
import io
from datetime import date

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Inches, Pt

GREEN = RGBColor(0x23, 0xC0, 0x2E)
DARK = RGBColor(0x51, 0x6D, 0x7F)
INK = RGBColor(0x51, 0x6D, 0x7F)
MUTED = RGBColor(0x51, 0x6D, 0x7F)
SOFT = RGBColor(0xEA, 0xEE, 0xF0)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
STATUS_COLORS = {"Ausente": RGBColor(0xD8, 0x27, 0x49), "Parcial": RGBColor(0xF4, 0x6B, 0x06),
                 "Em construção": RGBColor(0x00, 0x49, 0xFF), "Forte": GREEN}
DECISION_COLORS = {"Atacar": GREEN, "Expandir": RGBColor(0x87, 0xD7, 0x8A), "Defender": RGBColor(0x00, 0x49, 0xFF),
                   "Diferir": RGBColor(0xF4, 0x6B, 0x06), "Despriorizar": RGBColor(0x8A, 0xA9, 0xB7)}
FONT = "Calibri"


def _box(slide, x, y, w, h, fill=None, radius=False, line=None):
    shp = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE,
                                 Inches(x), Inches(y), Inches(w), Inches(h))
    if radius:
        shp.adjustments[0] = 0.12
    if fill is None:
        shp.fill.background()
    else:
        shp.fill.solid()
        shp.fill.fore_color.rgb = fill
    if line:
        shp.line.color.rgb = line
        shp.line.width = Pt(0.75)
    else:
        shp.line.fill.background()
    shp.shadow.inherit = False
    return shp


def _text(slide, x, y, w, h, runs, size=10, color=INK, bold=False, align=PP_ALIGN.LEFT, wrap=True):
    tb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf = tb.text_frame
    tf.word_wrap = wrap
    tf.margin_left = tf.margin_right = Emu(0)
    tf.margin_top = tf.margin_bottom = Emu(0)
    if isinstance(runs, str):
        runs = [[(runs, {})]]
    for i, para in enumerate(runs):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.alignment = align
        for txt, opt in para:
            r = p.add_run()
            r.text = txt or ""
            r.font.name = FONT
            r.font.size = Pt(opt.get("size", size))
            r.font.bold = opt.get("bold", bold)
            r.font.color.rgb = opt.get("color", color)
    return tb


def _logo(slide, logo_path, x, y, h):
    if logo_path:
        try:
            slide.shapes.add_picture(logo_path, Inches(x), Inches(y), height=Inches(h))
        except Exception:
            pass


def onepage(strategy: dict, priorities: list[dict], logo_path: str | None) -> bytes:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    s = prs.slides.add_slide(prs.slide_layouts[6])
    sp = strategy["specialty"]

    _box(s, 0, 0, 13.333, 1.25, fill=DARK)
    _text(s, 0.5, 0.28, 9, 0.4, f"Warzone {sp}", size=24, color=WHITE, bold=True)
    _text(s, 0.5, 0.75, 9.5, 0.35, strategy.get("headline") or "Defina a frase síntese na página Estratégia",
          size=13, color=RGBColor(0xEA, 0xEE, 0xF0))
    _text(s, 10.2, 0.3, 2.7, 0.3, f"Atualizado em {date.today().strftime('%d/%m/%Y')}", size=10,
          color=RGBColor(0xEA, 0xEE, 0xF0), align=PP_ALIGN.RIGHT)

    kpis = (strategy.get("kpis") or [])[:4]
    if kpis:
        w = 12.33 / len(kpis)
        for i, k in enumerate(kpis):
            x = 0.5 + i * w
            _text(s, x, 1.42, w - 0.2, 0.45, k.get("value", ""), size=22, bold=True, color=GREEN)
            _text(s, x, 1.88, w - 0.2, 0.35, k.get("label", ""), size=9, color=MUTED)
    top = 2.35 if kpis else 1.5

    _text(s, 0.5, top, 4.0, 0.3, "1. Tese", size=12, bold=True)
    y = top + 0.38
    for label, key in (("Problema", "problem"), ("Escolha", "choice"), ("Ação", "action")):
        _box(s, 0.5, y, 4.0, 0.95, fill=SOFT, radius=True)
        _text(s, 0.65, y + 0.1, 3.7, 0.8, [[(label + "  ", {"bold": True, "color": DARK}),
                                            (strategy.get(key) or "A preencher", {})]], size=9.5)
        y += 1.05

    jx = 4.75
    _text(s, jx, top, 4.0, 0.3, "2. Jornada", size=12, bold=True)
    y = top + 0.38
    for j in (strategy.get("journey") or [])[:8]:
        st = j.get("status", "")
        _box(s, jx, y + 0.05, 0.14, 0.14, fill=STATUS_COLORS.get(st, MUTED), radius=True)
        _text(s, jx + 0.25, y, 2.5, 0.3, j.get("phase", ""), size=9.5)
        _text(s, jx + 2.75, y, 1.1, 0.3, st.upper(), size=8, bold=True, color=STATUS_COLORS.get(st, MUTED))
        y += 0.38

    tx = 8.85
    _text(s, tx, top, 4.0, 0.3, "3. Decisão por território", size=12, bold=True)
    y = top + 0.38
    groups: dict[str, list[str]] = {}
    for t in strategy.get("territories") or []:
        groups.setdefault(t["decision"], []).append(t["name"])
    for dec in ["Atacar", "Expandir", "Defender", "Diferir", "Despriorizar"]:
        if dec not in groups:
            continue
        _box(s, tx, y, 1.1, 0.3, fill=DECISION_COLORS[dec], radius=True)
        _text(s, tx, y + 0.06, 1.1, 0.2, dec.upper(), size=8, bold=True, color=WHITE, align=PP_ALIGN.CENTER)
        _text(s, tx + 1.2, y + 0.04, 2.8, 0.5, " · ".join(groups[dec])[:140], size=9)
        y += 0.55

    by = 5.75
    _text(s, 0.5, by - 0.05, 7.5, 0.3, "4. Prioridades P0 e P1", size=12, bold=True)
    pr = priorities[:8]
    cols = 4
    cw = 7.6 / cols
    for i, p in enumerate(pr):
        cx = 0.5 + (i % cols) * cw
        cy = by + 0.32 + (i // cols) * 0.6
        _box(s, cx, cy, cw - 0.12, 0.52, fill=WHITE, radius=True, line=RGBColor(0x8A, 0xA9, 0xB7))
        _text(s, cx + 0.1, cy + 0.06, cw - 0.3, 0.2, [[(f"{p.get('priority') or ''} ", {"bold": True, "color": GREEN}),
                                                      (p.get("name") or "", {"bold": True})]], size=9)
        _text(s, cx + 0.1, cy + 0.28, cw - 0.3, 0.2, " · ".join(x for x in [p.get("route"), p.get("expected_launch")] if x) or "Rota a definir",
              size=8, color=MUTED)
    if not pr:
        _text(s, 0.5, by + 0.35, 7.5, 0.3, "Nenhum ativo P0 ou P1 cadastrado nesta especialidade.", size=9, color=MUTED)

    gx = 8.85
    _text(s, gx, by - 0.05, 4.0, 0.3, "5. Gatilhos", size=12, bold=True)
    y = by + 0.32
    for t in (strategy.get("triggers") or [])[:5]:
        d = t.get("date")
        dtxt = date.fromisoformat(d).strftime("%d/%m/%y") if isinstance(d, str) and d else ""
        _text(s, gx, y, 4.0, 0.25, [[(dtxt + "  " if dtxt else "", {"bold": True, "color": GREEN}), (t.get("text", ""), {})]], size=9)
        y += 0.25

    _text(s, 0.5, 7.12, 10, 0.25, "Fonte: " + (strategy.get("source_note") or "New Products Intelligence Hub") +
          " · Uso interno e confidencial", size=8, color=MUTED)
    _logo(s, logo_path, 12.15, 7.05, 0.3)

    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()


def asset_sheet(asset: dict, events: list[dict], fv: dict | None, logo_path: str | None) -> bytes:
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    s = prs.slides.add_slide(prs.slide_layouts[6])
    _box(s, 0, 0, 4.6, 7.5, fill=DARK)
    _text(s, 0.5, 0.6, 3.7, 0.3, f"{asset.get('specialty') or ''} · {asset.get('territory') or 'Território a definir'}",
          size=11, color=RGBColor(0xEA, 0xEE, 0xF0))
    _text(s, 0.5, 1.0, 3.7, 1.4, asset.get("name") or "", size=28, bold=True, color=WHITE)
    _text(s, 0.5, 2.5, 3.7, 0.5, asset.get("molecule") or "", size=12, color=RGBColor(0xEA, 0xEE, 0xF0))
    y = 3.4
    for label, key in (("Fase Libbs", "libbs_phase"), ("Prioridade", "priority"), ("Rota", "route"),
                       ("Lançamento previsto", "expected_launch"), ("Responsável", "owner")):
        _text(s, 0.5, y, 3.7, 0.2, label, size=9, color=RGBColor(0xCD, 0xF1, 0xD6))
        _text(s, 0.5, y + 0.22, 3.7, 0.3, asset.get(key) or "Sem informação", size=13, bold=True, color=WHITE)
        y += 0.7
    _logo(s, logo_path, 0.5, 6.95, 0.3)

    x = 5.1
    _text(s, x, 0.6, 7.7, 0.35, "Visão geral", size=16, bold=True)
    rows = [("Indicação", asset.get("indication")), ("Empresa", " · ".join(v for v in [asset.get("company"), asset.get("country")] if v)),
            ("Fase clínica", asset.get("clinical_phase")), ("Forma e via", " · ".join(v for v in [asset.get("pharmaceutical_form"), asset.get("administration_route")] if v)),
            ("Mecanismo", asset.get("mechanism")), ("Status atual", asset.get("status_note")),
            ("Próxima ação", asset.get("next_action"))]
    y = 1.1
    for label, val in rows:
        _text(s, x, y, 1.8, 0.3, label, size=10, bold=True, color=MUTED)
        _text(s, x + 1.9, y, 5.8, 0.42, (val or "Sem informação")[:220], size=10)
        y += 0.46
    _text(s, x, y + 0.15, 7.7, 0.35, "Movimentos competitivos", size=16, bold=True)
    y += 0.6
    for e in events[:6]:
        d = e.get("event_date")
        dtxt = d.strftime("%d/%m/%Y") if isinstance(d, date) else "Sem data"
        _text(s, x, y, 7.7, 0.3, [[(f"{dtxt}  ", {"bold": True, "color": GREEN}),
                                   (f"{e.get('kind')} · {e.get('company') or ''}", {"bold": True}),
                                   ((" · " + (e.get("description") or "")[:90]) if e.get("description") else "", {"color": MUTED})]], size=9.5)
        y += 0.32
    if not events:
        _text(s, x, y, 7.7, 0.3, "Nenhum evento registrado.", size=10, color=MUTED)
    if fv and (fv.get("conclusion") or fv.get("gate")):
        _box(s, x, 6.25, 7.7, 0.8, fill=SOFT, radius=True)
        _text(s, x + 0.15, 6.35, 7.4, 0.6, [[("FV " + (fv.get("gate") or "") + "  ", {"bold": True, "color": DARK}),
                                             ((fv.get("conclusion") or "")[:260], {})]], size=9.5)
    _text(s, x, 7.15, 7.7, 0.2, f"Gerado em {date.today().strftime('%d/%m/%Y')} · Uso interno e confidencial", size=8, color=MUTED)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()
