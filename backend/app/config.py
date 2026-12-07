"""Configuracao lida exclusivamente de variaveis de ambiente. Nenhum segredo fica no codigo."""
import os
import secrets
from functools import lru_cache


def _bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "sim"}


class Settings:
    def __init__(self) -> None:
        self.env = os.getenv("APP_ENV", "dev")
        self.database_url = os.getenv("DATABASE_URL", "sqlite:///./nph_dev.db")
        secret = os.getenv("SECRET_KEY", "")
        if not secret:
            if self.env == "prod":
                raise RuntimeError("SECRET_KEY obrigatoria em producao")
            secret = secrets.token_urlsafe(48)  # dev: muda a cada reinicio
        if self.env == "prod" and len(secret) < 32:
            raise RuntimeError("SECRET_KEY precisa ter pelo menos 32 caracteres")
        self.secret_key = secret
        self.session_hours = int(os.getenv("SESSION_HOURS", "8"))
        self.cookie_secure = _bool("COOKIE_SECURE", self.env == "prod")
        self.cors_origins = [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
        self.upload_dir = os.getenv("UPLOAD_DIR", "./storage")
        self.max_upload_mb = int(os.getenv("MAX_UPLOAD_MB", "50"))
        self.allowed_email_domain = os.getenv("ALLOWED_EMAIL_DOMAIN", "").strip().lower()
        self.admin_email = os.getenv("ADMIN_EMAIL", "").strip().lower()
        self.admin_password = os.getenv("ADMIN_PASSWORD", "")
        self.admin_name = os.getenv("ADMIN_NAME", "Administrador")
        self.seed_demo = _bool("SEED_DEMO", False)
        self.demo_mode = _bool("DEMO_MODE", False)


@lru_cache
def get_settings() -> Settings:
    return Settings()
