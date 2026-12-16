"""Voice routes over client-sent data: /api/voice-intent and /api/ask."""

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from app import llm
from app.queries import QueryFilters, run_query
from app.timeutil import iso

FOOD = {"id": "cat-food", "name": "Food & Drink"}
OTHER = {"id": "cat-other", "name": "Other"}
TX_ID = "11111111-1111-4111-8111-111111111111"
NOW = datetime.now(timezone.utc)


def tx(id_, amount, merchant, *, days_ago=0, category=None, direction="expense"):
    return {
        "id": id_,
        "amountMinor": amount,
        "merchantRaw": merchant,
        "merchantCanonical": merchant,
        "categoryId": category,
        "direction": direction,
        "transactedAt": iso(NOW - timedelta(days=days_ago)),
    }


def intent(**fields):
    base = {
        "action": "create",
        "amount": None,
        "merchant": None,
        "direction": None,
        "category": None,
        "transactedAt": None,
        "matchId": None,
        "newAmount": None,
        "newMerchant": None,
        "newTransactedAt": None,
        "queryKind": None,
        "queryRange": None,
        "queryCategory": None,
        "queryMerchant": None,
        "queryLimit": None,
        "queryDirection": None,
        "confidence": 0.9,
        "transcript": "x",
    }
    return {**base, **fields}


@pytest.fixture
def parse(monkeypatch):
    mock = MagicMock()
    monkeypatch.setattr(llm, "parse_transcript", mock)
    monkeypatch.setattr(llm, "generate_reasoned_response", MagicMock(side_effect=RuntimeError))
    return mock


def post_intent(client, transactions=(), categories=(FOOD, OTHER)):
    return client.post(
        "/api/voice-intent",
        json={"transcript": "x", "transactions": list(transactions), "categories": list(categories)},
    )


def test_create_returns_a_draft_for_the_client_to_save(client, parse):
    parse.return_value = intent(amount=150, merchant="Zomato", category="Food & Drink")
    body = post_intent(client).json()
    assert body["draft"]["amount"] == 150
    assert body["draft"]["merchant"] == "Zomato"
    assert body["draft"]["categoryId"] == "cat-food"
    assert "transaction" not in body


def test_create_with_an_unknown_category_falls_back_to_other(client, parse):
    parse.return_value = intent(amount=99, merchant="Kiosk", category="Pets")
    assert post_intent(client).json()["draft"]["categoryId"] == "cat-other"


def test_create_without_an_amount_warns(client, parse):
    parse.return_value = intent(merchant="Kiosk")
    body = post_intent(client).json()
    assert "draft" not in body and body["warning"]


def test_parser_sees_the_newest_transactions(client, parse):
    parse.return_value = intent(amount=1, merchant="A")
    txs = [tx(f"id-{i}", i, f"M{i}", days_ago=i) for i in range(8)]
    post_intent(client, txs)
    recent = parse.call_args.args[2]
    assert [r["id"] for r in recent] == ["id-0", "id-1", "id-2", "id-3", "id-4"]


def test_update_returns_the_changed_transaction(client, parse):
    parse.return_value = intent(action="update", matchId=TX_ID, newAmount=600)
    body = post_intent(client, [tx(TX_ID, 500, "Blinkit")]).json()
    assert body["transaction"]["id"] == TX_ID
    assert body["transaction"]["amountMinor"] == 600
    assert body["transaction"]["merchantRaw"] == "Blinkit"


def test_update_of_a_transaction_the_client_did_not_send_is_refused(client, parse):
    parse.return_value = intent(action="update", matchId=TX_ID, newAmount=600)
    body = post_intent(client, []).json()
    assert "transaction" not in body and body["warning"]


def test_delete_returns_the_id(client, parse):
    parse.return_value = intent(action="delete", matchId=TX_ID)
    assert post_intent(client, [tx(TX_ID, 500, "Blinkit")]).json()["deletedId"] == TX_ID


def test_delete_with_a_non_uuid_match_is_refused(client, parse):
    parse.return_value = intent(action="delete", matchId="drop table")
    body = post_intent(client, [tx(TX_ID, 500, "Blinkit")]).json()
    assert "deletedId" not in body and body["warning"]


def test_malformed_transactions_are_ignored(client, parse):
    parse.return_value = intent(action="delete", matchId=TX_ID)
    bad = {"id": TX_ID, "amountMinor": "lots", "transactedAt": "2026-01-01"}
    body = post_intent(client, [bad, "nope", None]).json()
    assert "deletedId" not in body


def test_ask_sums_this_weeks_spending(client, parse):
    parse.return_value = intent(action="query", queryKind="sum", queryRange="all")
    txs = [tx("a", 100, "Chai"), tx("b", 250, "Lunch"), tx("c", 5000, "Salary", direction="income")]
    res = client.post("/api/ask", json={"transcript": "how much did I spend", "transactions": txs})
    query = res.json()["query"]
    assert query["total"] == 350
    assert query["spoken"] == "You spent ₹350.00 so far."


def test_run_query_filters_by_category_merchant_and_range():
    txs = [
        tx("a", 100, "Starbucks", category="cat-food"),
        tx("b", 300, "Uber", category="cat-transport"),
        tx("c", 900, "Starbucks", days_ago=60, category="cat-food"),
    ]
    by_cat = run_query(txs, [FOOD], QueryFilters("sum", "this_month", "Food & Drink", None, None, "expense"))
    assert by_cat["total"] == 100
    by_merchant = run_query(txs, [], QueryFilters("sum", "all", None, "starbucks", None, "expense"))
    assert by_merchant["total"] == 1000
    biggest = run_query(txs, [], QueryFilters("biggest", "all", None, None, None, "expense"))
    assert biggest["total"] == 900 and biggest["rows"][0]["id"] == "c"
    listed = run_query(txs, [], QueryFilters("list", "all", None, None, 2, "expense"))
    assert [r["id"] for r in listed["rows"]] == ["a", "b"]


def test_a_future_date_from_the_model_becomes_now(client, parse):
    future = iso(NOW + timedelta(hours=5, minutes=30))
    parse.return_value = intent(amount=150, merchant="Chaayos", transactedAt=future)
    stamped = post_intent(client).json()["draft"]["transactedAt"]
    assert stamped <= iso(datetime.now(timezone.utc))


def test_a_past_date_from_the_model_is_kept(client, parse):
    parse.return_value = intent(amount=150, merchant="Chaayos", transactedAt="2026-12-01T10:00:00.000Z")
    assert post_intent(client).json()["draft"]["transactedAt"] == "2026-12-01T10:00:00.000Z"


# ---------------------------------------------------------------------------
# /api/voice: audio in, one parse, action or answer out
# ---------------------------------------------------------------------------


@pytest.fixture
def heard(monkeypatch):
    from app.routes import voice

    mock = MagicMock(return_value="spent 150 on zomato")
    monkeypatch.setattr(voice, "speech_to_text", mock)
    return mock


def post_voice(client, transactions=(), categories=(FOOD, OTHER)):
    import json

    return client.post(
        "/api/voice",
        files={"file": ("capture.webm", b"audio-bytes", "audio/webm")},
        data={
            "language": "en",
            "context": json.dumps(
                {"transactions": list(transactions), "categories": list(categories)}
            ),
        },
    )


def test_voice_transcribes_and_returns_a_draft(client, parse, heard):
    parse.return_value = intent(amount=150, merchant="Zomato", category="Food & Drink")
    body = post_voice(client).json()
    assert body["transcript"] == "spent 150 on zomato"
    assert body["draft"]["categoryId"] == "cat-food"
    parse.assert_called_once()


def test_voice_answers_a_question_with_a_single_parse(client, parse, heard):
    heard.return_value = "how much this week"
    parse.return_value = intent(action="query", queryKind="sum", queryRange="this_week")
    body = post_voice(client, [tx("a", 100, "Cafe", category="cat-food")]).json()
    assert body["query"]["kind"] == "sum"
    parse.assert_called_once()


def test_voice_with_nothing_heard_skips_the_parser(client, parse, heard):
    heard.return_value = "  "
    assert post_voice(client).json() == {"transcript": ""}
    parse.assert_not_called()


def test_voice_rejects_bad_context(client, parse, heard):
    res = client.post(
        "/api/voice",
        files={"file": ("capture.webm", b"audio", "audio/webm")},
        data={"context": "{not json"},
    )
    assert res.status_code == 400
