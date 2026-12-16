import os

# Never read the developer's real .env files during tests.
os.environ["ECHO_SKIP_DOTENV"] = "1"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from starlette.requests import Request  # noqa: E402

from app.main import app  # noqa: E402
from app.rate_limit import reset_rate_limits  # noqa: E402


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)
    reset_rate_limits()
    yield


@pytest.fixture
def client():
    return TestClient(app, raise_server_exceptions=False)


def make_request(cookies: dict[str, str] | None = None, ip: str = "203.0.113.7") -> Request:
    """A bare request carrying `cookies`, for testing request helpers."""
    headers = [(b"x-forwarded-for", ip.encode())]
    if cookies:
        cookie = "; ".join(f"{k}={v}" for k, v in cookies.items())
        headers.append((b"cookie", cookie.encode()))
    return Request({"type": "http", "method": "GET", "path": "/", "headers": headers})
