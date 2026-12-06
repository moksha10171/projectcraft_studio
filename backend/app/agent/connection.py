"""Check a provider the way the assistant will use it: a real turn with the assistant's own tool definitions."""
from __future__ import annotations

import json
import time

from app.agent.loop import _call_provider_turn, _tool_specs
from app.agent.providers import resolve_provider
from app.agent.session import TOOL_MAP

SYSTEM = "You are checking a connection. Do exactly what the user asks and nothing else."
WITH_TOOLS = "Call the LIST_FILES tool once. Do not write any other text."
WITHOUT_TOOLS = "Reply with the single word: ready"
MAX_TOKENS = 2048  # Room for models that reason before they answer.


async def check_connection(config: dict) -> dict:
    """Returns {ok, tools, message, provider, model, durationMs}. `tools` is None when native tool calls are off."""
    provider, key, model, base_url = resolve_provider(config)
    native = bool(config.get("supportsNativeTools", provider != "custom"))
    specs = _tool_specs(list(TOOL_MAP)) if native else None
    try:
        temperature = min(2.0, max(0.0, float(config.get("temperature", 0.2))))
    except (TypeError, ValueError):
        temperature = 0.2
    started = time.monotonic()
    text, called, failure = "", False, None
    stream = await _call_provider_turn(provider, key, model, [{"role": "user", "content": WITH_TOOLS if native else WITHOUT_TOOLS}],
                                       SYSTEM, specs, temperature, MAX_TOKENS, base_url)
    async for raw in stream:
        event = json.loads(raw.decode().removeprefix("data: ").strip())
        if event["type"] == "text_delta":
            text += event["text"]
        elif event["type"] == "tool_call":
            called = True
        elif event["type"] == "error":
            failure = event["message"]
    result = {"provider": provider, "model": model, "durationMs": round((time.monotonic() - started) * 1000),
              "tools": called if native else None}
    if failure:
        return {**result, "ok": False, "tools": None, "message": failure}
    if native and called:
        return {**result, "ok": True, "message": f"Connected to {model}. It can read and edit your project."}
    if native:
        return {**result, "ok": True, "message": f"{model} replied but did not call the test tool. If the assistant cannot read or edit files, turn off Native Tool Calling."}
    if not text.strip():
        return {**result, "ok": False, "message": f"{model} returned an empty reply. Check the model ID."}
    return {**result, "ok": True, "message": f"Connected to {model}. It will call tools through text blocks."}
