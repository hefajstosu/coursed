from pathlib import Path

import pytest

from coursed_ingest.cli import main, read_urls


def test_read_urls_skips_comments_and_blanks(tmp_path: Path) -> None:
    f = tmp_path / "u.txt"
    f.write_text("# lista\nhttps://a.pl/kurs  # Excel\n\n  https://b.pl \n")
    assert read_urls(f) == ["https://a.pl/kurs", "https://b.pl"]


def test_empty_list_is_a_noop(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    f = tmp_path / "u.txt"
    f.write_text("# pusto\n")
    assert main(["run", "--urls", str(f)]) == 0
    assert "Brak URL-i" in capsys.readouterr().err


def test_missing_anthropic_key_fails_fast(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(tmp_path)  # bez ingest/.env
    monkeypatch.setenv("ANTHROPIC_API_KEY", "")
    monkeypatch.setenv("INGEST_TOKEN", "t")
    f = tmp_path / "u.txt"
    f.write_text("https://a.pl/kurs\n")
    with pytest.raises(SystemExit, match="ANTHROPIC_API_KEY"):
        main(["run", "--urls", str(f)])
