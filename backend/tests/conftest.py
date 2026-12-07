import os
import sys
import tempfile

_tmp = tempfile.mkdtemp()
os.environ.update({
    "APP_ENV": "test", "DATABASE_URL": f"sqlite:///{_tmp}/test.db", "UPLOAD_DIR": f"{_tmp}/storage",
    "SECRET_KEY": "x" * 48, "ADMIN_EMAIL": "admin@libbs.com.br", "ADMIN_PASSWORD": "SenhaForte2026",
    "SEED_DEMO": "true", "ALLOWED_EMAIL_DOMAIN": "libbs.com.br",
})
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
sys.path.insert(0, os.path.dirname(__file__))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.security import limiter  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def login(c, email="admin@libbs.com.br", pw="SenhaForte2026"):
    limiter._hits.clear()
    r = c.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    c.headers["X-CSRF-Token"] = r.json()["csrf"]
    return r.json()


@pytest.fixture(scope="session")
def admin(client):
    data = login(client)
    if data["user"]["must_change_password"]:
        r = client.post("/api/auth/change-password", json={"current_password": "SenhaForte2026", "new_password": "NovaSenha2026x"})
        assert r.status_code == 200, r.text
        client.headers["X-CSRF-Token"] = r.json()["csrf"]
    return client
