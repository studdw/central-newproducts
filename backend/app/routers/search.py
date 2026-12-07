from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import User
from ..schemas import SearchIn
from ..security import current_user, limiter
from ..services.smartsearch import answer

router = APIRouter(prefix="/api/assistant", tags=["assistant"])


@router.post("")
def ask(body: SearchIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not limiter.hit(f"ask:{user.id}", 60, 60):
        raise HTTPException(429, "Muitas perguntas em sequência. Aguarde um minuto.")
    return answer(db, body.q, body.specialty)
