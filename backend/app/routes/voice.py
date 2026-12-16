"""The voice pipeline: transcription, intent parsing, actions, and questions.

The backend stores nothing. Transactions and categories live in the
browser's localStorage, and the client sends the ones a request needs. The
routes return what to save or change, and the client applies it.

Everything the LLM returns is treated as untrusted input: ids must match a
transaction the client sent, and amounts and dates are re-validated.
"""

import json
import logging
import os
import re
from typing import Any

import httpx
from fastapi import APIRouter, Body, Request
from groq import Groq
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app import llm
from app.config import groq_api_key, sarvam_api_key
from app.http import ApiError
from app.ids import is_uuid
from app.queries import QueryFilters, run_query
from app.rate_limit import rate_limit
from app.transaction_input import is_number, parse_amount, parse_date
from app.timeutil import now_iso

log = logging.getLogger("echo")
router = APIRouter(prefix="/api")

# Longest transcript we will send to the LLM.
MAX_TRANSCRIPT = 1000
# Most transactions / categories a client may send with one request.
MAX_CLIENT_TRANSACTIONS = 2000
MAX_CLIENT_CATEGORIES = 200
# Transactions shown to the parser so it can resolve "change the last one".
RECENT_FOR_PARSER = 5
# Voice notes are short; anything bigger is not a voice note.
MAX_AUDIO_BYTES = 10 * 1024 * 1024
# The transactions/categories JSON sent alongside audio to /api/voice.
MAX_CONTEXT_BYTES = 2 * 1024 * 1024
WHISPER_MODEL = os.getenv("GROQ_WHISPER_MODEL", "whisper-large-v3-turbo")
# Sarvam speech-to-text is the primary transcriber when SARVAM_API_KEY is set:
# it handles Indian languages, accents and Hinglish. Groq Whisper is the fallback.
SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text"
SARVAM_STT_MODEL = os.getenv("SARVAM_STT_MODEL", "saaras:v4")
# transcribe | translate | verbatim | translit | codemix
SARVAM_STT_MODE = os.getenv("SARVAM_STT_MODE", "transcribe")
SARVAM_TIMEOUT_S = 30.0

_UNDERSTAND_FAILED = "Couldn't understand that. Please try again."


def _transcript(body: Any) -> str:
    value = body.get("transcript") if isinstance(body, dict) else None
    transcript = value.strip() if isinstance(value, str) else ""
    if not transcript:
        raise ApiError(400, "Missing 'transcript' field")
    if len(transcript) > MAX_TRANSCRIPT:
        raise ApiError(400, "Transcript too long")
    return transcript


def client_transactions(body: Any) -> list[dict[str, Any]]:
    """The well-formed transactions (UI shape, see lib/schema.ts) in the body."""
    raw = body.get("transactions") if isinstance(body, dict) else None
    if not isinstance(raw, list):
        return []
    return [
        t
        for t in raw[:MAX_CLIENT_TRANSACTIONS]
        if isinstance(t, dict)
        and isinstance(t.get("id"), str)
        and is_number(t.get("amountMinor"))
        and isinstance(t.get("transactedAt"), str)
    ]


def client_categories(body: Any) -> list[dict[str, Any]]:
    """The well-formed categories ({id, name, ...}) in the body."""
    raw = body.get("categories") if isinstance(body, dict) else None
    if not isinstance(raw, list):
        return []
    return [
        c
        for c in raw[:MAX_CLIENT_CATEGORIES]
        if isinstance(c, dict) and isinstance(c.get("id"), str) and isinstance(c.get("name"), str)
    ]


def _require_api_key(message: str) -> str:
    api_key = groq_api_key()
    if not api_key:
        raise ApiError(503, message)
    return api_key


def _parse(transcript: str, api_key: str, context: str, recent=None) -> dict[str, Any]:
    try:
        return llm.parse_transcript(transcript, api_key, recent)
    except Exception as exc:
        log.exception("[%s] parse failed", context)
        raise ApiError(502, _UNDERSTAND_FAILED) from exc


# ---------------------------------------------------------------------------
# Transcription
# ---------------------------------------------------------------------------


async def read_audio_upload(request: Request) -> tuple[str, bytes, str]:
    """Reads and checks a multipart `file` upload plus its `language` hint.
    Returns (filename, audio bytes, two-letter language)."""
    filename, audio, language, _ = await read_audio_form(request)
    return filename, audio, language


async def read_audio_form(request: Request) -> tuple[str, bytes, str, Any]:
    """read_audio_upload, plus the parsed form for any other fields."""
    declared = int(request.headers.get("content-length") or 0)
    if declared > MAX_AUDIO_BYTES + MAX_CONTEXT_BYTES:
        raise ApiError(413, "Audio too large")

    try:
        form = await request.form()
    except Exception as exc:
        raise ApiError(400, "Expected multipart/form-data with an audio file") from exc

    file = form.get("file")
    if not isinstance(file, UploadFile):
        raise ApiError(400, "Missing 'file' field in form data")
    audio = await file.read()
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise ApiError(413, "Audio too large")
    content_type = file.content_type or ""
    if content_type and not content_type.startswith("audio/") and content_type != "video/webm":
        raise ApiError(415, "Expected an audio file")

    # A language hint improves accuracy for en-IN users on short utterances.
    requested = str(form.get("language") or "en")
    language = requested if re.fullmatch(r"[a-z]{2}", requested) else "en"
    return file.filename or "audio.webm", audio, language, form


def _audio_mime(filename: str) -> str:
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    return {
        "webm": "audio/webm",
        "ogg": "audio/ogg",
        "mp4": "audio/mp4",
        "m4a": "audio/mp4",
        "mp3": "audio/mpeg",
        "wav": "audio/wav",
        "flac": "audio/flac",
        "aac": "audio/aac",
    }.get(ext, "application/octet-stream")


def sarvam_stt(api_key: str, filename: str, audio: bytes) -> str:
    """Transcribes audio with Sarvam saaras (language auto-detected, max 30 s)."""
    res = httpx.post(
        SARVAM_STT_URL,
        headers={"api-subscription-key": api_key},
        data={"model": SARVAM_STT_MODEL, "mode": SARVAM_STT_MODE},
        files={"file": (filename, audio, _audio_mime(filename))},
        timeout=SARVAM_TIMEOUT_S,
    )
    if res.status_code != 200:
        raise RuntimeError(f"Sarvam speech-to-text returned HTTP {res.status_code}: {res.text[:300]}")
    return (res.json().get("transcript") or "").strip()


def speech_to_text(groq_key: str | None, filename: str, audio: bytes, language: str) -> str:
    """Sarvam first when configured; Groq Whisper if Sarvam is missing or fails."""
    sarvam_key = sarvam_api_key()
    if sarvam_key:
        try:
            return sarvam_stt(sarvam_key, filename, audio)
        except Exception:
            if not groq_key:
                raise
            log.exception("[stt] Sarvam failed; falling back to Groq Whisper")
    if not groq_key:
        raise RuntimeError("No speech-to-text provider is configured")
    return whisper(groq_key, filename, audio, language)


def whisper(api_key: str, filename: str, audio: bytes, language: str) -> str:
    """Transcribes audio with Groq Whisper (webm/opus, mp4, wav, m4a, ...)."""
    result = Groq(api_key=api_key).audio.transcriptions.create(
        file=(filename, audio),
        model=WHISPER_MODEL,
        language=language,
        response_format="json",
        temperature=0,
    )
    return (getattr(result, "text", "") or "").strip()


@router.post("/transcribe")
async def transcribe(request: Request):
    """Transcribes a multipart `file` upload (Sarvam, falling back to Groq Whisper)."""
    rate_limit(request, "llm", 30, 60)
    filename, audio, language = await read_audio_upload(request)
    groq_key = groq_api_key()
    if not groq_key and not sarvam_api_key():
        raise ApiError(503, "Transcription isn't configured on this deployment.")
    try:
        text = await run_in_threadpool(speech_to_text, groq_key, filename, audio, language)
    except Exception as exc:
        log.exception("[transcribe] speech-to-text failed")
        raise ApiError(502, "Transcription failed") from exc
    return {"text": text}


# ---------------------------------------------------------------------------
# Parsing only (onboarding demo)
# ---------------------------------------------------------------------------


@router.post("/parse-transcript")
def parse_transcript(request: Request, body: Any = Body(None)):
    rate_limit(request, "llm", 30, 60)
    transcript = _transcript(body)
    api_key = _require_api_key("Voice parsing isn't configured on this deployment.")
    return _parse(transcript, api_key, "parse-transcript")


# ---------------------------------------------------------------------------
# Questions
# ---------------------------------------------------------------------------


def default_kind_for_query(transcript: str) -> str:
    """Keyword fallback when the LLM doesn't give a query kind."""
    t = transcript.lower()
    if re.search(r"biggest|largest|most expensive", t):
        return "biggest"
    if re.search(r"list|show me|what did i|recent", t):
        return "list"
    return "sum"


def default_direction_for_query(transcript: str) -> str:
    """Keyword fallback when the LLM doesn't say income vs expense."""
    t = transcript.lower()
    if re.search(r"earn|earned|income|salary|received|got paid|credit|cashback|refund|deposit", t):
        return "income"
    return "expense"


@router.post("/ask")
def ask(request: Request, body: Any = Body(None)):
    """Answers a spoken question about the transactions the client sent."""
    rate_limit(request, "llm", 30, 60)
    api_key = _require_api_key("Voice queries aren't configured on this deployment.")
    transcript = _transcript(body)
    return answer_question(
        transcript, api_key, client_transactions(body), client_categories(body)
    )


def answer_question(
    transcript: str,
    api_key: str,
    transactions: list[dict[str, Any]],
    categories: list[dict[str, Any]],
    parsed: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parses a question (unless `parsed` is given), runs it over the
    transactions and phrases a spoken answer."""
    if parsed is None:
        parsed = _parse(transcript, api_key, "ask")

    # If the parser heard something else (e.g. "create"), still answer it as
    # a question.
    kind = (
        parsed["queryKind"]
        if parsed["action"] == "query" and parsed["queryKind"]
        else default_kind_for_query(transcript)
    )
    filters = QueryFilters(
        kind=kind,
        range=parsed["queryRange"],
        category_name=parsed["queryCategory"],
        merchant=parsed["queryMerchant"],
        limit=parsed["queryLimit"],
        direction=parsed["queryDirection"] or default_direction_for_query(transcript),
    )
    result = run_query(transactions, categories, filters)

    try:
        spoken = llm.generate_reasoned_response(transcript, result, [], api_key)
    except Exception:
        log.exception("[ask] reasoned response failed")
        spoken = result["spoken"]

    response: dict[str, Any] = {
        "result": {**parsed, "action": "query", "queryKind": kind},
        "query": {**result, "spoken": spoken},
    }
    if parsed["action"] != "query":
        response["warning"] = "I heard that as a question, but I wasn't sure. Here's my best answer."
    return response


# ---------------------------------------------------------------------------
# Voice actions
# ---------------------------------------------------------------------------


def _pick_category_id(name: str | None, categories: list[dict[str, Any]]) -> str | None:
    if not name:
        return None
    wanted = name.strip().lower()
    return next((c["id"] for c in categories if c["name"].strip().lower() == wanted), None)


def not_in_future(iso_date: str | None) -> str:
    """The parsed date, or now if it is missing or in the future. The model
    sometimes stamps "just now" with local time labelled as UTC."""
    now = now_iso()
    return iso_date if iso_date and iso_date <= now else now


@router.post("/voice-intent")
def voice_intent(request: Request, body: Any = Body(None)):
    """Transcript → LLM parse → what to create, update or delete."""
    rate_limit(request, "llm", 30, 60)
    transcript = _transcript(body)
    api_key = _require_api_key("Voice input isn't configured on this deployment.")
    return act_on_transcript(
        transcript, api_key, client_transactions(body), client_categories(body)
    )


def act_on_transcript(
    transcript: str,
    api_key: str,
    transactions: list[dict[str, Any]],
    categories: list[dict[str, Any]],
    parsed: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Parses a spoken command into a change for the client to apply:
    `draft` (create), `transaction` (the updated row) or `deletedId`.
    Queries are left to answer_question."""
    by_id = {t["id"]: t for t in transactions}

    if parsed is None:
        parsed = _parse(transcript, api_key, "voice-intent", recent_for_parser(transactions))
    response: dict[str, Any] = {"result": parsed}

    if parsed["action"] == "update":
        tx_id = parsed["matchId"]
        if not is_uuid(tx_id):
            response["warning"] = (
                "I couldn't match that to a recent expense. Could you be more specific?"
            )
            return response
        current = by_id.get(tx_id)
        if not current:
            response["warning"] = "That expense isn't on file anymore."
            return response

        patch: dict[str, Any] = {}
        new_amount = parse_amount(parsed["newAmount"])
        if new_amount is not None:
            patch["amountMinor"] = new_amount
        if parsed["newMerchant"]:
            new_merchant = parsed["newMerchant"][:200]
            patch["merchantRaw"] = new_merchant
            patch["merchantCanonical"] = new_merchant
        new_date = parse_date(parsed["newTransactedAt"])
        if new_date:
            patch["transactedAt"] = new_date
        if parsed["direction"] and parsed["direction"] != current.get("direction"):
            patch["direction"] = parsed["direction"]
        cat_id = _pick_category_id(parsed["category"], categories)
        if cat_id and cat_id != current.get("categoryId"):
            patch["categoryId"] = cat_id

        if not patch:
            response["warning"] = "I couldn't tell what to change. Could you say it again?"
            return response
        response["transaction"] = {**current, **patch}
        return response

    if parsed["action"] == "delete":
        tx_id = parsed["matchId"]
        if not is_uuid(tx_id):
            response["warning"] = (
                "I couldn't match that to a recent expense. Which one did you mean?"
            )
            return response
        if tx_id not in by_id:
            response["warning"] = "That expense isn't on file anymore."
            return response
        response["deletedId"] = tx_id
        return response

    # create (queries are answered by /api/ask). The client saves the draft.
    amount = parse_amount(parsed["amount"])
    merchant = parsed["merchant"][:200] if parsed["merchant"] else None
    if amount is None or not merchant:
        response["warning"] = (
            "I couldn't pin down the amount or merchant. Please try again or type it in."
        )
        return response

    response["draft"] = {
        "amount": amount,
        "merchant": merchant,
        "categoryId": _pick_category_id(parsed["category"], categories)
        or _pick_category_id("Other", categories),
        "direction": parsed["direction"] or "expense",
        "transactedAt": not_in_future(parse_date(parsed["transactedAt"])),
        "rawTranscript": transcript,
        "confidence": parsed["confidence"],
    }
    return response


# ---------------------------------------------------------------------------
# One-shot voice: audio in, action or answer out
# ---------------------------------------------------------------------------


def recent_for_parser(transactions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    newest = sorted(transactions, key=lambda t: t["transactedAt"], reverse=True)
    return [
        {
            "id": t["id"],
            "transactedAt": t["transactedAt"],
            "merchantRaw": t.get("merchantRaw") or "",
            "amount": t["amountMinor"],
        }
        for t in newest[:RECENT_FOR_PARSER]
    ]


def _form_context(form: Any) -> dict[str, Any]:
    raw = form.get("context")
    if not isinstance(raw, str) or not raw:
        return {}
    if len(raw) > MAX_CONTEXT_BYTES:
        raise ApiError(413, "Context too large")
    try:
        value = json.loads(raw)
    except ValueError as exc:
        raise ApiError(400, "'context' must be JSON") from exc
    return value if isinstance(value, dict) else {}


@router.post("/voice")
async def voice(request: Request):
    """Audio → transcript → one parse → the change to apply, or the answer
    to a question. Saves the client a round trip and a second parse that
    /api/transcribe followed by /api/voice-intent and /api/ask would cost.

    Multipart fields: `file` (audio), `language`, and `context`: a JSON
    object of {transactions, categories} like the JSON routes take."""
    rate_limit(request, "llm", 30, 60)
    filename, audio, language, form = await read_audio_form(request)
    context = _form_context(form)
    groq_key = groq_api_key()
    if not groq_key and not sarvam_api_key():
        raise ApiError(503, "Transcription isn't configured on this deployment.")
    try:
        text = await run_in_threadpool(speech_to_text, groq_key, filename, audio, language)
    except Exception as exc:
        log.exception("[voice] speech-to-text failed")
        raise ApiError(502, "Transcription failed") from exc

    text = text.strip()[:MAX_TRANSCRIPT]
    if not text:
        return {"transcript": ""}
    if not groq_key:
        raise ApiError(503, "Voice input isn't configured on this deployment.")

    transactions = client_transactions(context)
    categories = client_categories(context)
    parsed = await run_in_threadpool(
        _parse, text, groq_key, "voice", recent_for_parser(transactions)
    )
    if parsed["action"] == "query":
        response = await run_in_threadpool(
            answer_question, text, groq_key, transactions, categories, parsed
        )
    else:
        response = act_on_transcript(text, groq_key, transactions, categories, parsed)
    return {"transcript": text, **response}
