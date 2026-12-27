"""Studio routes — the per-project workspace record that holds assistant conversations.

All state is persisted in SQLite via app.db.repo; the JSON file workspace store
is kept only as a migration source (handled at startup in engine.py).
"""

from __future__ import annotations

import time
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.engine import SessionLocal
from app.db import repo
from app import access
from app.limits import check

router = APIRouter(prefix="/studio", tags=["studio"])


# ── Dependency ─────────────────────────────────────────────────────────────────

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# ── Helpers ────────────────────────────────────────────────────────────────────

def _now_ms() -> int:
    return int(time.time() * 1000)


def _ws_id(raw: str | None) -> str:
    value = raw or "default"
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", value):
        raise HTTPException(400, "Workspace ID must use 1–64 letters, numbers, underscores or hyphens")
    return value


# ── /workspace — backward-compatible envelope ──────────────────────────────────

class WorkspacePutBody(BaseModel):
    workspaceId: Optional[str] = "default"
    section: str
    data: Optional[dict] = None


@router.get("/workspace")
def get_workspace(
    request: Request,
    workspaceId: Optional[str] = Query(default="default"),
    section: str = Query(default="all"),
    db: Session = Depends(get_db),
):
    ws_id = _ws_id(workspaceId)
    access.require(db, ws_id, access.owner_of(request))
    ws = repo.get_or_create_workspace(db, ws_id)
    db.commit()

    if section == "chat":
        return {"success": True, "data": _load_chat(db, ws_id)}
    if section == "input":
        return {"success": True, "data": {"draft": "", "updatedAt": _now_ms()}}
    if section == "codebase":
        return {"success": True, "data": _load_codebase(db, ws_id, ws)}
    # all
    out = {
        "workspaceId": ws_id,
        "chat": _load_chat(db, ws_id),
        "codebase": _load_codebase(db, ws_id, ws),
    }
    return {"success": True, "data": out}


@router.put("/workspace")
def put_workspace(body: WorkspacePutBody, request: Request, db: Session = Depends(get_db)):
    ws_id = _ws_id(body.workspaceId)
    access.require(db, ws_id, access.owner_of(request))
    check(request, "save")
    repo.get_or_create_workspace(db, ws_id)

    data = body.data or {}
    if body.section == "chat":
        # Persist chat messages
        if "messages" in data:
            repo.clear_chat_messages(db, ws_id)
            for msg in data["messages"]:
                role = msg.get("role", "user")
                repo.append_chat_message(
                    db,
                    ws_id,
                    role="assistant" if role == "model" else role,
                    content=msg.get("text", msg.get("content", "")),
                    type=msg.get("type", "text"),
                )
        db.commit()
        return {"success": True}

    if body.section == "codebase":
        # PUT represents a snapshot: deleted/renamed files must not reappear.
        files = data.get("files", [])
        incoming_names = {f.get("name") for f in files}
        for existing in repo.list_files(db, ws_id):
            if existing.name not in incoming_names:
                db.delete(existing)
        for f in files:
            repo.upsert_file(
                db,
                ws_id,
                name=f.get("name", "sketch.ino"),
                content=f.get("content", ""),
                type=f.get("type", "code"),
            )
        # Persist wiring
        wiring = data.get("wiring")
        if "wiring" in data:
            if wiring:
                repo.upsert_wiring(db, ws_id, wiring)
            else:
                from app.db.models import Wiring
                existing = db.get(Wiring, ws_id)
                if existing:
                    db.delete(existing)
        # Persist mode
        mode = data.get("deviceMode", data.get("mode"))
        if mode and mode not in ("arduino", "raspberry-pi"):
            raise HTTPException(400, "Unsupported device mode")
        repo.update_workspace(db, ws_id, updated_at=datetime.now(timezone.utc), **({"mode": mode} if mode else {}))
        db.commit()
        return {"success": True}

    if body.section == "input":
        # Input draft is ephemeral — no-op (not worth persisting)
        return {"success": True}

    return {"success": False, "error": "Invalid section"}


@router.delete("/workspace")
def delete_workspace(
    request: Request,
    workspaceId: Optional[str] = Query(default="default"),
    section: str = Query(default="chat"),
    db: Session = Depends(get_db),
):
    ws_id = _ws_id(workspaceId)
    access.require(db, ws_id, access.owner_of(request))
    if section == "chat":
        repo.clear_chat_messages(db, ws_id)
        repo.clear_agent_turns(db, ws_id)
        db.commit()
        return {"success": True}
    return {"success": False, "error": "Invalid section"}


# ── Private serialisation helpers ─────────────────────────────────────────────

def _load_chat(db: Session, ws_id: str) -> dict:
    msgs = repo.list_chat_messages(db, ws_id)
    turns = repo.list_agent_turns(db, ws_id)
    tool_calls = repo.list_tool_calls(db, ws_id)
    import json
    return {
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "type": m.type,
                "content": m.content,
                "text": m.content,
                "timestamp": int(m.created_at.replace(tzinfo=timezone.utc).timestamp() * 1000),
                "isError": m.type == "error",
            }
            for m in msgs
        ],
        "agentHistory": [
            {
                "role": t.role,
                "parts": json.loads(t.content) if t.content.startswith("[") else [{"text": t.content}],
            }
            for t in turns
        ],
        "toolCalls": [
            {
                "id": tc.id,
                "action": tc.tool,
                "tool": tc.tool,
                "args": json.loads(tc.args_json or "{}"),
                "elapsedMs": tc.elapsed_ms,
                "result": tc.result,
                "startedAt": int(tc.started_at.replace(tzinfo=timezone.utc).timestamp() * 1000),
                "label": tc.label,
                "emoji": tc.emoji,
                "status": tc.status,
                "durationMs": tc.elapsed_ms,
                "outputPreview": tc.result,
                "provider": tc.provider,
                "model": tc.model,
                "tokenUsage": {
                    "prompt": tc.prompt_tokens or 0,
                    "completion": tc.completion_tokens or 0,
                    "total": tc.total_tokens or 0,
                } if tc.total_tokens else None,
                "filesModified": json.loads(tc.files_modified_json) if tc.files_modified_json else [],
            }
            for tc in tool_calls
        ],
        "updatedAt": max((int(m.created_at.replace(tzinfo=timezone.utc).timestamp() * 1000) for m in msgs), default=0),
    }


def _load_codebase(db: Session, ws_id: str, ws) -> dict:
    files = repo.list_files(db, ws_id)
    wiring = repo.get_wiring(db, ws_id)
    return {
        "files": [
            {"name": f.name, "content": f.content, "type": f.type}
            for f in files
        ],
        "wiring": wiring,
        "mode": ws.mode,
        "deviceMode": ws.mode,
        "name": ws.name,
        "activeFileName": files[0].name if files else None,
        "updatedAt": int(ws.updated_at.replace(tzinfo=timezone.utc).timestamp() * 1000) if files else 0,
    }
