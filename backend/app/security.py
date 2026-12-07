"""Autenticacao, sessao em cookie httpOnly, CSRF e limitacao de tentativas."""
import hmac
import re
import secrets
import threading
import time
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import User

SESSION_COOKIE = "nph_session"
CSRF_COOKIE = "nph_csrf"
CSRF_HEADER = "x-csrf-token"
_ph = PasswordHasher()
_DUMMY_HASH = _ph.hash("senha-ficticia-para-tempo-constante")


# ---------- senhas ----------
def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str | None) -> bool:
    try:
        return _ph.verify(hashed or _DUMMY_HASH, pw) and hashed is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


COMMON = {"12345678", "password", "senha123", "libbs123", "qwerty123", "123456789", "1234567890"}


def password_problems(pw: str, email: str = "") -> list[str]:
    errs = []
    if len(pw) < 10:
        errs.append("Use pelo menos 10 caracteres.")
    if len(pw) > 128:
        errs.append("Use no máximo 128 caracteres.")
    if not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw):
        errs.append("Combine letras e números.")
    low = pw.lower()
    if low in COMMON or (email and email.split("@")[0].lower() in low and len(email.split("@")[0]) >= 4):
        errs.append("Evite senhas óbvias ou que contenham seu e-mail.")
    return errs


def temp_password() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    core = "".join(secrets.choice(alphabet) for _ in range(12))
    return core + str(secrets.randbelow(90) + 10)


# ---------- limitador de tentativas (memoria do processo) ----------
class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window_s: int) -> bool:
        """Registra uma tentativa. Retorna False se o limite foi excedido."""
        now = time.monotonic()
        with self._lock:
            arr = [t for t in self._hits.get(key, []) if now - t < window_s]
            allowed = len(arr) < limit
            if allowed:
                arr.append(now)
            self._hits[key] = arr
            if len(self._hits) > 20000:
                self._hits.clear()
            return allowed

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    # Atras de proxy confiavel (Render/nginx) o primeiro IP de X-Forwarded-For e o cliente
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else "desconhecido"


# ---------- sessao ----------
def issue_session(response: Response, user: User) -> str:
    s = get_settings()
    csrf = secrets.token_urlsafe(32)
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": str(user.id),
            "tv": user.token_version,
            "csrf": csrf,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(hours=s.session_hours)).timestamp()),
            "jti": secrets.token_hex(8),
        },
        s.secret_key,
        algorithm="HS256",
    )
    max_age = s.session_hours * 3600
    response.set_cookie(SESSION_COOKIE, token, max_age=max_age, httponly=True,
                        secure=s.cookie_secure, samesite="lax", path="/")
    response.set_cookie(CSRF_COOKIE, csrf, max_age=max_age, httponly=False,
                        secure=s.cookie_secure, samesite="lax", path="/")
    return csrf


def clear_session(response: Response) -> None:
    s = get_settings()
    for name in (SESSION_COOKIE, CSRF_COOKIE):
        response.delete_cookie(name, path="/", secure=s.cookie_secure, samesite="lax")


def _decode(token: str) -> dict:
    return jwt.decode(token, get_settings().secret_key, algorithms=["HS256"],
                      options={"require": ["exp", "sub", "tv", "csrf"]})


UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


def current_user_any(request: Request, db: Session = Depends(get_db)) -> User:
    """Usuario autenticado, mesmo que ainda precise trocar a senha."""
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    try:
        claims = _decode(token)
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    if request.method in UNSAFE:
        sent = request.headers.get(CSRF_HEADER, "")
        if not sent or not hmac.compare_digest(sent, str(claims.get("csrf", ""))):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Falha de verificação de segurança. Recarregue a página.")
    user = db.get(User, int(claims["sub"]))
    if not user or not user.is_active or user.token_version != claims["tv"]:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão expirada. Entre novamente.")
    return user


def current_user(user: User = Depends(current_user_any)) -> User:
    if user.must_change_password:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Troque sua senha temporária para continuar.")
    return user


def require_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Apenas administradores podem fazer isso.")
    return user
