"""
Transport routes (Train & Ferry) with vehicle support
"""
from fastapi import APIRouter, HTTPException, Depends, Query
from pydantic import BaseModel
from datetime import datetime, timedelta, timezone
from typing import Optional, List
import uuid

from config import db, FERRY_PASSENGER_PRICE, DAY_TO_WEEKDAY
from models import TrainBookingRequest
from services.payment_guard import GATEWAY, resolve_payment_mode
from services.clock import has_left
from services.train_schedule import (
    NOT_ON_SALE, RULE as TRAIN_RULE, train_heading, train_on_sale, train_trips,
)
from services import (
    build_qr_payload, departure_key, departure_usage, ferry_title, get_current_user,
    pay_with_waafi_wallet, reserve_departure, start_waafi_payment, waafipay,
)

router = APIRouter(tags=["Transport"])

# Default ferry passenger price
CHILD_FREE_AGE = 10
MAX_FERRY_PASSENGERS = 150
MAX_FERRY_VEHICLES = 20


def _get_default_ferry_schedule():
    return [
        {"day": "monday", "day_label": "Lundi", "active": False, "destination": None},
        {"day": "tuesday", "day_label": "Mardi", "active": True, "destination": "Tadjoura", "departure_time": "08:00", "return_time": "12:00"},
        {"day": "wednesday", "day_label": "Mercredi", "active": False, "destination": None},
        {
            "day": "thursday",
            "day_label": "Jeudi",
            "active": True,
            "destination": "Tadjoura/Obock",
            "departure_time": "09:00",
            "return_time": "14:00",
            "routes": [
                {"destination": "Tadjoura", "departure_time": "13:00", "return_time": "15:00"},
                {"destination": "Obock", "departure_time": "09:00", "return_time": "14:00"},
            ],
        },
        {"day": "friday", "day_label": "Vendredi", "active": True, "destination": "Tadjoura", "departure_time": "08:00", "return_time": "13:00"},
        {
            "day": "saturday",
            "day_label": "Samedi",
            "active": True,
            "destination": "Tadjoura/Obock",
            "departure_time": "08:00",
            "return_time": "12:00",
            "routes": [
                {"destination": "Tadjoura", "departure_time": "08:00", "return_time": "12:00"},
                {"destination": "Obock", "departure_time": "08:00", "return_time": "13:00"},
            ],
        },
        {"day": "sunday", "day_label": "Dimanche", "active": False, "destination": None},
    ]


# ============== FERRY MODELS ==============

class FerryPassenger(BaseModel):
    full_name: str
    phone: str
    passport_or_cni: str
    age: Optional[int] = None  # For child free policy


class FerryVehicle(BaseModel):
    vehicle_type: str
    plate_number: str
    passenger_names: List[str] = []  # Additional passengers in vehicle


class FerryBookingRequest(BaseModel):
    date: str
    destination: str  # Tadjoura or Obock
    trip_type: str  # aller or retour
    passengers: List[FerryPassenger]
    vehicles: List[FerryVehicle] = []
    payment_method: str
    promo_code: Optional[str] = None
    payer_phone: Optional[str] = None  # Waafi wallet number for direct debit


def _parse_valid_until(value: Optional[str]):
    if not value:
        return None
    normalized = value.replace("Z", "+00:00")
    if "T" not in normalized:
        normalized = f"{normalized}T23:59:59+00:00"
    elif "+" not in normalized and not normalized.endswith("Z"):
        normalized = f"{normalized}+00:00"
    return datetime.fromisoformat(normalized)


async def _list_public_transport_announcements(
    transport_type: str,
    date: Optional[str] = None,
    destination: Optional[str] = None,
):
    announcements = await db.transport_announcements.find(
        {
            "transport_type": transport_type,
            "active": True,
        },
        {"_id": 0},
    ).sort("created_at", -1).to_list(200)

    filtered = []
    for announcement in announcements:
        travel_date = announcement.get("travel_date")
        if date and travel_date and travel_date != date:
            continue
        if destination and announcement.get("destination"):
            if announcement["destination"].lower() != destination.lower():
                continue
        filtered.append(announcement)
    return filtered


async def _find_transport_cancellation(
    transport_type: str,
    date: str,
    destination: Optional[str] = None,
):
    announcements = await _list_public_transport_announcements(transport_type, date, destination)
    for announcement in announcements:
        if announcement.get("announcement_type") == "cancellation":
            return announcement
    return None


def _calculate_discount_amount(total_price: int, promo: dict) -> int:
    if promo.get("discount_type") == "percentage":
        return int(total_price * int(promo.get("discount_value", 0) or 0) / 100)
    return min(int(promo.get("discount_value", 0) or 0), total_price)


async def _get_transport_promo(code: str, transport_type: str):
    promo = await db.promo_codes.find_one({"code": code.upper()}, {"_id": 0})
    if not promo:
        raise HTTPException(status_code=404, detail="Code promo invalide")
    if promo.get("scope") != "transport" or promo.get("transport_type") != transport_type:
        raise HTTPException(status_code=400, detail="Code promo non valide pour ce transport")
    if not promo.get("active", True):
        raise HTTPException(status_code=400, detail="Code promo inactif")
    if int(promo.get("uses", 0) or 0) >= int(promo.get("max_uses", 0) or 0):
        raise HTTPException(status_code=400, detail="Code promo épuisé")
    if promo.get("valid_until"):
        valid_until = _parse_valid_until(promo.get("valid_until"))
        if valid_until and datetime.now(timezone.utc) > valid_until:
            raise HTTPException(status_code=400, detail="Code promo expiré")
    return promo


async def _record_transport_promo_usage(promo: dict, final_total: int):
    await db.promo_codes.update_one(
        {"id": promo["id"]},
        {
            "$set": {
                "uses": int(promo.get("uses", 0) or 0) + 1,
                "bookings_count": int(promo.get("bookings_count", 0) or 0) + 1,
                "total_sales": int(promo.get("total_sales", 0) or 0) + int(final_total or 0),
                "last_used_at": datetime.now(timezone.utc).isoformat(),
            }
        },
    )


DJIBOUTI_TZ = timezone(timedelta(hours=3))
MAX_PASSENGERS_PER_BOOKING = 10


def _today_in_djibouti():
    return datetime.now(DJIBOUTI_TZ).date()


def _check_booking_basics(trip_date: datetime, passengers: list) -> None:
    """Refuse past departures and empty or oversized parties."""
    if trip_date.date() < _today_in_djibouti():
        raise HTTPException(status_code=400, detail="Cette date de départ est passée")
    if not passengers:
        raise HTTPException(status_code=400, detail="Ajoutez au moins un voyageur")
    if len(passengers) > MAX_PASSENGERS_PER_BOOKING:
        raise HTTPException(
            status_code=400,
            detail=f"Maximum {MAX_PASSENGERS_PER_BOOKING} voyageurs par réservation",
        )


def _calendar_dates(start: Optional[str], days: int) -> list:
    today = _today_in_djibouti()
    first = today
    if start:
        try:
            first = max(today, datetime.strptime(start, "%Y-%m-%d").date())
        except ValueError:
            raise HTTPException(status_code=400, detail="Format de date invalide")
    return [(first + timedelta(days=offset)).isoformat() for offset in range(days)]


# ============== CAPACITY ==============

def _remaining(limit: Optional[int], taken: int) -> Optional[int]:
    """None means that no limit is configured."""
    return None if limit is None else max(0, limit - taken)


async def _hold_departure(
    service: str, date: str, destination: str = "", direction: str = "", *,
    seats: int, vehicles: int = 0,
    max_seats: Optional[int], max_vehicles: Optional[int] = None,
) -> tuple:
    """
    Reserve the seats or refuse the booking.

    Returns the adjustment that gives them back if the payment fails, and what
    is left on that departure.
    """
    key = departure_key(service, date, destination, direction)
    held = await reserve_departure(
        key, service, date, seats=seats, vehicles=vehicles,
        max_seats=max_seats, max_vehicles=max_vehicles,
    )
    taken = (await departure_usage(service, date)).get(key, {"seats": 0, "vehicles": 0})
    left = {
        "passengers": _remaining(max_seats, taken["seats"]),
        "vehicles": _remaining(max_vehicles, taken["vehicles"]),
    }
    if held:
        return {"departure": key, "seats": seats, "vehicles": vehicles}, left

    if left["passengers"] is not None and left["passengers"] < seats:
        detail = (f"Capacité insuffisante. Places restantes : {left['passengers']}"
                  if left["passengers"] else "Ce départ est complet. Choisissez une autre date.")
    elif left["vehicles"] == 0:
        detail = "Il n'y a plus de place pour un véhicule sur ce départ."
    elif left["vehicles"] is not None and left["vehicles"] < vehicles:
        detail = f"Capacité véhicules insuffisante. Places restantes : {left['vehicles']}"
    else:  # seats came back between the refusal and this count
        detail = "Les places viennent de changer sur ce départ. Réessayez."
    raise HTTPException(status_code=400, detail=detail)


# ============== FERRY HELPER ==============

async def get_ferry_settings():
    """Get ferry settings from database"""
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    if not settings or "ferry" not in settings:
        return {
            "passenger_price": FERRY_PASSENGER_PRICE,
            "child_free_age": CHILD_FREE_AGE,
            "max_passengers_per_trip": MAX_FERRY_PASSENGERS,
            "max_vehicles_per_trip": MAX_FERRY_VEHICLES,
            "vehicle_types": [],
            "commission_rate": 10
        }
    return settings.get("ferry", {})


async def get_dynamic_ferry_schedule():
    """Get ferry schedule from database"""
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    ferry = settings.get("ferry", {}) if settings else {}
    detailed_schedule = ferry.get("detailed_schedule") or _get_default_ferry_schedule()
    
    schedule_by_weekday = {}
    for day_info in detailed_schedule:
        day_key = day_info.get("day", "").lower()
        weekday_num = DAY_TO_WEEKDAY.get(day_key)
        if weekday_num is not None:
            schedule_by_weekday[weekday_num] = day_info
    
    return detailed_schedule, schedule_by_weekday


# ============== FERRY PUBLIC ROUTES ==============

@router.get("/ferry/schedule")
async def get_public_ferry_schedule():
    """Public endpoint to get ferry weekly schedule"""
    detailed_schedule, _ = await get_dynamic_ferry_schedule()
    ferry_settings = await get_ferry_settings()
    
    if detailed_schedule:
        return {
            "schedule": detailed_schedule,
            "passenger_price": ferry_settings.get("passenger_price", FERRY_PASSENGER_PRICE),
            "child_free_age": ferry_settings.get("child_free_age", CHILD_FREE_AGE),
            "vehicle_types": ferry_settings.get("vehicle_types", []),
            "source": "database"
        }

    fallback_schedule = _get_default_ferry_schedule()
    return {
        "schedule": fallback_schedule,
        "passenger_price": FERRY_PASSENGER_PRICE,
        "child_free_age": CHILD_FREE_AGE,
        "vehicle_types": [],
        "source": "default"
    }


@router.get("/transport/announcements")
async def get_public_transport_announcements(
    transport_type: str = Query(...),
    date: Optional[str] = None,
    destination: Optional[str] = None,
):
    """Public endpoint for transport announcements and cancellations"""
    normalized_transport_type = transport_type.lower().strip()
    if normalized_transport_type not in {"ferry", "train"}:
        raise HTTPException(status_code=400, detail="Type de transport invalide")

    announcements = await _list_public_transport_announcements(
        normalized_transport_type,
        date=date,
        destination=destination,
    )
    return {"announcements": announcements, "total": len(announcements)}


@router.get("/transport/promo-codes/{code}/validate")
async def validate_transport_promo_code(code: str, transport_type: str = Query(...)):
    """Validate a transport promo code"""
    normalized_transport_type = transport_type.lower().strip()
    if normalized_transport_type not in {"ferry", "train"}:
        raise HTTPException(status_code=400, detail="Type de transport invalide")

    promo = await _get_transport_promo(code, normalized_transport_type)
    return {
        "valid": True,
        "code": promo["code"],
        "title": promo.get("title"),
        "discount_type": promo["discount_type"],
        "discount_value": promo["discount_value"],
        "agency_id": promo.get("agency_id"),
        "staff_id": promo.get("staff_id"),
    }


@router.get("/ferry/trips")
async def get_ferry_trips(date: str, destination: Optional[str] = None):
    """Get available ferry trips for a specific date"""
    try:
        trip_date = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Format de date invalide")
    
    weekday = trip_date.weekday()
    _, schedule_by_weekday = await get_dynamic_ferry_schedule()
    ferry_settings = await get_ferry_settings()
    passenger_price = ferry_settings.get("passenger_price", FERRY_PASSENGER_PRICE)
    
    if not schedule_by_weekday or weekday not in schedule_by_weekday:
        return {"date": date, "has_service": False, "message": "Pas de service ce jour", "trips": []}
    
    day_schedule = schedule_by_weekday[weekday]
    
    if not day_schedule.get("active"):
        return {"date": date, "has_service": False, "message": "Pas de service ce jour", "trips": []}

    announcements = await _list_public_transport_announcements("ferry", date, destination)
    cancellations = [a for a in announcements if a.get("announcement_type") == "cancellation"]
    # A cancellation naming a destination stops that route only: the other
    # crossing of the day still sails.
    cancelled_routes = {a["destination"].lower() for a in cancellations if a.get("destination")}
    cancellation = next((a for a in cancellations if not a.get("destination")), None)

    def _cancelled(reason: dict) -> dict:
        return {
            "date": date,
            "has_service": False,
            "message": reason.get("message") or reason.get("title") or "Voyage annulé",
            "announcement": reason,
            "trips": [],
        }

    if cancellation:
        return _cancelled(cancellation)

    # Check if day has multiple routes (Tadjoura and Obock)
    routes = day_schedule.get("routes", [])
    trips = []
    
    if routes:
        # Multiple destinations available
        for route in routes:
            if destination and route["destination"].lower() != destination.lower():
                continue
            trips.append({
                "destination": route["destination"],
                "departure": "Djibouti",
                "arrival": route["destination"],
                "trip_type": "aller",
                "departure_time": route["departure_time"],
                "price": passenger_price
            })
            trips.append({
                "destination": route["destination"],
                "departure": route["destination"],
                "arrival": "Djibouti",
                "trip_type": "retour",
                "departure_time": route["return_time"],
                "price": passenger_price
            })
    else:
        # Single destination
        dest = day_schedule.get("destination")
        if dest and (not destination or dest.lower() == destination.lower()):
            trips = [
                {
                    "destination": dest,
                    "departure": "Djibouti",
                    "arrival": dest,
                    "trip_type": "aller",
                    "departure_time": day_schedule.get("departure_time", "08:00"),
                    "price": passenger_price
                },
                {
                    "destination": dest,
                    "departure": dest,
                    "arrival": "Djibouti",
                    "trip_type": "retour",
                    "departure_time": day_schedule.get("return_time", "12:00"),
                    "price": passenger_price
                }
            ]
    
    if cancelled_routes:
        trips = [t for t in trips if t["destination"].lower() not in cancelled_routes]
        if not trips:
            return _cancelled(cancellations[0])

    if trips:
        trips = [t for t in trips if not has_left(date, t["departure_time"])]
        if not trips:
            return {"date": date, "has_service": False,
                    "message": "Les traversées du jour sont déjà parties", "trips": []}

    # Each crossing has its own boatload: outbound and return do not share seats.
    usage = await departure_usage("ferry", date)
    max_passengers = ferry_settings.get("max_passengers_per_trip", MAX_FERRY_PASSENGERS)
    max_vehicles = ferry_settings.get("max_vehicles_per_trip", MAX_FERRY_VEHICLES)
    for trip in trips:
        taken = usage.get(
            departure_key("ferry", date, trip["destination"], trip["trip_type"]),
            {"seats": 0, "vehicles": 0},
        )
        trip["seats_remaining"] = _remaining(max_passengers, taken["seats"])
        trip["vehicles_remaining"] = _remaining(max_vehicles, taken["vehicles"])

    return {
        "date": date,
        "has_service": len(trips) > 0,
        "day": day_schedule.get("day_label"),
        "trips": trips,
        "announcements": announcements,
        "capacity": {
            # Best departure of the day; the exact figures are on each trip.
            "passengers_remaining": max((t["seats_remaining"] for t in trips), default=0),
            "vehicles_remaining": max((t["vehicles_remaining"] for t in trips), default=0),
            "max_passengers": max_passengers,
            "max_vehicles": max_vehicles
        },
        "vehicle_types": ferry_settings.get("vehicle_types", []),
        "child_free_age": ferry_settings.get("child_free_age", CHILD_FREE_AGE)
    }


@router.get("/ferry/calendar")
async def get_ferry_calendar(
    start: Optional[str] = None,
    days: int = Query(14, ge=1, le=31),
):
    """Service status for each of the next `days` days, so clients need no rule."""
    return {"days": [
        _calendar_day(await get_ferry_trips(date=date, destination=None))
        for date in _calendar_dates(start, days)
    ]}


def _calendar_day(day: dict) -> dict:
    return {
        "date": day["date"],
        "has_service": bool(day.get("has_service")),
        "message": day.get("message"),
        "trips": day.get("trips", []),
    }


@router.post("/ferry/book")
async def book_ferry(booking: FerryBookingRequest, user: dict = Depends(get_current_user)):
    """Book ferry tickets for passengers and vehicles"""
    try:
        trip_date = datetime.strptime(booking.date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Format de date invalide")
    
    _check_booking_basics(trip_date, booking.passengers)
    if booking.trip_type not in ("aller", "retour"):
        raise HTTPException(status_code=400, detail="Sens de traversée invalide")

    weekday = trip_date.weekday()
    _, schedule_by_weekday = await get_dynamic_ferry_schedule()
    ferry_settings = await get_ferry_settings()
    
    # Validate day has service
    if not schedule_by_weekday or weekday not in schedule_by_weekday:
        raise HTTPException(status_code=400, detail="Pas de service ce jour")
    
    day_schedule = schedule_by_weekday[weekday]
    if not day_schedule.get("active"):
        raise HTTPException(status_code=400, detail="Pas de service ce jour")
    
    # Validate destination
    valid_destinations = []
    routes = day_schedule.get("routes", [])
    if routes:
        valid_destinations = [r["destination"].lower() for r in routes]
    elif day_schedule.get("destination"):
        if "/" in day_schedule["destination"]:
            valid_destinations = [d.strip().lower() for d in day_schedule["destination"].split("/")]
        else:
            valid_destinations = [day_schedule["destination"].lower()]
    
    if booking.destination.lower() not in valid_destinations:
        raise HTTPException(status_code=400, detail=f"Destination non disponible ce jour. Disponibles: {', '.join(valid_destinations)}")

    cancellation = await _find_transport_cancellation("ferry", booking.date, booking.destination)
    if cancellation:
        raise HTTPException(
            status_code=400,
            detail=cancellation.get("message") or cancellation.get("title") or "Cette traversée est annulée",
        )
    
    # Get departure time for selected destination
    departure_time = day_schedule.get("departure_time", "08:00")
    return_time = day_schedule.get("return_time", "12:00")
    if routes:
        for route in routes:
            if route["destination"].lower() == booking.destination.lower():
                departure_time = route["departure_time"]
                return_time = route["return_time"]
                break
    
    trip_time = departure_time if booking.trip_type == "aller" else return_time
    if has_left(booking.date, trip_time):
        raise HTTPException(status_code=400, detail="Cette traversée est déjà partie")
    
    passenger_price = ferry_settings.get("passenger_price", FERRY_PASSENGER_PRICE)
    child_free_age = ferry_settings.get("child_free_age", CHILD_FREE_AGE)
    vehicle_types = {vt["type"]: vt for vt in ferry_settings.get("vehicle_types", [])}
    
    # Calculate total
    passenger_total = 0
    for p in booking.passengers:
        if p.age is not None and p.age < child_free_age:
            continue  # Free for children
        passenger_total += passenger_price
    
    vehicle_total = 0
    for v in booking.vehicles:
        vt = vehicle_types.get(v.vehicle_type)
        # A type without a price is not on sale, whoever calls the API.
        if vt is None or not vt.get("price"):
            raise HTTPException(status_code=400, detail="Type de véhicule non disponible")
        vehicle_total += vt["price"]
    
    total_price = passenger_total + vehicle_total
    
    # Apply promo code if any
    discount = 0
    promo = None
    if booking.promo_code:
        promo = await _get_transport_promo(booking.promo_code, "ferry")
        discount = _calculate_discount_amount(total_price, promo)
    
    final_total = total_price - discount

    mode = resolve_payment_mode(
        amount=final_total,
        payment_method=booking.payment_method,
        phone=booking.payer_phone or user.get("phone"),
    )
    use_waafi = mode == GATEWAY
    ticket_status = "pending" if use_waafi else "valid"
    payment_status = "pending" if use_waafi else mode
    ticket_ids = []
    vehicle_ids = []

    # Last check before anything is written: it takes the seats at once.
    # Everyone on board counts, children and vehicle occupants included.
    hold, left = await _hold_departure(
        "ferry", booking.date, booking.destination, booking.trip_type,
        seats=len(booking.passengers) + sum(len(v.passenger_names) for v in booking.vehicles),
        vehicles=len(booking.vehicles),
        max_seats=ferry_settings.get("max_passengers_per_trip", MAX_FERRY_PASSENGERS),
        max_vehicles=ferry_settings.get("max_vehicles_per_trip", MAX_FERRY_VEHICLES),
    )

    # Create tickets
    tickets_created = []
    for passenger in booking.passengers:
        ticket_id = str(uuid.uuid4())
        qr_data = build_qr_payload(
            ticket_id,
            service="ferry",
            reference=booking.destination,
            seat=trip_time,
            departure=booking.date,
        )

        is_child = passenger.age is not None and passenger.age < child_free_age
        ticket_price = 0 if is_child else passenger_price

        ticket_doc = {
            "id": ticket_id,
            "type": "ferry",
            "event_id": "ferry",
            "event_title": ferry_title(booking.destination, booking.trip_type),
            "event_date": booking.date,
            "event_time": trip_time,
            "event_venue": "Port de Djibouti",
            "destination": booking.destination,
            "ticket_type": "Enfant" if is_child else "Adulte",
            "trip_type": booking.trip_type,
            "passenger_name": passenger.full_name,
            "passenger_phone": passenger.phone,
            "passenger_id": passenger.passport_or_cni,
            "passenger_age": passenger.age,
            "user_id": user["id"],
            "qr_code_data": qr_data,
            "status": ticket_status,
            "payment_status": payment_status,
            "price": ticket_price,
            "payment_method": booking.payment_method,
            "promo_code": promo.get("code") if promo else None,
            "promo_discount_applied": discount,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db.tickets.insert_one(ticket_doc)
        ticket_ids.append(ticket_id)
        tickets_created.append({
            "id": ticket_id,
            "passenger": passenger.full_name,
            "type": "Enfant (Gratuit)" if is_child else "Adulte",
            "price": ticket_price
        })

    # Create vehicle bookings
    vehicles_created = []
    for vehicle in booking.vehicles:
        vehicle_id = str(uuid.uuid4())
        qr_data = build_qr_payload(
            vehicle_id,
            service="ferry_vehicle",
            reference=booking.destination,
            seat=vehicle.plate_number,
            departure=booking.date,
        )
        vt = vehicle_types.get(vehicle.vehicle_type, {})

        vehicle_doc = {
            "id": vehicle_id,
            "date": booking.date,
            "event_time": trip_time,
            "destination": booking.destination,
            "trip_type": booking.trip_type,
            "vehicle_type": vehicle.vehicle_type,
            "vehicle_name": vt.get("name", vehicle.vehicle_type),
            "plate_number": vehicle.plate_number,
            "passenger_names": vehicle.passenger_names,
            "user_id": user["id"],
            "qr_code_data": qr_data,
            "status": ticket_status,
            "payment_status": payment_status,
            "price": vt.get("price", 0),
            "payment_method": booking.payment_method,
            "promo_code": promo.get("code") if promo else None,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db.ferry_vehicles.insert_one(vehicle_doc)
        vehicle_ids.append(vehicle_id)
        vehicles_created.append({
            "id": vehicle_id,
            "type": vt.get("name", vehicle.vehicle_type),
            "plate": vehicle.plate_number,
            "price": vt.get("price", 0)
        })

    if use_waafi:
        description = f"D-Billet {ferry_title(booking.destination, booking.trip_type)}"
        if waafipay.is_api_configured():
            payment = await pay_with_waafi_wallet(
                user=user,
                source="ferry",
                amount=final_total,
                ticket_ids=ticket_ids,
                vehicle_ids=vehicle_ids,
                description=description,
                account_no=booking.payer_phone or user.get("phone"),
                promo_code=promo.get("code") if promo else None,
                sold_adjustments=[hold],
            )
            return {
                "message": "Paiement Waafi réussi",
                "requires_payment": False,
                "paid": True,
                "reference_id": payment["reference_id"],
                "transaction_id": payment.get("transaction_id"),
                "tickets": tickets_created,
                "vehicles": vehicles_created,
                "passenger_total": passenger_total,
                "vehicle_total": vehicle_total,
                "discount": discount,
                "final_total": final_total,
                "promo_code": promo.get("code") if promo else None,
            }

        payment = await start_waafi_payment(
            user=user,
            source="ferry",
            amount=final_total,
            ticket_ids=ticket_ids,
            vehicle_ids=vehicle_ids,
            description=description,
            promo_code=promo.get("code") if promo else None,
            sold_adjustments=[hold],
        )
        return {
            "message": "Redirection vers le paiement WaafiPay",
            "requires_payment": True,
            "payment_url": payment["payment_url"],
            "reference_id": payment["reference_id"],
            "tickets": tickets_created,
            "vehicles": vehicles_created,
            "passenger_total": passenger_total,
            "vehicle_total": vehicle_total,
            "discount": discount,
            "final_total": final_total,
            "promo_code": promo.get("code") if promo else None,
        }

    if promo:
        await _record_transport_promo_usage(promo, final_total)

    return {
        "message": "Réservation confirmée",
        "requires_payment": False,
        "tickets": tickets_created,
        "vehicles": vehicles_created,
        "passenger_total": passenger_total,
        "vehicle_total": vehicle_total,
        "discount": discount,
        "final_total": final_total,
        "promo_code": promo.get("code") if promo else None,
        "trip": {
            "date": booking.date,
            "destination": booking.destination,
            "time": trip_time,
            "type": booking.trip_type
        },
        "remaining_capacity": left,
    }


@router.get("/ferry/vehicle-types")
async def get_vehicle_types():
    """Get available vehicle types and prices"""
    ferry_settings = await get_ferry_settings()
    return {
        "vehicle_types": ferry_settings.get("vehicle_types", []),
        "message": "Prix à configurer par l'organisateur" if not any(vt.get("price", 0) > 0 for vt in ferry_settings.get("vehicle_types", [])) else None
    }


# ============== TRAIN ROUTES ==============

@router.get("/train/trips")
async def get_train_trips(date: str):
    try:
        datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Format de date invalide")
    
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    train_settings = settings.get("train", {}) if settings else {}
    
    if not train_on_sale(train_settings):
        return {"date": date, "has_service": False, "message": NOT_ON_SALE, "trips": []}

    cancellation = await _find_transport_cancellation("train", date)
    if cancellation:
        return {
            "date": date,
            "has_service": False,
            "message": cancellation.get("message") or cancellation.get("title") or "Voyage annulé",
            "announcement": cancellation,
            "trips": [],
        }
    
    trips, reason = train_trips(date, train_settings)
    if not trips:
        return {"date": date, "has_service": False, "message": reason, "trips": []}

    # One train a day: every stretch shares its seats.
    taken = (await departure_usage("train", date)).get(departure_key("train", date), {"seats": 0})
    left = _remaining(train_settings.get("max_passengers_per_trip"), taken["seats"])
    trips = [{**trip, "seats_remaining": left} for trip in trips]
    
    return {
        "date": date,
        "has_service": True,
        "direction": train_heading(date),
        "rule": TRAIN_RULE,
        "announcements": await _list_public_transport_announcements("train", date),
        "trips": trips
    }


@router.get("/train/calendar")
async def get_train_calendar(
    start: Optional[str] = None,
    days: int = Query(14, ge=1, le=31),
):
    """Service status for each of the next `days` days, so clients need no rule."""
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    return {"on_sale": train_on_sale((settings or {}).get("train")), "days": [
        _calendar_day(await get_train_trips(date=date))
        for date in _calendar_dates(start, days)
    ]}


@router.post("/train/book")
async def book_train(booking: TrainBookingRequest, user: dict = Depends(get_current_user)):
    try:
        trip_date = datetime.strptime(booking.date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Format de date invalide")
    
    _check_booking_basics(trip_date, booking.passengers)

    cancellation = await _find_transport_cancellation("train", booking.date)
    if cancellation:
        raise HTTPException(
            status_code=400,
            detail=cancellation.get("message") or cancellation.get("title") or "Ce voyage est annulé",
        )
    
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    train_settings = settings.get("train", {}) if settings else {}
    if not train_on_sale(train_settings):
        raise HTTPException(status_code=400, detail=NOT_ON_SALE)
    on_sale, reason = train_trips(booking.date, train_settings)
    if not on_sale:
        raise HTTPException(status_code=400, detail=reason)
    trip = next((item for item in on_sale
                 if (item["departure"], item["arrival"]) == (booking.departure, booking.arrival)), None)
    if not trip:
        raise HTTPException(
            status_code=400,
            detail=f"Pas de train de {booking.departure} à {booking.arrival} à cette date",
        )
    departure_time = trip["departure_time"]
    price = trip["price"]
    
    total_price = price * len(booking.passengers)
    discount = 0
    promo = None
    if booking.promo_code:
        promo = await _get_transport_promo(booking.promo_code, "train")
        discount = _calculate_discount_amount(total_price, promo)
    final_total = total_price - discount

    mode = resolve_payment_mode(
        amount=final_total,
        payment_method=booking.payment_method,
        phone=booking.payer_phone or user.get("phone"),
    )
    use_waafi = mode == GATEWAY
    ticket_status = "pending" if use_waafi else "valid"
    payment_status = "pending" if use_waafi else mode
    ticket_ids = []

    # No default: the operator has to give the real number of seats.
    hold, left = await _hold_departure(
        "train", booking.date, seats=len(booking.passengers),
        max_seats=train_settings.get("max_passengers_per_trip"),
    )

    tickets_created = []
    for passenger in booking.passengers:
        ticket_id = str(uuid.uuid4())
        qr_data = build_qr_payload(
            ticket_id,
            service="train",
            reference=f"{booking.departure}-{booking.arrival}",
            seat=departure_time,
            departure=booking.date,
        )

        ticket_doc = {
            "id": ticket_id,
            "type": "train",
            "event_id": "train",
            "event_title": f"Train {booking.departure} - {booking.arrival}",
            "event_date": booking.date,
            "event_time": departure_time,
            "event_venue": f"Gare d'{booking.departure}" if booking.departure[:1] in "AEIOU" else f"Gare de {booking.departure}",
            "ticket_type": "Train",
            "passenger_name": passenger.full_name,
            "passenger_phone": passenger.phone,
            "passenger_id": passenger.passport_or_cni,
            "user_id": user["id"],
            "qr_code_data": qr_data,
            "status": ticket_status,
            "payment_status": payment_status,
            "price": price,
            "payment_method": booking.payment_method,
            "promo_code": promo.get("code") if promo else None,
            "promo_discount_applied": discount,
            "created_at": datetime.now(timezone.utc).isoformat()
        }
        await db.tickets.insert_one(ticket_doc)
        ticket_ids.append(ticket_id)
        tickets_created.append({"id": ticket_id, "passenger": passenger.full_name})

    if use_waafi:
        description = f"D-Billet Train {booking.departure} - {booking.arrival}"
        if waafipay.is_api_configured():
            payment = await pay_with_waafi_wallet(
                user=user,
                source="train",
                amount=final_total,
                ticket_ids=ticket_ids,
                description=description,
                account_no=booking.payer_phone or user.get("phone"),
                promo_code=promo.get("code") if promo else None,
                sold_adjustments=[hold],
            )
            return {
                "message": "Paiement Waafi réussi",
                "requires_payment": False,
                "paid": True,
                "reference_id": payment["reference_id"],
                "transaction_id": payment.get("transaction_id"),
                "tickets": tickets_created,
                "subtotal": total_price,
                "discount": discount,
                "total": final_total,
                "promo_code": promo.get("code") if promo else None,
            }

        payment = await start_waafi_payment(
            user=user,
            source="train",
            amount=final_total,
            ticket_ids=ticket_ids,
            description=description,
            promo_code=promo.get("code") if promo else None,
            sold_adjustments=[hold],
        )
        return {
            "message": "Redirection vers le paiement WaafiPay",
            "requires_payment": True,
            "payment_url": payment["payment_url"],
            "reference_id": payment["reference_id"],
            "tickets": tickets_created,
            "subtotal": total_price,
            "discount": discount,
            "total": final_total,
            "promo_code": promo.get("code") if promo else None,
        }

    if promo:
        await _record_transport_promo_usage(promo, final_total)

    return {
        "message": "Réservation confirmée",
        "requires_payment": False,
        "tickets": tickets_created,
        "subtotal": total_price,
        "discount": discount,
        "total": final_total,
        "promo_code": promo.get("code") if promo else None,
        "trip": {
            "date": booking.date,
            "departure": booking.departure,
            "arrival": booking.arrival,
            "time": departure_time
        },
        "remaining_capacity": {"passengers": left["passengers"]},
    }
