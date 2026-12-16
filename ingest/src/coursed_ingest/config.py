"""Konfiguracja workera ze zmiennych środowiskowych (lub pliku `.env`)."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BOT_NAME = "coursedbot"
USER_AGENT = f"{BOT_NAME}/1.0 (+https://coursed.pl/zasady#usuniecie-kursu)"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # API coursed.pl (src/app/api/ingest/*)
    ingest_api_url: str = "http://localhost:3000"
    ingest_token: SecretStr | None = None

    # Claude — klucz czyta też samo SDK z ANTHROPIC_API_KEY
    anthropic_api_key: SecretStr | None = None
    model: str = "claude-opus-5-5"
    effort: Literal["low", "medium", "high"] = "low"
    max_output_tokens: int = 4000
    # Twardy limit kosztu LLM na jeden przebieg; po przekroczeniu reszta stron czeka na kolejny
    run_budget_usd: float = 5.0

    # Pobieranie stron
    user_agent: str = USER_AGENT
    per_domain_delay_s: float = 1.0
    timeout_s: float = 15.0
    max_page_bytes: int = 2_000_000
    concurrency: int = 8
    cache_dir: Path = Path(".cache")
    runs_dir: Path = Path("runs")

    # Ile tekstu strony idzie do modelu (~4 znaki na token → ok. 6 tys. tokenów)
    max_page_chars: int = 24_000
    # Pominięte przez błąd pobierania ponawiamy dopiero po tylu dniach
    retry_fetch_errors_after_days: int = 7

    extractor_version: str = Field(default="py-0.1")
