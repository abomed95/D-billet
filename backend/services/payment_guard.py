"""
Decides how an order gets paid, in one place for events, train and ferry.

A ticket may only be issued as "valid" when the money is confirmed, when there
is nothing to pay, or - outside production - when payments are simulated.
"""
from fastapi import HTTPException

import config
from services import waafipay

GATEWAY = "gateway"
FREE = "free"
SIMULATED = "simulated"


def resolve_payment_mode(*, amount: int, payment_method: str, phone: str | None) -> str:
    """Return GATEWAY, FREE or SIMULATED, or raise when the order cannot be paid."""
    if amount <= 0:
        # A zero amount is rejected by the gateway, and needs no payment.
        return FREE

    if waafipay.is_available():
        if payment_method != "waafi":
            raise HTTPException(
                status_code=400,
                detail="Seul le paiement WaafiPay est disponible actuellement. "
                       "D-Money et CAC Pay arrivent bientôt.",
            )
        if waafipay.is_api_configured() and not phone:
            raise HTTPException(status_code=400, detail="Numéro Waafi requis pour le paiement.")
        return GATEWAY

    if config.ALLOW_SIMULATED_PAYMENTS:
        return SIMULATED

    raise HTTPException(
        status_code=503,
        detail="Le paiement en ligne est momentanément indisponible. Aucune réservation n'a été créée.",
    )
