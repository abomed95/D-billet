"""
Tests for train and ferry agents: sign-in, and which tickets they may control.

Self-contained: no server, no MongoDB. Run with:

    pytest backend/tests/test_transport_control.py -v
"""
import asyncio
import os
import sys
import tempfile
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from fastapi.testclient import TestClient

os.environ.setdefault("APP_ENV", "development")
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import config  # noqa: E402
import services.auth as auth_service  # noqa: E402
from localdb import LocalAsyncDatabase  # noqa: E402
from models import (  # noqa: E402
    BatchScanRequest, OfflineScan, ScanRequest, StaffCreate, StaffLogin, TransportStaffCreate,
)
from routes import admin, staff as staff_routes, transport_organizer  # noqa: E402
from services import build_qr_payload, hash_password  # noqa: E402

DAY = (datetime.now(staff_routes.DJIBOUTI_TZ).date() + timedelta(days=1)).isoformat()
OUT, BACK = f"ferry:{DAY}:obock:aller", f"ferry:{DAY}:obock:retour"
TRAIN = f"train:{DAY}"


@pytest.fixture
def db(monkeypatch):
    path = tempfile.NamedTemporaryFile(suffix=".json", delete=False).name
    database = LocalAsyncDatabase(path)
    for module in (config, auth_service, admin, staff_routes, transport_organizer):
        monkeypatch.setattr(module, "db", database)
    asyncio.run(_seed(database))
    yield database
    os.unlink(path)


async def _seed(db):
    def ticket(ticket_id, kind, status="valid", **extra):
        return {
            "id": ticket_id, "type": kind, "event_id": kind, "event_title": f"{kind} trip",
            "event_date": DAY, "event_time": "08:00", "status": status,
            "passenger_name": f"Passager {ticket_id}", "qr_code_data": f"DBILLET-{ticket_id}", **extra,
        }
    for row in (
        ticket("t1", "train"),
        ticket("t2", "train", status="pending"),
        ticket("out", "ferry", destination="Obock", trip_type="aller"),
        ticket("back", "ferry", destination="Obock", trip_type="retour"),
        ticket("show", "event", event_id="e1"),
    ):
        await db.tickets.insert_one(row)
    for name, kind in (("train", "train"), ("ferry", "ferry"), ("both", "both"), ("old", None)):
        await db.transport_staff.insert_one({
            "id": f"s-{name}", "username": name, "full_name": f"Agent {name}", "active": True,
            "password_hash": hash_password("secret"), "created_at": "2026-12-01T00:00:00+00:00",
            **({"transport_type": kind} if kind else {}),
        })


def run(coroutine):
    return asyncio.run(coroutine)


def refused(coroutine, status):
    with pytest.raises(HTTPException) as caught:
        run(coroutine)
    assert caught.value.status_code == status


def login(username, password="secret"):
    return run(staff_routes.staff_login(StaffLogin(username=username, password=password)))


def agent(username):
    """The agent as the API sees it on every request after signing in."""
    token = login(username).access_token
    return run(auth_service.get_current_staff(
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)))


def scan(who, ticket_id, departure):
    return run(staff_routes.staff_scan_ticket(
        ScanRequest(qr_code=f"DBILLET-{ticket_id}", event_id=departure), staff=who))


# ---------- signing in ----------

@pytest.mark.parametrize("name,kind", [
    ("train", "train"), ("ferry", "ferry"), ("both", "both"), ("old", "both")])
def test_transport_agents_sign_in(db, name, kind):
    signed_in = login(name).staff
    assert signed_in.transport_type == kind
    assert run(staff_routes.get_staff_me(agent(name))).id == f"s-{name}"


def test_username_ignores_case_and_spaces(db):
    assert login(" Train ").staff.id == "s-train"


def test_bad_credentials_and_disabled_accounts_are_refused(db):
    refused(staff_routes.staff_login(StaffLogin(username="train", password="no")), 401)
    refused(staff_routes.staff_login(StaffLogin(username="nobody", password="secret")), 401)
    who = login("train").access_token
    run(db.transport_staff.update_one({"id": "s-train"}, {"$set": {"active": False}}))
    refused(staff_routes.staff_login(StaffLogin(username="train", password="secret")), 403)
    refused(auth_service.get_current_staff(
        HTTPAuthorizationCredentials(scheme="Bearer", credentials=who)), 403)


def test_a_name_used_on_both_sides_signs_each_agent_into_their_own_account(db):
    run(db.staff_accounts.insert_one({
        "id": "event-agent", "organizer_id": "o1", "username": "train", "full_name": "Agent salle",
        "password_hash": hash_password("other"), "assigned_events": ["e1"], "active": True,
        "created_at": "2026-12-01T00:00:00+00:00"}))
    assert login("train", "other").staff.id == "event-agent"
    assert login("train", "other").staff.transport_type is None
    assert login("train").staff.id == "s-train"


def test_new_accounts_cannot_reuse_a_name(db):
    boss = {"id": "o1", "role": "admin"}
    refused(staff_routes.create_staff_account(
        StaffCreate(username="ferry", full_name="X"), organizer=boss), 400)
    refused(transport_organizer.create_transport_staff_account(
        "ferry", transport_organizer.TransportOrganizerStaffCreate(username=" FERRY ", full_name="X"),
        user={"id": "o2", "role": "ferry_organizer"}), 400)
    created = run(admin.create_transport_staff(
        TransportStaffCreate(username="Nouveau", full_name="N", transport_type="train"), admin=boss))
    assert login("Nouveau", created["password"]).staff.transport_type == "train"


# ---------- controlling ----------

def test_agents_only_see_departures_of_their_service(db):
    def seen(name):
        return {d["id"]: d["total_tickets"] for d in run(staff_routes.get_staff_events(agent(name)))}
    assert seen("train") == {TRAIN: 1}, "unpaid tickets are not counted"
    assert seen("ferry") == {OUT: 1, BACK: 1}
    assert seen("both") == {TRAIN: 1, OUT: 1, BACK: 1}


def test_a_ticket_boards_once_on_its_own_departure(db):
    who = agent("ferry")
    assert scan(who, "back", OUT)["message"] == "Mauvais départ"
    assert scan(who, "back", BACK)["status"] == "valid"
    assert scan(who, "back", BACK)["status"] == "already_scanned"


def test_unpaid_or_foreign_tickets_do_not_board(db):
    who = agent("train")
    assert scan(who, "t2", TRAIN)["status"] == "invalid"
    assert scan(who, "show", TRAIN)["status"] == "invalid"
    assert run(db.tickets.find_one({"id": "show"}))["status"] == "valid"


@pytest.mark.parametrize("target", [OUT, "e1", "train", "ferry", ""])
def test_a_train_agent_has_no_access_elsewhere(db, target):
    who = agent("train")
    refused(staff_routes.staff_scan_ticket(ScanRequest(qr_code="DBILLET-out", event_id=target), staff=who), 403)
    refused(staff_routes.staff_manifest(target, staff=who), 403)


def test_offline_round_trip_for_one_ferry_departure(db):
    who = agent("ferry")
    manifest = run(staff_routes.staff_manifest(OUT, date=DAY, staff=who))
    assert [(t["ticket_id"], t["holder"]) for t in manifest["tickets"]] == [("out", "Passager out")]
    assert manifest["event_title"] == "Ferry Djibouti → Obock"

    def offline(scan_id, ticket_id, departure):
        return OfflineScan(scan_id=scan_id, ticket_id=ticket_id, event_id=departure,
                           scanned_at=f"{DAY}T05:00:00+00:00", device_id="A")
    batch = BatchScanRequest(scans=[
        offline("1", "out", OUT), offline("2", "back", OUT), offline("3", "t1", TRAIN)])
    result = run(staff_routes.staff_scans_batch(batch, staff=who))
    assert [r["status"] for r in result["results"]] == ["recorded", "wrong_event", "forbidden"]


# ---------- every way to mark a ticket used needs an account ----------

def test_validating_a_ticket_needs_an_account(db):
    from main import app
    client = TestClient(app)
    qr = build_qr_payload("t1", "train", departure=DAY)
    calls = [
        client.post("/api/staff/scan", json={"qr_code": qr, "event_id": TRAIN}),
        client.post("/api/staff/scans/batch", json={"scans": []}),
        client.get(f"/api/staff/manifest/{TRAIN}"),
        client.post("/api/admin/scan", params={"ticket_id": qr}),
        client.post("/api/scanner/validate", params={"qr_data": qr}),
        client.get(f"/api/scanner/check/{qr}"),
    ]
    assert all(call.status_code in (401, 403, 404, 405) for call in calls), [c.status_code for c in calls]
    assert run(db.tickets.find_one({"id": "t1"}))["status"] == "valid"
    # Devices still need the public key.
    assert client.get("/api/scanner/public-key").status_code == 200
