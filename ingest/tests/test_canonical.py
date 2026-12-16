import json
from pathlib import Path
from typing import Any

import pytest

from coursed_ingest.canonical import canonicalize_url, url_domain

# Te same przypadki testuje Vitest dla src/lib/canonical-url.ts.
FIXTURES = Path(__file__).parents[2] / "test" / "fixtures" / "canonical-urls.json"
CASES: list[dict[str, Any]] = json.loads(FIXTURES.read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_shared_cases(case: dict[str, Any]) -> None:
    assert canonicalize_url(case["input"]) == case["expected"]


def test_equivalent_urls_share_a_key() -> None:
    a = canonicalize_url("http://www.example.pl/kurs/?utm_campaign=x&afp=JAN")
    b = canonicalize_url("https://example.pl/kurs#opinie")
    assert a == b


def test_dot_segments() -> None:
    assert canonicalize_url("https://example.pl/a/./b/../kurs") == "https://example.pl/a/kurs"


def test_url_domain() -> None:
    assert url_domain("https://kurs.example.pl/a") == "kurs.example.pl"
