"""
Payment routes - WaafiPay Hosted Payment Page and Huubal hosted checkout.
"""
import json
import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse

from config import db, FRONTEND_URL, WAAFIPAY_PAYMENT_METHOD_ID, HUUBAL_PAYMENT_METHOD_ID
from services import get_current_user, waafipay, huubal
from services.payments import resolve_waafi_payment, resolve_huubal_payment, resolve_payment, handle_huubal_event

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Payments"])


def _public_payment(payment: dict) -> dict:
    return {
        "reference_id": payment.get("reference_id"),
        "status": payment.get("status"),
        "amount": payment.get("amount"),
        "currency": payment.get("currency"),
        "payment_method": payment.get("payment_method"),
        "source": payment.get("source"),
        "created_at": payment.get("created_at"),
        "paid_at": payment.get("paid_at"),
    }


@router.get("/payments/config")
async def payments_config():
    """Expose which payment providers are live so the UI can adapt."""
    return {
        "waafi": {
            "enabled": waafipay.is_available(),
            "provider": "waafipay",
            "method_id": WAAFIPAY_PAYMENT_METHOD_ID,
            # "wallet" = direct debit (customer enters Waafi number),
            # "redirect" = Hosted Payment Page.
            "flow": "wallet" if waafipay.is_api_configured() else ("redirect" if waafipay.is_configured() else None),
        },
        "huubal": {
            "enabled": huubal.is_available(),
            "provider": "huubal",
            "method_id": HUUBAL_PAYMENT_METHOD_ID,
            # The customer picks D-Money or Waafi on Huubal's hosted page.
            "flow": "redirect" if huubal.is_available() else None,
        },
    }


@router.api_route("/payments/waafi/return/{reference_id}", methods=["GET", "POST"])
async def waafi_return(reference_id: str, outcome: str = Query("success")):
    """
    WaafiPay redirects the customer's browser here after payment.
    We verify the outcome server-side, then bounce to the SPA result page.
    """
    payment = await resolve_waafi_payment(reference_id, outcome=outcome)
    status = payment.get("status") if payment else "unknown"
    redirect_url = f"{FRONTEND_URL}/payment/result?ref={reference_id}&status={status}"
    return RedirectResponse(url=redirect_url, status_code=303)


@router.get("/payments/huubal/return/{reference_id}")
async def huubal_return(reference_id: str, request: Request, outcome: str = Query("success")):
    """
    Huubal redirects the customer's browser here after the hosted page.
    The redirect never confirms a payment: we re-read it from the Huubal API
    (source of truth), then bounce to the SPA result page. The signed redirect
    is checked when present; the cancel link only cancels a still-unpaid
    payment when its signature is valid.
    """
    params = dict(request.query_params)
    signature_ok = False
    if params.get("huubal_sig"):
        secret = await huubal.get_return_secret()
        signature_ok = bool(secret) and huubal.verify_return_signature(params, secret)
        if secret and not signature_ok:
            logger.warning("Huubal return with an invalid signature (ref=%s)", reference_id)

    payment = None
    if not params.get("huubal_sig") or signature_ok:
        payment = await resolve_huubal_payment(
            reference_id, cancel_if_unpaid=(outcome == "cancel" and signature_ok)
        )
    else:
        payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    status = payment.get("status") if payment else "unknown"
    redirect_url = f"{FRONTEND_URL}/payment/result?ref={reference_id}&status={status}"
    return RedirectResponse(url=redirect_url, status_code=303)


@router.post("/payments/huubal/webhook")
async def huubal_webhook(request: Request):
    """
    Huubal webhook endpoint (public, authenticated by its HMAC signature).

    Verified against the raw body, deduplicated on X-Huubal-Delivery, and
    answered 2xx only once the event has been dealt with: a 503 makes Huubal
    retry (30 s, 1, 2, 4, 8 min) when the payment could not be confirmed yet.
    """
    raw_body = await request.body()
    if not huubal.verify_webhook_signature(
        raw_body,
        request.headers.get("x-huubal-signature", ""),
        previous_header=request.headers.get("x-huubal-signature-previous"),
    ):
        raise HTTPException(status_code=401, detail="Signature invalide")

    try:
        event = json.loads(raw_body)
    except ValueError:
        raise HTTPException(status_code=400, detail="Corps de requete invalide")

    delivery_id = request.headers.get("x-huubal-delivery")
    if delivery_id and await db.webhook_deliveries.find_one({"delivery_id": delivery_id}, {"_id": 0}):
        return {"received": True, "duplicate": True}

    outcome = await handle_huubal_event(event)
    if outcome == "unconfirmed":
        raise HTTPException(status_code=503, detail="Paiement pas encore confirme")

    if delivery_id:
        await db.webhook_deliveries.insert_one({
            "delivery_id": delivery_id,
            "provider": "huubal",
            "event_type": event.get("type"),
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
    return {"received": True, "outcome": outcome}


@router.post("/payments/verify")
@router.post("/payments/waafi/verify")
async def waafi_verify(
    reference_id: str = Query(...),
    user: dict = Depends(get_current_user),
):
    """Manually (re)verify a payment - used by the result page to poll status."""
    payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment or payment.get("user_id") != user["id"]:
        raise HTTPException(status_code=404, detail="Paiement introuvable")
    resolved = await resolve_payment(reference_id, outcome="success")
    return _public_payment(resolved or payment)


@router.get("/payments/{reference_id}")
async def get_payment(reference_id: str, user: dict = Depends(get_current_user)):
    """Return a payment and its tickets for the authenticated owner."""
    payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment or payment.get("user_id") != user["id"]:
        raise HTTPException(status_code=404, detail="Paiement introuvable")

    tickets = []
    if payment.get("ticket_ids"):
        tickets = await db.tickets.find(
            {"id": {"$in": payment["ticket_ids"]}}, {"_id": 0}
        ).to_list(200)

    return {
        **_public_payment(payment),
        "tickets": [
            {
                "id": t["id"],
                "event_title": t.get("event_title"),
                "ticket_type": t.get("ticket_type"),
                "status": t.get("status"),
                "price": t.get("price"),
            }
            for t in tickets
        ],
    }
