import json
from typing import Any, cast

import anthropic
import httpx
import pytest
import respx

from coursed_ingest.api import CoursedApi
from coursed_ingest.config import Settings
from coursed_ingest.extract_llm import LlmExtractor
from coursed_ingest.fetch import Fetcher
from coursed_ingest.models import Category, ExtractedCandidate, IgnoredCandidate
from coursed_ingest.pipeline import Pipeline, write_report

from .conftest import html_fixture
from .fakes import FakeAnthropic, extraction

API = "https://coursed.test"
HTML = {"content-type": "text/html; charset=utf-8"}
CATEGORIES = [Category(slug="excel", name="Excel")]


def site(url: str, body: str) -> None:
    origin = "/".join(url.split("/")[:3])
    respx.get(f"{origin}/robots.txt").mock(return_value=httpx.Response(404))
    respx.get(f"{origin}/.well-known/tdmrep.json").mock(return_value=httpx.Response(404))
    respx.get(url).mock(return_value=httpx.Response(200, headers=HTML, text=body))


def lookup_none() -> respx.Route:
    def respond(request: httpx.Request) -> httpx.Response:
        urls = json.loads(request.content)["urls"]
        return httpx.Response(200, json={"results": [{"url": u, "known": None} for u in urls]})

    return respx.post(f"{API}/api/ingest/lookup").mock(side_effect=respond)


def make_pipeline(settings: Settings, fake: FakeAnthropic) -> tuple[Pipeline, Fetcher, CoursedApi]:
    fetcher = Fetcher(settings)
    api = CoursedApi(API, "t")
    extractor = LlmExtractor(settings, CATEGORIES, client=cast(anthropic.AsyncAnthropic, fake))
    return Pipeline(settings, fetcher, extractor, api), fetcher, api


@pytest.fixture
def course_and_blog() -> None:
    site("https://akademiatabel.pl/kurs/excel-analityk/", html_fixture("publigo_course.html"))
    site("https://blog.pl/excel-porady", html_fixture("blog_article.html"))


@respx.mock
@pytest.mark.usefixtures("course_and_blog")
async def test_run_submits_course_and_ignored_page(settings: Settings) -> None:
    lookup_none()
    submit = respx.post(f"{API}/api/ingest/candidates").mock(
        side_effect=lambda req: httpx.Response(
            200,
            json={
                "results": [
                    {"url": c["url"], "canonicalUrl": None, "status": "created"}
                    for c in json.loads(req.content)["candidates"]
                ]
            },
        )
    )
    fake = FakeAnthropic(extraction())
    pipeline, fetcher, api = make_pipeline(settings, fake)
    report = await pipeline.run(
        [
            "https://akademiatabel.pl/kurs/excel-analityk/?utm_source=fb",
            "https://akademiatabel.pl/kurs/excel-analityk/",  # duplikat po normalizacji
            "https://blog.pl/excel-porady",
            "nie-url",
        ],
        "manual",
        dry_run=False,
    )
    await fetcher.aclose()
    await api.aclose()

    assert len(fake.messages.calls) == 1  # blog odpadł przed LLM
    by_outcome = {r.outcome: r for r in report.results}
    assert set(by_outcome) == {"candidate", "ignored", "invalid"}

    course = by_outcome["candidate"].candidate
    assert isinstance(course, ExtractedCandidate)
    assert course.course.title == "Excel w pracy analityka"
    assert course.course.category_slugs == ["excel"]
    assert course.canonical_url == "https://akademiatabel.pl/kurs/excel-analityk/"
    assert course.signals is not None and course.signals.sales_engine == "publigo"
    assert course.signals.has_affiliate_program
    assert course.signals.site_name == "Akademia Tabel"
    assert course.signals.contact_email is None  # fixtura nie ma adresu

    blog = by_outcome["ignored"].candidate
    assert isinstance(blog, IgnoredCandidate) and blog.ignore_reason == "not_course"

    body = json.loads(submit.calls[0].request.content)
    assert body["source"] == "manual" and len(body["candidates"]) == 2
    assert report.submitted == {"created": 2}
    assert report.summary()["llmCostUsd"] > 0


@respx.mock
@pytest.mark.usefixtures("course_and_blog")
async def test_dry_run_does_not_submit(settings: Settings) -> None:
    lookup_none()
    submit = respx.post(f"{API}/api/ingest/candidates")
    pipeline, fetcher, api = make_pipeline(settings, FakeAnthropic(extraction()))
    report = await pipeline.run(
        ["https://akademiatabel.pl/kurs/excel-analityk/"], "manual", dry_run=True
    )
    await fetcher.aclose()
    await api.aclose()
    assert not submit.called
    path = write_report(report, settings.runs_dir)
    lines = path.read_text().splitlines()
    assert json.loads(lines[0])["summary"]["dryRun"] is True
    assert json.loads(lines[1])["candidate"]["course"]["title"] == "Excel w pracy analityka"


@respx.mock
async def test_known_urls_are_skipped_but_old_fetch_errors_retried(settings: Settings) -> None:
    respx.post(f"{API}/api/ingest/lookup").mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {
                        "url": "https://a.pl/kurs",
                        "known": {"kind": "course", "status": "PUBLISHED"},
                    },
                    {
                        "url": "https://b.pl/kurs",
                        "known": {
                            "kind": "ignored",
                            "reason": "fetch_error",
                            "at": "2020-01-01T00:00:00.000Z",
                        },
                    },
                ]
            },
        )
    )
    respx.get(url__startswith="https://b.pl").mock(return_value=httpx.Response(503))
    pipeline, fetcher, api = make_pipeline(settings, FakeAnthropic(extraction()))
    report = await pipeline.run(["https://a.pl/kurs", "https://b.pl/kurs"], "manual", dry_run=True)
    await fetcher.aclose()
    await api.aclose()
    outcomes = {r.url: (r.outcome, r.reason) for r in report.results}
    assert outcomes["https://a.pl/kurs"] == ("skipped_known", "course:PUBLISHED")
    # robots.txt odpowiada 503 → zakaz, więc ponowiona strona kończy jako robots
    assert outcomes["https://b.pl/kurs"] == ("ignored", "robots")


@respx.mock
async def test_llm_says_not_a_course(settings: Settings) -> None:
    lookup_none()
    site("https://a.pl/sklep", html_fixture("woocommerce_learndash.html"))
    fake = FakeAnthropic(extraction(page_kind="course_catalog", is_course_offer=False))
    pipeline, fetcher, api = make_pipeline(settings, fake)
    report = await pipeline.run(["https://a.pl/sklep"], "serp", dry_run=True)
    await fetcher.aclose()
    await api.aclose()
    (result,) = report.results
    assert (result.outcome, result.reason) == ("ignored", "not_course")
    assert "llm:course_catalog" in result.fingerprint
    assert result.cost_usd > 0


@respx.mock
async def test_foreign_canonical_is_dropped_and_location_only_offline(settings: Settings) -> None:
    lookup_none()
    site("https://szkolakadru.pl/kurs", html_fixture("woocommerce_learndash.html"))
    fake = FakeAnthropic(extraction(location="Kraków", format="ONLINE"))
    pipeline, fetcher, api = make_pipeline(settings, fake)
    report = await pipeline.run(["https://szkolakadru.pl/kurs"], "manual", dry_run=True)
    await fetcher.aclose()
    await api.aclose()
    candidate = report.results[0].candidate
    assert isinstance(candidate, ExtractedCandidate)
    assert candidate.canonical_url is None
    assert candidate.course.location is None


@respx.mock
async def test_budget_stops_llm_calls(settings: Settings) -> None:
    lookup_none()
    for i in range(3):
        site(f"https://k{i}.pl/kurs", html_fixture("publigo_course.html"))
    fake = FakeAnthropic(extraction())
    pipeline, fetcher, api = make_pipeline(
        settings.model_copy(update={"run_budget_usd": 0.01, "concurrency": 1}), fake
    )
    report = await pipeline.run([f"https://k{i}.pl/kurs" for i in range(3)], "manual", dry_run=True)
    await fetcher.aclose()
    await api.aclose()
    outcomes: list[Any] = sorted(r.outcome for r in report.results)
    assert outcomes == ["candidate", "skipped_budget", "skipped_budget"]
    assert len(fake.messages.calls) == 1


def test_long_fields_are_clipped() -> None:
    from coursed_ingest.page import Page
    from coursed_ingest.pipeline import build_course

    course = build_course(Page(url="https://x.pl"), extraction(short_description="słowo " * 100))
    assert course is not None and course.short_description is not None
    assert len(course.short_description) <= 300
    assert course.short_description.endswith("…")


@respx.mock
async def test_platform_hosts_skipped_without_fetching(settings: Settings) -> None:
    lookup_none()
    site("https://szkola.teachable.com/p/kurs", html_fixture("teachable_course.html"))
    marketing = respx.get(url__startswith="https://systeme.io")
    pipeline, fetcher, api = make_pipeline(settings, FakeAnthropic(extraction()))
    report = await pipeline.run(
        ["https://www.systeme.io/pl/online-courses", "https://szkola.teachable.com/p/kurs"],
        "manual",
        dry_run=True,
    )
    await fetcher.aclose()
    await api.aclose()
    outcomes = {r.url: r.outcome for r in report.results}
    assert outcomes["https://www.systeme.io/pl/online-courses"] == "ignored"
    assert outcomes["https://szkola.teachable.com/p/kurs"] == "candidate"
    assert not marketing.called
