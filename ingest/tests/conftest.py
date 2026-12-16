from __future__ import annotations

from pathlib import Path

import pytest

from coursed_ingest.config import Settings

HTML_DIR = Path(__file__).parent / "fixtures" / "html"


def html_fixture(name: str) -> str:
    return (HTML_DIR / name).read_text(encoding="utf-8")


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        _env_file=None,  # type: ignore[call-arg]
        ingest_api_url="https://coursed.test",
        ingest_token="test-token",  # type: ignore[arg-type]
        per_domain_delay_s=0.0,
        cache_dir=tmp_path / "cache",
        runs_dir=tmp_path / "runs",
    )
