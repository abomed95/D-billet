"""
Organizer routes (Dashboard, Stats, Live Dashboard)
"""
import csv
import importlib.util
import io
from fastapi import APIRouter, HTTPException, Depends, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from datetime import datetime, timezone, timedelta
from typing import List, Literal, Optional
import uuid
import base64
import os
from pathlib import Path

try:
    from fastapi import File, UploadFile
except ImportError:
    File = None
    UploadFile = None

from config import ALLOW_SIMULATED_PAYMENTS, db, UPLOAD_DIR
from services import get_organizer_user

router = APIRouter(prefix="/organizer", tags=["Organizer"])
MULTIPART_AVAILABLE = importlib.util.find_spec("multipart") is not None and File is not None and UploadFile is not None


DEFAULT_COMMISSION_RATE = 8.0


async def _commission_rate(user: dict) -> float:
    """The organizer's own rate when the admin set one, else the platform rate."""
    if user.get("custom_commission") is not None:
        return float(user["custom_commission"])
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0}) or {}
    try:
        return float(settings.get("commission_rate", DEFAULT_COMMISSION_RATE))
    except (TypeError, ValueError):
        return DEFAULT_COMMISSION_RATE


async def _own_event_ids(user: dict) -> list:
    query = {} if user.get("role") == "admin" else {"organizer_id": user["id"]}
    events = await db.events.find(query, {"_id": 0, "id": 1}).to_list(1000)
    return [event["id"] for event in events]


@router.get("/stats")
async def get_organizer_stats(user: dict = Depends(get_organizer_user)):
    """Get real-time stats for organizer"""
    query = {} if user.get("role") == "admin" else {"organizer_id": user["id"]}
    
    events = await db.events.find(query, {"_id": 0}).to_list(100)
    
    total_revenue = 0
    total_tickets_sold = 0
    total_tickets_available = 0
    events_stats = []
    
    for event in events:
        event_revenue = 0
        event_sold = 0
        event_total = 0
        
        for tt in event.get("ticket_types", []):
            sold = tt.get("sold", 0)
            event_sold += sold
            event_total += tt["quantity"]
            event_revenue += sold * tt["price"]
        
        total_revenue += event_revenue
        total_tickets_sold += event_sold
        total_tickets_available += event_total
        
        events_stats.append({
            "id": event["id"],
            "title": event["title"],
            "date": event["date"],
            "sold": event_sold,
            "total": event_total,
            "revenue": event_revenue,
            "percentage": int(event_sold / event_total * 100) if event_total > 0 else 0
        })
    
    promo_query = {} if user.get("role") == "admin" else {"organizer_id": user["id"]}
    promo_codes = await db.promo_codes.find(promo_query, {"_id": 0}).to_list(100)
    
    promo_stats = []
    for promo in promo_codes:
        promo_stats.append({
            "code": promo["code"],
            "uses": promo["uses"],
            "max_uses": promo["max_uses"],
            "total_sales": promo.get("total_sales", 0)
        })
    
    commission_rate = await _commission_rate(user)
    commission = int(total_revenue * commission_rate / 100)

    return {
        "total_revenue": total_revenue,
        "commission_rate": commission_rate,
        "commission": commission,
        "net_revenue": total_revenue - commission,
        "total_tickets_sold": total_tickets_sold,
        "total_tickets_available": total_tickets_available,
        "events_count": len(events),
        "events": events_stats,
        "promo_codes": promo_stats
    }


@router.get("/sales-chart")
async def get_sales_chart(
    days: int = Query(7, ge=1, le=90),
    user: dict = Depends(get_organizer_user),
):
    """Confirmed ticket sales per day in Djibouti time, oldest first, empty days included."""
    tickets = await db.tickets.find(
        {"event_id": {"$in": await _own_event_ids(user)},
         "status": {"$in": ["valid", "used"]}},
        {"_id": 0, "price": 1, "created_at": 1},
    ).to_list(50000)

    djibouti = timezone(timedelta(hours=3))
    today = datetime.now(djibouti).date()
    buckets = {
        (today - timedelta(days=offset)).isoformat(): {"revenue": 0, "tickets": 0}
        for offset in range(days - 1, -1, -1)
    }
    for ticket in tickets:
        try:
            created = datetime.fromisoformat(ticket["created_at"])
        except (KeyError, TypeError, ValueError):
            continue
        bucket = buckets.get(created.astimezone(djibouti).date().isoformat())
        if bucket:
            bucket["revenue"] += int(ticket.get("price") or 0)
            bucket["tickets"] += 1
    return {"days": days, "data": [{"date": day, **values} for day, values in buckets.items()]}


# ============== PARTICIPANTS ==============

async def _participants(user: dict, event_id: Optional[str]) -> list:
    """People holding a confirmed ticket for this organizer's events."""
    event_ids = await _own_event_ids(user)
    if event_id:
        # Narrow the organizer's own list; never trust the id on its own.
        event_ids = [own for own in event_ids if own == event_id]
    tickets = await db.tickets.find(
        {"event_id": {"$in": event_ids}, "status": {"$in": ["valid", "used"]}}, {"_id": 0}
    ).sort("created_at", -1).to_list(10000)
    buyers = await db.users.find(
        {"id": {"$in": list({ticket["user_id"] for ticket in tickets})}},
        {"_id": 0, "id": 1, "full_name": 1, "email": 1, "phone": 1},
    ).to_list(10000)
    buyers = {buyer["id"]: buyer for buyer in buyers}
    people = []
    for ticket in tickets:
        buyer = buyers.get(ticket["user_id"], {})
        people.append({
            "ticket_id": ticket["id"],
            "event_id": ticket["event_id"],
            "event_title": ticket["event_title"],
            "event_date": ticket["event_date"],
            "ticket_type": ticket.get("ticket_type", "Standard"),
            "price": ticket["price"],
            "status": ticket["status"],
            "purchased_at": ticket["created_at"],
            "buyer_name": ticket.get("passenger_name") or buyer.get("full_name") or "Inconnu",
            "buyer_email": buyer.get("email"),
            "buyer_phone": ticket.get("passenger_phone") or buyer.get("phone"),
        })
    return people


@router.get("/participants")
async def get_participants(
    event_id: Optional[str] = None,
    search: Optional[str] = None,
    user: dict = Depends(get_organizer_user),
):
    """Guest list across the organizer's events"""
    people = await _participants(user, event_id)
    if search:
        needle = search.strip().lower()
        people = [
            person for person in people
            if any(needle in (person[field] or "").lower()
                   for field in ("buyer_name", "buyer_email", "buyer_phone", "event_title"))
        ]
    return {"total": len(people), "participants": people}


def _csv_cell(value) -> str:
    """Buyers type their own name: do not let a spreadsheet run it as a formula."""
    text = "" if value is None else str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


@router.get("/participants/export")
async def export_participants(
    event_id: Optional[str] = None,
    user: dict = Depends(get_organizer_user),
):
    """Guest list as CSV"""
    output = io.StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(["Nom", "E-mail", "Téléphone", "Événement", "Date", "Billet", "Prix (DJF)", "Statut", "Acheté le"])
    for person in await _participants(user, event_id):
        writer.writerow([_csv_cell(cell) for cell in (
            person["buyer_name"], person["buyer_email"], person["buyer_phone"],
            person["event_title"], person["event_date"], person["ticket_type"], person["price"],
            "Utilisé" if person["status"] == "used" else "Valide", person["purchased_at"][:10],
        )])
    # The byte order mark is what makes Excel read the accents correctly.
    return Response(
        content="\ufeff" + output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=participants.csv"},
    )


# ============== FINANCES ==============

@router.get("/finances")
async def get_finances(user: dict = Depends(get_organizer_user)):
    """
    What the organizer is owed. Only money that was really collected counts:
    paid tickets, for the amount left after any promo code.
    """
    tickets = await db.tickets.find(
        {"event_id": {"$in": await _own_event_ids(user)}, "status": {"$in": ["valid", "used"]}},
        {"_id": 0, "price": 1, "amount_paid": 1, "payment_status": 1},
    ).to_list(100000)
    collected = {"paid", "simulated"} if ALLOW_SIMULATED_PAYMENTS else {"paid"}
    total_revenue = sum(
        int(ticket.get("amount_paid", ticket.get("price")) or 0)
        for ticket in tickets if ticket.get("payment_status") in collected
    )
    commission_rate = await _commission_rate(user)
    commission = int(total_revenue * commission_rate / 100)

    query = {} if user.get("role") == "admin" else {"organizer_id": user["id"]}
    withdrawals = await db.payouts.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    # Requests made before the March 2026 split of the API live in their own collection.
    withdrawals += await db.withdrawals.find(query, {"_id": 0}).to_list(1000)
    withdrawn = sum(item["amount"] for item in withdrawals if item["status"] == "completed")
    pending = sum(item["amount"] for item in withdrawals if item["status"] in ("pending", "processing"))
    settings = await db.settings.find_one({"type": "platform"}, {"_id": 0}) or {}

    return {
        "total_revenue": total_revenue,
        "commission": commission,
        "commission_rate": commission_rate,
        "net_revenue": total_revenue - commission,
        "total_withdrawn": withdrawn,
        "pending_withdrawals": pending,
        "available_balance": max(0, total_revenue - commission - withdrawn - pending),
        "min_withdrawal": int(settings.get("min_withdrawal", 1000)),
        "withdrawals": withdrawals,
    }


class WithdrawalRequest(BaseModel):
    amount: int = Field(gt=0)
    payment_method: Literal["dmoney", "waafi", "bank_transfer"]
    account_info: str = Field(min_length=6, max_length=80)


@router.post("/withdrawals")
async def request_withdrawal(data: WithdrawalRequest, user: dict = Depends(get_organizer_user)):
    """Ask for a payout. An administrator checks it and transfers the money by hand."""
    finances = await get_finances(user)
    if data.amount < finances["min_withdrawal"]:
        raise HTTPException(status_code=400, detail=f"Retrait minimum : {finances['min_withdrawal']} DJF")
    if data.amount > finances["available_balance"]:
        raise HTTPException(
            status_code=400,
            detail=f"Solde insuffisant. Disponible : {finances['available_balance']} DJF",
        )
    payout_id = str(uuid.uuid4())
    await db.payouts.insert_one({
        "id": payout_id,
        "organizer_id": user["id"],
        "organizer_name": user.get("company_name") or user.get("full_name", ""),
        "amount": data.amount,
        "payment_method": data.payment_method,
        "account_info": data.account_info.strip(),
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "processed_at": None,
    })
    return {"message": "Demande de retrait enregistrée", "withdrawal_id": payout_id, "status": "pending"}


@router.get("/events")
async def get_organizer_events(user: dict = Depends(get_organizer_user)):
    """Get all events for organizer - each organizer sees ONLY their own events"""
    if user.get("role") == "admin":
        query = {}
    else:
        query = {"organizer_id": user["id"]}
    
    events = await db.events.find(query, {"_id": 0}).to_list(100)
    
    result = []
    for event in events:
        total = sum(tt["quantity"] for tt in event.get("ticket_types", []))
        sold = sum(tt.get("sold", 0) for tt in event.get("ticket_types", []))
        result.append({
            **event,
            "total_tickets": total,
            "sold_tickets": sold,
            "available_tickets": total - sold
        })
    
    return result


@router.get("/events/{event_id}/entry-stats")
async def get_event_entry_stats(event_id: str, organizer: dict = Depends(get_organizer_user)):
    """Get real-time entry statistics for an event"""
    event = await db.events.find_one({"id": event_id, "organizer_id": organizer["id"]})
    if not event:
        raise HTTPException(status_code=404, detail="Événement non trouvé")
    
    total_tickets = await db.tickets.count_documents({"event_id": event_id})
    used_tickets = await db.tickets.count_documents({"event_id": event_id, "status": "used"})
    valid_tickets = await db.tickets.count_documents({"event_id": event_id, "status": "valid"})
    
    recent_scans = await db.scan_logs.find(
        {"event_id": event_id, "status": "valid"},
        {"_id": 0}
    ).sort("scanned_at", -1).to_list(10)
    
    return {
        "event_id": event_id,
        "event_title": event["title"],
        "total_tickets": total_tickets,
        "entries": used_tickets,
        "remaining": valid_tickets,
        "entry_rate": round((used_tickets / total_tickets * 100) if total_tickets > 0 else 0, 1),
        "recent_entries": recent_scans
    }


@router.get("/events/{event_id}/live-dashboard")
async def get_live_event_dashboard(event_id: str, organizer: dict = Depends(get_organizer_user)):
    """Get comprehensive real-time dashboard data for an event"""
    event = await db.events.find_one({"id": event_id, "organizer_id": organizer["id"]})
    if not event:
        raise HTTPException(status_code=404, detail="Événement non trouvé")
    
    total_tickets = await db.tickets.count_documents({"event_id": event_id})
    used_tickets = await db.tickets.count_documents({"event_id": event_id, "status": "used"})
    valid_tickets = await db.tickets.count_documents({"event_id": event_id, "status": "valid"})
    
    ticket_types = await db.tickets.aggregate([
        {"$match": {"event_id": event_id}},
        {"$group": {
            "_id": "$ticket_type",
            "total": {"$sum": 1},
            "scanned": {"$sum": {"$cond": [{"$eq": ["$status", "used"]}, 1, 0]}}
        }}
    ]).to_list(100)
    
    type_breakdown = [
        {
            "type": t["_id"] or "Standard",
            "total": t["total"],
            "scanned": t["scanned"],
            "remaining": t["total"] - t["scanned"]
        }
        for t in ticket_types
    ]
    
    now = datetime.now(timezone.utc)
    hourly_data = []
    for i in range(12):
        hour_start = now - timedelta(hours=11-i)
        hour_end = hour_start + timedelta(hours=1)
        
        count = await db.scan_logs.count_documents({
            "event_id": event_id,
            "status": "valid",
            "scanned_at": {
                "$gte": hour_start.isoformat(),
                "$lt": hour_end.isoformat()
            }
        })
        
        hourly_data.append({
            "hour": hour_start.strftime("%H:00"),
            "entries": count
        })
    
    recent_entries = await db.scan_logs.find(
        {"event_id": event_id, "status": "valid"},
        {"_id": 0, "staff_name": 1, "client_name": 1, "ticket_type": 1, "scanned_at": 1}
    ).sort("scanned_at", -1).to_list(20)
    
    duplicate_alerts = await db.scan_logs.find(
        {"event_id": event_id, "status": "already_scanned"},
        {"_id": 0}
    ).sort("scanned_at", -1).to_list(10)
    
    staff_stats = await db.scan_logs.aggregate([
        {"$match": {"event_id": event_id, "status": "valid"}},
        {"$group": {
            "_id": {"staff_id": "$staff_id", "staff_name": "$staff_name"},
            "scan_count": {"$sum": 1}
        }},
        {"$sort": {"scan_count": -1}}
    ]).to_list(20)
    
    staff_performance = [
        {"staff_name": s["_id"]["staff_name"], "scans": s["scan_count"]}
        for s in staff_stats
    ]
    
    entries_last_10min = await db.scan_logs.count_documents({
        "event_id": event_id,
        "status": "valid",
        "scanned_at": {"$gte": (now - timedelta(minutes=10)).isoformat()}
    })
    entry_rate_per_min = round(entries_last_10min / 10, 1)
    
    return {
        "event": {
            "id": event_id,
            "title": event["title"],
            "date": event.get("date"),
            "time": event.get("time"),
            "venue": event.get("venue")
        },
        "stats": {
            "total_tickets": total_tickets,
            "entries": used_tickets,
            "remaining": valid_tickets,
            "entry_rate_percent": round((used_tickets / total_tickets * 100) if total_tickets > 0 else 0, 1),
            "entry_rate_per_min": entry_rate_per_min
        },
        "type_breakdown": type_breakdown,
        "hourly_entries": hourly_data,
        "recent_entries": recent_entries,
        "duplicate_alerts": duplicate_alerts,
        "alert_count": len(duplicate_alerts),
        "staff_performance": staff_performance,
        "last_updated": now.isoformat()
    }


@router.get("/events/{event_id}/guestlist")
async def get_event_guestlist(event_id: str, organizer: dict = Depends(get_organizer_user)):
    """Get guestlist for event with export data"""
    event = await db.events.find_one({"id": event_id, "organizer_id": organizer["id"]})
    if not event:
        raise HTTPException(status_code=404, detail="Événement non trouvé")
    
    tickets = await db.tickets.find(
        {"event_id": event_id},
        {"_id": 0}
    ).to_list(10000)
    
    guests = []
    for ticket in tickets:
        user = await db.users.find_one({"id": ticket.get("user_id")}, {"_id": 0, "full_name": 1, "phone": 1, "email": 1})
        guests.append({
            "ticket_id": ticket["id"],
            "ticket_type": ticket.get("ticket_type", "Standard"),
            "name": ticket.get("passenger_name") or (user.get("full_name") if user else "Inconnu"),
            "phone": ticket.get("passenger_phone") or (user.get("phone") if user else ""),
            "email": user.get("email") if user else "",
            "status": ticket["status"],
            "price": ticket["price"],
            "purchased_at": ticket["created_at"],
            "scanned_at": ticket.get("scanned_at"),
            "scanned_by": ticket.get("scanned_by_name")
        })
    
    return {
        "event_id": event_id,
        "event_title": event["title"],
        "total_guests": len(guests),
        "guests": guests
    }


# ============== IMAGE UPLOAD ==============

if MULTIPART_AVAILABLE:
    @router.post("/events/upload-image")
    async def upload_event_image(file: UploadFile = File(...), organizer: dict = Depends(get_organizer_user)):
        """Upload an image for an event"""
        if not file.content_type.startswith('image/'):
            raise HTTPException(status_code=400, detail="Le fichier doit être une image")

        content = await file.read()
        if len(content) > 5 * 1024 * 1024:
            raise HTTPException(status_code=400, detail="L'image ne doit pas dépasser 5MB")

        ext = file.filename.split('.')[-1] if '.' in file.filename else 'jpg'
        filename = f"{uuid.uuid4()}.{ext}"

        file_path = UPLOAD_DIR / filename
        with open(file_path, 'wb') as f:
            f.write(content)

        image_url = f"/uploads/{filename}"

        return {
            "message": "Image envoyée avec succès",
            "image_url": image_url,
            "filename": filename
        }
else:
    @router.post("/events/upload-image")
    async def upload_event_image_unavailable(organizer: dict = Depends(get_organizer_user)):
        raise HTTPException(
            status_code=503,
            detail="Upload d'image indisponible localement: python-multipart n'est pas installé",
        )
