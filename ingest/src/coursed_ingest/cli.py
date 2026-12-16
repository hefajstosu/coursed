"""CLI workera: `ingest run`, `ingest check`."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path
from typing import get_args

from .api import CoursedApi
from .config import Settings
from .extract_llm import LlmExtractor
from .fetch import Fetcher
from .fingerprint import fingerprint
from .models import Category, Source
from .page import parse_page, summary_for_llm
from .pipeline import Pipeline, write_report


def read_urls(path: Path) -> list[str]:
    """Jeden URL na linię; puste linie i komentarze (#) pomijane."""
    lines = path.read_text(encoding="utf-8").splitlines()
    return [s for line in lines if (s := line.split("#", 1)[0].strip())]


def _api(settings: Settings) -> CoursedApi:
    if settings.ingest_token is None:
        sys.exit("Brak INGEST_TOKEN (ustaw w .env albo w środowisku).")
    return CoursedApi(settings.ingest_api_url, settings.ingest_token.get_secret_value())


def _has_anthropic_key(settings: Settings) -> bool:
    key = settings.anthropic_api_key
    return bool(key and key.get_secret_value()) or bool(os.environ.get("ANTHROPIC_API_KEY"))


async def _categories(settings: Settings, api: CoursedApi | None) -> list[Category]:
    if api is not None:
        return await api.categories()
    # Bez API (np. `check --offline`) model dostaje pustą listę kategorii
    return []


async def cmd_run(args: argparse.Namespace, settings: Settings) -> int:
    urls = read_urls(args.urls)
    if not urls:
        print(f"Brak URL-i w {args.urls} — nic do zrobienia.", file=sys.stderr)
        return 0
    if not args.no_llm and not _has_anthropic_key(settings):
        sys.exit("Brak ANTHROPIC_API_KEY — ustaw klucz albo uruchom z --no-llm.")
    api = _api(settings)
    fetcher = Fetcher(settings)
    try:
        extractor = None
        if not args.no_llm:
            extractor = LlmExtractor(settings, await _categories(settings, api))
        pipeline = Pipeline(settings, fetcher, extractor, api)
        report = await pipeline.run(urls, args.source, dry_run=args.dry_run, limit=args.limit)
    finally:
        await fetcher.aclose()
        await api.aclose()

    path = write_report(report, settings.runs_dir)
    print(json.dumps(report.summary(), ensure_ascii=False, indent=2))
    print(f"Szczegóły: {path}", file=sys.stderr)
    return 0


async def cmd_check(args: argparse.Namespace, settings: Settings) -> int:
    """Diagnoza jednej strony: co widzi fetcher, odcisk i (opcjonalnie) model. Nic nie wysyła."""
    api = None if args.offline else _api(settings)
    fetcher = Fetcher(settings)
    try:
        fetched = await fetcher.fetch(args.url)
        print(f"fetch: {fetched.status} {fetched.http_status or ''} {fetched.error or ''}".strip())
        if fetched.html is None:
            return 1
        page = parse_page(fetched.html, fetched.final_url)
        fp = fingerprint(fetched.html, page)
        print(f"fingerprint: score={fp.score} offer={fp.looks_like_offer} {fp.reasons}")
        print(json.dumps(summary_for_llm(page), ensure_ascii=False, indent=2))
        if args.llm:
            if not _has_anthropic_key(settings):
                sys.exit("Brak ANTHROPIC_API_KEY.")
            extractor = LlmExtractor(settings, await _categories(settings, api))
            llm = await extractor.extract(page)
            print(f"llm cost: ${llm.cost_usd:.4f} {llm.error or ''}")
            if llm.extraction:
                print(llm.extraction.model_dump_json(indent=2))
    finally:
        await fetcher.aclose()
        if api:
            await api.aclose()
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="ingest", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    run = sub.add_parser("run", help="przetwórz listę URL-i i wyślij kandydatów")
    run.add_argument("--urls", type=Path, required=True, help="plik z URL-ami (jeden na linię)")
    run.add_argument("--source", choices=get_args(Source), default="manual")
    run.add_argument("--dry-run", action="store_true", help="nie wysyłaj, tylko zapisz raport")
    run.add_argument("--limit", type=int, help="maks. liczba nowych URL-i w przebiegu")
    run.add_argument("--no-llm", action="store_true", help="tylko pobranie i odcisk, bez modelu")

    check = sub.add_parser("check", help="diagnoza jednej strony")
    check.add_argument("url")
    check.add_argument("--llm", action="store_true", help="wywołaj też model")
    check.add_argument("--offline", action="store_true", help="bez API coursed.pl")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    settings = Settings()
    handler = {"run": cmd_run, "check": cmd_check}[args.command]
    return asyncio.run(handler(args, settings))


if __name__ == "__main__":
    raise SystemExit(main())
