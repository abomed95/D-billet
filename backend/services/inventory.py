"""
Atomic seat inventory for event ticket types, train and ferry departures.

The checkout used to read the stock, decide in Python, then write the whole
`ticket_types` array back with `$set`. Two simultaneous purchases could both
read the same `sold` value and each overwrite the other's increment: the event
oversold and the counter drifted.

Both helpers below do the decision and the write in a single document update.
MongoDB applies one document update atomically, so a concurrent checkout either
sees the seats already taken or takes them itself - never both.

The array element is addressed by its index (`ticket_types.2.sold`) rather than
the positional `$` operator, so the same statement works on the local JSON
backend used in development. The filter also pins the element's `id`, so a
ticket type reordered between the read and the write can never be decremented
by mistake.
"""
from __future__ import annotations

import logging

from config import db

logger = logging.getLogger(__name__)


async def _locate_ticket_type(event_id: str, ticket_type_id: str):
    """Return (index, ticket_type) for `ticket_type_id`, or (None, None)."""
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "ticket_types": 1})
    if not event:
        return None, None
    for index, ticket_type in enumerate(event.get("ticket_types") or []):
        if ticket_type.get("id") == ticket_type_id:
            return index, ticket_type
    return None, None


async def reserve_event_seats(event_id: str, ticket_type_id: str, quantity: int) -> bool:
    """
    Take `quantity` seats from a ticket type.

    Returns True when the seats were reserved, False when the ticket type is
    gone or does not have enough left. Callers must treat False as a hard stop:
    nothing was written.
    """
    if quantity <= 0:
        return True

    index, ticket_type = await _locate_ticket_type(event_id, ticket_type_id)
    if index is None:
        return False

    capacity = int(ticket_type.get("quantity", 0) or 0)
    # Highest `sold` value that still leaves room for this purchase.
    ceiling = capacity - quantity
    if ceiling < 0:
        return False

    sold_field = f"ticket_types.{index}.sold"
    result = await db.events.update_one(
        {
            "id": event_id,
            f"ticket_types.{index}.id": ticket_type_id,
            # Tickets created before `sold` existed have no such field.
            "$or": [
                {sold_field: {"$lte": ceiling}},
                {sold_field: {"$exists": False}},
            ],
        },
        {"$inc": {sold_field: quantity}},
    )
    return result.matched_count == 1


async def release_event_seats(event_id: str, ticket_type_id: str, quantity: int) -> None:
    """
    Give seats back after a payment failed, expired or was cancelled.

    The decrement is guarded so a replayed release cannot drive `sold` below
    zero; if the guard rejects it, the counter is clamped instead.
    """
    if quantity <= 0:
        return

    index, _ = await _locate_ticket_type(event_id, ticket_type_id)
    if index is None:
        return

    sold_field = f"ticket_types.{index}.sold"
    result = await db.events.update_one(
        {
            "id": event_id,
            f"ticket_types.{index}.id": ticket_type_id,
            sold_field: {"$gte": quantity},
        },
        {"$inc": {sold_field: -quantity}},
    )
    if result.matched_count == 1:
        return

    # Fewer seats were held than we are releasing: the counter is already off,
    # so clamp rather than leave a negative value behind.
    logger.warning(
        "Releasing %s seats on event %s ticket type %s exceeded the recorded "
        "count; clamping to zero",
        quantity,
        event_id,
        ticket_type_id,
    )
    await db.events.update_one(
        {"id": event_id, f"ticket_types.{index}.id": ticket_type_id},
        {"$set": {sold_field: 0}},
    )


# ---------- train and ferry departures ----------
#
# One document per departure in `db.departures`, keyed by `_id` so that MongoDB
# itself guarantees there is only one, whatever the state of the indexes:
#     {"_id": "ferry:2026-12-22:tadjoura:aller", "seats": 12, "vehicles": 3}

def departure_key(service: str, date: str, destination: str = "", direction: str = "") -> str:
    """The train makes one trip a day; a ferry trip also has a route and a direction."""
    if service == "train":
        return f"train:{date}"
    return f"{service}:{date}:{destination.strip().lower()}:{direction}"


async def _count_booked(service: str, date: str) -> dict:
    """Seats and vehicles per departure, from the bookings themselves."""
    usage = {}

    def add(key, seats, vehicles):
        entry = usage.setdefault(key, {"seats": 0, "vehicles": 0})
        entry["seats"] += seats
        entry["vehicles"] += vehicles

    active = {"$ne": "cancelled"}
    tickets = await db.tickets.find(
        {"type": service, "event_date": date, "status": active},
        {"_id": 0, "destination": 1, "trip_type": 1},
    ).to_list(None)
    for ticket in tickets:
        key = departure_key(service, date, ticket.get("destination") or "", ticket.get("trip_type") or "")
        add(key, 1, 0)

    if service == "ferry":
        vehicles = await db.ferry_vehicles.find(
            {"date": date, "status": active},
            {"_id": 0, "destination": 1, "trip_type": 1, "passenger_names": 1},
        ).to_list(None)
        for vehicle in vehicles:
            key = departure_key(service, date, vehicle.get("destination") or "", vehicle.get("trip_type") or "")
            add(key, len(vehicle.get("passenger_names") or []), 1)
    return usage


async def departure_usage(service: str, date: str) -> dict:
    """{departure key: {"seats", "vehicles"}} for one day. Read only."""
    usage = await _count_booked(service, date)
    counters = await db.departures.find({"service": service, "date": date}).to_list(None)
    for counter in counters:
        usage[counter["_id"]] = {"seats": counter["seats"], "vehicles": counter["vehicles"]}
    return usage


async def _ensure_departure(key: str, service: str, date: str) -> None:
    """Create the counter on first use, counting what was sold before it existed."""
    if await db.departures.find_one({"_id": key}):
        return
    booked = (await _count_booked(service, date)).get(key, {"seats": 0, "vehicles": 0})
    try:
        await db.departures.insert_one({"_id": key, "service": service, "date": date, **booked})
    except Exception:
        # Someone else created it first (duplicate `_id`): theirs is the one to
        # use, and may already hold their seats. Anything else is a real error.
        if not await db.departures.find_one({"_id": key}):
            raise


async def reserve_departure(
    key: str, service: str, date: str, *,
    seats: int, vehicles: int = 0,
    max_seats: int | None, max_vehicles: int | None = None,
) -> bool:
    """
    Take seats and vehicle spaces together, or nothing at all.

    A limit of None means "not configured": the booking is still counted, so a
    limit set later applies to what was already sold.
    """
    await _ensure_departure(key, service, date)
    query = {"_id": key}
    if max_seats is not None:
        query["seats"] = {"$lte": max_seats - seats}
    if max_vehicles is not None and vehicles:
        query["vehicles"] = {"$lte": max_vehicles - vehicles}
    result = await db.departures.update_one(query, {"$inc": {"seats": seats, "vehicles": vehicles}})
    return result.matched_count == 1


async def release_departure(key: str, *, seats: int, vehicles: int = 0) -> None:
    """Give seats and vehicle spaces back after a failed or cancelled payment."""
    result = await db.departures.update_one(
        {"_id": key, "seats": {"$gte": seats}, "vehicles": {"$gte": vehicles}},
        {"$inc": {"seats": -seats, "vehicles": -vehicles}},
    )
    if result.matched_count == 0:
        # Keeping a few seats blocked is safer than overselling a boat.
        logger.warning("Could not release %s seats and %s vehicles on %s", seats, vehicles, key)
