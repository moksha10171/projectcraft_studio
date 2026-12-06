"""Request checks for an application without a login.

Anyone who can open a web page on this machine's network position can try to reach it, so two browser
attacks are refused here: DNS rebinding (a foreign domain name pointed at this server, which the browser
then treats as the same site) and cross-site writes. Oversized bodies are refused as well.
"""
from __future__ import annotations

import ipaddress
import json
import os
from urllib.parse import urlsplit

MAX_BODY_BYTES = 20 * 1024 * 1024
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
# "backend" is the service name in the bundled Docker Compose file.
LOCAL_NAMES = {"localhost", "backend"}


def _hostname(value: str) -> str:
    """The host part of a Host header or URL, lower case, without port or brackets."""
    return (urlsplit(value if "//" in value else f"//{value}").hostname or "").rstrip(".").lower()


def allowed_hosts() -> set[str]:
    configured = os.environ.get("PROJECTCRAFT_ALLOWED_HOSTS", "").split(",")
    urls = [os.environ.get(name, "") for name in ("NEXT_PUBLIC_APP_URL", "BACKEND_URL")]
    urls += os.environ.get("CORS_ORIGINS", "").split(",")
    return LOCAL_NAMES | {_hostname(value.strip()) for value in [*configured, *urls] if value.strip()}


def host_allowed(header: str) -> bool:
    """Local names, IP addresses and configured domains. An IP address cannot be rebound; a name can."""
    try:
        name = _hostname(header)
    except ValueError:
        return False
    if not name or name in allowed_hosts() or name.endswith(".localhost") or "*" in allowed_hosts():
        return True
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        return False


class RequestGuard:
    def __init__(self, app, origins: list[str]):
        self.app = app
        self.origins = {origin.strip().rstrip("/") for origin in origins if origin.strip()}

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = {key.decode("latin-1"): value.decode("latin-1") for key, value in scope["headers"]}
        # The bundled web server forwards the address the browser used as X-Forwarded-Host, replacing any sent by a page.
        for value in [headers.get("host", ""), *headers.get("x-forwarded-host", "").split(",")]:
            if not host_allowed(value.strip()):
                name = _hostname(value.strip()) or "this name"
                return await _refuse(send, 403, f"Requests for “{name[:100]}” are not accepted. If that is your address, add it to PROJECTCRAFT_ALLOWED_HOSTS and restart.")
        if scope["method"] not in SAFE_METHODS and headers.get("sec-fetch-site") == "cross-site" and headers.get("origin", "").rstrip("/") not in self.origins:
            return await _refuse(send, 403, "Requests from other websites are not accepted.")
        length = headers.get("content-length", "")
        if length.isdigit() and int(length) > MAX_BODY_BYTES:
            return await _refuse(send, 413, "The request is too large.")
        received = 0

        async def limited():
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > MAX_BODY_BYTES:  # A body sent without a length: stop reading it.
                    return {"type": "http.disconnect"}
            return message

        return await self.app(scope, limited, send)


async def _refuse(send, status: int, message: str):
    body = json.dumps({"detail": message}).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]})
    await send({"type": "http.response.body", "body": body})
