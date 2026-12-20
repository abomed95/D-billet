"""
Huubal payment orchestration client (merchant API).

Implements the subset of the Huubal merchant API needed by D-Billet:
- POST /auth/oauth/token                    : client_credentials grant (JWT, 900 s, no refresh token)
- POST /payment-svc/checkout-sessions       : create a hosted payment session (redirect flow)
- GET  /payment-svc/payments/{id}           : re-read a payment (the source of truth)
- POST /payment-svc/payments/{id}/cancel    : cancel a payment that has not been paid
- GET  /payment-svc/checkout/return-secret  : secret used to sign the customer's return redirect

Plus the two signature checks a merchant must do:
- webhook:  X-Huubal-Signature = "t=<epoch>,v1=<hex>", HMAC-SHA256 over ``t + "." + raw_body``
- return:   huubal_sig = HMAC-SHA256 over "v1\\n<t>\\n<session>\\n<order>\\n<status>\\n<amount>"

Credentials are read from environment variables (see config.py) and are never
committed to the repository. Amounts are integers in DJF (no decimals).
"""
import asyncio
import hashlib
import hmac
import logging
import re
import time
import uuid
from typing import Optional

import httpx

import config

logger = logging.getLogger(__name__)

# Renew the access token this many seconds before it expires.
TOKEN_RENEW_MARGIN = 60
# A webhook whose timestamp is further than this from now is rejected (replay guard).
WEBHOOK_TOLERANCE_SECONDS = 300
# Huubal accepts at most 64 chars from this alphabet as an order reference.
ORDER_REFERENCE_RE = re.compile(r"^[A-Za-z0-9._:/#-]{1,64}$")

# PaymentStatus values returned by the API.
STATUS_CREATED = "CREATED"
STATUS_PENDING = "PENDING"
STATUS_CAPTURED = "CAPTURED"
STATUS_FAILED = "FAILED"
STATUS_CANCELLED = "CANCELLED"
STATUS_EXPIRED = "EXPIRED"


class HuubalError(Exception):
    """Raised when the Huubal API returns an error or is unreachable."""


class HuubalNotConfigured(HuubalError):
    """Raised when a Huubal call is attempted without credentials."""


def is_configured() -> bool:
    """True when the API credentials are present (checkout can be created)."""
    return bool(
        config.HUUBAL_BASE_URL
        and config.HUUBAL_CLIENT_ID
        and config.HUUBAL_CLIENT_SECRET
    )


def is_available() -> bool:
    """True when Huubal can be offered at checkout."""
    return is_configured()


# --------------------------------------------------------------------------- #
# Access token (cached, renewed shortly before expiry)
# --------------------------------------------------------------------------- #

_token: dict = {"value": None, "expires_at": 0.0}
_return_secret: dict = {"value": None}
_token_lock: Optional[asyncio.Lock] = None


def reset_cache() -> None:
    """Forget the cached token and return secret (used by tests and on 401)."""
    global _token_lock
    _token["value"] = None
    _token["expires_at"] = 0.0
    _return_secret["value"] = None
    _token_lock = None


def _lock() -> asyncio.Lock:
    # Created lazily so it is bound to the running event loop.
    global _token_lock
    if _token_lock is None:
        _token_lock = asyncio.Lock()
    return _token_lock


async def _http(method: str, path: str, *, json=None, params=None, headers=None, timeout=None) -> httpx.Response:
    url = f"{config.HUUBAL_BASE_URL}{path}"
    try:
        async with httpx.AsyncClient(timeout=timeout or config.HUUBAL_TIMEOUT) as client:
            return await client.request(method, url, json=json, params=params, headers=headers)
    except httpx.HTTPError as exc:
        logger.error("Huubal request failed (%s %s): %s", method, path, exc)
        raise HuubalError(f"Huubal injoignable: {exc}") from exc


async def _get_token(*, force: bool = False) -> str:
    if not is_configured():
        raise HuubalNotConfigured("Les identifiants Huubal ne sont pas configures")
    async with _lock():
        if not force and _token["value"] and time.time() < _token["expires_at"] - TOKEN_RENEW_MARGIN:
            return _token["value"]
        response = await _http(
            "POST",
            "/auth/oauth/token",
            json={
                "grant_type": "client_credentials",
                "client_id": config.HUUBAL_CLIENT_ID,
                "client_secret": config.HUUBAL_CLIENT_SECRET,
            },
        )
        if response.status_code not in (200, 201):
            logger.error("Huubal token request rejected (status=%s)", response.status_code)
            raise HuubalError("Huubal a refuse l'authentification")
        try:
            data = response.json()
            token = data["access_token"]
            expires_in = int(data.get("expires_in", 900))
        except (ValueError, KeyError, TypeError) as exc:
            raise HuubalError("Reponse d'authentification Huubal invalide") from exc
        _token["value"] = token
        _token["expires_at"] = time.time() + expires_in
        return token


async def _request(
    method: str,
    path: str,
    *,
    json=None,
    params=None,
    idempotency_key: Optional[str] = None,
    timeout=None,
) -> dict:
    """Authenticated call. Retries once with a fresh token on 401."""
    for attempt in (1, 2):
        token = await _get_token(force=attempt == 2)
        headers = {"Authorization": f"Bearer {token}"}
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        response = await _http(method, path, json=json, params=params, headers=headers, timeout=timeout)
        if response.status_code == 401 and attempt == 1:
            continue
        break

    if response.status_code >= 400:
        message = ""
        try:
            body = response.json()
            message = str(body.get("message") or body.get("error") or "")
        except Exception:  # noqa: BLE001 - body is only used for the log line
            pass
        logger.error("Huubal %s %s -> %s %s", method, path, response.status_code, message)
        raise HuubalError(f"Huubal a repondu {response.status_code}: {message}".strip())
    try:
        return response.json()
    except ValueError as exc:
        raise HuubalError("Reponse Huubal invalide") from exc


# --------------------------------------------------------------------------- #
# Payments
# --------------------------------------------------------------------------- #

async def create_checkout_session(
    *,
    order_reference: str,
    amount: int,
    description: str,
    success_url: str,
    cancel_url: str,
    metadata: Optional[dict] = None,
) -> dict:
    """
    Create a hosted payment session.

    ``order_reference`` is also used as the Idempotency-Key, so a retry of the
    same order can never create a second payable session. Returns a dict with
    ``intent_id``, ``url``, ``status`` and the raw response.
    """
    if not ORDER_REFERENCE_RE.match(order_reference or ""):
        raise HuubalError("Reference de commande invalide pour Huubal")
    amount = int(amount)
    if amount < 1:
        raise HuubalError("Montant invalide pour Huubal")

    body = {
        "amountFdj": amount,
        "orderReference": order_reference,
        "description": (description or "D-Billet")[:255],
        "successUrl": success_url,
        "cancelUrl": cancel_url,
    }
    if metadata:
        body["metadata"] = {str(k): str(v) for k, v in list(metadata.items())[:20]}

    data = await _request(
        "POST",
        "/payment-svc/checkout-sessions",
        json=body,
        idempotency_key=f"dbillet-{order_reference}",
    )
    url = data.get("url")
    intent_id = data.get("intentId") or data.get("id")
    if not url or not intent_id:
        raise HuubalError("Huubal n'a pas renvoye d'adresse de paiement")
    return {
        "intent_id": intent_id,
        "url": url,
        "status": data.get("status"),
        "expires_at": data.get("expiresAt"),
        "raw": data,
    }


async def get_payment(intent_id: str, *, timeout=None) -> dict:
    """
    Re-read a payment. Returns a normalized dict:
    status, final (False while the payer may still retry), amount, order_reference, raw.
    """
    data = await _request("GET", f"/payment-svc/payments/{intent_id}", timeout=timeout)
    status = str(data.get("status") or "").upper()
    return {
        "status": status,
        "captured": status == STATUS_CAPTURED,
        # A FAILED payment with retryable=true can still go back to PENDING.
        "retryable": bool(data.get("retryable")),
        "amount": data.get("amountFdj"),
        "order_reference": data.get("orderReference"),
        "provider_ref": data.get("providerRef"),
        "raw": data,
    }


async def cancel_payment(intent_id: str) -> dict:
    """Cancel a payment that has not been paid yet (CREATED -> CANCELLED)."""
    return await _request(
        "POST",
        f"/payment-svc/payments/{intent_id}/cancel",
        idempotency_key=f"dbillet-cancel-{intent_id}",
    )


async def get_return_secret() -> Optional[str]:
    """Return secret (hrs_...) from the environment, else from the API (cached)."""
    if config.HUUBAL_RETURN_SECRET:
        return config.HUUBAL_RETURN_SECRET
    if _return_secret["value"]:
        return _return_secret["value"]
    try:
        data = await _request("GET", "/payment-svc/checkout/return-secret")
    except HuubalError:
        return None
    _return_secret["value"] = data.get("secret")
    return _return_secret["value"]


# --------------------------------------------------------------------------- #
# Signatures
# --------------------------------------------------------------------------- #

def _hmac_hex(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def _parse_signature_header(header: str) -> tuple:
    """Parse ``t=<epoch>,v1=<hex>[,v1=<hex>]`` into (timestamp, [signatures])."""
    timestamp = None
    signatures = []
    for part in (header or "").split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            timestamp = value
        elif key == "v1" and value:
            signatures.append(value)
    return timestamp, signatures


def verify_webhook_signature(
    raw_body: bytes,
    signature_header: str,
    *,
    previous_header: Optional[str] = None,
    secret: Optional[str] = None,
    now: Optional[float] = None,
    tolerance: int = WEBHOOK_TOLERANCE_SECONDS,
) -> bool:
    """
    Verify a webhook delivery against the *raw* request body.

    Rejects missing/invalid signatures and timestamps further than
    ``tolerance`` seconds from now. During the 24 h after a secret rotation
    Huubal also sends X-Huubal-Signature-Previous: either header may match.
    """
    secret = secret if secret is not None else config.HUUBAL_WEBHOOK_SECRET
    if not secret:
        return False
    now = time.time() if now is None else now
    for header in (signature_header, previous_header):
        if not header:
            continue
        timestamp, signatures = _parse_signature_header(header)
        try:
            age = abs(now - int(timestamp))
        except (TypeError, ValueError):
            continue
        if age > tolerance:
            continue
        expected = _hmac_hex(secret, f"{timestamp}.".encode("utf-8") + raw_body)
        if any(hmac.compare_digest(expected, candidate) for candidate in signatures):
            return True
    return False


def verify_return_signature(params: dict, secret: str) -> bool:
    """
    Verify the signed redirect that brings the customer back to the shop.
    ``params`` holds the huubal_* query parameters. A valid signature proves the
    redirect comes from Huubal, but it never confirms payment: wait for the
    webhook (or re-read the payment) before delivering tickets.
    """
    signature = params.get("huubal_sig") or ""
    if not secret or not signature:
        return False
    message = "\n".join([
        "v1",
        str(params.get("huubal_t", "")),
        str(params.get("huubal_session", "")),
        str(params.get("huubal_order", "")),
        str(params.get("huubal_status", "")),
        str(params.get("huubal_amount", "")),
    ])
    return hmac.compare_digest(_hmac_hex(secret, message.encode("utf-8")), signature)


def new_order_reference() -> str:
    """Alphanumeric + dash reference, well under Huubal's 64-char limit."""
    return f"DBILLET-{uuid.uuid4().hex[:20]}"
