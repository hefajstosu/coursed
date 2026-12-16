"""Przebieg dla listy URL-i: lookup → pobranie → odcisk → LLM → kandydat → wysyłka.

Każda strona kończy się dokładnie jednym wynikiem: kandydatem do kolejki redakcji,
stroną pominiętą (IGNORED, z powodem) albo „pominiętą w tym przebiegu” (znana, budżet).
"""

from __future__ import annotations

import asyncio
import json
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal

from .api import CoursedApi
from .canonical import canonicalize_url, url_domain
from .config import Settings
from .extract_llm import LlmExtraction, LlmExtractor
from .fetch import Fetcher
from .fingerprint import Fingerprint, fingerprint
from .models import (
    Batch,
    Candidate,
    CourseData,
    ExtractedCandidate,
    IgnoredCandidate,
    IgnoreReason,
    Known,
    Signals,
    Source,
)
from .page import Page, contact_email, parse_page

Outcome = Literal[
    "candidate", "ignored", "needs_llm", "skipped_known", "skipped_budget", "llm_error", "invalid"
]


@dataclass
class UrlResult:
    url: str
    outcome: Outcome
    canonical_url: str | None = None
    reason: str | None = None
    engine: str | None = None
    fingerprint: list[str] = field(default_factory=list)
    cost_usd: float = 0.0
    candidate: Candidate | None = None


@dataclass
class RunReport:
    started_at: str
    source: Source
    model: str
    dry_run: bool
    results: list[UrlResult] = field(default_factory=list)
    submitted: Counter[str] = field(default_factory=Counter)

    @property
    def cost_usd(self) -> float:
        return sum(r.cost_usd for r in self.results)

    def summary(self) -> dict[str, object]:
        outcomes = Counter(r.outcome for r in self.results)
        reasons = Counter(r.reason for r in self.results if r.outcome == "ignored")
        engines = Counter(r.engine for r in self.results if r.engine)
        return {
            "urls": len(self.results),
            "outcomes": dict(outcomes),
            "ignoredReasons": dict(reasons),
            "engines": dict(engines),
            "submitted": dict(self.submitted),
            "llmCostUsd": round(self.cost_usd, 4),
            "model": self.model,
            "dryRun": self.dry_run,
        }


# Marketplace'y i strony samych platform — poza zakresem (plan-dane.md 1) albo to reklama
# platformy, nie kurs. Dokładne hosty: kurs twórcy na subdomenie (szkola.teachable.com)
# nadal przechodzi.
PLATFORM_HOSTS = frozenset(
    {
        "udemy.com", "coursera.org", "edx.org", "skillshare.com", "linkedin.com",
        "domestika.org", "masterclass.com", "youtube.com", "facebook.com", "instagram.com",
        "systeme.io", "teachable.com", "thinkific.com", "kajabi.com", "podia.com",
        "learnworlds.com", "publigo.pl", "easycart.pl", "easy.tools", "stan.store",
    }
)  # fmt: skip


def _clip(value: str | None, limit: int) -> str | None:
    if not value:
        return None
    value = " ".join(value.split())
    if len(value) <= limit:
        return value
    return value[: limit - 1].rsplit(" ", 1)[0].rstrip(",;:—-") + "…"


def _language(page: Page, ext: LlmExtraction) -> str | None:
    if ext.language in ("pl", "en"):
        return ext.language
    lang = (page.lang or "").split("-")[0].lower()
    return lang[:10] or None


def build_course(page: Page, ext: LlmExtraction) -> CourseData | None:
    title = _clip(ext.title or page.h1 or page.og.get("og:title") or page.title, 200)
    if not title or len(title) < 3:
        return None
    location = _clip(ext.location, 200) if ext.format in ("OFFLINE", "HYBRID") else None
    return CourseData(
        title=title,
        short_description=_clip(ext.short_description, 300),
        author_name=_clip(ext.author_name, 200),
        platform_name=_clip(ext.brand_name, 200),
        price_model=_clip(ext.price_text, 100),
        language=_language(page, ext),
        level=ext.level,
        format=ext.format,
        has_certificate=ext.has_certificate,
        location=location,
        category_slugs=ext.category_slugs[:5] or None,
    )


def build_signals(
    fp: Fingerprint,
    is_course: bool | None,
    *,
    site_name: str | None = None,
    contact: str | None = None,
) -> Signals:
    return Signals(
        is_course_page=is_course,
        sales_engine=fp.engine,
        has_affiliate_program=fp.has_affiliate_program or None,
        affiliate_program_url=fp.affiliate_program_url,  # type: ignore[arg-type]
        site_name=_clip(site_name, 200),
        contact_email=contact,
    )


class Pipeline:
    def __init__(
        self,
        settings: Settings,
        fetcher: Fetcher,
        extractor: LlmExtractor | None,
        api: CoursedApi | None,
    ) -> None:
        self.settings = settings
        self.fetcher = fetcher
        self.extractor = extractor
        self.api = api
        self._spent = 0.0
        self._budget_lock = asyncio.Lock()

    # ── jedna strona ──────────────────────────────────────────────────────

    async def process_url(self, url: str) -> UrlResult:
        canonical = canonicalize_url(url)
        if canonical is None:
            return UrlResult(url=url, outcome="invalid", reason="not an http(s) url")

        def ignored(reason: IgnoreReason, fp: Fingerprint | None = None) -> UrlResult:
            signals = build_signals(fp, False) if fp else None
            return UrlResult(
                url=url,
                canonical_url=canonical,
                outcome="ignored",
                reason=reason,
                engine=fp.engine if fp else None,
                fingerprint=fp.reasons if fp else [],
                candidate=IgnoredCandidate(url=url, ignore_reason=reason, signals=signals),
            )

        if url_domain(canonical) in PLATFORM_HOSTS:
            result = ignored("not_course")
            result.fingerprint = ["platform host"]
            return result

        fetched = await self.fetcher.fetch(url)
        if fetched.status == "robots":
            return ignored("robots")
        if fetched.status == "tdm":
            return ignored("tdm")
        if fetched.status == "error" or fetched.html is None:
            result = ignored("fetch_error")
            result.fingerprint = [fetched.error or "unknown error"]
            return result

        page = parse_page(fetched.html, fetched.final_url)
        fp = fingerprint(fetched.html, page)
        if page.tdm_reserved:
            return ignored("tdm", fp)
        if not fp.looks_like_offer:
            return ignored("not_course", fp)
        if self.extractor is None:
            return UrlResult(
                url=url, canonical_url=canonical, outcome="needs_llm",
                reason="llm disabled", engine=fp.engine, fingerprint=fp.reasons,
            )  # fmt: skip

        async with self._budget_lock:
            if self._spent >= self.settings.run_budget_usd:
                return UrlResult(
                    url=url, canonical_url=canonical, outcome="skipped_budget",
                    reason=f"budget {self.settings.run_budget_usd} USD reached",
                    engine=fp.engine, fingerprint=fp.reasons,
                )  # fmt: skip

        llm = await self.extractor.extract(page)
        async with self._budget_lock:
            self._spent += llm.cost_usd
        result = UrlResult(
            url=url, canonical_url=canonical, outcome="llm_error", engine=fp.engine,
            cost_usd=llm.cost_usd, fingerprint=list(fp.reasons),
        )  # fmt: skip
        if llm.extraction is None:
            result.reason = llm.error
            return result
        ext = llm.extraction
        result.fingerprint.append(f"llm:{ext.page_kind}")
        if not ext.is_course_offer:
            result.outcome = "ignored"
            result.reason = "not_course"
            result.candidate = IgnoredCandidate(
                url=url, ignore_reason="not_course", signals=build_signals(fp, False)
            )
            return result

        course = build_course(page, ext)
        if course is None:
            result.reason = "no title"
            return result
        # rel=canonical tylko z tej samej domeny — obcy canonical to częsty błąd motywów WP
        page_canonical = canonicalize_url(page.canonical) if page.canonical else None
        same_site = page_canonical and url_domain(page_canonical) == url_domain(canonical)
        result.outcome = "candidate"
        result.candidate = ExtractedCandidate(
            url=url,
            canonical_url=page.canonical if same_site else None,
            confidence=max(0.0, min(1.0, ext.confidence)),
            course=course,
            # E-mail i nazwę strony wysyłamy tylko dla kursów — do informacji z art. 14
            signals=build_signals(
                fp,
                True,
                site_name=page.og.get("og:site_name") or ext.brand_name,
                contact=contact_email(page, url_domain(canonical)),
            ),
        )
        return result

    # ── cały przebieg ─────────────────────────────────────────────────────

    def _should_skip(self, known: Known | None) -> bool:
        if known is None:
            return False
        if known.kind == "ignored" and known.reason == "fetch_error" and known.at:
            age = datetime.now(UTC) - datetime.fromisoformat(known.at.replace("Z", "+00:00"))
            return age < timedelta(days=self.settings.retry_fetch_errors_after_days)
        return True

    async def run(
        self, urls: list[str], source: Source, *, dry_run: bool, limit: int | None = None
    ) -> RunReport:
        report = RunReport(
            started_at=datetime.now(UTC).isoformat(timespec="seconds"),
            source=source,
            model=self.settings.model if self.extractor else "none",
            dry_run=dry_run,
        )

        # deduplikacja wejścia po kluczu kanonicznym
        unique: dict[str, str] = {}
        for url in urls:
            key = canonicalize_url(url)
            if key is None:
                report.results.append(UrlResult(url=url, outcome="invalid", reason="bad url"))
            elif key not in unique:
                unique[key] = url
        todo = list(unique.values())

        if self.api is not None and todo:
            known = await self.api.lookup(todo)
            fresh = []
            for url in todo:
                k = known.get(url)
                if self._should_skip(k):
                    assert k is not None
                    report.results.append(
                        UrlResult(
                            url=url, outcome="skipped_known",
                            canonical_url=canonicalize_url(url),
                            reason=f"{k.kind}:{k.reason or k.status}",
                        )
                    )  # fmt: skip
                else:
                    fresh.append(url)
            todo = fresh
        if limit is not None:
            todo = todo[:limit]

        semaphore = asyncio.Semaphore(self.settings.concurrency)

        async def worker(url: str) -> UrlResult:
            async with semaphore:
                return await self.process_url(url)

        report.results.extend(await asyncio.gather(*(worker(u) for u in todo)))

        candidates = [r.candidate for r in report.results if r.candidate is not None]
        if not dry_run and self.api is not None and candidates:
            for i in range(0, len(candidates), 50):
                batch = Batch(
                    extractor_version=self.settings.extractor_version,
                    source=source,
                    candidates=candidates[i : i + 50],
                )
                for res in await self.api.submit(batch):
                    report.submitted[res.status] += 1
        return report


def write_report(report: RunReport, runs_dir: Path) -> Path:
    """Pełny zapis przebiegu (JSONL) — do audytu i do przeglądu wyników dry-run."""
    runs_dir.mkdir(parents=True, exist_ok=True)
    stamp = report.started_at.replace(":", "").replace("-", "")
    path = runs_dir / f"{stamp}-{report.source}{'-dry' if report.dry_run else ''}.jsonl"
    with path.open("w", encoding="utf-8") as f:
        f.write(json.dumps({"summary": report.summary()}, ensure_ascii=False) + "\n")
        for r in report.results:
            row = asdict(r)
            row["candidate"] = r.candidate.to_api() if r.candidate else None
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return path
