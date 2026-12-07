import re
import unicodedata


def norm(text: str | None) -> str:
    """Minusculas, sem acentos, espacos simples. Usado em busca e deduplicacao."""
    if not text:
        return ""
    t = unicodedata.normalize("NFKD", str(text))
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = t.lower()
    t = re.sub(r"[^a-z0-9%+.\- ]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def clean_text(value, max_len: int = 4000) -> str | None:
    """Remove caracteres de controle e limita tamanho."""
    if value is None:
        return None
    s = str(value)
    s = "".join(ch for ch in s if ch in "\n\t" or (ord(ch) >= 32 and ord(ch) != 127))
    s = s.replace("\u200b", "").strip()
    return s[:max_len] or None
