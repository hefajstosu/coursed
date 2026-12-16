"""Kontrakt z API coursed.pl (`src/schemas/ingest.ts`) jako modele pydantic.

Limity pól są te same co w zod po stronie Next.js — kandydat, który przejdzie tu
walidację, nie zostanie odrzucony przez serwer.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl
from pydantic.alias_generators import to_camel

Source = Literal["manual", "serp", "meta_ads", "bur", "commoncrawl", "exa"]
IgnoreReason = Literal["not_course", "robots", "tdm", "opted_out", "fetch_error"]
Level = Literal["BEGINNER", "INTERMEDIATE", "ADVANCED"]
Format = Literal["ONLINE", "OFFLINE", "HYBRID"]


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, frozen=True)

    def to_api(self) -> dict[str, object]:
        return self.model_dump(mode="json", by_alias=True, exclude_none=True)


Text100 = Annotated[str, Field(min_length=1, max_length=100)]
Text200 = Annotated[str, Field(min_length=1, max_length=200)]
Text300 = Annotated[str, Field(min_length=1, max_length=300)]
Text10 = Annotated[str, Field(min_length=1, max_length=10)]
Text20k = Annotated[str, Field(min_length=1, max_length=20_000)]


class CourseData(ApiModel):
    title: Annotated[str, Field(min_length=3, max_length=200)]
    short_description: Text300 | None = None
    description: Text20k | None = None
    author_name: Text200 | None = None
    platform_name: Text200 | None = None
    price_model: Text100 | None = None
    language: Text10 | None = None
    level: Level | None = None
    format: Format | None = None
    has_certificate: bool | None = None
    location: Text200 | None = None
    category_slugs: Annotated[list[str], Field(max_length=5)] | None = None


class Signals(ApiModel):
    is_course_page: bool | None = None
    sales_engine: Text100 | None = None
    has_affiliate_program: bool | None = None
    affiliate_program_url: HttpUrl | None = None
    # Dane domeny (CreatorSite): nazwa marki i publiczny e-mail — adresat informacji z art. 14
    site_name: Text200 | None = None
    contact_email: (
        Annotated[str, Field(max_length=200, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")] | None
    ) = None


class ExtractedCandidate(ApiModel):
    url: str
    canonical_url: str | None = None
    confidence: Annotated[float, Field(ge=0, le=1)] | None = None
    course: CourseData
    signals: Signals | None = None


class IgnoredCandidate(ApiModel):
    url: str
    canonical_url: str | None = None
    ignore_reason: IgnoreReason
    signals: Signals | None = None


Candidate = ExtractedCandidate | IgnoredCandidate


class Batch(ApiModel):
    extractor_version: str
    source: Source
    candidates: Annotated[list[Candidate], Field(min_length=1, max_length=50)]


class Category(ApiModel):
    slug: str
    name: str
    description: str | None = None
    parent_slug: str | None = None


class Known(ApiModel):
    """Odpowiedź `lookup` dla jednego URL-a, który serwer już zna."""

    kind: Literal["course", "candidate", "ignored"]
    status: str | None = None
    reason: IgnoreReason | None = None
    at: str | None = None


class SubmitResult(ApiModel):
    url: str
    canonical_url: str | None
    status: Literal["created", "updated", "duplicate", "invalid", "blocked"]
    existing: Literal["candidate", "course"] | None = None
