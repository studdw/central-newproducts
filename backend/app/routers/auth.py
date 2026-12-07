from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from ..audit import log
from ..db import get_db
from ..models import User
from ..schemas import ChangePasswordIn, LoginIn, UserOut
from ..security import (clear_session, client_ip, current_user_any, hash_password, issue_session, limiter,
                        password_problems, verify_password)

router = APIRouter(prefix="/api/auth", tags=["auth"])
GENERIC = "E-mail ou senha incorretos."
LOCK_AFTER = 8
LOCK_MIN = 15


def _aware(dt):
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    email = body.email.strip().lower()
    if not limiter.hit(f"ip:{ip}", 30, 900) or not limiter.hit(f"em:{email}", 10, 900):
        raise HTTPException(429, "Muitas tentativas. Aguarde alguns minutos e tente novamente.")
    user = db.query(User).filter(User.email == email).first()
    now = datetime.now(timezone.utc)
    if user and user.locked_until and _aware(user.locked_until) > now:
        verify_password(body.password, None)
        raise HTTPException(429, "Conta temporariamente bloqueada por excesso de tentativas. Tente em 15 minutos.")
    ok = verify_password(body.password, user.password_hash if user else None)
    if not user or not ok or not user.is_active:
        if user:
            user.failed_logins += 1
            if user.failed_logins >= LOCK_AFTER:
                user.locked_until = now + timedelta(minutes=LOCK_MIN)
                user.failed_logins = 0
                log(db, user, "user", user.id, "bloqueio", label=user.email)
            db.commit()
        raise HTTPException(401, GENERIC)
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    db.commit()
    limiter.reset(f"em:{email}")
    csrf = issue_session(response, user)
    return {"user": UserOut.model_validate(user).model_dump(), "csrf": csrf}


@router.post("/logout")
def logout(response: Response):
    clear_session(response)
    return {"ok": True}


@router.get("/me")
def me(user: User = Depends(current_user_any)):
    return UserOut.model_validate(user)


@router.post("/change-password")
def change_password(body: ChangePasswordIn, response: Response,
                    user: User = Depends(current_user_any), db: Session = Depends(get_db)):
    if not limiter.hit(f"pw:{user.id}", 8, 900):
        raise HTTPException(429, "Muitas tentativas. Aguarde alguns minutos.")
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "Senha atual incorreta.")
    if body.new_password == body.current_password:
        raise HTTPException(400, "A nova senha precisa ser diferente da atual.")
    probs = password_problems(body.new_password, user.email)
    if probs:
        raise HTTPException(400, " ".join(probs))
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.token_version += 1  # encerra outras sessoes
    log(db, user, "user", user.id, "troca de senha", label=user.email)
    db.commit()
    csrf = issue_session(response, user)
    return {"user": UserOut.model_validate(user).model_dump(), "csrf": csrf}
