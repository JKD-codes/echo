"""Echo API.

A stateless AI service: speech-to-text, intent parsing, spoken answers and
insights. All data lives in the browser (localStorage); requests carry the
data they need. In development and production the Next.js app proxies
`/api/*` here (see next.config.ts).
"""

import logging

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError

from app import config  # noqa: F401  (loads .env before anything reads it)
from app.http import ApiError, api_error_handler, invalid_body_handler, server_error_handler
from app.routes import insights, voice

logging.basicConfig(level=logging.INFO)

app = FastAPI(title="Echo API", docs_url="/api/docs", openapi_url="/api/openapi.json")

app.add_exception_handler(ApiError, api_error_handler)
app.add_exception_handler(RequestValidationError, invalid_body_handler)
app.add_exception_handler(Exception, server_error_handler)

for module in (voice, insights):
    app.include_router(module.router)


@app.get("/api/health")
def health():
    return {"ok": True}
