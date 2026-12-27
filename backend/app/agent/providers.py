"""Shared provider selection for chat, agent turns and structured generation."""

import asyncio
import ipaddress
import os
import socket
from urllib.parse import urlsplit

from app.agent.provider_http import ProviderError

DEFAULT_MODELS = {
    "gemini": "gemini-flash-latest",
    "groq": "openai/gpt-oss-120b",
    "openai": "gpt-5.4-mini",
    "anthropic": "claude-haiku-5-5",
}
OPENAI_BASES = {"openai": "https://api.openai.com/v1", "groq": "https://api.groq.com/openai/v1"}
# Cloud machines answer on these with their own credentials; a model server never lives there.
METADATA_HOSTS = {"metadata.google.internal", "metadata.goog"}
METADATA_ADDRESSES = {ipaddress.ip_address("fd00:ec2::254"), ipaddress.ip_address("100.100.100.200")}
REFUSED_ADDRESS = "That address is reserved for machine metadata and cannot be used as an AI provider."


CUSTOM_OFF = "Custom AI addresses are turned off on this site. Choose Google Gemini, Groq, OpenAI or Anthropic."


def _forbidden(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address.split("%")[0])
    except ValueError:
        return False
    ip = getattr(ip, "ipv4_mapped", None) or ip
    return ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip in METADATA_ADDRESSES


async def ensure_reachable_address(base_url: str) -> None:
    """Refuse custom addresses that resolve to link-local or metadata services. Local model servers stay allowed."""
    parsed = urlsplit(base_url)
    try:
        found = await asyncio.get_running_loop().getaddrinfo(parsed.hostname, parsed.port or 80, type=socket.SOCK_STREAM)
    except (OSError, ValueError):
        return  # The request itself reports an unknown host.
    if any(_forbidden(item[4][0]) for item in found):
        raise ProviderError(REFUSED_ADDRESS)


def resolve_endpoint(config: dict) -> tuple[str, str, str | None]:
    """Provider, key and base URL for an explicitly chosen provider.

    Only a custom provider may choose where requests go. Hosted providers always use their official
    address, so a request can never redirect a key configured on the server.
    """
    provider = config.get("provider")
    if provider not in {"gemini", "groq", "openai", "anthropic", "custom"}:
        raise ValueError("Unsupported AI provider")
    key = str(config.get("apiKey") or "").strip()
    if provider == "custom":
        from app.access import public_site
        if public_site():
            # On a public site a visitor's address would be fetched from the server's own network.
            raise ValueError(CUSTOM_OFF)
        base_url = str(config.get("baseUrl") or "").strip().rstrip("/")
        parsed = urlsplit(base_url)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Custom provider requires an HTTP(S) base URL without credentials")
        host = parsed.hostname.rstrip(".").lower()
        if host in METADATA_HOSTS or _forbidden(host):
            raise ValueError(REFUSED_ADDRESS)
        return provider, key, base_url
    key = key or os.environ.get(f"{provider.upper()}_API_KEY", "").strip()
    if not key:
        raise ValueError(f"No API key. Enter one in the provider settings, or set {provider.upper()}_API_KEY on the server.")
    return provider, key, None


def resolve_provider(config: dict | None = None) -> tuple[str, str, str, str | None]:
    """Honor an explicit provider, including keyless local servers; else use env."""
    config = config or {}
    if config.get("provider"):
        provider, key, base_url = resolve_endpoint(config)
        model = str(config.get("model") or os.environ.get(f"{provider.upper()}_MODEL") or DEFAULT_MODELS.get(provider, "")).strip()
        if not model:
            raise ValueError("Choose a model in the assistant's AI provider settings")
        return provider, key, model, base_url
    for candidate in DEFAULT_MODELS:  # The first provider with a server key answers.
        if os.environ.get(f"{candidate.upper()}_API_KEY", "").strip():
            return resolve_provider({"provider": candidate})
    raise ValueError("No AI model is configured. Add one in the assistant's AI provider settings (gear icon), or set GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY on the server.")
