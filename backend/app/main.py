import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import seed
from .config import get_settings
from .db import Base, SessionLocal, engine
from . import intel_models  # noqa: F401  registra as tabelas novas
from .routers import (alerts, assets, auth, competitive, data_hub, documents, history, io, market, meta, ml,
                      monitoring, search, strategy, users)

settings = get_settings()
logger = logging.getLogger("nph")
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_app):
    if settings.env != "prod":
        Base.metadata.create_all(engine)  # em producao use: alembic upgrade head
    db = SessionLocal()
    try:
        seed.run(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="New Products Intelligence Hub",
    docs_url="/api/docs" if settings.env != "prod" else None,
    redoc_url=None,
    openapi_url="/api/openapi.json" if settings.env != "prod" else None,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    h = response.headers
    h["X-Content-Type-Options"] = "nosniff"
    h["X-Frame-Options"] = "DENY"
    h["Referrer-Policy"] = "no-referrer"
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    h["Cross-Origin-Opener-Policy"] = "same-origin"
    if not request.url.path.startswith("/api/docs"):
        h["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    h["Cache-Control"] = "no-store"
    if settings.cookie_secure:
        h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    msgs = []
    for e in exc.errors()[:5]:
        loc = ".".join(str(x) for x in e.get("loc", []) if x not in ("body", "query"))
        msg = str(e.get("msg", "")).replace("Value error, ", "")
        msgs.append(f"{loc}: {msg}" if loc else msg)
    return JSONResponse(status_code=422, content={"detail": "Dados inválidos. " + " | ".join(msgs)})


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    logger.exception("Erro não tratado em %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Erro interno. Tente novamente ou avise o administrador."})


for r in (auth, users, meta, assets, strategy, documents, search, alerts, history, io,
          data_hub, competitive, market, monitoring, ml):
    app.include_router(r.router)


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health():
    return {"status": "ok"}
