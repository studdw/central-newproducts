from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..audit import log
from ..config import get_settings
from ..db import get_db
from ..models import User
from ..schemas import UserCreate, UserOut, UserUpdate
from ..security import hash_password, require_admin, temp_password

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserOut])
def list_users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.query(User).order_by(User.name).all()


@router.post("")
def create_user(body: UserCreate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    email = str(body.email).lower()
    dom = get_settings().allowed_email_domain
    if dom and not email.endswith("@" + dom):
        raise HTTPException(400, f"Somente e-mails @{dom} podem ser cadastrados.")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(409, "Já existe um usuário com este e-mail.")
    pw = temp_password()
    u = User(email=email, name=body.name, role=body.role, password_hash=hash_password(pw), must_change_password=True)
    db.add(u)
    db.flush()
    log(db, admin, "user", u.id, "criação", label=email)
    db.commit()
    return {"user": UserOut.model_validate(u).model_dump(), "temporary_password": pw}


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: int, body: UserUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Usuário não encontrado.")
    if u.id == admin.id and (body.is_active is False or body.role == "member"):
        raise HTTPException(400, "Você não pode remover seu próprio acesso de administrador.")
    for f in ("name", "role", "is_active"):
        v = getattr(body, f)
        if v is not None and v != getattr(u, f):
            log(db, admin, "user", u.id, "alteração", label=u.email, field=f, old=getattr(u, f), new=v)
            setattr(u, f, v)
            if f in ("is_active", "role"):
                u.token_version += 1
    db.commit()
    return u


@router.post("/{user_id}/reset-password")
def reset_password(user_id: int, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "Usuário não encontrado.")
    pw = temp_password()
    u.password_hash = hash_password(pw)
    u.must_change_password = True
    u.token_version += 1
    u.failed_logins = 0
    u.locked_until = None
    log(db, admin, "user", u.id, "redefinição de senha", label=u.email)
    db.commit()
    return {"temporary_password": pw}
