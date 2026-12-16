"""Podstawiony klient Anthropic — testy nie wołają prawdziwego API."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from anthropic.types import Usage

from coursed_ingest.extract_llm import LlmExtraction


def extraction(**overrides: Any) -> LlmExtraction:
    data: dict[str, Any] = {
        "page_kind": "single_course",
        "is_course_offer": True,
        "confidence": 0.9,
        "title": "Excel w pracy analityka",
        "author_name": "Anna Kowalska",
        "brand_name": "Akademia Tabel",
        "price_text": "497 zł",
        "language": "pl",
        "level": "INTERMEDIATE",
        "format": "ONLINE",
        "location": None,
        "has_certificate": True,
        "category_slugs": ["excel", "nie-ma-takiej"],
        "short_description": "Tabele przestawne, Power Query i dashboardy w Excelu dla analityków.",
        "reviewer_note": None,
    }
    data.update(overrides)
    return LlmExtraction.model_validate(data)


class FakeMessages:
    def __init__(self, outputs: list[LlmExtraction | None], stop_reason: str = "end_turn") -> None:
        self.outputs = outputs
        self.stop_reason = stop_reason
        self.calls: list[dict[str, Any]] = []

    async def parse(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        output = self.outputs[min(len(self.calls) - 1, len(self.outputs) - 1)]
        return SimpleNamespace(
            stop_reason=self.stop_reason,
            parsed_output=output,
            usage=Usage(input_tokens=6000, output_tokens=800, cache_read_input_tokens=2000),
        )


class FakeAnthropic:
    def __init__(self, *outputs: LlmExtraction | None, stop_reason: str = "end_turn") -> None:
        self.messages = FakeMessages(list(outputs), stop_reason)
