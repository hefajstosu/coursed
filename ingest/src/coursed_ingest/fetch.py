"""Grzeczne pobieranie stron twórców.

- `robots.txt` dla naszego User-Agenta (RFC 9309: 4xx = brak ograniczeń, 5xx/błąd = zakaz),
- zastrzeżenie TDM (art. 26³ pr. aut.): nagłówek `TDM-Reservation`, plik
  `/.well-known/tdmrep.json` (TDMRep), meta sprawdza parser strony,
- co najmniej `per_domain_delay_s` między żądaniami do jednego hosta,
- przekierowania obsługiwane ręcznie, żeby każdy krok przeszedł te same sprawdzenia,
- limit rozmiaru, tylko HTML, cache na dysku z ETag / Last-Modified.
"""

from __future__ import annotations

import asyncio
import fnmatch
import hashlib
import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx

from .config import BOT_NAME, Settings

MAX_REDIRECTS = 5
DISALLOW_ALL = ["User-agent: *", "Disallow: /"]

FetchStatus = Literal["ok", "robots", "tdm", "error"]


@dataclass
class FetchResult:
    url: str
    final_url: str
    status: FetchStatus
    html: str | None = None
    http_status: int | None = None
    error: str | None = None
    from_cache: bool = False


@dataclass
class _TdmRule:
    location: str
    reserved: bool


class Fetcher:
    def __init__(self, settings: Settings, client: httpx.AsyncClient | None = None) -> None:
        self.settings = settings
        self.client = client or httpx.AsyncClient(
            headers={
                "User-Agent": settings.user_agent,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
                "Accept-Language": "pl,en;q=0.5",
            },
            timeout=settings.timeout_s,
            follow_redirects=False,
        )
        self._robots: dict[str, RobotFileParser] = {}
        self._tdmrep: dict[str, list[_TdmRule]] = {}
        self._origin_locks: dict[str, asyncio.Lock] = {}
        self._host_locks: dict[str, asyncio.Lock] = {}
        self._last_request: dict[str, float] = {}
        self._cache_dir = settings.cache_dir / "pages"

    async def aclose(self) -> None:
        await self.client.aclose()

    # ── limity na host ────────────────────────────────────────────────────

    async def _polite_get(self, url: str, headers: dict[str, str] | None = None) -> httpx.Response:
        host = urlsplit(url).hostname or ""
        lock = self._host_locks.setdefault(host, asyncio.Lock())
        async with lock:
            wait = self._last_request.get(host, 0.0) + self.settings.per_domain_delay_s
            delay = wait - time.monotonic()
            if delay > 0:
                await asyncio.sleep(delay)
            try:
                return await self._get_limited(url, headers or {})
            finally:
                self._last_request[host] = time.monotonic()

    async def _get_limited(self, url: str, headers: dict[str, str]) -> httpx.Response:
        """GET z limitem rozmiaru — nie ściągamy w całości plików, które nie są stroną."""
        async with self.client.stream("GET", url, headers=headers) as resp:
            chunks: list[bytes] = []
            size = 0
            async for chunk in resp.aiter_bytes():
                size += len(chunk)
                if size > self.settings.max_page_bytes:
                    raise httpx.HTTPError(f"page larger than {self.settings.max_page_bytes} B")
                chunks.append(chunk)
            # aiter_bytes() oddaje treść już rozpakowaną — bez content-encoding httpx
            # próbowałby rozpakować gzip drugi raz
            kept_headers = [
                (k, v)
                for k, v in resp.headers.multi_items()
                if k.lower() not in ("content-encoding", "content-length")
            ]
            return httpx.Response(
                status_code=resp.status_code,
                headers=kept_headers,
                content=b"".join(chunks),
                request=resp.request,
            )

    # ── robots.txt i TDMRep (raz na origin) ───────────────────────────────

    async def _origin_rules(self, origin: str) -> tuple[RobotFileParser, list[_TdmRule]]:
        lock = self._origin_locks.setdefault(origin, asyncio.Lock())
        async with lock:
            if origin not in self._robots:
                self._robots[origin] = await self._load_robots(origin)
                self._tdmrep[origin] = await self._load_tdmrep(origin)
        return self._robots[origin], self._tdmrep[origin]

    async def _load_robots(self, origin: str) -> RobotFileParser:
        parser = RobotFileParser()
        try:
            resp = await self._polite_get(f"{origin}/robots.txt")
        except httpx.HTTPError:
            parser.parse(DISALLOW_ALL)
            return parser
        if resp.status_code >= 500:
            parser.parse(DISALLOW_ALL)
        elif resp.status_code >= 400:
            parser.parse([])  # brak pliku = brak ograniczeń
        else:
            parser.parse(resp.text.splitlines())
        return parser

    async def _load_tdmrep(self, origin: str) -> list[_TdmRule]:
        try:
            resp = await self._polite_get(f"{origin}/.well-known/tdmrep.json")
        except httpx.HTTPError:
            return []
        if resp.status_code != 200:
            return []
        try:
            data: Any = json.loads(resp.text)
        except ValueError:
            return []
        rules: list[_TdmRule] = []
        for item in data if isinstance(data, list) else []:
            if isinstance(item, dict) and isinstance(item.get("location"), str):
                reserved = str(item.get("tdm-reservation", "0")) == "1"
                rules.append(_TdmRule(location=item["location"], reserved=reserved))
        return rules

    @staticmethod
    def _tdm_reserved_by_rules(rules: list[_TdmRule], path: str) -> bool:
        for rule in rules:
            pattern = rule.location if rule.location.startswith("/") else "/" + rule.location
            if fnmatch.fnmatchcase(path, pattern):
                return rule.reserved
        return False

    async def allowed(self, url: str) -> FetchStatus | None:
        """None, gdy wolno pobrać; inaczej powód odmowy."""
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        robots, tdm = await self._origin_rules(origin)
        if not robots.can_fetch(BOT_NAME, url):
            return "robots"
        if self._tdm_reserved_by_rules(tdm, parts.path or "/"):
            return "tdm"
        return None

    # ── cache ─────────────────────────────────────────────────────────────

    def _cache_paths(self, url: str) -> tuple[Path, Path]:
        key = hashlib.sha256(url.encode()).hexdigest()
        return self._cache_dir / f"{key}.html", self._cache_dir / f"{key}.json"

    def _read_cache(self, url: str) -> tuple[str, dict[str, str]] | None:
        html_path, meta_path = self._cache_paths(url)
        if not (html_path.exists() and meta_path.exists()):
            return None
        meta: dict[str, str] = json.loads(meta_path.read_text())
        return html_path.read_text(encoding="utf-8"), meta

    def _write_cache(self, url: str, html: str, resp: httpx.Response) -> None:
        html_path, meta_path = self._cache_paths(url)
        html_path.parent.mkdir(parents=True, exist_ok=True)
        html_path.write_text(html, encoding="utf-8")
        meta = {
            k: v
            for k, v in {
                "etag": resp.headers.get("etag"),
                "last_modified": resp.headers.get("last-modified"),
                "final_url": str(resp.url),
            }.items()
            if v
        }
        meta_path.write_text(json.dumps(meta))

    # ── pobranie strony ───────────────────────────────────────────────────

    async def fetch(self, url: str) -> FetchResult:
        current = url
        try:
            for _ in range(MAX_REDIRECTS + 1):
                refusal = await self.allowed(current)
                if refusal:
                    return FetchResult(url=url, final_url=current, status=refusal)

                cached = self._read_cache(current)
                headers: dict[str, str] = {}
                if cached:
                    if etag := cached[1].get("etag"):
                        headers["If-None-Match"] = etag
                    if modified := cached[1].get("last_modified"):
                        headers["If-Modified-Since"] = modified

                resp = await self._polite_get(current, headers)

                if resp.status_code == 304 and cached:
                    return FetchResult(
                        url=url, final_url=current, status="ok", html=cached[0],
                        http_status=304, from_cache=True,
                    )  # fmt: skip
                if resp.is_redirect and (location := resp.headers.get("location")):
                    current = urljoin(current, location)
                    continue
                if resp.headers.get("tdm-reservation", "").strip() == "1":
                    return FetchResult(url=url, final_url=current, status="tdm")
                if resp.status_code != 200:
                    return FetchResult(
                        url=url, final_url=current, status="error",
                        http_status=resp.status_code, error=f"HTTP {resp.status_code}",
                    )  # fmt: skip
                ctype = resp.headers.get("content-type", "")
                if "html" not in ctype:
                    return FetchResult(
                        url=url, final_url=current, status="error",
                        http_status=200, error=f"not html: {ctype or 'no content-type'}",
                    )  # fmt: skip
                html = resp.text
                self._write_cache(current, html, resp)
                return FetchResult(
                    url=url, final_url=current, status="ok", html=html, http_status=200
                )
            return FetchResult(
                url=url, final_url=current, status="error", error="too many redirects"
            )
        except httpx.HTTPError as e:
            return FetchResult(url=url, final_url=current, status="error", error=str(e) or repr(e))
