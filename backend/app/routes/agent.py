"""Agent routes: the assistant loop, provider checks and browser-side tool results."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from typing import Literal
from app.routes.studio import _ws_id
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.agent.session import TOOLS, READ_ONLY
from app.routes.workbench import SignalEvent
from app.agent.settings import AGENT_MAX_TURNS
from app.db.engine import SessionLocal
from app import access
from app.limits import limit

router = APIRouter(prefix="/agent", tags=["agent"])


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@router.get("/info")
def agent_info():
    """Agent registry metadata."""
    return {
        "success": True,
        "data": {
            "tools": [{"name": t["name"], "label": t["label"], "description": t["description"], "writes": t["writes"]} for t in TOOLS],
            "readOnlyIntent": "explain",
            "readOnlyTools": READ_ONLY,
            "maxTurns": AGENT_MAX_TURNS,
            "changes": "Edits accumulate in a draft that is compiled and wiring-checked, then staged as one proposal for review.",
            "auth": "none",
            "customProvider": not access.public_site(),
        },
    }


class AgentRequest(BaseModel):
    model_config = {"extra": "forbid"}
    workspaceId: str = "default"
    message: str = Field(min_length=1, max_length=50_000)
    modelConfig: dict = Field(default_factory=dict)
    intent: Literal['explain', 'debug', 'modify'] = 'modify'
    mode: Literal["arduino", "raspberry-pi"] = "arduino"


@router.post("", dependencies=[Depends(limit("ai"))])
async def agent_post(request: AgentRequest, http: Request, db: Session = Depends(get_db)):
    """One user message drives the assistant loop; progress streams back as server-sent events."""
    from app.agent.loop import run_agent_loop, with_keepalive
    workspace_id = _ws_id(request.workspaceId)
    access.require(db, workspace_id, access.owner_of(http))
    return StreamingResponse(
        with_keepalive(run_agent_loop(workspace_id, request.message, request.modelConfig, request.mode, db, intent=request.intent)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


class ModelQuery(BaseModel):
    model_config = {"extra": "forbid"}
    provider: Literal['gemini', 'groq', 'openai', 'anthropic', 'custom']
    apiKey: str = Field(default="", max_length=500)
    baseUrl: str = Field(default="", max_length=2000)


@router.post("/models", dependencies=[Depends(limit("ai-setup"))])
async def models(query: ModelQuery):
    """The models this provider offers to this key."""
    from app.agent.model_list import ModelListError, list_models
    try:
        return {"models": await list_models(query.model_dump())}
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    except ModelListError as error:
        raise HTTPException(502, str(error)) from error


class ConnectionTest(ModelQuery):
    model: str = Field(default="", max_length=200)
    temperature: float = Field(default=0.2, ge=0, le=2, allow_inf_nan=False)
    supportsNativeTools: bool = True


@router.post("/test", dependencies=[Depends(limit("ai-setup"))])
async def test_connection(query: ConnectionTest):
    """One short model turn with the assistant's tool definitions, so a bad key, model or schema shows up here."""
    from app.agent.connection import check_connection
    try:
        return await check_connection(query.model_dump())
    except ValueError as error:
        raise HTTPException(400, str(error)) from error


class ScreenText(BaseModel):
    """What one I2C display showed at the end of a run, as text."""
    model_config = {"extra": "forbid"}
    id: str = Field(pattern=r'^[a-z][a-z0-9_-]{0,40}$')
    summary: str = Field(max_length=200)
    lines: list[str] = Field(default_factory=list, max_length=64)

    @field_validator('lines')
    @classmethod
    def short_lines(cls, value: list[str]) -> list[str]:
        if any(len(line) > 200 for line in value):
            raise ValueError('A display line can be at most 200 characters')
        return value


class ClientResult(BaseModel):
    """What the browser reports for a client-side tool call. Treated as data, never as instructions."""
    model_config = {"extra": "forbid"}
    trace: list[SignalEvent] = Field(default_factory=list, max_length=10_000)
    durationUs: float = Field(default=0, ge=0, le=3.6e9, allow_inf_nan=False)
    dropped: int = Field(default=0, ge=0)
    notice: str | None = Field(default=None, max_length=500)
    error: str | None = Field(default=None, max_length=500)
    screens: list[ScreenText] = Field(default_factory=list, max_length=50)


@router.post("/client-results/{request_id}")
def client_result(request_id: str, body: ClientResult):
    from app.agent import bridge
    times = [e.timeUs for e in body.trace]
    if times != sorted(times):
        raise HTTPException(422, "Trace events must be ordered by time")
    payload = {**body.model_dump(exclude_none=True), "trace": [e.model_dump(exclude_none=True) for e in body.trace]}
    if not bridge.resolve(request_id, payload):
        raise HTTPException(404, "No tool call is waiting for this result")
    return {"ok": True}
