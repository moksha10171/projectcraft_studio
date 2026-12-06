"""Talking HTTP to AI providers: readable errors, short retries and one-time request repairs."""
from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import AsyncIterator, Callable

import httpx

LABELS = {"gemini": "Google Gemini", "groq": "Groq", "openai": "OpenAI", "anthropic": "Anthropic", "custom": "The custom provider"}
RETRY_STATUSES = {429, 500, 502, 503, 529}
MAX_ATTEMPTS = 3
MAX_WAIT_S = 20.0


class ProviderError(Exception):
    """A message that is safe to show to the user."""


def error_fields(body: str) -> tuple[str, str]:
    """The provider's own error message and offending parameter, or empty strings if the body is not its usual JSON.

    Only these fields are ever shown: a custom base URL can point anywhere, so raw bodies are not echoed.
    """
    try:
        data = json.loads(body)
        if isinstance(data, list):
            data = data[0]
        error = data.get("error", data)
        if isinstance(error, str):
            return error[:300], ""
        return str(error.get("message") or "")[:300], str(error.get("param") or "")
    except (ValueError, AttributeError, IndexError, KeyError, TypeError):
        return "", ""


def describe_status(provider: str, model: str, status: int, body: str, key: str = "") -> str:
    label = LABELS.get(provider, provider)
    detail, _ = error_fields(body)
    if key:
        detail = detail.replace(key, "[key]")
    tail = f" It said: {detail}" if detail else ""
    if status in {401, 403} or (status == 400 and "api key not valid" in detail.lower()):
        return f"{label} rejected the API key. Check it in the assistant's AI provider settings.{tail}"
    if status == 404:
        if provider == "custom":
            return f"Nothing answered at that address. Check the Base URL (it usually ends in /v1) and the model ID.{tail}"
        return f"{label} does not offer the model “{model}” to this key. Use Load Models in the provider settings to pick one.{tail}"
    if status == 413:
        return f"{label} says the request is too large. Start a new conversation or shorten the files."
    if status == 429:
        return f"{label} rate limit or quota reached. Wait a little, or check your plan.{tail}"
    if status >= 500:
        return f"{label} is having trouble (HTTP {status}). Try again shortly.{tail}"
    return f"{label} rejected the request (HTTP {status}).{tail}"


def _retry_delay(response: httpx.Response, attempt: int) -> float | None:
    header = response.headers.get("retry-after")
    try:
        wanted = float(header) if header else float(2 ** attempt)
    except ValueError:
        wanted = float(2 ** attempt)
    # A long wait is better reported than silently sat through.
    return wanted if 0 <= wanted <= MAX_WAIT_S else None


@asynccontextmanager
async def open_stream(client: httpx.AsyncClient, provider: str, model: str, url: str, *, headers: dict, body: dict,
                      key: str = "", repair: Callable[[dict, dict, str, str], bool] | None = None) -> AsyncIterator[httpx.Response]:
    """POST and yield a successful streaming response, or raise ProviderError.

    `repair(body, headers, message, param)` may adjust a request the provider rejected as invalid and return True
    to try again. Overload and rate-limit answers are retried briefly before anything has been shown.
    """
    attempt = 0
    repairs = 0
    try:
        while True:
            response = await client.send(client.build_request("POST", url, json=body, headers=headers), stream=True)
            if response.status_code < 300:
                break
            text = (await response.aread()).decode("utf-8", errors="replace")
            await response.aclose()
            status = response.status_code
            if status in {400, 422} and repair and repairs < 4:
                message, param = error_fields(text)
                if repair(body, headers, message, param):
                    repairs += 1
                    continue
            delay = _retry_delay(response, attempt) if status in RETRY_STATUSES else None
            attempt += 1
            if delay is None or attempt >= MAX_ATTEMPTS:
                raise ProviderError(describe_status(provider, model, status, text, key))
            await asyncio.sleep(delay)
        try:
            yield response
        finally:
            await response.aclose()
    except httpx.ConnectError as error:
        raise ProviderError(f"Could not reach {LABELS.get(provider, provider)}. Check the address and your connection"
                            f"{', and that the local server is running' if provider == 'custom' else ''}.") from error
    except httpx.TimeoutException as error:
        raise ProviderError(f"{LABELS.get(provider, provider)} did not answer in time. Try again, or use a faster model.") from error
    except httpx.HTTPError as error:
        raise ProviderError(f"The connection to {LABELS.get(provider, provider)} broke. Try again.") from error


async def data_lines(response: httpx.Response) -> AsyncIterator[str]:
    """The payload of each server-sent `data:` line."""
    async for line in response.aiter_lines():
        if line.startswith("data:"):
            payload = line[5:].strip()
            if payload:
                yield payload
