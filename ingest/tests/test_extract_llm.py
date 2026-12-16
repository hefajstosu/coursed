from typing import Any, cast

import anthropic
import pytest
from anthropic.types import Usage

from coursed_ingest.config import Settings
from coursed_ingest.extract_llm import LlmExtractor, estimate_cost
from coursed_ingest.models import Category
from coursed_ingest.page import parse_page

from .conftest import html_fixture
from .fakes import FakeAnthropic, extraction

CATEGORIES = [
    Category(slug="biuro", name="Biuro i narzędzia"),
    Category(slug="excel", name="Excel", description="Arkusze kalkulacyjne", parent_slug="biuro"),
]
PAGE = parse_page(html_fixture("publigo_course.html"), "https://akademiatabel.pl/kurs/")


def make(settings: Settings, fake: FakeAnthropic) -> LlmExtractor:
    return LlmExtractor(settings, CATEGORIES, client=cast(anthropic.AsyncAnthropic, fake))


async def test_request_shape(settings: Settings) -> None:
    fake = FakeAnthropic(extraction())
    await make(settings, fake).extract(PAGE)
    call: dict[str, Any] = fake.messages.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["output_config"] == {"effort": "low"}
    system = call["system"][0]
    assert system["cache_control"] == {"type": "ephemeral"}
    assert (
        "- excel — Excel (podkategoria: Biuro i narzędzia) — Arkusze kalkulacyjne" in system["text"]
    )
    user = call["messages"][0]["content"]
    assert "<page>" in user and "Anna Kowalska" in user
    assert "dataLayer" not in user


async def test_unknown_categories_dropped(settings: Settings) -> None:
    result = await make(settings, FakeAnthropic(extraction())).extract(PAGE)
    assert result.extraction is not None
    assert result.extraction.category_slugs == ["excel"]
    assert result.cost_usd > 0


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
async def test_incomplete_output_is_an_error(settings: Settings, stop_reason: str) -> None:
    fake = FakeAnthropic(extraction(), stop_reason=stop_reason)
    result = await make(settings, fake).extract(PAGE)
    assert result.extraction is None
    assert result.error == f"stop_reason={stop_reason}"


async def test_page_text_is_truncated(settings: Settings) -> None:
    fake = FakeAnthropic(extraction())
    extractor = make(settings.model_copy(update={"max_page_chars": 50}), fake)
    message = extractor.build_user_message(PAGE)
    page_part = message.split("<page>\n")[1].split("\n</page>")[0]
    assert len(page_part) == 50


def test_estimate_cost() -> None:
    usage = Usage(input_tokens=1_000_000, output_tokens=100_000, cache_read_input_tokens=1_000_000)
    # 4 $ wejście + 0,4 $ odczyt z cache + 2 $ wyjście
    assert estimate_cost("claude-opus-5-5", usage) == pytest.approx(6.4)
    assert estimate_cost("claude-haiku-5-5", usage) == pytest.approx(0.16)
