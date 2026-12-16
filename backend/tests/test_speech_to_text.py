"""speech_to_text: Sarvam first, Groq Whisper as fallback."""

from unittest.mock import MagicMock

import pytest

from app.routes import voice


@pytest.fixture
def stt(monkeypatch):
    m = {"sarvam_stt": MagicMock(return_value="500 on dinner"), "whisper": MagicMock(return_value="from whisper")}
    for name, mock in m.items():
        monkeypatch.setattr(voice, name, mock)
    return m


def test_uses_sarvam_when_configured(monkeypatch, stt):
    monkeypatch.setattr(voice, "sarvam_api_key", lambda: "sk-sarvam")
    assert voice.speech_to_text("gk", "a.webm", b"x", "en") == "500 on dinner"
    stt["whisper"].assert_not_called()


def test_falls_back_to_whisper_when_sarvam_fails(monkeypatch, stt):
    monkeypatch.setattr(voice, "sarvam_api_key", lambda: "sk-sarvam")
    stt["sarvam_stt"].side_effect = RuntimeError("HTTP 500")
    assert voice.speech_to_text("gk", "a.webm", b"x", "en") == "from whisper"


def test_sarvam_error_raises_without_groq(monkeypatch, stt):
    monkeypatch.setattr(voice, "sarvam_api_key", lambda: "sk-sarvam")
    stt["sarvam_stt"].side_effect = RuntimeError("HTTP 500")
    with pytest.raises(RuntimeError):
        voice.speech_to_text(None, "a.webm", b"x", "en")


def test_whisper_only_without_sarvam(monkeypatch, stt):
    monkeypatch.setattr(voice, "sarvam_api_key", lambda: None)
    assert voice.speech_to_text("gk", "a.webm", b"x", "en") == "from whisper"
    stt["sarvam_stt"].assert_not_called()
