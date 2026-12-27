from __future__ import annotations

import logging
import os
from datetime import datetime, timezone

from fastapi import APIRouter

from app.agent.settings import WORKSPACE_AGENT_NAME
from app.agent.providers import DEFAULT_MODELS
from app.agent.settings import DEFAULT_GEMINI_MODEL, DEFAULT_GROQ_MODEL
from app.routes.projects import _get_categories, _get_projects

router = APIRouter(tags=["health"])
log = logging.getLogger(__name__)


from app.access import public_site


def _db_status() -> dict:
    try:
        from app.db.engine import SessionLocal
        from app.db.models import Workspace
        with SessionLocal() as s:
            count = s.query(Workspace).count()
        return {"status": "ok", "workspaces": count}
    except Exception:
        log.exception("Database check failed")
        return {"status": "error"}


def _has_key(name: str) -> bool:
    return bool(os.environ.get(name, "").strip())


@router.get("/health")
def health():
    has_gemini = _has_key("GEMINI_API_KEY")
    has_groq = _has_key("GROQ_API_KEY")
    has_ai = any(_has_key(f"{name.upper()}_API_KEY") for name in DEFAULT_MODELS)

    try:
        projects = _get_projects()
        categories = _get_categories()
        data_ok = True
        project_count = len(projects)
        category_count = len(categories)
    except Exception:
        data_ok = False
        project_count = 0
        category_count = 0

    env_status = "ok" if has_ai else "needs_config"

    return {
        "status": "healthy" if data_ok else "degraded",
        "mode": "public" if public_site() else "self-hosted",
        "auth": "none",
        "backend": "python",
        "checks": {
            "server": {
                "status": "ok",
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
            "environment": {
                "status": env_status,
                "hasGeminiKey": has_gemini,
                "hasGroqKey": has_groq,
                "hasAiProvider": has_ai,
                "geminiModel": DEFAULT_GEMINI_MODEL,
                "groqModel": DEFAULT_GROQ_MODEL,
            },
            "agent": {
                "status": "ok",
                "name": WORKSPACE_AGENT_NAME,
                "endpoint": "/api/agent",
            },
            "data": {
                "status": "ok" if data_ok else "error",
                "projectCount": project_count,
                "categoryCount": category_count,
            },
            "database": _db_status(),
        },
        "setup": {
            "envFile": "frontend/.env.local",
            "exampleFile": ".env.local.example",
            "docs": "README.md",
        },
    }
