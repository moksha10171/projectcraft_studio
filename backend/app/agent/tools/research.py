"""Web search + scraper for the WEB_SEARCH tool.

Supports Serper (SERPER_API_KEY) or Brave (BRAVE_SEARCH_API_KEY) for search,
then scrapes the top result pages with httpx + beautifulsoup4 to extract
readable text. This gives any provider benefit from real web research.
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import os
import re
import socket
from typing import Any
from urllib.parse import urljoin, urlsplit

import httpx

log = logging.getLogger(__name__)

SCRAPE_MAX_CHARS = 3000
SCRAPE_TIMEOUT = 10.0
SUMMARY_MAX_CHARS = 6000
MAX_SCRAPE_URLS = 3
SCRAPE_MAX_BYTES = 1_000_000
MAX_REDIRECTS = 3


# ── Search providers ──────────────────────────────────────────────────────────

async def _search_serper(query: str, num: int = 5) -> list[dict]:
    key = os.environ.get("SERPER_API_KEY", "").strip()
    if not key:
        return []
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            "https://google.serper.dev/search",
            json={"q": query, "num": num},
            headers={"X-API-KEY": key, "Content-Type": "application/json"},
        )
        resp.raise_for_status()
    data = resp.json()
    results = []
    for r in (data.get("organic") or [])[:num]:
        results.append({
            "title": r.get("title", ""),
            "url": r.get("link", ""),
            "snippet": r.get("snippet", ""),
        })
    return results


async def _search_brave(query: str, num: int = 5) -> list[dict]:
    key = os.environ.get("BRAVE_SEARCH_API_KEY", "").strip()
    if not key:
        return []
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(
            "https://api.search.brave.com/res/v1/web/search",
            params={"q": query[:400], "count": num},
            headers={"Accept": "application/json", "X-Subscription-Token": key},
        )
        resp.raise_for_status()
    data = resp.json()
    results = []
    for r in (data.get("web", {}).get("results") or [])[:num]:
        results.append({
            "title": r.get("title", ""),
            "url": r.get("url", ""),
            "snippet": r.get("description", ""),
        })
    return results


# ── Scraper ───────────────────────────────────────────────────────────────────

def _extract_text_bs4(html: str) -> str:
    try:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(html, "lxml")
        # Remove script/style/nav
        for tag in soup(["script", "style", "nav", "footer", "header", "aside"]):
            tag.decompose()
        text = soup.get_text(separator=" ", strip=True)
        # Collapse whitespace
        text = re.sub(r'\s+', ' ', text).strip()
        return text[:SCRAPE_MAX_CHARS]
    except Exception as exc:
        log.debug("bs4 extraction failed: %s", exc)
        return ""


def _extract_text_selectolax(html: str) -> str:
    try:
        from selectolax.parser import HTMLParser
        tree = HTMLParser(html)
        for node in tree.css("script, style, nav, footer, header, aside"):
            node.decompose()
        text = tree.body.text(separator=" ") if tree.body else ""
        text = re.sub(r'\s+', ' ', text).strip()
        return text[:SCRAPE_MAX_CHARS]
    except Exception as exc:
        log.debug("selectolax extraction failed: %s", exc)
        return ""


async def _public_address(url: str) -> bool:
    """Only pages on the public internet are read: a search result or redirect must not reach local services."""
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
        return False
    try:
        found = await asyncio.get_running_loop().getaddrinfo(parsed.hostname, parsed.port or 443, type=socket.SOCK_STREAM)
        return bool(found) and all(ipaddress.ip_address(item[4][0].split("%")[0]).is_global for item in found)
    except (OSError, ValueError):
        return False


async def _fetch_page(url: str) -> str:
    """The text of one page, following only redirects that stay public, and reading a bounded amount."""
    async with httpx.AsyncClient(timeout=SCRAPE_TIMEOUT, headers={"User-Agent": "ProjectCraft-Research/1.0"}) as client:
        for _ in range(MAX_REDIRECTS + 1):
            if not await _public_address(url):
                return ""
            async with client.stream("GET", url) as response:
                if response.is_redirect:
                    url = urljoin(url, response.headers.get("location", ""))
                    continue
                content_type = response.headers.get("content-type", "")
                if response.status_code >= 400 or ("text/html" not in content_type and "text/plain" not in content_type):
                    return ""
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body += chunk
                    if len(body) >= SCRAPE_MAX_BYTES:
                        break
                return bytes(body[:SCRAPE_MAX_BYTES]).decode(response.encoding or "utf-8", errors="replace")
    return ""


async def _scrape_url(url: str) -> str:
    try:
        html = await _fetch_page(url or "")
        if not html:
            return ""
        # Try selectolax first (faster), fall back to bs4
        return _extract_text_selectolax(html) or _extract_text_bs4(html)
    except Exception as exc:
        log.debug("Scrape failed for %s: %s", url, exc)
        return ""


# ── Main entry point ──────────────────────────────────────────────────────────

async def web_search(query: str, context: str = "") -> dict[str, Any]:
    """Perform a web search and scrape top results.

    Returns:
        {
            "summary": str,          # snippet-based summary (always populated if results found)
            "scraped_text": str,     # combined scraped page text
            "sources": [{"title", "url", "snippet"}],
        }
    """
    full_query = f"{query} {context}".strip() if context else query

    # Try search providers in order
    results: list[dict] = []
    try:
        results = await _search_serper(full_query)
    except Exception as exc:
        log.debug("Serper failed: %s", exc)

    if not results:
        try:
            results = await _search_brave(full_query)
        except Exception as exc:
            log.debug("Brave failed: %s", exc)

    if not results:
        return {
            "summary": "Web search is not configured. Add SERPER_API_KEY or BRAVE_SEARCH_API_KEY to .env.local.",
            "scraped_text": "",
            "sources": [],
        }

    # Build snippet-based summary
    summary_parts = [f"{r['title']}: {r['snippet']}" for r in results[:3] if r.get("snippet")]
    summary = "\n".join(summary_parts) or "No results found."

    # Scrape top URLs in parallel
    urls_to_scrape = [r["url"] for r in results[:MAX_SCRAPE_URLS] if r.get("url")]
    scraped_texts = await asyncio.gather(*[_scrape_url(url) for url in urls_to_scrape], return_exceptions=True)

    combined_scraped = ""
    for url, scraped in zip(urls_to_scrape, scraped_texts):
        if isinstance(scraped, str) and scraped:
            combined_scraped += f"\n\n--- {url} ---\n{scraped}"

    if len(combined_scraped) > SUMMARY_MAX_CHARS:
        combined_scraped = combined_scraped[:SUMMARY_MAX_CHARS] + "\n\n[... truncated ...]"

    return {
        "summary": summary,
        "scraped_text": combined_scraped.strip(),
        "sources": [{"title": r["title"], "url": r["url"], "snippet": r.get("snippet", "")} for r in results],
    }
