"""
Self-contained unit tests for the Huubal payment integration.

They use the local JSON database backend and a fully mocked Huubal network
layer, so they run without a live server and never reach the real gateway
(no accidental charges, no real keys). Run with:

    pytest backend/tests/test_huubal.py -v
"""
import asyncio
import hashlib
import hmac
import json
import os
import sys
import tempfile
import time

import pytest

os.environ.setdefault("APP_ENV", "development")
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import config  # noqa: E402
from localdb import LocalAsyncDatabase  # noqa: E402

WEBHOOK_SECRET = "whsec_test_secret"
RETURN_SECRET = "hrs_test_secret"


def _fresh_db():
    tmp = tempfile.NamedTemporaryFile(suffix=".json", delete=False)
    return LocalAsyncDatabase(tmp.name)


def _rebind_db(db):
    """Point config and the modules that captured `db` at import time to `db`."""
    import services.inventory as inventory_service
    import services.payments as payments_service
    import routes.cart as cart
    import routes.payments as payments_routes
    import routes.tickets as tickets_routes
    config.db = db
    inventory_service.db = db
    payments_service.db = db
    payments_routes.db = db
    cart.db = db
    tickets_routes.db = db


@pytest.fixture(autouse=True)
def _huubal_env(monkeypatch):
    """Huubal configured with fake credentials, WaafiPay off, no network."""
    import services.huubal as huubal

    monkeypatch.setattr(config, "HUUBAL_BASE_URL", "https://api.staging.huubal.test")
    monkeypatch.setattr(config, "HUUBAL_CLIENT_ID", "hc_test")
    monkeypatch.setattr(config, "HUUBAL_CLIENT_SECRET", "hcs_test")
    monkeypatch.setattr(config, "HUUBAL_WEBHOOK_SECRET", WEBHOOK_SECRET)
    monkeypatch.setattr(config, "HUUBAL_RETURN_SECRET", RETURN_SECRET)
    monkeypatch.setattr(config, "HUUBAL_PAYMENT_METHOD_ID", "huubal")
    monkeypatch.setattr(config, "WAAFIPAY_MERCHANT_UID", "")
    monkeypatch.setattr(config, "WAAFIPAY_API_USER_ID", "")
    monkeypatch.setattr(config, "WAAFIPAY_API_KEY", "")
    monkeypatch.setattr(config, "WAAFIPAY_STORE_ID", "")
    monkeypatch.setattr(config, "WAAFIPAY_HPP_KEY", "")
    huubal.reset_cache()

    async def _boom(*a, **k):
        raise AssertionError("Unexpected real Huubal network call in a unit test")

    monkeypatch.setattr(huubal, "_http", _boom)
    yield
    huubal.reset_cache()


async def _seed(db, quantity=100):
    user = {"id": "u1", "phone": "+25377112233", "full_name": "Test"}
    await db.users.insert_one(user)
    await db.events.insert_one({
        "id": "e1", "title": "Show", "date": "2026-08-01", "time": "20:00",
        "venue": "V", "organizer_id": "o1",
        "ticket_types": [{"id": "t1", "name": "Std", "price": 1000,
                          "quantity": quantity, "sold": 0, "max_per_order": 10}],
    })
    return user


async def _sold(db):
    e = await db.events.find_one({"id": "e1"})
    return e["ticket_types"][0]["sold"]


def _fake_session(monkeypatch, *, fail=False):
    import services.huubal as huubal
    calls = []

    async def fake_create(**kwargs):
        calls.append(kwargs)
        if fail:
            raise huubal.HuubalError("down")
        return {"intent_id": "int_1", "url": "https://pay.staging.huubal.test/c/int_1",
                "status": "CREATED", "expires_at": None, "raw": {}}

    monkeypatch.setattr(huubal, "create_checkout_session", fake_create)
    return calls


def _fake_payment(monkeypatch, **overrides):
    """Mock the re-read of a payment (the source of truth)."""
    import services.huubal as huubal
    state = {"status": "CAPTURED", "retryable": False, "amount": 2000,
             "order_reference": None, "provider_ref": "prov-1", "raise": False}
    state.update(overrides)

    async def fake_get(intent_id, *, timeout=None):
        if state["raise"]:
            raise huubal.HuubalError("down")
        return {"status": state["status"], "captured": state["status"] == "CAPTURED",
                "retryable": state["retryable"], "amount": state["amount"],
                "order_reference": state["order_reference"],
                "provider_ref": state["provider_ref"], "raw": {}}

    monkeypatch.setattr(huubal, "get_payment", fake_get)
    return state


async def _checkout_pending(db, monkeypatch, quantity=2):
    """Run a Huubal checkout and return (user, response)."""
    import routes.cart as cart
    from models import CheckoutRequest

    user = await _seed(db)
    await db.carts.insert_one({"user_id": "u1", "items": [
        {"event_id": "e1", "ticket_type_id": "t1", "quantity": quantity}]})
    resp = await cart.checkout(CheckoutRequest(payment_method="huubal"), user)
    return user, resp


def _sign(body: bytes, secret=WEBHOOK_SECRET, t=None):
    t = str(int(time.time()) if t is None else t)
    sig = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={t},v1={sig}"


# --------------------------------------------------------------------------- #
# Access token
# --------------------------------------------------------------------------- #

class _Resp:
    def __init__(self, status_code=201, body=None):
        self.status_code = status_code
        self._body = body if body is not None else {}

    def json(self):
        return self._body


def test_token_is_cached_then_renewed_before_expiry(monkeypatch):
    import services.huubal as huubal
    calls = {"token": 0}

    async def fake_http(method, path, **kwargs):
        if path == "/auth/oauth/token":
            calls["token"] += 1
            assert kwargs["json"]["grant_type"] == "client_credentials"
            return _Resp(201, {"access_token": f"tok{calls['token']}", "token_type": "Bearer", "expires_in": 900})
        return _Resp(200, {"status": "CREATED"})

    monkeypatch.setattr(huubal, "_http", fake_http)

    async def scenario():
        await huubal._request("GET", "/payment-svc/payments/x")
        await huubal._request("GET", "/payment-svc/payments/x")
        assert calls["token"] == 1  # cached
        # 60 s before expiry the token is renewed.
        huubal._token["expires_at"] = time.time() + 30
        await huubal._request("GET", "/payment-svc/payments/x")
        assert calls["token"] == 2

    asyncio.run(scenario())


def test_401_triggers_one_fresh_token(monkeypatch):
    import services.huubal as huubal
    seen = []

    async def fake_http(method, path, **kwargs):
        if path == "/auth/oauth/token":
            return _Resp(201, {"access_token": f"tok{len(seen)}", "expires_in": 900})
        seen.append(kwargs["headers"]["Authorization"])
        return _Resp(401 if len(seen) == 1 else 200, {"status": "CREATED"})

    monkeypatch.setattr(huubal, "_http", fake_http)
    asyncio.run(huubal._request("GET", "/payment-svc/payments/x"))
    assert len(seen) == 2 and seen[0] != seen[1]


# --------------------------------------------------------------------------- #
# Checkout session creation
# --------------------------------------------------------------------------- #

def test_create_session_sends_integer_amount_and_idempotency_key(monkeypatch):
    import services.huubal as huubal
    captured = {}

    async def fake_request(method, path, *, json=None, idempotency_key=None, **kw):
        captured.update(method=method, path=path, body=json, key=idempotency_key)
        return {"id": "int_9", "intentId": "int_9", "url": "https://pay.test/c/int_9", "status": "CREATED"}

    monkeypatch.setattr(huubal, "_request", fake_request)
    result = asyncio.run(huubal.create_checkout_session(
        order_reference="DBILLET-abc", amount=1500, description="Show",
        success_url="https://d-billet.com/ok", cancel_url="https://d-billet.com/ko",
        metadata={"source": "event"}))
    assert result["intent_id"] == "int_9" and result["url"].startswith("https://")
    assert captured["path"] == "/payment-svc/checkout-sessions"
    assert captured["body"]["amountFdj"] == 1500 and isinstance(captured["body"]["amountFdj"], int)
    assert captured["body"]["orderReference"] == "DBILLET-abc"
    assert captured["body"]["metadata"] == {"source": "event"}
    assert captured["key"] and len(captured["key"]) >= 8


def test_create_session_rejects_bad_reference_and_amount():
    import services.huubal as huubal
    with pytest.raises(huubal.HuubalError):
        asyncio.run(huubal.create_checkout_session(
            order_reference="bad ref!", amount=100, description="x",
            success_url="https://a", cancel_url="https://b"))
    with pytest.raises(huubal.HuubalError):
        asyncio.run(huubal.create_checkout_session(
            order_reference="OK-1", amount=0, description="x",
            success_url="https://a", cancel_url="https://b"))


# --------------------------------------------------------------------------- #
# Signatures
# --------------------------------------------------------------------------- #

def test_webhook_signature_valid_and_invalid_cases():
    import services.huubal as huubal
    body = b'{"id":"evt1","type":"payment.captured"}'
    assert huubal.verify_webhook_signature(body, _sign(body))
    # tampered body, wrong secret, stale timestamp, malformed/missing header
    assert not huubal.verify_webhook_signature(body + b" ", _sign(body))
    assert not huubal.verify_webhook_signature(body, _sign(body, secret="whsec_other"))
    assert not huubal.verify_webhook_signature(body, _sign(body, t=int(time.time()) - 301))
    assert not huubal.verify_webhook_signature(body, "garbage")
    assert not huubal.verify_webhook_signature(body, "")


def test_webhook_signature_accepts_previous_header_after_rotation():
    import services.huubal as huubal
    body = b"{}"
    assert huubal.verify_webhook_signature(
        body, _sign(body, secret="whsec_new"), previous_header=_sign(body))


def test_webhook_signature_refused_without_configured_secret(monkeypatch):
    import services.huubal as huubal
    monkeypatch.setattr(config, "HUUBAL_WEBHOOK_SECRET", "")
    body = b"{}"
    assert not huubal.verify_webhook_signature(body, _sign(body))


def test_return_signature():
    import services.huubal as huubal
    params = {"huubal_session": "int_1", "huubal_order": "DBILLET-abc",
              "huubal_status": "captured", "huubal_amount": "2000", "huubal_t": "1766000000"}
    message = "v1\n1766000000\nint_1\nDBILLET-abc\ncaptured\n2000"
    params["huubal_sig"] = hmac.new(RETURN_SECRET.encode(), message.encode(), hashlib.sha256).hexdigest()
    assert huubal.verify_return_signature(params, RETURN_SECRET)
    assert not huubal.verify_return_signature({**params, "huubal_amount": "1"}, RETURN_SECRET)
    assert not huubal.verify_return_signature(params, "hrs_other")
    assert not huubal.verify_return_signature({k: v for k, v in params.items() if k != "huubal_sig"}, RETURN_SECRET)


# --------------------------------------------------------------------------- #
# Provider selection
# --------------------------------------------------------------------------- #

def test_select_provider_matrix(monkeypatch):
    from fastapi import HTTPException
    from services.payments import select_payment_provider

    assert select_payment_provider("huubal") == "huubal"
    with pytest.raises(HTTPException) as exc:
        select_payment_provider("dmoney")
    assert exc.value.status_code == 400
    # "waafi" is not live when only Huubal is configured: never issue free tickets
    with pytest.raises(HTTPException):
        select_payment_provider("waafi")

    # both live
    monkeypatch.setattr(config, "WAAFIPAY_MERCHANT_UID", "M")
    monkeypatch.setattr(config, "WAAFIPAY_API_USER_ID", "U")
    monkeypatch.setattr(config, "WAAFIPAY_API_KEY", "K")
    assert select_payment_provider("waafi") == "waafi"
    assert select_payment_provider("huubal") == "huubal"

    # nothing configured: legacy simulation
    monkeypatch.setattr(config, "HUUBAL_CLIENT_ID", "")
    monkeypatch.setattr(config, "WAAFIPAY_MERCHANT_UID", "")
    assert select_payment_provider("waafi") is None


# --------------------------------------------------------------------------- #
# Checkout -> pending order -> resolution
# --------------------------------------------------------------------------- #

def test_checkout_creates_pending_order_and_redirect(monkeypatch):
    db = _fresh_db()
    _rebind_db(db)
    calls = _fake_session(monkeypatch)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        assert resp["requires_payment"] is True
        assert resp["payment_url"] == "https://pay.staging.huubal.test/c/int_1"
        assert calls[0]["amount"] == 2000 and calls[0]["order_reference"] == resp["reference_id"]
        assert calls[0]["success_url"].endswith(f"/api/payments/huubal/return/{resp['reference_id']}")
        assert calls[0]["cancel_url"].endswith("?outcome=cancel")
        payment = await db.payments.find_one({"reference_id": resp["reference_id"]})
        assert payment["provider"] == "huubal" and payment["status"] == "pending"
        assert payment["intent_id"] == "int_1" and payment["amount"] == 2000
        # reserved but not valid yet, cart kept until confirmation
        ticket = await db.tickets.find_one({"id": resp["tickets"][0]["id"]})
        assert ticket["status"] == "pending"
        assert await _sold(db) == 2
        assert await db.carts.find_one({"user_id": "u1"}) is not None

    asyncio.run(scenario())


def test_checkout_rolls_back_when_session_cannot_be_created(monkeypatch):
    from fastapi import HTTPException
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch, fail=True)

    async def scenario():
        with pytest.raises(HTTPException) as exc:
            await _checkout_pending(db, monkeypatch, quantity=3)
        assert exc.value.status_code == 502
        assert await _sold(db) == 0
        assert await db.tickets.find({}).to_list(10) == []

    asyncio.run(scenario())


def test_captured_payment_delivers_tickets_once(monkeypatch):
    from services.payments import resolve_huubal_payment
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    state = _fake_payment(monkeypatch, status="CAPTURED", amount=2000)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        ref = resp["reference_id"]
        first = await resolve_huubal_payment(ref)
        assert first["status"] == "paid"
        ticket = await db.tickets.find_one({"id": resp["tickets"][0]["id"]})
        assert ticket["status"] == "valid" and ticket["payment_status"] == "paid"
        assert await db.carts.find_one({"user_id": "u1"}) is None
        # replay (webhook + return + manual verify): nothing is applied twice
        state["raise"] = True  # even if the API is down, a paid order stays paid
        again = await resolve_huubal_payment(ref)
        assert again["status"] == "paid"
        assert await _sold(db) == 2

    asyncio.run(scenario())


def test_capture_with_wrong_amount_or_order_is_not_delivered(monkeypatch):
    from services.payments import resolve_huubal_payment
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    state = _fake_payment(monkeypatch, status="CAPTURED", amount=1)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        ref = resp["reference_id"]
        assert (await resolve_huubal_payment(ref))["status"] == "pending"
        state["amount"] = 2000
        state["order_reference"] = "DBILLET-someone-else"
        assert (await resolve_huubal_payment(ref))["status"] == "pending"
        ticket = await db.tickets.find_one({"id": resp["tickets"][0]["id"]})
        assert ticket["status"] == "pending"

    asyncio.run(scenario())


@pytest.mark.parametrize("status,retryable,expected", [
    ("EXPIRED", False, "cancelled"),
    ("CANCELLED", False, "cancelled"),
    ("FAILED", False, "cancelled"),
    ("FAILED", True, "pending"),   # the payer can still retry
    ("PENDING", False, "pending"),
    ("CREATED", False, "pending"),
])
def test_resolution_by_status(monkeypatch, status, retryable, expected):
    from services.payments import resolve_huubal_payment
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    _fake_payment(monkeypatch, status=status, retryable=retryable)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        result = await resolve_huubal_payment(resp["reference_id"])
        assert result["status"] == expected
        # a cancelled order gives its seats back; a pending one keeps them
        assert await _sold(db) == (0 if expected == "cancelled" else 2)

    asyncio.run(scenario())


def test_api_down_keeps_order_pending(monkeypatch):
    from services.payments import resolve_huubal_payment
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    _fake_payment(monkeypatch, **{"raise": True})

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch)
        assert (await resolve_huubal_payment(resp["reference_id"]))["status"] == "pending"
        assert await _sold(db) == 2

    asyncio.run(scenario())


def test_cancel_link_cancels_only_an_unpaid_payment(monkeypatch):
    import services.huubal as huubal
    from services.payments import resolve_huubal_payment
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    state = _fake_payment(monkeypatch, status="CREATED")
    cancelled = []

    async def fake_cancel(intent_id):
        cancelled.append(intent_id)
        return {"status": "CANCELLED"}

    monkeypatch.setattr(huubal, "cancel_payment", fake_cancel)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch)
        ref = resp["reference_id"]
        # PENDING (payer is mid-payment): never cancelled
        state["status"] = "PENDING"
        assert (await resolve_huubal_payment(ref, cancel_if_unpaid=True))["status"] == "pending"
        assert cancelled == []
        # CREATED and the payer left through the cancel link: cancelled, seats released
        state["status"] = "CREATED"
        assert (await resolve_huubal_payment(ref, cancel_if_unpaid=True))["status"] == "cancelled"
        assert cancelled == ["int_1"] and await _sold(db) == 0

    asyncio.run(scenario())


# --------------------------------------------------------------------------- #
# Webhook events and endpoint
# --------------------------------------------------------------------------- #

def test_event_handling(monkeypatch):
    from services.payments import handle_huubal_event
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    state = _fake_payment(monkeypatch, status="CAPTURED", amount=2000)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        ref = resp["reference_id"]
        # unknown order, non-payment event, retryable failure: nothing happens
        assert await handle_huubal_event({"type": "payment.captured", "data": {"orderReference": "NOPE"}}) == "unknown_order"
        assert await handle_huubal_event({"type": "refund.completed", "data": {}}) == "ignored"
        assert await handle_huubal_event({"type": "payment.failed", "data": {"orderReference": ref, "final": False}}) == "retryable"
        assert (await db.payments.find_one({"reference_id": ref}))["status"] == "pending"
        # the API cannot confirm yet: ask Huubal to retry
        state["raise"] = True
        assert await handle_huubal_event({"type": "payment.captured", "data": {"orderReference": ref}}) == "unconfirmed"
        state["raise"] = False
        assert await handle_huubal_event({"type": "payment.captured", "data": {"orderReference": ref}}) == "paid"

    asyncio.run(scenario())


class _FakeRequest:
    def __init__(self, body: bytes, headers: dict):
        self._body = body
        self.headers = headers

    async def body(self):
        return self._body


def test_webhook_endpoint_verifies_deduplicates_and_retries(monkeypatch):
    from fastapi import HTTPException
    import routes.payments as payments_routes
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    state = _fake_payment(monkeypatch, status="CAPTURED", amount=2000)

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch, quantity=2)
        ref = resp["reference_id"]
        body = json.dumps({"id": "evt1", "type": "payment.captured",
                           "data": {"orderReference": ref, "intentId": "int_1"}}).encode()

        # forged / unsigned deliveries are refused and change nothing
        with pytest.raises(HTTPException) as exc:
            await payments_routes.huubal_webhook(_FakeRequest(body, {"x-huubal-signature": "t=1,v1=00"}))
        assert exc.value.status_code == 401
        assert (await db.payments.find_one({"reference_id": ref}))["status"] == "pending"

        # API down: 503 so that Huubal retries, delivery not recorded
        state["raise"] = True
        headers = {"x-huubal-signature": _sign(body), "x-huubal-delivery": "dlv-1"}
        with pytest.raises(HTTPException) as exc:
            await payments_routes.huubal_webhook(_FakeRequest(body, headers))
        assert exc.value.status_code == 503

        # retry succeeds
        state["raise"] = False
        out = await payments_routes.huubal_webhook(_FakeRequest(body, headers))
        assert out == {"received": True, "outcome": "paid"}
        assert (await db.payments.find_one({"reference_id": ref}))["status"] == "paid"

        # same delivery again: acknowledged, not reprocessed
        again = await payments_routes.huubal_webhook(_FakeRequest(body, headers))
        assert again == {"received": True, "duplicate": True}

    asyncio.run(scenario())


def test_return_redirect_does_not_trust_unsigned_cancel(monkeypatch):
    """The return page never confirms a payment by itself and a forged cancel is ignored."""
    import routes.payments as payments_routes
    from starlette.requests import Request
    db = _fresh_db()
    _rebind_db(db)
    _fake_session(monkeypatch)
    _fake_payment(monkeypatch, status="CREATED")

    def make_request(query: str):
        return Request({"type": "http", "method": "GET", "path": "/", "headers": [],
                        "query_string": query.encode()})

    async def scenario():
        _, resp = await _checkout_pending(db, monkeypatch)
        ref = resp["reference_id"]
        # forged signature: payment untouched, still pending
        q = "huubal_sig=bad&huubal_t=1&huubal_session=int_1&huubal_order=x&huubal_status=cancelled&huubal_amount=1&outcome=cancel"
        out = await payments_routes.huubal_return(ref, make_request(q), outcome="cancel")
        assert out.status_code == 303 and "status=pending" in out.headers["location"]
        assert (await db.payments.find_one({"reference_id": ref}))["status"] == "pending"

    asyncio.run(scenario())


def test_payments_config_exposes_huubal():
    import routes.payments as payments_routes
    cfg = asyncio.run(payments_routes.payments_config())
    assert cfg["huubal"] == {"enabled": True, "provider": "huubal",
                             "method_id": "huubal", "flow": "redirect"}
    assert cfg["waafi"]["enabled"] is False
