"""Klient API coursed.pl (`/api/ingest/*`, Bearer INGEST_TOKEN)."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx

from .models import Batch, Category, Known, SubmitResult

LOOKUP_CHUNK = 500
RETRIES = 4


class ApiError(RuntimeError):
    pass


class CoursedApi:
    def __init__(self, base_url: str, token: str, client: httpx.AsyncClient | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.client = client or httpx.AsyncClient(timeout=30)
        self._headers = {"Authorization": f"Bearer {token}"}

    async def aclose(self) -> None:
        await self.client.aclose()

    async def _request(self, method: str, path: str, json: Any = None) -> Any:
        url = f"{self.base_url}{path}"
        for attempt in range(RETRIES + 1):
            try:
                resp = await self.client.request(method, url, json=json, headers=self._headers)
            except httpx.TransportError as e:
                if attempt == RETRIES:
                    raise ApiError(f"{method} {path}: {e}") from e
                await asyncio.sleep(2**attempt)
                continue
            if resp.status_code == 429 or resp.status_code >= 500:
                if attempt == RETRIES:
                    raise ApiError(f"{method} {path}: HTTP {resp.status_code}")
                retry_after = resp.headers.get("retry-after")
                delay = float(retry_after) if retry_after and retry_after.isdigit() else 2**attempt
                await asyncio.sleep(min(delay, 120))
                continue
            if resp.status_code >= 400:
                raise ApiError(f"{method} {path}: HTTP {resp.status_code} {resp.text[:500]}")
            return resp.json()
        raise AssertionError("unreachable")

    async def categories(self) -> list[Category]:
        data = await self._request("GET", "/api/ingest/categories")
        return [Category.model_validate(c) for c in data["categories"]]

    async def lookup(self, urls: list[str]) -> dict[str, Known | None]:
        """Mapa: URL wejściowy → co serwer o nim wie (None = nic)."""
        out: dict[str, Known | None] = {}
        for i in range(0, len(urls), LOOKUP_CHUNK):
            chunk = urls[i : i + LOOKUP_CHUNK]
            data = await self._request("POST", "/api/ingest/lookup", {"urls": chunk})
            for row in data["results"]:
                known = row.get("known")
                out[row["url"]] = Known.model_validate(known) if known else None
        return out

    async def submit(self, batch: Batch) -> list[SubmitResult]:
        data = await self._request("POST", "/api/ingest/candidates", batch.to_api())
        return [SubmitResult.model_validate(r) for r in data["results"]]
