import json

import httpx
import pytest
import respx

from coursed_ingest.api import ApiError, CoursedApi
from coursed_ingest.models import Batch, CourseData, ExtractedCandidate, IgnoredCandidate

BASE = "https://coursed.test"


@pytest.fixture
async def api():  # type: ignore[no-untyped-def]
    client = CoursedApi(BASE, "secret")
    yield client
    await client.aclose()


@respx.mock
async def test_lookup_maps_results_and_sends_token(api: CoursedApi) -> None:
    route = respx.post(f"{BASE}/api/ingest/lookup").mock(
        return_value=httpx.Response(
            200,
            json={
                "results": [
                    {"url": "https://a.pl", "canonicalUrl": "https://a.pl", "known": None},
                    {
                        "url": "https://b.pl",
                        "canonicalUrl": "https://b.pl",
                        "known": {
                            "kind": "ignored",
                            "reason": "not_course",
                            "at": "2026-12-01T00:00:00Z",
                        },
                    },
                ]
            },
        )
    )
    known = await api.lookup(["https://a.pl", "https://b.pl"])
    assert known["https://a.pl"] is None
    assert known["https://b.pl"] is not None and known["https://b.pl"].reason == "not_course"
    assert route.calls[0].request.headers["authorization"] == "Bearer secret"


@respx.mock
async def test_lookup_is_chunked(api: CoursedApi) -> None:
    def respond(request: httpx.Request) -> httpx.Response:
        urls = json.loads(request.content)["urls"]
        return httpx.Response(200, json={"results": [{"url": u, "known": None} for u in urls]})

    route = respx.post(f"{BASE}/api/ingest/lookup").mock(side_effect=respond)
    result = await api.lookup([f"https://x.pl/{i}" for i in range(1200)])
    assert route.call_count == 3
    assert len(result) == 1200


@respx.mock
async def test_submit_payload_is_camel_case_and_retries_429(api: CoursedApi) -> None:
    route = respx.post(f"{BASE}/api/ingest/candidates").mock(
        side_effect=[
            httpx.Response(429, headers={"retry-after": "0"}),
            httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "url": "https://a.pl/k",
                            "canonicalUrl": "https://a.pl/k",
                            "status": "created",
                        },
                        {
                            "url": "https://a.pl/b",
                            "canonicalUrl": "https://a.pl/b",
                            "status": "duplicate",
                            "existing": "candidate",
                        },
                    ]
                },
            ),
        ]
    )
    batch = Batch(
        extractor_version="py-test",
        source="manual",
        candidates=[
            ExtractedCandidate(
                url="https://a.pl/k",
                confidence=0.8,
                course=CourseData(title="Kurs", price_model="99 zł", category_slugs=["excel"]),
            ),
            IgnoredCandidate(url="https://a.pl/b", ignore_reason="not_course"),
        ],
    )
    results = await api.submit(batch)
    body = json.loads(route.calls[1].request.content)
    assert body == {
        "extractorVersion": "py-test",
        "source": "manual",
        "candidates": [
            {
                "url": "https://a.pl/k",
                "confidence": 0.8,
                "course": {"title": "Kurs", "priceModel": "99 zł", "categorySlugs": ["excel"]},
            },
            {"url": "https://a.pl/b", "ignoreReason": "not_course"},
        ],
    }
    assert [r.status for r in results] == ["created", "duplicate"]


@respx.mock
async def test_client_errors_are_not_retried(api: CoursedApi) -> None:
    route = respx.get(f"{BASE}/api/ingest/categories").mock(return_value=httpx.Response(401))
    with pytest.raises(ApiError, match="401"):
        await api.categories()
    assert route.call_count == 1
