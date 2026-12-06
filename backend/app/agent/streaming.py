
"""One model turn per provider, translated to the assistant's own events.

Events: text_delta, thinking, tool_call, assistant_blocks, usage, notice, error, done. Each provider has its
own request rules; they are applied here so the loop never has to know which one it is talking to.
"""
from __future__ import annotations

import json
import uuid
from typing import Any, AsyncIterator, Dict, List, Optional
from urllib.parse import quote

import httpx

from app.agent.protocol import anthropic_messages, gemini_messages, openai_messages
from app.agent.provider_http import LABELS, ProviderError, data_lines, error_fields, open_stream
from app.agent.providers import ensure_reachable_address

GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
TIMEOUT = httpx.Timeout(180.0, connect=20.0)
CUT_OFF = "The reply reached the Max Tokens limit and was cut off. Raise Max Tokens in the provider settings."
BAD_ARGUMENTS = "The arguments were cut off or were not valid JSON."
# Models whose declined requests the API can re-run on another model.
ANTHROPIC_FALLBACK_MODELS = {"claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"}
# Request changes a model turned out to need, so later turns do not repeat the rejected attempt.
_learned: dict[tuple, list[tuple]] = {}


def _encode(event: dict) -> bytes:
    return f"data: {json.dumps(event)}\n\n".encode("utf-8")


def _tool_call(name: str, arguments: str | dict | None, call_id: str | None, **extra) -> bytes:
    event = {"type": "tool_call", "tool": name, "call_id": call_id or uuid.uuid4().hex, **extra}
    if isinstance(arguments, dict) or arguments is None:
        event["args"] = arguments or {}
    else:
        try:
            parsed = json.loads(arguments or "{}")
            if not isinstance(parsed, dict):
                raise ValueError("not an object")
            event["args"] = parsed
        except ValueError:
            event["args"], event["invalid"] = {}, BAD_ARGUMENTS
    return _encode(event)


def _usage(prompt: int, completion: int, total: int | None = None) -> bytes:
    return _encode({"type": "usage", "prompt_tokens": prompt, "completion_tokens": completion,
                    "total_tokens": total or prompt + completion})


# ── Google Gemini ─────────────────────────────────────────────────────────────

def gemini_schema(schema: dict) -> dict | None:
    """Gemini accepts a subset of JSON Schema: unknown keywords and empty objects are rejected outright."""
    result = {key: value for key, value in schema.items() if key in ("type", "description", "enum", "format")}
    if schema.get("type") == "object":
        properties = {name: cleaned for name, value in (schema.get("properties") or {}).items()
                      if (cleaned := gemini_schema(value)) is not None}
        if not properties:
            return None
        result["properties"] = properties
        required = [name for name in schema.get("required") or [] if name in properties]
        if required:
            result["required"] = required
    if schema.get("type") == "array":
        items = gemini_schema(schema.get("items") or {"type": "string"})
        if items is None:
            return None
        result["items"] = items
    return result


def _gemini_tool(tool: dict) -> dict:
    parameters = gemini_schema(tool["input_schema"])
    return {"name": tool["name"], "description": tool["description"], **({"parameters": parameters} if parameters else {})}


async def _stream_gemini(
    api_key: str,
    model: str,
    messages: List[dict],
    system_prompt: str,
    temperature: float = 0.2,
    max_tokens: int = 8192,
    base_url: Optional[str] = None,
    tools: Optional[List[dict]] = None,
) -> AsyncIterator[bytes]:
    name = quote(model.removeprefix("models/"), safe="-._")
    url = f"{(base_url or GEMINI_BASE).rstrip('/')}/models/{name}:streamGenerateContent?alt=sse"
    headers = {"x-goog-api-key": api_key}  # In a header, the key cannot end up in URLs or error messages.
    body: Dict[str, Any] = {
        "contents": gemini_messages(messages),
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "generationConfig": {"temperature": temperature, "maxOutputTokens": max_tokens},
    }
    if tools:
        body["tools"] = [{"functionDeclarations": [_gemini_tool(tool) for tool in tools]}]

    prompt_tokens = output_tokens = 0
    finish = None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            async with open_stream(client, "gemini", model, url, headers=headers, body=body, key=api_key) as response:
                async for payload in data_lines(response):
                    try:
                        chunk = json.loads(payload)
                    except ValueError:
                        continue
                    if chunk.get("error"):
                        raise ProviderError(f"Google Gemini stopped: {error_fields(payload)[0] or 'unknown error'}")
                    blocked = (chunk.get("promptFeedback") or {}).get("blockReason")
                    if blocked:
                        raise ProviderError(f"Google Gemini blocked this request ({blocked}). Rephrase it and try again.")
                    candidate = (chunk.get("candidates") or [{}])[0]
                    for part in (candidate.get("content") or {}).get("parts") or []:
                        if part.get("text"):
                            yield _encode({"type": "thinking" if part.get("thought") else "text_delta", "text": part["text"]})
                        if part.get("functionCall"):
                            call = part["functionCall"]
                            yield _tool_call(call.get("name"), call.get("args") or {}, None, signature=part.get("thoughtSignature"))
                    usage = chunk.get("usageMetadata") or {}
                    prompt_tokens = usage.get("promptTokenCount", prompt_tokens)
                    if "candidatesTokenCount" in usage:
                        output_tokens = usage["candidatesTokenCount"] + usage.get("thoughtsTokenCount", 0)
                    finish = candidate.get("finishReason") or finish
        if finish == "MAX_TOKENS":
            yield _encode({"type": "notice", "message": CUT_OFF})
        elif finish and finish != "STOP":
            raise ProviderError(f"Google Gemini ended the reply early ({finish}). Try rephrasing, or choose another model.")
    except ProviderError as error:
        yield _encode({"type": "error", "message": str(error)})
        return
    if prompt_tokens or output_tokens:
        yield _usage(prompt_tokens, output_tokens)
    yield _encode({"type": "done", "stop_reason": finish or "stop"})


# ── OpenAI, Groq and compatible servers ───────────────────────────────────────

def _apply(body: dict, change: tuple) -> None:
    kind, key = change[0], change[1]
    if kind == "rename" and key in body:
        body[change[2]] = body.pop(key)
    elif kind == "drop":
        body.pop(key, None)
    elif kind == "set":
        body[key] = change[2]


def _openai_repair(changes: list[tuple]):
    """Newer and local models disagree about a few parameters; adjust what the server names and try again."""
    def repair(body: dict, headers: dict, message: str, param: str) -> bool:
        text = f"{param} {message}".lower()
        done = {change[1] for change in changes}
        change = None
        for old, new in (("max_tokens", "max_completion_tokens"), ("max_completion_tokens", "max_tokens")):
            if old in body and old in text and not done & {"max_tokens", "max_completion_tokens"}:
                change = ("rename", old, new)
                break
        if change is None:
            for key in ("temperature", "stream_options"):
                if key in body and key in text:
                    change = ("drop", key)
                    break
        if change is None and "reasoning_effort" in text and "reasoning_effort" not in done:
            if "reasoning_effort" in body:
                change = ("drop", "reasoning_effort")
            elif body.get("tools"):  # Some reasoning models take tools here only with reasoning switched off.
                change = ("set", "reasoning_effort", "none")
        if change is None:
            return False
        changes.append(change)
        _apply(body, change)
        return True
    return repair


async def _stream_openai_compatible(
    api_key: str,
    model: str,
    messages: List[dict],
    base_url: str,
    provider: str,
    temperature: float = 0.2,
    max_tokens: int = 8192,
    tools: Optional[List[dict]] = None,
) -> AsyncIterator[bytes]:
    url = f"{base_url.rstrip('/')}/chat/completions"
    body: Dict[str, Any] = {
        "model": model,
        "messages": openai_messages(messages),
        "temperature": temperature,
        ("max_tokens" if provider == "custom" else "max_completion_tokens"): max_tokens,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    if tools:
        body["tools"] = [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                                          "parameters": t["input_schema"]}} for t in tools]
        body["tool_choice"] = "auto"
    learned_for = (url, model, bool(tools))
    changes = list(_learned.get(learned_for, []))
    for change in changes:
        _apply(body, change)

    buffers: Dict[int, Dict[str, str]] = {}
    finish = None
    usage = None

    def flush():
        events = [_tool_call(b["name"], b["args"], b["id"]) for b in buffers.values() if b["name"]]
        buffers.clear()
        return events

    try:
        if provider == "custom":
            await ensure_reachable_address(base_url)
        headers = {"Content-Type": "application/json", **({"Authorization": f"Bearer {api_key}"} if api_key else {})}
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            async with open_stream(client, provider, model, url, headers=headers, body=body, key=api_key,
                                   repair=_openai_repair(changes)) as response:
                if changes:
                    _learned[learned_for] = changes
                async for payload in data_lines(response):
                    if payload == "[DONE]":
                        break
                    try:
                        chunk = json.loads(payload)
                    except ValueError:
                        continue
                    if chunk.get("error"):
                        raise ProviderError(f"{LABELS.get(provider, provider)} stopped: {error_fields(payload)[0] or 'unknown error'}")
                    usage = chunk.get("usage") or (chunk.get("x_groq") or {}).get("usage") or usage
                    choice = (chunk.get("choices") or [{}])[0]
                    delta = choice.get("delta") or {}
                    reasoning = delta.get("reasoning_content") or delta.get("reasoning")
                    if isinstance(reasoning, str) and reasoning:
                        yield _encode({"type": "thinking", "text": reasoning})
                    for text in (delta.get("content"), delta.get("refusal")):
                        if text:
                            yield _encode({"type": "text_delta", "text": text})
                    for item in delta.get("tool_calls") or []:
                        index = item.get("index", 0)
                        buffer = buffers.setdefault(index, {"id": item.get("id") or "", "name": "", "args": ""})
                        buffer["id"] = item.get("id") or buffer["id"]
                        function = item.get("function") or {}
                        buffer["name"] = function.get("name") or buffer["name"]
                        arguments = function.get("arguments")
                        buffer["args"] += json.dumps(arguments) if isinstance(arguments, dict) else arguments or ""
                    if choice.get("finish_reason"):
                        finish = choice["finish_reason"]
                        for event in flush():
                            yield event
        for event in flush():  # Some servers end the stream without a finish reason.
            yield event
        if finish == "length":
            yield _encode({"type": "notice", "message": CUT_OFF})
        elif finish == "content_filter":
            yield _encode({"type": "notice", "message": "The provider's content filter cut the reply short."})
    except ProviderError as error:
        yield _encode({"type": "error", "message": str(error)})
        return
    if usage:
        yield _usage(usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0), usage.get("total_tokens"))
    yield _encode({"type": "done", "stop_reason": finish or "stop"})


# ── Anthropic ─────────────────────────────────────────────────────────────────

def _anthropic_repair(body: dict, headers: dict, message: str, param: str) -> bool:
    if "fallbacks" in body and "fallback" in f"{param} {message}".lower():
        del body["fallbacks"]
        headers.pop("anthropic-beta", None)
        return True
    return False


async def _stream_anthropic(
    api_key: str,
    model: str,
    messages: List[dict],
    system_prompt: str,
    temperature: float = 0.2,
    max_tokens: int = 8192,
    tools: Optional[List[dict]] = None,
) -> AsyncIterator[bytes]:
    # `temperature` is accepted by the shared signature but never sent: current Claude models reject it.
    body: Dict[str, Any] = {"model": model, "system": system_prompt, "messages": anthropic_messages(messages),
                            "max_tokens": max_tokens, "stream": True}
    if tools:
        body["tools"] = [{"name": t["name"], "description": t["description"], "input_schema": t["input_schema"]} for t in tools]
    headers = {"Content-Type": "application/json", "x-api-key": api_key, "anthropic-version": "2023-06-01"}
    if model in ANTHROPIC_FALLBACK_MODELS:
        body["fallbacks"] = "default"
        headers["anthropic-beta"] = "server-side-fallback-2026-07-01"

    blocks: Dict[int, dict] = {}
    partial: Dict[int, str] = {}
    input_tokens = output_tokens = 0
    stop = None
    category = None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            async with open_stream(client, "anthropic", model, ANTHROPIC_URL, headers=headers, body=body, key=api_key,
                                   repair=_anthropic_repair) as response:
                async for payload in data_lines(response):
                    try:
                        event = json.loads(payload)
                    except ValueError:
                        continue
                    kind = event.get("type")
                    index = event.get("index", 0)
                    if kind == "error":
                        raise ProviderError(f"Anthropic stopped: {error_fields(payload)[0] or 'unknown error'}")
                    if kind == "message_start":
                        usage = (event.get("message") or {}).get("usage") or {}
                        input_tokens = sum(usage.get(key) or 0 for key in
                                           ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"))
                    elif kind == "content_block_start":
                        blocks[index] = dict(event.get("content_block") or {})
                    elif kind == "content_block_delta":
                        delta = event.get("delta") or {}
                        block = blocks.setdefault(index, {"type": "text", "text": ""})
                        if delta.get("type") == "text_delta" and delta.get("text"):
                            block["text"] = block.get("text", "") + delta["text"]
                            yield _encode({"type": "text_delta", "text": delta["text"]})
                        elif delta.get("type") == "thinking_delta" and delta.get("thinking"):
                            block["thinking"] = block.get("thinking", "") + delta["thinking"]
                            yield _encode({"type": "thinking", "text": delta["thinking"]})
                        elif delta.get("type") == "signature_delta":
                            block["signature"] = block.get("signature", "") + delta.get("signature", "")
                        elif delta.get("type") == "input_json_delta":
                            partial[index] = partial.get(index, "") + (delta.get("partial_json") or "")
                    elif kind == "content_block_stop":
                        block = blocks.get(index) or {}
                        if block.get("type") == "tool_use":
                            call = _tool_call(block.get("name"), partial.get(index, ""), block.get("id"))
                            block["input"] = json.loads(call[6:])["args"]
                            yield call
                    elif kind == "message_delta":
                        output_tokens = (event.get("usage") or {}).get("output_tokens") or output_tokens
                        delta = event.get("delta") or {}
                        stop = delta.get("stop_reason") or stop
                        category = (delta.get("stop_details") or {}).get("category") or category
        if stop == "refusal":
            raise ProviderError(f"Claude declined this request{f' ({category})' if category else ''}. Rephrase it, or choose another model.")
        if stop == "max_tokens":
            yield _encode({"type": "notice", "message": CUT_OFF})
    except ProviderError as error:
        yield _encode({"type": "error", "message": str(error)})
        return
    if stop == "tool_use":
        # Reasoning blocks must go back unchanged with the tool results.
        yield _encode({"type": "assistant_blocks",
                       "blocks": [blocks[i] for i in sorted(blocks) if blocks[i].get("type") != "text" or blocks[i].get("text")]})
    if input_tokens or output_tokens:
        yield _usage(input_tokens, output_tokens)
    yield _encode({"type": "done", "stop_reason": stop or "stop"})
