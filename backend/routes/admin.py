"""
Admin routes (Dashboard, Users, Events, Transactions, Payouts, Settings, Transport)
"""
from fastapi import APIRouter, HTTPException, Body, Depends, Query
from datetime import datetime, timezone, timedelta
from typing import Optional, List
import re
import unicodedata
import uuid

from config import db, DAY_TO_WEEKDAY, FERRY_PASSENGER_PRICE, TRAIN_PRICE
from models import OrganizerCreate, OrganizerResponse, TransportStaffCreate, TransportStaffUpdate
from routes.tickets import scanner_validate_ticket
from routes.transport import MAX_FERRY_PASSENGERS, MAX_FERRY_VEHICLES, _get_default_ferry_schedule
from services import find_vehicles, get_admin_user, hash_password, generate_staff_password, staff_username_taken, with_title

router = APIRouter(prefix="/admin", tags=["Admin"])


# ============== ADMIN DASHBOARD ==============

@router.get("/stats")
async def get_admin_stats(admin: dict = Depends(get_admin_user)):
    """Get platform-wide statistics"""
    total_users = await db.users.count_documents({})
    total_organizers = await db.users.count_documents(
        {"role": {"$in": ["organizer", "ferry_organizer", "train_organizer"]}}
    )
    total_customers = await db.users.count_documents({"role": "user"})
    total_guests = await db.users.count_documents({"role": "guest"})
    total_events = await db.events.count_documents({})
    today = datetime.now(timezone(timedelta(hours=3))).date().isoformat()
    upcoming_events = await db.events.count_documents({"date": {"$gte": today}})

    # Confirmed tickets only, for the three services. The figure used to come
    # from the events' "sold" counters: train and ferry were missing, and seats
    # merely held by an unpaid order were counted as sales.
    tickets = await db.tickets.find(
        {"status": {"$in": ["valid", "used"]}},
        {"_id": 0, "type": 1, "price": 1, "event_id": 1, "event_title": 1},
    ).to_list(None)
    # Ferry vehicles are sold too, but stored in a collection of their own.
    tickets += await find_vehicles({"status": {"$in": ["valid", "used"]}})
    by_service = {name: {"tickets": 0, "revenue": 0} for name in ("event", "train", "ferry")}
    by_event = {}
    for ticket in tickets:
        price = int(ticket.get("price") or 0)
        kind = ticket.get("type") if ticket.get("type") in ("train", "ferry") else "event"
        by_service[kind]["tickets"] += 1
        by_service[kind]["revenue"] += price
        if kind == "event":
            row = by_event.setdefault(
                ticket.get("event_id"),
                {"_id": ticket.get("event_title"), "count": 0, "revenue": 0},
            )
            row["count"] += 1
            row["revenue"] += price
    total_tickets_sold = len(tickets)
    total_revenue = sum(row["revenue"] for row in by_service.values())
    revenue_by_event = sorted(by_event.values(), key=lambda row: -row["revenue"])[:5]

    commission_rate = 8.0
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0})
    if settings:
        raw_commission_rate = settings.get("commission_rate", 8)
        try:
            commission_rate = float(raw_commission_rate)
        except (TypeError, ValueError):
            commission_rate = 8.0
    
    # This rate applies to events; carriers have their own, set per service.
    platform_revenue = int(by_service["event"]["revenue"] * commission_rate / 100)

    # Real gateway outcomes. None when no payment was ever attempted, so the
    # dashboard can say "no data" instead of showing a made-up rate.
    paid = await db.payments.count_documents({"status": "paid"})
    failed = await db.payments.count_documents({"status": {"$in": ["failed", "cancelled"]}})
    waiting = await db.payments.count_documents({"status": "pending"})
    to_reconcile = await db.payments.count_documents({"status": "to_reconcile"})
    settled = paid + failed

    return {
        "payments_paid": paid,
        "payments_failed": failed,
        "payments_pending": waiting,
        "payments_to_reconcile": to_reconcile,
        "payment_success_rate": round(100 * paid / settled, 1) if settled else None,
        "total_users": total_users,
        "total_customers": total_customers,
        "total_guests": total_guests,
        "total_organizers": total_organizers,
        "total_events": total_events,
        "upcoming_events": upcoming_events,
        "by_service": by_service,
        "revenue_by_event": revenue_by_event,
        "total_revenue": total_revenue,
        "platform_revenue": platform_revenue,
        "commission": platform_revenue,
        "commission_rate": commission_rate,
        "total_tickets_sold": total_tickets_sold
    }


@router.get("/alerts")
async def get_admin_alerts(admin: dict = Depends(get_admin_user)):
    """Get urgent alerts for admin dashboard"""
    pending_events = await db.events.count_documents({"status": "pending"})
    pending_payouts = await db.payouts.count_documents({"status": "pending"})
    partner_requests = await db.partner_requests.count_documents({"status": "new"})
    to_reconcile = await db.payments.count_documents({"status": "to_reconcile"})
    pending_refunds = await db.refunds.count_documents({"status": "pending"}) if "refunds" in await db.list_collection_names() else 0
    
    return {
        "pending_events": pending_events,
        "pending_payouts": pending_payouts,
        "pending_refunds": pending_refunds,
        "partner_requests": partner_requests,
        "payments_to_reconcile": to_reconcile,
        "total_alerts": (
            pending_events + pending_payouts + pending_refunds
            + partner_requests + to_reconcile
        ),
    }


# ============== ORGANIZER MANAGEMENT ==============

@router.post("/organizers", response_model=OrganizerResponse)
async def create_organizer(data: OrganizerCreate, admin: dict = Depends(get_admin_user)):
    """Admin creates organizer account"""
    existing = await db.users.find_one({"$or": [{"email": data.email}, {"phone": data.phone}]})
    if existing:
        raise HTTPException(status_code=400, detail="Email ou téléphone déjà utilisé")
    
    org_id = str(uuid.uuid4())
    org_doc = {
        "id": org_id,
        "email": data.email,
        "phone": data.phone,
        "full_name": data.full_name,
        "company_name": data.company_name,
        "hashed_password": hash_password(data.password),
        "role": "organizer",
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    await db.users.insert_one({**org_doc})

    return OrganizerResponse(**{k: v for k, v in org_doc.items() if k != "hashed_password"})


@router.get("/organizers", response_model=List[OrganizerResponse])
async def list_organizers(admin: dict = Depends(get_admin_user)):
    """List all organizers"""
    organizers = await db.users.find({"role": "organizer"}, {"_id": 0, "hashed_password": 0}).to_list(100)
    return [OrganizerResponse(**o) for o in organizers]


@router.delete("/organizers/{organizer_id}")
async def delete_organizer(organizer_id: str, admin: dict = Depends(get_admin_user)):
    """Delete organizer"""
    result = await db.users.delete_one({"id": organizer_id, "role": "organizer"})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Organisateur non trouvé")
    return {"message": "Organisateur supprimé"}


# ============== EVENT MANAGEMENT ==============

@router.get("/events")
async def get_all_events(
    admin: dict = Depends(get_admin_user),
    status: Optional[str] = None,
    featured: Optional[bool] = None
):
    """Get all events with optional filters"""
    query = {}
    if status:
        query["status"] = status
    if featured is not None:
        query["featured"] = featured
    
    events = await db.events.find(query, {"_id": 0}).to_list(1000)
    
    # Batch fetch all organizers to avoid N+1 query problem
    organizer_ids = list(set(e.get("organizer_id") for e in events if e.get("organizer_id")))
    organizers_list = await db.users.find(
        {"id": {"$in": organizer_ids}}, 
        {"_id": 0, "id": 1, "full_name": 1, "company_name": 1}
    ).to_list(1000)
    organizers = {o["id"]: o for o in organizers_list}
    
    result = []
    for event in events:
        total = sum(tt["quantity"] for tt in event.get("ticket_types", []))
        sold = sum(tt.get("sold", 0) for tt in event.get("ticket_types", []))
        revenue = sum(tt.get("sold", 0) * tt["price"] for tt in event.get("ticket_types", []))
        
        organizer = organizers.get(event.get("organizer_id"))
        
        result.append({
            **event,
            "total_tickets": total,
            "sold_tickets": sold,
            "revenue": revenue,
            "organizer_name": organizer.get("company_name") or organizer.get("full_name") if organizer else "N/A"
        })
    
    return result


@router.put("/events/{event_id}/status")
async def update_event_status(event_id: str, status: str = Query(...), admin: dict = Depends(get_admin_user)):
    """Update event status (approved, pending, blocked)"""
    if status not in ["approved", "pending", "blocked"]:
        raise HTTPException(status_code=400, detail="Statut invalide")
    
    result = await db.events.update_one({"id": event_id}, {"$set": {"status": status}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Événement non trouvé")
    
    return {"message": f"Statut mis à jour: {status}"}


@router.put("/events/{event_id}/featured")
async def toggle_event_featured(event_id: str, featured: bool = Query(...), admin: dict = Depends(get_admin_user)):
    """Toggle event featured status"""
    result = await db.events.update_one({"id": event_id}, {"$set": {"featured": featured}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Événement non trouvé")
    
    return {"message": f"Mise à la une: {featured}"}


# ============== USER MANAGEMENT ==============

@router.get("/users")
async def get_all_users(
    admin: dict = Depends(get_admin_user),
    role: Optional[str] = None,
    search: Optional[str] = None
):
    """Get all users with optional filters"""
    query = {}
    if role:
        query["role"] = role
    if search:
        query["$or"] = [
            {"full_name": {"$regex": search, "$options": "i"}},
            {"email": {"$regex": search, "$options": "i"}},
            {"phone": {"$regex": search, "$options": "i"}}
        ]
    
    users = await db.users.find(query, {"_id": 0, "hashed_password": 0}).to_list(1000)

    tickets = await db.tickets.find(
        {"user_id": {"$in": [user["id"] for user in users]},
         "status": {"$in": ["valid", "used"]}},
        {"_id": 0, "user_id": 1, "price": 1},
    ).to_list(50000)
    tickets += await find_vehicles(
        {"user_id": {"$in": [user["id"] for user in users]}, "status": {"$in": ["valid", "used"]}})
    bought = {}
    for ticket in tickets:
        count, spent = bought.get(ticket["user_id"], (0, 0))
        bought[ticket["user_id"]] = (count + 1, spent + int(ticket.get("price") or 0))
    for user in users:
        user["tickets_purchased"], user["total_spent"] = bought.get(user["id"], (0, 0))
    return users


@router.get("/users/{user_id}")
async def get_user_details(user_id: str, admin: dict = Depends(get_admin_user)):
    """Get user details with purchase history"""
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "hashed_password": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Utilisateur non trouvé")
    
    tickets = await db.tickets.find(
        {"user_id": user_id, "status": {"$in": ["valid", "used"]}}, {"_id": 0, "qr_code": 0}
    ).sort("created_at", -1).to_list(100)
    tickets += await find_vehicles({"user_id": user_id, "status": {"$in": ["valid", "used"]}})
    tickets.sort(key=lambda ticket: ticket.get("created_at") or "", reverse=True)

    return {
        **user,
        "tickets_count": len(tickets),
        "total_spent": sum(t.get("price", 0) for t in tickets),
        "purchase_history": [with_title(ticket) for ticket in tickets],
    }


@router.put("/users/{user_id}/commission")
async def set_user_commission(user_id: str, commission_rate: float = Query(...), admin: dict = Depends(get_admin_user)):
    """Set custom commission rate for an organizer"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="Utilisateur non trouvé")
    if user.get("role") != "organizer":
        raise HTTPException(status_code=400, detail="Commission uniquement pour les organisateurs")
    
    await db.users.update_one({"id": user_id}, {"$set": {"custom_commission": commission_rate}})
    
    return {"message": f"Commission personnalisée: {commission_rate}%"}


# ============== TRANSACTIONS ==============

@router.get("/payments")
async def get_payments(
    admin: dict = Depends(get_admin_user),
    status: Optional[str] = None,
):
    """Gateway payments, including those support still has to reconcile."""
    query = {"status": status} if status else {}
    return await db.payments.find(
        query, {"_id": 0, "hpp_url": 0, "sold_adjustments": 0}
    ).sort("created_at", -1).to_list(200)


@router.get("/transactions")
async def get_transactions(
    admin: dict = Depends(get_admin_user),
    payment_method: Optional[str] = None,
    days: int = 30
):
    """Get transaction history"""
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    
    query = {"created_at": {"$gte": cutoff.isoformat()}}
    if payment_method:
        query["payment_method"] = payment_method
    
    tickets = await db.tickets.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    tickets += await find_vehicles(query)
    tickets.sort(key=lambda ticket: ticket.get("created_at") or "", reverse=True)

    # A ticket counts as real revenue only once it is paid. Reservations that
    # are still awaiting a WaafiPay confirmation ("pending") or were released
    # after a failed/aborted payment ("cancelled") must not inflate the totals.
    def _is_paid(ticket):
        return ticket.get("status") not in ("pending", "cancelled")

    # Group by payment method (paid tickets only)
    by_method = {}
    paid_total = 0
    paid_count = 0
    for ticket in tickets:
        if not _is_paid(ticket):
            continue
        method = ticket.get("payment_method", "unknown")
        if method not in by_method:
            by_method[method] = {"count": 0, "total": 0}
        by_method[method]["count"] += 1
        by_method[method]["total"] += ticket.get("price", 0)
        paid_count += 1
        paid_total += ticket.get("price", 0)

    buyers = await db.users.find(
        {"id": {"$in": list({t.get("user_id") for t in tickets})}},
        {"_id": 0, "id": 1, "full_name": 1, "email": 1, "phone": 1},
    ).to_list(1000)
    buyers = {buyer["id"]: buyer for buyer in buyers}
    for ticket in tickets:
        buyer = buyers.get(ticket.get("user_id"), {})
        ticket["amount"] = int(ticket.get("price") or 0)
        ticket["buyer_name"] = buyer.get("full_name")
        ticket["buyer_email"] = buyer.get("email") or buyer.get("phone")

    return {
        "transactions": [with_title(ticket) for ticket in tickets],
        "summary": by_method,
        "total_count": paid_count,
        "total_amount": paid_total,
        "pending_count": sum(1 for t in tickets if t.get("status") == "pending"),
    }


# ============== GATE CONTROL ==============

@router.post("/scan")
async def admin_scan_ticket(
    ticket_id: str = Query(..., max_length=600),
    admin: dict = Depends(get_admin_user),
):
    """Validate a ticket from its number or QR content, with the same rules as every gate."""
    result = await scanner_validate_ticket(ticket_id)
    if not result["valid"]:
        status = 404 if result["status"] == "not_found" else 409
        raise HTTPException(status_code=status, detail=result["message"])
    return {"message": result["message"], "ticket": result["ticket"]}


# ============== PAYOUTS ==============

@router.get("/payouts")
async def get_payouts(
    admin: dict = Depends(get_admin_user),
    status: Optional[str] = None
):
    """Get payout requests"""
    query = {}
    if status:
        query["status"] = status
    
    payouts = await db.payouts.find(query, {"_id": 0}).sort("created_at", -1).to_list(100)
    
    for payout in payouts:
        organizer = await db.users.find_one({"id": payout.get("organizer_id")}, {"_id": 0, "full_name": 1, "company_name": 1})
        payout["organizer_name"] = organizer.get("company_name") or organizer.get("full_name") if organizer else "N/A"
    
    return payouts


@router.put("/payouts/{payout_id}/status")
async def update_payout_status(
    payout_id: str,
    status: str = Query(...),
    admin_note: Optional[str] = None,
    admin: dict = Depends(get_admin_user)
):
    """Update payout status (completed, rejected)"""
    if status not in ["completed", "rejected", "pending"]:
        raise HTTPException(status_code=400, detail="Statut invalide")
    
    update_data = {
        "status": status,
        "processed_at": datetime.now(timezone.utc).isoformat(),
        "processed_by": admin["id"]
    }
    if admin_note:
        update_data["admin_note"] = admin_note
    
    result = await db.payouts.update_one({"id": payout_id}, {"$set": update_data})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Demande de retrait non trouvée")
    
    return {"message": f"Statut mis à jour: {status}"}


# ============== PLATFORM SETTINGS ==============

def _slug(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")


def _as_category(item) -> dict:
    """Older documents hold plain names, the admin screen needs an id and a color."""
    if isinstance(item, dict):
        return item
    return {"id": _slug(item), "name": item, "color": "#1746A2", "active": True}


async def _stored_categories() -> list:
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0}) or {}
    return [_as_category(item) for item in settings.get("categories", [])]


@router.get("/settings")
async def get_platform_settings(admin: dict = Depends(get_admin_user)):
    """Get platform settings"""
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0})
    
    if not settings:
        settings = {
            "type": "platform",
            "commission_rate": 8,
            "min_withdrawal": 1000,
            "terms": "",
            "legal": "",
            "banner_text": "",
            "banner_active": False,
            "categories": ["Concert", "Cinema", "Football", "Theatre", "Conference", "Soiree"]
        }
        await db.settings.insert_one({**settings})

    settings["categories"] = [_as_category(item) for item in settings.get("categories", [])]
    if "terms_content" not in settings:
        settings["terms_content"] = settings.get("terms", "")
    if "legal_content" not in settings:
        settings["legal_content"] = settings.get("legal", "")
    
    return settings


@router.put("/settings")
async def update_platform_settings(
    admin: dict = Depends(get_admin_user),
    commission_rate: Optional[float] = None,
    min_withdrawal: Optional[int] = None,
    terms: Optional[str] = None,
    terms_content: Optional[str] = None,
    legal: Optional[str] = None,
    legal_content: Optional[str] = None,
    banner_text: Optional[str] = None,
    banner_active: Optional[bool] = None
):
    """Update platform settings"""
    update_data = {}
    if commission_rate is not None:
        update_data["commission_rate"] = commission_rate
    if min_withdrawal is not None:
        update_data["min_withdrawal"] = min_withdrawal
    if terms is not None or terms_content is not None:
        terms_value = terms_content if terms_content is not None else terms
        update_data["terms"] = terms_value
        update_data["terms_content"] = terms_value
    if legal is not None or legal_content is not None:
        legal_value = legal_content if legal_content is not None else legal
        update_data["legal"] = legal_value
        update_data["legal_content"] = legal_value
    if banner_text is not None:
        update_data["banner_text"] = banner_text
    if banner_active is not None:
        update_data["banner_active"] = banner_active
    
    if update_data:
        await db.settings.update_one(
            {"type": "platform"},
            {"$set": update_data},
            upsert=True
        )
    
    return {"message": "Paramètres mis à jour"}


@router.post("/settings/categories")
async def add_category(
    name: str = Query(..., min_length=2, max_length=40),
    color: str = Query("#1746A2", pattern=r"^#[0-9A-Fa-f]{6}$"),
    admin: dict = Depends(get_admin_user),
):
    """Add event category"""
    category = {"id": _slug(name), "name": name.strip(), "color": color, "active": True}
    categories = await _stored_categories()
    if not category["id"] or any(item["id"] == category["id"] for item in categories):
        raise HTTPException(status_code=400, detail="Cette catégorie existe déjà ou son nom est invalide")
    await db.settings.update_one(
        {"type": "platform"}, {"$set": {"categories": [*categories, category]}}, upsert=True
    )
    return {"message": f"Catégorie ajoutée : {category['name']}", "category": category}


@router.delete("/settings/categories/{category_id}")
async def delete_category(category_id: str, admin: dict = Depends(get_admin_user)):
    """Delete event category"""
    categories = await _stored_categories()
    kept = [item for item in categories if item["id"] != category_id]
    if len(kept) == len(categories):
        raise HTTPException(status_code=404, detail="Catégorie introuvable")
    await db.settings.update_one({"type": "platform"}, {"$set": {"categories": kept}})
    return {"message": "Catégorie supprimée"}


# ============== TRANSPORT SETTINGS ==============

@router.get("/transport/settings")
async def get_transport_settings(admin: dict = Depends(get_admin_user)):
    """Get transport settings (Train & Ferry)"""
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    
    if not settings:
        settings = {
            "type": "transport",
            "train": {
                "active": True,
                "departure_time": "06:00",
                "routes": [
                    {"from": "Djibouti", "to": "Ali Sabieh", "price": 500},
                    {"from": "Ali Sabieh", "to": "Djibouti", "price": 500}
                ]
            },
            "ferry": {
                "active": True,
                "departure_time": "09:00",
                "return_time": "14:00",
                "routes": [
                    {"from": "Djibouti", "to": "Obock", "price": 700, "duration": "3h"},
                    {"from": "Obock", "to": "Djibouti", "price": 700, "duration": "3h"}
                ],
                "destinations": {
                    "thursday": "Obock",
                    "saturday": "Obock"
                }
            }
        }
        await db.settings.insert_one({**settings})

    # What the booking routes charge when nothing was ever saved.
    settings.setdefault("train", {}).setdefault("price", TRAIN_PRICE)
    ferry = settings.setdefault("ferry", {})
    ferry.setdefault("passenger_price", FERRY_PASSENGER_PRICE)
    ferry.setdefault("max_passengers_per_trip", MAX_FERRY_PASSENGERS)
    ferry.setdefault("max_vehicles_per_trip", MAX_FERRY_VEHICLES)
    # Left out on purpose when unset: the train then sells without a limit.
    settings["train"].setdefault("max_passengers_per_trip", None)
    return settings


@router.put("/transport/train")
async def update_train_settings(
    admin: dict = Depends(get_admin_user),
    active: Optional[bool] = None,
    departure_time: Optional[str] = None
):
    """Update train settings"""
    update_data = {}
    if active is not None:
        update_data["train.active"] = active
    if departure_time is not None:
        update_data["train.departure_time"] = departure_time
    
    if update_data:
        await db.settings.update_one(
            {"type": "transport"},
            {"$set": update_data},
            upsert=True
        )
    
    return {"message": "Paramètres train mis à jour"}


@router.put("/transport/ferry")
async def update_ferry_settings(
    admin: dict = Depends(get_admin_user),
    active: Optional[bool] = None,
    departure_time: Optional[str] = None,
    return_time: Optional[str] = None
):
    """Update ferry settings"""
    update_data = {}
    if active is not None:
        update_data["ferry.active"] = active
    if departure_time is not None:
        update_data["ferry.departure_time"] = departure_time
    if return_time is not None:
        update_data["ferry.return_time"] = return_time
    
    if update_data:
        await db.settings.update_one(
            {"type": "transport"},
            {"$set": update_data},
            upsert=True
        )
    
    return {"message": "Paramètres ferry mis à jour"}


@router.get("/transport/ferry/schedule")
async def get_ferry_schedule(admin: dict = Depends(get_admin_user)):
    """Get ferry weekly schedule for admin management"""
    settings = await db.settings.find_one({"type": "transport"}, {"_id": 0})
    
    if settings and "ferry" in settings and "detailed_schedule" in settings["ferry"]:
        return {"schedule": settings["ferry"]["detailed_schedule"]}
    
    # The schedule the public site falls back on: showing another one here
    # would overwrite the real crossings at the first save.
    return {"schedule": _get_default_ferry_schedule()}


@router.put("/transport/ferry/schedule")
async def update_ferry_schedule(
    schedule: List[dict] = Body(..., embed=True),
    admin: dict = Depends(get_admin_user)
):
    """Update ferry weekly schedule"""
    await db.settings.update_one(
        {"type": "transport"},
        {"$set": {"ferry.detailed_schedule": schedule}},
        upsert=True
    )
    
    return {"message": "Planning ferry mis à jour"}


# ============== TRANSPORT STAFF MANAGEMENT ==============

@router.get("/transport/staff")
async def get_transport_staff(admin: dict = Depends(get_admin_user)):
    """Get all transport staff accounts"""
    staff_list = await db.transport_staff.find({}, {"_id": 0, "password_hash": 0}).to_list(100)
    return staff_list


@router.post("/transport/staff")
async def create_transport_staff(data: TransportStaffCreate, admin: dict = Depends(get_admin_user)):
    """Create a transport staff account"""
    username = data.username.strip()
    if await staff_username_taken(username):
        raise HTTPException(status_code=400, detail="Ce nom d'utilisateur est déjà pris")
    
    password = generate_staff_password()
    
    staff_id = str(uuid.uuid4())
    staff_doc = {
        "id": staff_id,
        "username": username,
        "password_hash": hash_password(password),
        "full_name": data.full_name,
        "role": data.role,
        "transport_type": data.transport_type,
        "active": True,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.transport_staff.insert_one(staff_doc)
    
    return {
        "id": staff_id,
        "username": username,
        "password": password,
        "full_name": data.full_name,
        "role": data.role,
        "active": True,
        "message": "Compte créé ! Notez bien le mot de passe, il ne sera plus affiché."
    }


@router.put("/transport/staff/{staff_id}")
async def update_transport_staff(staff_id: str, data: TransportStaffUpdate, admin: dict = Depends(get_admin_user)):
    """Update transport staff account"""
    staff = await db.transport_staff.find_one({"id": staff_id})
    if not staff:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    
    update_data = {}
    if data.full_name is not None:
        update_data["full_name"] = data.full_name
    if data.role is not None:
        update_data["role"] = data.role
    if data.active is not None:
        update_data["active"] = data.active
    
    if update_data:
        await db.transport_staff.update_one({"id": staff_id}, {"$set": update_data})
    
    updated = await db.transport_staff.find_one({"id": staff_id}, {"_id": 0, "password_hash": 0})
    return updated


@router.delete("/transport/staff/{staff_id}")
async def delete_transport_staff(staff_id: str, admin: dict = Depends(get_admin_user)):
    """Delete transport staff account"""
    result = await db.transport_staff.delete_one({"id": staff_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    return {"message": "Compte staff supprimé"}


@router.post("/transport/staff/{staff_id}/reset-password")
async def reset_transport_staff_password(staff_id: str, admin: dict = Depends(get_admin_user)):
    """Reset transport staff password"""
    staff = await db.transport_staff.find_one({"id": staff_id})
    if not staff:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    
    new_password = generate_staff_password()
    await db.transport_staff.update_one(
        {"id": staff_id},
        {"$set": {"password_hash": hash_password(new_password)}}
    )
    
    return {
        "message": "Mot de passe réinitialisé",
        "new_password": new_password,
        "username": staff["username"]
    }
