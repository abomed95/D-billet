"""
Staff routes (Event Staff Management & Scanning)
"""
from fastapi import APIRouter, HTTPException, Depends
from datetime import datetime, timezone, timedelta
from typing import Optional, List
import logging
import uuid

from config import db
from routes.transport import DJIBOUTI_TZ
from models import (
    BatchScanRequest,
    StaffCreate, StaffUpdate, StaffLogin, StaffResponse, StaffTokenResponse,
    ScanRequest
)
from services.train_schedule import train_heading
from services import (
    boarding_place,
    departure_key,
    find_pass,
    find_staff,
    find_vehicles,
    holder_of,
    parse_qr_payload,
    rate_limited,
    staff_services,
    staff_username_taken,
    ticket_public_key,
    verify_password, hash_password, create_staff_token,
    generate_staff_password, get_current_staff, get_organizer_user
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["Staff"])


def _local_time(stamp: Optional[str]) -> str:
    """Stored in UTC, read by an agent standing in Djibouti."""
    try:
        moment = datetime.fromisoformat(stamp).astimezone(DJIBOUTI_TZ)
    except (TypeError, ValueError):
        return "heure inconnue"
    return moment.strftime("%d/%m/%Y %H:%M")



NOT_ASSIGNED = "Vous n'êtes pas affecté à ce contrôle"


def _elsewhere(staff: dict) -> str:
    return "Billet pour un autre " + ("départ" if staff.get("is_transport") else "événement")


# ============== STAFF AUTH ==============

def _staff_response(staff: dict) -> StaffResponse:
    services = staff_services(staff)
    return StaffResponse(
        id=staff["id"],
        organizer_id=staff.get("organizer_id"),
        username=staff["username"],
        full_name=staff["full_name"],
        assigned_events=staff.get("assigned_events", []),
        transport_type=("both" if len(services) > 1 else services[0]) if services else None,
        active=staff.get("active", True),
        created_at=staff.get("created_at", ""),
    )


@router.post(
    "/staff/login",
    response_model=StaffTokenResponse,
    dependencies=[Depends(rate_limited("staff-login", max_calls=10, period_seconds=60))],
)
async def staff_login(data: StaffLogin):
    """Sign in an event or transport agent - returns a JWT valid for 24h."""
    username = data.username.strip()
    # Transport organizers' agents are stored in lower case.
    matches = await find_staff({"username": {"$in": list({username, username.lower()})}})
    # The same name may already exist on both sides: the password decides.
    staff = next((m for m in matches if verify_password(data.password, m["password_hash"])), None)
    if not staff:
        raise HTTPException(status_code=401, detail="Identifiant ou mot de passe incorrect")
    if not staff.get("active", True):
        raise HTTPException(status_code=403, detail="Compte désactivé par l'organisateur")

    return StaffTokenResponse(
        access_token=create_staff_token({"sub": staff["id"]}),
        staff=_staff_response(staff),
    )


@router.get("/staff/me")
async def get_staff_me(staff: dict = Depends(get_current_staff)):
    """Get current staff member info"""
    return _staff_response(staff)


# ============== WHAT AN AGENT MAY CONTROL ==============
# Event staff control the events assigned to them. Transport agents control the
# departures of their service, named by the same key as the seat counters
# ("train:2026-12-23", "ferry:2026-12-24:obock:retour"). The key travels in the
# `event_id` field, so devices handle both the same way, offline included.

def _departure_of(ticket: dict) -> str:
    return departure_key(
        ticket.get("type") or "", ticket.get("event_date") or "",
        ticket.get("destination") or "", ticket.get("trip_type") or "",
    )


def _may_control(staff: dict, event_id: str) -> bool:
    if staff.get("is_transport"):
        return event_id.split(":")[0] in staff_services(staff) and ":" in event_id
    return event_id in staff.get("assigned_events", [])


def _belongs_to(ticket: dict, event_id: str, staff: dict) -> bool:
    if staff.get("is_transport"):
        return _departure_of(ticket) == event_id
    return ticket.get("event_id") == event_id


def _trip_title(ticket: dict) -> str:
    if ticket.get("type") == "ferry":
        ends = ["Djibouti", ticket.get("destination") or ""]
        return "Ferry " + " → ".join(ends if ticket.get("trip_type") != "retour" else ends[::-1])
    return ticket.get("event_title") or ""


def _departure_title(ticket: dict) -> str:
    """The day's train carries several stretches: name the train, not one of them."""
    if ticket.get("type") == "train":
        return train_heading(ticket["event_date"])
    return _trip_title(ticket)


async def _upcoming_departures(staff: dict) -> list:
    """Departures with confirmed tickets, from today to a week ahead."""
    today = datetime.now(DJIBOUTI_TZ).date()
    dates = [(today + timedelta(days=n)).isoformat() for n in range(8)]
    tickets = await db.tickets.find(
        {
            "type": {"$in": staff_services(staff)},
            "event_date": {"$in": dates},
            "status": {"$in": ["valid", "used"]},
        },
        {"_id": 0, "type": 1, "event_title": 1, "event_date": 1, "event_time": 1,
         "event_venue": 1, "destination": 1, "trip_type": 1, "status": 1},
    ).to_list(None)
    if "ferry" in staff_services(staff):
        tickets += await find_vehicles({"date": {"$in": dates}, "status": {"$in": ["valid", "used"]}})

    departures = {}
    for ticket in tickets:
        entry = departures.setdefault(_departure_of(ticket), {
            "id": _departure_of(ticket),
            "title": _departure_title(ticket),
            "date": ticket["event_date"],
            "time": ticket.get("event_time") or "",
            "venue": boarding_place(ticket),
            "total_tickets": 0,
            "scanned_tickets": 0,
        })
        if (ticket.get("event_time") or "") < entry["time"]:  # a train starts at its first station
            entry["time"], entry["venue"] = ticket.get("event_time") or "", boarding_place(ticket)
        entry["total_tickets"] += 1
        entry["scanned_tickets"] += ticket["status"] == "used"
    return sorted(departures.values(), key=lambda d: (d["date"], d["time"], d["id"]))


@router.get("/staff/events")
async def get_staff_events(staff: dict = Depends(get_current_staff)):
    """Events assigned to this agent, or the departures of a transport agent."""
    if staff.get("is_transport"):
        return await _upcoming_departures(staff)

    assigned_ids = staff.get("assigned_events", [])
    
    if not assigned_ids:
        return []
    
    events = await db.events.find(
        {"id": {"$in": assigned_ids}},
        {"_id": 0, "id": 1, "title": 1, "date": 1, "time": 1, "venue": 1, "image_url": 1}
    ).to_list(100)
    
    for event in events:
        total_tickets = await db.tickets.count_documents({"event_id": event["id"]})
        scanned_tickets = await db.tickets.count_documents({
            "event_id": event["id"],
            "status": "used"
        })
        event["total_tickets"] = total_tickets
        event["scanned_tickets"] = scanned_tickets
    
    return events


# ============== OFFLINE CONTROL ==============
# Tickets are checked on the train and the ferry, where there is no network, so
# the controller device has to decide on its own. These two endpoints bracket
# that: one hands the device everything it needs before departure, the other
# takes back what it recorded once a connection returns.


@router.get("/staff/manifest/{event_id}")
async def staff_manifest(
    event_id: str,
    date: str | None = None,
    staff: dict = Depends(get_current_staff),
):
    """
    Everything a controller device needs to check tickets offline.

    Call it while still connected. The device stores the result and can then
    verify, with no network: the QR signature (against `public_key`), that the
    ticket belongs to this event or trip, and whether it was already used
    before the device went offline.

    `date` narrows a ferry or train manifest to one departure; event tickets do
    not need it.

    Holder names are only included where the ticket itself carries one, which is
    the transport case where the name is checked against an ID. Event tickets
    keep the buyer's name on the server: a manifest sits on a phone, so it
    should hold no more than the check actually requires.
    """
    if not _may_control(staff, event_id):
        raise HTTPException(status_code=403, detail=NOT_ASSIGNED)

    if staff.get("is_transport"):
        service, date = event_id.split(":")[:2]
        scope = {"type": service, "event_date": date}
    else:
        scope = {"event_id": event_id}

    query: dict = {
        **scope,
        # `used` is included so a device knows what was already scanned before
        # it lost the network, instead of waving through a second entry.
        "status": {"$in": ["valid", "used"]},
    }
    if date:
        query["event_date"] = date

    tickets = await db.tickets.find(
        query,
        {
            "_id": 0,
            "id": 1,
            "ticket_type": 1,
            "status": 1,
            "passenger_name": 1,
            "event_id": 1,
            "event_title": 1,
            "event_date": 1,
            "type": 1,
            "destination": 1,
            "trip_type": 1,
        },
    ).to_list(50000)
    # Going out and coming back share a date: keep the chosen departure only.
    if staff.get("is_transport") and service == "ferry":
        tickets += await find_vehicles({"date": date, "status": query["status"]})
    tickets = [t for t in tickets if _belongs_to(t, event_id, staff)]

    entries = [
        {
            "ticket_id": ticket["id"],
            "ticket_type": ticket.get("ticket_type", "Standard"),
            "status": ticket.get("status", "valid"),
            **({"holder": holder_of(ticket)} if holder_of(ticket) else {}),
        }
        for ticket in tickets
    ]

    first = tickets[0] if tickets else {}
    return {
        "event_id": event_id,
        "event_title": (
            _departure_title(first) if staff.get("is_transport") else first.get("event_title", "")
        ),
        "date": date or first.get("event_date", ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        # Lets the device verify signatures without a second round trip.
        "public_key": ticket_public_key(),
        "count": len(entries),
        "tickets": entries,
    }


@router.post("/staff/scans/batch")
async def staff_scans_batch(
    data: BatchScanRequest,
    staff: dict = Depends(get_current_staff),
):
    """
    Take back the scans a device recorded offline.

    Idempotent on `scan_id`: re-sending a queue that was already accepted
    records nothing twice, so a device may safely retry after a dropped
    connection.

    Per scan, `status` is one of:
      recorded   - the ticket was valid and is now marked used
      duplicate  - this exact scan was already synced, nothing changed
      conflict   - the ticket had already been used, by another device or agent
      wrong_event, invalid, not_found, forbidden
    """
    results = []
    now = datetime.now(timezone.utc).isoformat()

    for scan in data.scans:
        def outcome(status: str, message: str, **extra):
            return {"scan_id": scan.scan_id, "ticket_id": scan.ticket_id,
                    "status": status, "message": message, **extra}

        if not _may_control(staff, scan.event_id):
            results.append(outcome("forbidden", NOT_ASSIGNED))
            continue

        # Already synced? Report what it did the first time and move on.
        existing = await db.scan_logs.find_one({"scan_id": scan.scan_id}, {"_id": 0})
        if existing:
            results.append(outcome(
                "duplicate",
                "Scan déjà synchronisé",
                first_status=existing.get("status"),
            ))
            continue

        ticket, collection = await find_pass(scan.ticket_id)
        if not ticket:
            results.append(outcome("not_found", "Billet inconnu"))
            await _record_offline_scan(scan, staff, ticket, "not_found", now)
            continue

        if not _belongs_to(ticket, scan.event_id, staff):
            results.append(outcome("wrong_event", _elsewhere(staff)))
            await _record_offline_scan(scan, staff, ticket, "wrong_event", now)
            continue

        if ticket.get("status") not in ("valid", "used"):
            message = (
                "Billet non payé" if ticket.get("status") == "pending"
                else "Billet annulé" if ticket.get("status") == "cancelled"
                else "Billet invalide"
            )
            results.append(outcome("invalid", message))
            await _record_offline_scan(scan, staff, ticket, "invalid", now)
            continue

        # Claim the ticket only while it is still valid. Two devices syncing the
        # same ticket at the same time must not both come back "recorded": the
        # loser of this conditional update is reported as a conflict.
        claimed = await collection.update_one(
            {"id": scan.ticket_id, "status": "valid"},
            {"$set": {
                "status": "used",
                "scanned_at": scan.scanned_at,
                "scanned_by": staff["id"],
                "scanned_by_name": staff["full_name"],
                "scanned_by_device": scan.device_id,
                "synced_at": now,
            }},
        )

        if claimed.matched_count == 1:
            results.append(outcome("recorded", "Scan enregistré"))
            await _record_offline_scan(scan, staff, ticket, "valid", now)
            continue

        # Someone got there first.
        current = (await find_pass(scan.ticket_id))[0] or {}
        other_device = current.get("scanned_by_device")
        same_device = other_device == scan.device_id
        results.append(outcome(
            "duplicate" if same_device else "conflict",
            "Scan déjà enregistré par cet appareil" if same_device
            else "ALERTE: billet déjà scanné sur un autre appareil",
            first_scanned_at=current.get("scanned_at"),
            first_scanned_by=current.get("scanned_by_name"),
            first_device=other_device,
        ))
        await _record_offline_scan(
            scan, staff, current,
            "already_scanned" if not same_device else "duplicate",
            now,
        )

    counts: dict = {}
    for result in results:
        counts[result["status"]] = counts.get(result["status"], 0) + 1

    return {"synced": len(results), "counts": counts, "results": results}


async def _record_offline_scan(scan, staff: dict, ticket: dict | None, status: str, now: str):
    """Write the scan log for one synced offline scan, keyed by scan_id."""
    try:
        await db.scan_logs.insert_one({
            "id": str(uuid.uuid4()),
            "scan_id": scan.scan_id,
            "staff_id": staff["id"],
            "staff_name": staff["full_name"],
            "event_id": scan.event_id,
            "ticket_id": scan.ticket_id,
            "device_id": scan.device_id,
            "offline": True,
            "qr_code": "",
            "event_title": (ticket or {}).get("event_title", ""),
            "client_name": holder_of(ticket or {}),
            "ticket_type": (ticket or {}).get("ticket_type", ""),
            "status": status,
            "message": "Synchronisé depuis un appareil hors ligne",
            "scanned_at": scan.scanned_at,
            "synced_at": now,
        })
    except Exception as exc:  # noqa: BLE001
        # The unique index on scan_id rejects a replay that slipped past the
        # lookup above; that is the idempotency guarantee doing its job.
        logger.info("Offline scan %s already recorded: %s", scan.scan_id, exc)


@router.post("/staff/scan")
async def staff_scan_ticket(data: ScanRequest, staff: dict = Depends(get_current_staff)):
    """Scan a ticket QR code - returns validation result"""
    if not _may_control(staff, data.event_id):
        raise HTTPException(status_code=403, detail=NOT_ASSIGNED)
    
    claims = parse_qr_payload(data.qr_code)
    if claims["signed"] and not claims["valid_signature"]:
        # Forged QR: never look it up, and never mark anything as used.
        raise HTTPException(status_code=400, detail="Billet non authentique")

    # Match on the ticket id carried by the QR; fall back to the stored payload
    # so tickets issued before signing keep scanning.
    ticket, collection = None, db.tickets
    if claims["ticket_id"]:
        ticket, collection = await find_pass(claims["ticket_id"])
    if not ticket:
        ticket = await db.tickets.find_one({"qr_code_data": data.qr_code}, {"_id": 0})
        collection = db.tickets
    
    scan_log = {
        "id": str(uuid.uuid4()),
        "staff_id": staff["id"],
        "staff_name": staff["full_name"],
        "event_id": data.event_id,
        "qr_code": data.qr_code,
        "scanned_at": datetime.now(timezone.utc).isoformat()
    }
    
    if not ticket:
        scan_log.update({
            "ticket_id": None,
            "event_title": "",
            "client_name": "",
            "ticket_type": "",
            "status": "invalid",
            "message": "QR code invalide - Billet non trouvé"
        })
        await db.scan_logs.insert_one(scan_log)
        return {
            "status": "invalid",
            "message": "QR code invalide",
            "details": "Ce billet n'existe pas dans le système",
            "vibration": "error"
        }
    
    if not _belongs_to(ticket, data.event_id, staff):
        scan_log.update({
            "ticket_id": ticket["id"],
            "event_title": ticket.get("event_title", ""),
            "client_name": holder_of(ticket),
            "ticket_type": ticket.get("ticket_type", ""),
            "status": "invalid",
            "message": _elsewhere(staff)
        })
        await db.scan_logs.insert_one(scan_log)
        return {
            "status": "invalid",
            "message": "Mauvais départ" if staff.get("is_transport") else "Mauvais événement",
            "details": f"Ce billet est pour : {_trip_title(ticket)}, {ticket.get('event_date', '')}",
            "vibration": "error"
        }
    
    if ticket.get("status") == "used":
        first_scan_time = _local_time(ticket.get("scanned_at") or ticket.get("used_at"))
        first_scanner = ticket.get("scanned_by_name", "Agent inconnu")
        
        scan_log.update({
            "ticket_id": ticket["id"],
            "event_title": ticket.get("event_title", ""),
            "client_name": holder_of(ticket) or ticket.get("user_name", ""),
            "ticket_type": ticket.get("ticket_type", ""),
            "status": "already_scanned",
            "message": f"Déjà scanné le {first_scan_time} par {first_scanner}"
        })
        await db.scan_logs.insert_one(scan_log)
        return {
            "status": "already_scanned",
            "message": "ALERTE: Billet déjà utilisé !",
            "details": f"Scanné le {first_scan_time}",
            "scanned_by": first_scanner,
            "client_name": holder_of(ticket) or ticket.get("user_name", "Client"),
            "ticket_type": ticket.get("ticket_type", "Standard"),
            "vibration": "warning"
        }
    
    if ticket.get("status") != "valid":
        message = (
            "Billet non payé" if ticket.get("status") == "pending"
            else "Billet annulé" if ticket.get("status") == "cancelled"
            else "Billet invalide"
        )
        scan_log.update({
            "ticket_id": ticket["id"],
            "event_title": ticket.get("event_title", ""),
            "client_name": holder_of(ticket) or ticket.get("user_name", ""),
            "ticket_type": ticket.get("ticket_type", ""),
            "status": "invalid",
            "message": message,
        })
        await db.scan_logs.insert_one(scan_log)
        return {
            "status": "invalid",
            "message": message,
            "details": "Ce billet n'est pas valide pour l'entrée",
            "vibration": "error"
        }

    # Conditional on "valid": two agents scanning the same ticket at the same
    # moment must not both let someone in.
    claimed = await collection.update_one(
        {"id": ticket["id"], "status": "valid"},
        {"$set": {
            "status": "used",
            "scanned_at": datetime.now(timezone.utc).isoformat(),
            "scanned_by": staff["id"],
            "scanned_by_name": staff["full_name"]
        }}
    )
    if claimed.matched_count != 1:
        scan_log.update({
            "ticket_id": ticket["id"],
            "event_title": ticket.get("event_title", ""),
            "client_name": holder_of(ticket),
            "ticket_type": ticket.get("ticket_type", ""),
            "status": "already_scanned",
            "message": "Déjà scanné à l'instant par un autre agent",
        })
        await db.scan_logs.insert_one(scan_log)
        return {
            "status": "already_scanned",
            "message": "ALERTE: Billet déjà utilisé !",
            "details": "Scanné à l'instant par un autre agent",
            "vibration": "warning",
        }

    client_name = holder_of(ticket)
    if not client_name:
        user = await db.users.find_one({"id": ticket.get("user_id")}, {"full_name": 1})
        client_name = user.get("full_name", "Client") if user else "Client"
    
    scan_log.update({
        "ticket_id": ticket["id"],
        "event_title": ticket.get("event_title", ""),
        "client_name": client_name,
        "ticket_type": ticket.get("ticket_type", "Standard"),
        "status": "valid",
        "message": "Billet validé avec succès"
    })
    await db.scan_logs.insert_one(scan_log)
    
    return {
        "status": "valid",
        "message": "Billet Valide",
        "client_name": client_name,
        "ticket_type": ticket.get("ticket_type", "Standard"),
        "event_title": ticket.get("event_title", ""),
        "vibration": "success"
    }


# ============== ORGANIZER STAFF MANAGEMENT ==============

@router.get("/organizer/staff")
async def get_organizer_staff(organizer: dict = Depends(get_organizer_user)):
    """Get all staff accounts for organizer"""
    staff_list = await db.staff_accounts.find(
        {"organizer_id": organizer["id"]},
        {"_id": 0, "password_hash": 0}
    ).to_list(100)
    
    return staff_list


@router.post("/organizer/staff")
async def create_staff_account(data: StaffCreate, organizer: dict = Depends(get_organizer_user)):
    """Create a new staff account for organizer"""
    username = data.username.strip()
    if await staff_username_taken(username):
        raise HTTPException(status_code=400, detail="Ce nom d'utilisateur est déjà pris")
    
    for event_id in data.assigned_events:
        event = await db.events.find_one({"id": event_id, "organizer_id": organizer["id"]})
        if not event:
            raise HTTPException(status_code=400, detail=f"Événement {event_id} non trouvé ou non autorisé")
    
    password = generate_staff_password()
    
    staff_id = str(uuid.uuid4())
    staff_doc = {
        "id": staff_id,
        "organizer_id": organizer["id"],
        "username": username,
        "password_hash": hash_password(password),
        "full_name": data.full_name,
        "assigned_events": data.assigned_events,
        "active": True,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.staff_accounts.insert_one(staff_doc)
    
    return {
        "id": staff_id,
        "username": username,
        "password": password,
        "full_name": data.full_name,
        "assigned_events": data.assigned_events,
        "active": True,
        "message": "Compte créé ! Notez bien le mot de passe, il ne sera plus affiché."
    }


@router.put("/organizer/staff/{staff_id}")
async def update_staff_account(staff_id: str, data: StaffUpdate, organizer: dict = Depends(get_organizer_user)):
    """Update staff account (assign events, activate/deactivate)"""
    staff = await db.staff_accounts.find_one({"id": staff_id, "organizer_id": organizer["id"]})
    if not staff:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    
    update_data = {}
    
    if data.full_name is not None:
        update_data["full_name"] = data.full_name
    
    if data.assigned_events is not None:
        for event_id in data.assigned_events:
            event = await db.events.find_one({"id": event_id, "organizer_id": organizer["id"]})
            if not event:
                raise HTTPException(status_code=400, detail=f"Événement {event_id} non autorisé")
        update_data["assigned_events"] = data.assigned_events
    
    if data.active is not None:
        update_data["active"] = data.active
    
    if update_data:
        await db.staff_accounts.update_one({"id": staff_id}, {"$set": update_data})
    
    updated = await db.staff_accounts.find_one({"id": staff_id}, {"_id": 0, "password_hash": 0})
    return updated


@router.delete("/organizer/staff/{staff_id}")
async def delete_staff_account(staff_id: str, organizer: dict = Depends(get_organizer_user)):
    """Delete a staff account"""
    result = await db.staff_accounts.delete_one({"id": staff_id, "organizer_id": organizer["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    return {"message": "Compte staff supprimé"}


@router.post("/organizer/staff/{staff_id}/reset-password")
async def reset_staff_password(staff_id: str, organizer: dict = Depends(get_organizer_user)):
    """Reset staff password - generates new password"""
    staff = await db.staff_accounts.find_one({"id": staff_id, "organizer_id": organizer["id"]})
    if not staff:
        raise HTTPException(status_code=404, detail="Compte staff non trouvé")
    
    new_password = generate_staff_password()
    await db.staff_accounts.update_one(
        {"id": staff_id},
        {"$set": {"password_hash": hash_password(new_password)}}
    )
    
    return {
        "message": "Mot de passe réinitialisé",
        "new_password": new_password,
        "username": staff["username"]
    }


@router.get("/organizer/staff/scan-logs")
async def get_scan_logs(
    organizer: dict = Depends(get_organizer_user),
    event_id: Optional[str] = None,
    limit: int = 100
):
    """Get scan logs for organizer's events"""
    events = await db.events.find(
        {"organizer_id": organizer["id"]},
        {"id": 1}
    ).to_list(1000)
    event_ids = [e["id"] for e in events]
    
    query = {"event_id": {"$in": event_ids}}
    if event_id:
        query["event_id"] = event_id
    
    logs = await db.scan_logs.find(query, {"_id": 0}).sort("scanned_at", -1).to_list(limit)
    return logs
