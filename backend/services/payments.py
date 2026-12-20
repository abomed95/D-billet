"""
Payment orchestration for D-Billet.

Handles the WaafiPay Hosted Payment Page redirect flow on top of the existing
checkout / ferry / train booking endpoints:

  1. The booking endpoint reserves the tickets in a "pending" state and calls
     ``start_waafi_payment`` which creates the HPP session and returns a
     redirect URL.
  2. The customer pays on WaafiPay's hosted page and is redirected back to
     ``/api/payments/waafi/return/{reference_id}``.
  3. ``resolve_waafi_payment`` verifies the outcome server-side via
     HPP_GETTRANINFO (the source of truth) and either confirms the tickets
     ("valid"/"paid") or releases the reserved inventory ("cancelled").

Everything is idempotent so a callback + a manual verify cannot double-apply.

Huubal (hosted checkout session) follows the same shape, but the customer's
redirect never confirms a payment: ``resolve_huubal_payment`` re-reads the
payment from the Huubal API (source of truth), and is triggered by the signed
webhook, the customer's return and the result page's manual verify.
"""
import logging
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException

import config
from config import db, APP_URL, WAAFIPAY_CURRENCY
from .inventory import release_event_seats
from services import waafipay, huubal

logger = logging.getLogger(__name__)


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _reference_id() -> str:
    # Alphanumeric + dashes only, well under WaafiPay's 50-char limit.
    return f"DBILLET-{uuid.uuid4().hex[:20]}"


def select_payment_provider(payment_method: str):
    """
    Decide which gateway handles ``payment_method``.

    Returns "waafi", "huubal" or None (legacy simulated payment, only when no
    gateway is configured). Raises HTTP 400 when a gateway is live but the
    requested method is not one of the live methods, so tickets are never
    issued for free.
    """
    live = {}
    if waafipay.is_available():
        live["waafi"] = "waafi"
    if huubal.is_available():
        live[config.HUUBAL_PAYMENT_METHOD_ID] = "huubal"
    if not live:
        return None
    provider = live.get(payment_method)
    if provider is None:
        if len(live) == 1 and "waafi" in live:
            detail = "Seul le paiement WaafiPay est disponible actuellement. D-Money et CAC Pay arrivent bientot."
        else:
            detail = "Moyen de paiement indisponible. Choisissez un moyen de paiement propose."
        raise HTTPException(status_code=400, detail=detail)
    return provider


async def start_waafi_payment(
    *,
    user: dict,
    source: str,
    amount: int,
    ticket_ids: list,
    description: str,
    currency: str = None,
    vehicle_ids: list = None,
    promo_code: str = None,
    sold_adjustments: list = None,
    clear_cart: bool = False,
) -> dict:
    """
    Create a WaafiPay HPP session for an already-reserved (pending) order and
    persist a payment record. Returns the payload the frontend needs to redirect.
    """
    reference_id = _reference_id()
    currency = currency or WAAFIPAY_CURRENCY
    success_url = f"{APP_URL}/api/payments/waafi/return/{reference_id}?outcome=success"
    failure_url = f"{APP_URL}/api/payments/waafi/return/{reference_id}?outcome=failure"

    try:
        purchase = await waafipay.create_hpp_purchase(
            reference_id=reference_id,
            amount=amount,
            description=description,
            success_url=success_url,
            failure_url=failure_url,
            currency=currency,
            payer_phone=user.get("phone"),
        )
    except waafipay.WaafiPayError as exc:
        # Payment could not be created: release the seats we just reserved so
        # nothing stays blocked, and surface a clean error to the client.
        await _rollback_reservation(ticket_ids, vehicle_ids, sold_adjustments)
        logger.error("WaafiPay initiation failed (source=%s, user=%s): %s", source, user.get("id"), exc)
        raise HTTPException(
            status_code=502,
            detail="Le paiement WaafiPay est momentanement indisponible. Merci de reessayer dans un instant.",
        ) from exc

    now = _now()
    payment_doc = {
        "id": str(uuid.uuid4()),
        "reference_id": reference_id,
        "order_id": purchase.get("order_id"),
        "provider": "waafipay",
        "payment_method": "waafi",
        "user_id": user["id"],
        "source": source,
        "amount": amount,
        "currency": currency,
        "status": "pending",
        "ticket_ids": ticket_ids or [],
        "vehicle_ids": vehicle_ids or [],
        "promo_code": promo_code,
        "sold_adjustments": sold_adjustments or [],
        "clear_cart": bool(clear_cart),
        "hpp_url": purchase.get("hpp_url"),
        "created_at": now,
        "updated_at": now,
    }
    await db.payments.insert_one(payment_doc)

    logger.info(
        "WaafiPay payment initiated (ref=%s, source=%s, amount=%s %s, user=%s)",
        reference_id, source, amount, currency, user["id"],
    )

    return {
        "requires_payment": True,
        "provider": "waafipay",
        "payment_url": purchase.get("hpp_url"),
        "reference_id": reference_id,
        "amount": amount,
        "currency": currency,
    }


async def pay_with_waafi_wallet(
    *,
    user: dict,
    source: str,
    amount: int,
    ticket_ids: list,
    description: str,
    account_no: str,
    currency: str = None,
    vehicle_ids: list = None,
    promo_code: str = None,
    sold_adjustments: list = None,
    clear_cart: bool = False,
) -> dict:
    """
    Directly debit the customer's Waafi wallet (synchronous). The customer
    approves on their phone; on approval the reserved tickets are confirmed,
    otherwise the reservation is rolled back and an error is raised.
    """
    reference_id = _reference_id()
    currency = currency or WAAFIPAY_CURRENCY

    try:
        result = await waafipay.api_purchase(
            reference_id=reference_id,
            amount=amount,
            account_no=account_no,
            description=description,
            currency=currency,
        )
    except waafipay.WaafiPayError as exc:
        await _rollback_reservation(ticket_ids, vehicle_ids, sold_adjustments)
        logger.error("WaafiPay wallet debit failed (source=%s, user=%s): %s", source, user.get("id"), exc)
        raise HTTPException(
            status_code=502,
            detail="Le paiement WaafiPay est momentanement indisponible. Merci de reessayer dans un instant.",
        ) from exc

    now = _now()
    payment_doc = {
        "id": str(uuid.uuid4()),
        "reference_id": reference_id,
        "provider": "waafipay",
        "payment_method": "waafi",
        "flow": "api_purchase",
        "user_id": user["id"],
        "source": source,
        "amount": amount,
        "currency": currency,
        "ticket_ids": ticket_ids or [],
        "vehicle_ids": vehicle_ids or [],
        "promo_code": promo_code,
        "sold_adjustments": sold_adjustments or [],
        "transaction_id": result.get("transaction_id"),
        "state": result.get("state"),
        "created_at": now,
        "updated_at": now,
    }

    if not result["approved"]:
        await _rollback_reservation(ticket_ids, vehicle_ids, sold_adjustments)
        payment_doc["status"] = "failed"
        await db.payments.insert_one(payment_doc)
        message = result.get("message") or "Paiement refuse par WaafiPay"
        logger.info("WaafiPay wallet debit declined (ref=%s): %s", reference_id, message)
        raise HTTPException(status_code=402, detail=f"Paiement Waafi refuse: {message}")

    # Approved: confirm the reserved tickets.
    if ticket_ids:
        await db.tickets.update_many(
            {"id": {"$in": ticket_ids}},
            {"$set": {"status": "valid", "payment_status": "paid",
                      "payment_reference": reference_id, "paid_at": now}},
        )
    if vehicle_ids:
        await db.ferry_vehicles.update_many(
            {"id": {"$in": vehicle_ids}},
            {"$set": {"status": "valid", "payment_status": "paid", "paid_at": now}},
        )
    await _record_promo_usage({"source": source, "promo_code": promo_code, "amount": amount})
    if clear_cart:
        await db.carts.delete_one({"user_id": user["id"]})

    payment_doc["status"] = "paid"
    payment_doc["paid_at"] = now
    await db.payments.insert_one(payment_doc)
    logger.info("WaafiPay wallet debit approved (ref=%s, tx=%s)", reference_id, result.get("transaction_id"))

    return {
        "requires_payment": False,
        "paid": True,
        "reference_id": reference_id,
        "transaction_id": result.get("transaction_id"),
        "amount": amount,
        "currency": currency,
    }


async def _rollback_reservation(ticket_ids: list, vehicle_ids: list, sold_adjustments: list):
    """Undo a reservation when the payment could not even be created."""
    if ticket_ids:
        await db.tickets.delete_many({"id": {"$in": ticket_ids}})
    if vehicle_ids:
        await db.ferry_vehicles.delete_many({"id": {"$in": vehicle_ids}})
    await _release_sold(sold_adjustments)


async def _release_sold(sold_adjustments: list):
    """Give reserved event seats back when a payment fails/cancels."""
    for adj in sold_adjustments or []:
        # Atomic decrement: rewriting the whole ticket_types array here could
        # drop a concurrent checkout's reservation.
        await release_event_seats(
            adj["event_id"], adj["ticket_type_id"], adj["quantity"]
        )


async def _record_promo_usage(payment: dict):
    promo_code = payment.get("promo_code")
    if not promo_code:
        return
    amount = int(payment.get("amount", 0) or 0)
    promo = await db.promo_codes.find_one({"code": promo_code.upper()})
    if not promo:
        return
    if payment.get("source") == "event":
        await db.promo_codes.update_one(
            {"code": promo_code.upper()},
            {"$inc": {"uses": 1, "total_sales": amount}},
        )
    else:  # transport (ferry / train) - mirror _record_transport_promo_usage
        await db.promo_codes.update_one(
            {"id": promo["id"]},
            {
                "$set": {
                    "uses": int(promo.get("uses", 0) or 0) + 1,
                    "bookings_count": int(promo.get("bookings_count", 0) or 0) + 1,
                    "total_sales": int(promo.get("total_sales", 0) or 0) + amount,
                    "last_used_at": _now(),
                }
            },
        )


async def _mark_paid(payment: dict, info: dict) -> dict:
    now = _now()
    if payment.get("ticket_ids"):
        await db.tickets.update_many(
            {"id": {"$in": payment["ticket_ids"]}},
            {"$set": {
                "status": "valid",
                "payment_status": "paid",
                "payment_reference": payment["reference_id"],
                "paid_at": now,
            }},
        )
    if payment.get("vehicle_ids"):
        await db.ferry_vehicles.update_many(
            {"id": {"$in": payment["vehicle_ids"]}},
            {"$set": {"status": "valid", "payment_status": "paid", "paid_at": now}},
        )
    await _record_promo_usage(payment)
    if payment.get("clear_cart"):
        await db.carts.delete_one({"user_id": payment["user_id"]})

    await db.payments.update_one(
        {"reference_id": payment["reference_id"]},
        {"$set": {
            "status": "paid",
            "transaction_id": info.get("transaction_id"),
            "state": info.get("state"),
            "paid_at": now,
            "updated_at": now,
        }},
    )
    payment["status"] = "paid"
    logger.info("%s payment confirmed (ref=%s)", payment.get("provider", "waafipay"), payment["reference_id"])
    return payment


async def _cancel_payment(payment: dict, reason: str) -> dict:
    now = _now()
    if payment.get("ticket_ids"):
        await db.tickets.update_many(
            {"id": {"$in": payment["ticket_ids"]}},
            {"$set": {"status": "cancelled", "payment_status": "failed"}},
        )
    if payment.get("vehicle_ids"):
        await db.ferry_vehicles.update_many(
            {"id": {"$in": payment["vehicle_ids"]}},
            {"$set": {"status": "cancelled", "payment_status": "failed"}},
        )
    await _release_sold(payment.get("sold_adjustments"))
    await db.payments.update_one(
        {"reference_id": payment["reference_id"]},
        {"$set": {"status": "cancelled", "state": reason, "updated_at": now}},
    )
    payment["status"] = "cancelled"
    logger.info("%s payment cancelled (ref=%s, reason=%s)", payment.get("provider", "waafipay"), payment["reference_id"], reason)
    return payment


async def resolve_waafi_payment(reference_id: str, outcome: str = "success") -> dict:
    """
    Verify and finalize a payment. Idempotent.

    - outcome == "failure": the customer aborted -> release inventory.
    - outcome == "success": verify via HPP_GETTRANINFO before confirming.
      * approved -> mark paid
      * terminal failure -> cancel
      * still pending/unknown -> leave pending (can be retried)
    """
    payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment:
        return None
    if payment["status"] in ("paid", "cancelled"):
        return payment  # already resolved

    if outcome == "failure":
        return await _cancel_payment(payment, reason="customer_aborted")

    try:
        info = await waafipay.get_transaction_info(reference_id)
    except waafipay.WaafiPayError as exc:
        logger.warning("Could not verify WaafiPay payment %s: %s", reference_id, exc)
        return payment  # keep pending, allow retry

    if info["approved"]:
        return await _mark_paid(payment, info)
    if info["failed"]:
        return await _cancel_payment(payment, reason=info["state"] or "declined")
    return payment  # still pending


# --------------------------------------------------------------------------- #
# Huubal (hosted checkout session)
# --------------------------------------------------------------------------- #

async def start_huubal_payment(
    *,
    user: dict,
    source: str,
    amount: int,
    ticket_ids: list,
    description: str,
    vehicle_ids: list = None,
    promo_code: str = None,
    sold_adjustments: list = None,
    clear_cart: bool = False,
) -> dict:
    """
    Create a Huubal hosted checkout session for an already-reserved (pending)
    order and persist a payment record. Returns what the frontend needs to
    redirect the customer. The order reference is our own reference id.
    """
    reference_id = huubal.new_order_reference()
    return_url = f"{APP_URL}/api/payments/huubal/return/{reference_id}"

    try:
        session = await huubal.create_checkout_session(
            order_reference=reference_id,
            amount=amount,
            description=description,
            success_url=return_url,
            cancel_url=f"{return_url}?outcome=cancel",
            metadata={"source": source},
        )
    except huubal.HuubalError as exc:
        await _rollback_reservation(ticket_ids, vehicle_ids, sold_adjustments)
        logger.error("Huubal initiation failed (source=%s, user=%s): %s", source, user.get("id"), exc)
        raise HTTPException(
            status_code=502,
            detail="Le paiement Huubal est momentanement indisponible. Merci de reessayer dans un instant.",
        ) from exc

    now = _now()
    payment_doc = {
        "id": str(uuid.uuid4()),
        "reference_id": reference_id,
        "intent_id": session["intent_id"],
        "provider": "huubal",
        "payment_method": config.HUUBAL_PAYMENT_METHOD_ID,
        "user_id": user["id"],
        "source": source,
        "amount": int(amount),
        "currency": "DJF",
        "status": "pending",
        "ticket_ids": ticket_ids or [],
        "vehicle_ids": vehicle_ids or [],
        "promo_code": promo_code,
        "sold_adjustments": sold_adjustments or [],
        "clear_cart": bool(clear_cart),
        "hpp_url": session["url"],
        "expires_at": session.get("expires_at"),
        "created_at": now,
        "updated_at": now,
    }
    await db.payments.insert_one(payment_doc)

    logger.info(
        "Huubal payment initiated (ref=%s, source=%s, amount=%s DJF, user=%s)",
        reference_id, source, amount, user["id"],
    )
    return {
        "requires_payment": True,
        "provider": "huubal",
        "payment_url": session["url"],
        "reference_id": reference_id,
        "amount": int(amount),
        "currency": "DJF",
    }


async def resolve_huubal_payment(reference_id: str, *, cancel_if_unpaid: bool = False, timeout=None) -> dict:
    """
    Re-read a Huubal payment and finalize it. Idempotent.

    - CAPTURED                      -> mark paid (only if amount and order match)
    - CANCELLED / EXPIRED           -> cancel and release the inventory
    - FAILED and not retryable      -> cancel and release the inventory
    - FAILED and retryable          -> stay pending: the payer may try again
    - CREATED / PENDING             -> stay pending (``cancel_if_unpaid`` cancels a
                                       CREATED payment when the customer left the
                                       hosted page through the cancel link)
    """
    payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment:
        return None
    if payment["status"] in ("paid", "cancelled"):
        return payment  # already resolved

    try:
        info = await huubal.get_payment(payment["intent_id"], timeout=timeout)
    except (huubal.HuubalError, KeyError) as exc:
        logger.warning("Could not verify Huubal payment %s: %s", reference_id, exc)
        return payment  # keep pending, allow retry

    status = info["status"]
    if status == huubal.STATUS_CAPTURED:
        # Never deliver tickets for a payment that does not match this order.
        if info["order_reference"] not in (None, reference_id) or (
            info["amount"] is not None and int(info["amount"]) != int(payment["amount"])
        ):
            logger.error(
                "Huubal payment %s captured but does not match the order "
                "(order_reference=%s, amount=%s, expected=%s): not delivered",
                reference_id, info["order_reference"], info["amount"], payment["amount"],
            )
            return payment
        return await _mark_paid(payment, {
            "transaction_id": info.get("provider_ref") or payment["intent_id"],
            "state": status,
        })
    if status in (huubal.STATUS_CANCELLED, huubal.STATUS_EXPIRED):
        return await _cancel_payment(payment, reason=status.lower())
    if status == huubal.STATUS_FAILED and not info["retryable"]:
        return await _cancel_payment(payment, reason="failed")
    if status == huubal.STATUS_CREATED and cancel_if_unpaid:
        try:
            await huubal.cancel_payment(payment["intent_id"])
        except huubal.HuubalError as exc:
            # e.g. the payer paid in the meantime: leave it pending, the next
            # re-read decides.
            logger.warning("Could not cancel Huubal payment %s: %s", reference_id, exc)
            return payment
        return await _cancel_payment(payment, reason="customer_aborted")
    return payment  # still pending


async def handle_huubal_event(event: dict) -> str:
    """
    Process a verified webhook event. Webhooks are signals: the payment is
    always re-read from the API before anything is delivered or released.
    Returns a short outcome label (for logs and tests).
    """
    event_type = str(event.get("type") or "")
    data = event.get("data") or {}
    if not event_type.startswith("payment."):
        # refund.* and dispute.* are recorded in the log only for now.
        logger.info("Huubal event %s ignored (not a payment event)", event_type)
        return "ignored"
    if event_type == "payment.failed" and data.get("final") is False:
        return "retryable"  # the payer can still retry: do not close the order
    if event_type in ("payment.created",):
        return "ignored"

    reference_id = data.get("orderReference")
    payment = None
    if reference_id:
        payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment and data.get("intentId"):
        payment = await db.payments.find_one({"intent_id": data["intentId"]}, {"_id": 0})
    if not payment or payment.get("provider") != "huubal":
        logger.warning("Huubal event %s for an unknown order (%s)", event_type, reference_id)
        return "unknown_order"

    # Short timeout: Huubal expects a 2xx within 5 seconds.
    resolved = await resolve_huubal_payment(payment["reference_id"], timeout=3.0)
    status = (resolved or payment).get("status", "pending")
    if status not in ("paid", "cancelled"):
        # The API could not (yet) confirm what the event announces: ask Huubal to retry.
        return "unconfirmed"
    return status


async def resolve_payment(reference_id: str, outcome: str = "success") -> dict:
    """Finalize a payment whatever the provider that handled it."""
    payment = await db.payments.find_one({"reference_id": reference_id}, {"_id": 0})
    if not payment:
        return None
    if payment.get("provider") == "huubal":
        return await resolve_huubal_payment(reference_id, cancel_if_unpaid=(outcome == "failure"))
    return await resolve_waafi_payment(reference_id, outcome=outcome)
