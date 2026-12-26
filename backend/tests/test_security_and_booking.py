"""
Regression tests for the holes found in the December 2026 audit: account
takeover, free tickets, negative quantities, personal data in shared links.

Self-contained: no server, no MongoDB, no gateway. The local JSON backend
stands in for the database and the payment gateway is mocked. Run with:

    pytest backend/tests/test_security_and_booking.py -v
"""
import asyncio
import os
import sys
import tempfile
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

os.environ.setdefault("APP_ENV", "development")
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import config  # noqa: E402
import services.auth as auth_service  # noqa: E402
import services.inventory as inventory  # noqa: E402
import services.payments as payments  # noqa: E402
from localdb import LocalAsyncDatabase  # noqa: E402
from models import CartItemAdd, CheckoutRequest, TrainBookingRequest, UserLogin  # noqa: E402
from routes import admin, auth, cart, content, organizer, partners, tickets, transport  # noqa: E402
from routes import payments as payment_routes  # noqa: E402
from services import hash_password, waafipay  # noqa: E402
from services import clock  # noqa: E402
from services.train_schedule import NAGAD, train_trips  # noqa: E402

USER = {"id": "u1", "role": "user", "phone": None}


@pytest.fixture
def db(monkeypatch):
    path = tempfile.NamedTemporaryFile(suffix=".json", delete=False).name
    database = LocalAsyncDatabase(path)
    for module in (config, auth_service, inventory, payments, payment_routes, admin, auth, cart,
                   content, organizer, partners, tickets, transport):
        monkeypatch.setattr(module, "db", database, raising=False)
    # Train sales are closed by default; most tests need them open.
    asyncio.run(database.settings.insert_one({"type": "transport", "train": {"sales_open": True}}))
    monkeypatch.setattr(waafipay, "is_available", lambda: False)
    monkeypatch.setattr(waafipay, "is_api_configured", lambda: False)
    yield database
    os.unlink(path)


def run(coroutine):
    return asyncio.run(coroutine)


def refused(coroutine, status):
    with pytest.raises(HTTPException) as caught:
        run(coroutine)
    assert caught.value.status_code == status
    return caught.value


def next_day(*, odd=None, weekday=None):
    day = transport._today_in_djibouti() + timedelta(days=1)
    while day.day == 1 or (odd is not None and (day.day % 2 == 1) != odd) or (
        weekday is not None and day.weekday() != weekday
    ):
        day += timedelta(days=1)
    return day.isoformat()


def train_booking(**overrides):
    return TrainBookingRequest(**{
        "date": next_day(odd=False),
        "departure": "Djibouti (Nagad)",
        "arrival": "Ali Sabieh",
        "passengers": [{"full_name": "Test", "phone": "77000000", "passport_or_cni": "X1"}],
        "payment_method": "waafi",
        **overrides,
    })


def ferry_booking(**overrides):
    return transport.FerryBookingRequest(**{
        "date": next_day(weekday=1),  # Tuesday: Tadjoura
        "destination": "Tadjoura",
        "trip_type": "aller",
        "passengers": [{"full_name": "Test", "phone": "77000000", "passport_or_cni": "X1", "age": 30}],
        "payment_method": "waafi",
        **overrides,
    })


# ---------- accounts ----------

async def _admin(db):
    await db.users.insert_one({
        "id": "admin1", "email": "a@b.dj", "phone": "77694812", "full_name": "Admin",
        "role": "admin", "hashed_password": hash_password("s3cret!"),
    })


def test_login_refuses_a_missing_password(db):
    run(_admin(db))
    refused(auth.login(UserLogin(email="a@b.dj")), 400)
    refused(auth.login(UserLogin(email="a@b.dj", password="wrong")), 401)
    assert run(auth.login(UserLogin(email="a@b.dj", password="s3cret!"))).user.id == "admin1"


def test_login_refuses_an_account_without_password(db):
    run(db.users.insert_one({"id": "g", "email": "g@b.dj", "full_name": "G", "role": "user"}))
    refused(auth.login(UserLogin(email="g@b.dj", password="anything")), 401)


def test_guest_session_never_opens_an_existing_account(db):
    run(_admin(db))
    guest = run(auth.create_guest_session(
        auth.GuestCheckoutRequest(phone="77694812", full_name="Intrus")))
    assert guest["user_id"] != "admin1"
    assert guest["full_name"] == "Intrus"
    assert run(db.users.find_one({"id": guest["user_id"]}))["role"] == "guest"


def test_phone_login_is_off_in_production_and_never_privileged(db, monkeypatch):
    run(_admin(db))
    request = auth.PhoneLoginRequest(phone="77694812")
    refused(auth.phone_login(request), 403)
    monkeypatch.setattr(auth, "ALLOW_PASSWORDLESS_PHONE_LOGIN", False)
    refused(auth.phone_login(auth.PhoneLoginRequest(phone="77111111")), 403)


# ---------- payment ----------

def test_no_gateway_in_production_means_no_ticket(db, monkeypatch):
    monkeypatch.setattr(config, "ALLOW_SIMULATED_PAYMENTS", False)
    refused(transport.book_train(train_booking(), USER), 503)
    refused(transport.book_ferry(ferry_booking(), USER), 503)
    assert run(db.tickets.count_documents({})) == 0


def test_simulated_payment_is_labelled_as_such(db):
    result = run(transport.book_train(train_booking(), USER))
    ticket = run(db.tickets.find_one({"id": result["tickets"][0]["id"]}))
    assert ticket["payment_status"] == "simulated"


def test_a_timed_out_debit_issues_no_ticket_but_leaves_a_trace(db, monkeypatch):
    async def timeout(**_):
        raise waafipay.WaafiPayError("timeout")

    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    monkeypatch.setattr(waafipay, "is_api_configured", lambda: True)
    monkeypatch.setattr(waafipay, "api_purchase", timeout)
    error = refused(transport.book_train(train_booking(payer_phone="77000000"), USER), 502)
    record = run(db.payments.find_one({}))
    assert record["status"] == "to_reconcile"
    assert record["reference_id"] in error.detail
    assert run(db.tickets.count_documents({})) == 0


def test_a_confirmed_debit_marks_the_ticket_paid(db, monkeypatch):
    async def approved(**_):
        return {"approved": True, "state": "APPROVED", "transaction_id": "tx1"}

    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    monkeypatch.setattr(waafipay, "is_api_configured", lambda: True)
    monkeypatch.setattr(waafipay, "api_purchase", approved)
    result = run(transport.book_train(train_booking(payer_phone="77000000"), USER))
    ticket = run(db.tickets.find_one({"id": result["tickets"][0]["id"]}))
    assert (ticket["status"], ticket["payment_status"]) == ("valid", "paid")


async def _event(db, price=1000):
    await db.events.insert_one({
        "id": "e1", "title": "Show", "date": "2030-01-01", "time": "20:00", "venue": "Salle",
        "ticket_types": [{"id": "t1", "name": "Std", "price": price, "quantity": 10, "sold": 0}],
    })
    await db.carts.insert_one({
        "user_id": "u1", "items": [{"event_id": "e1", "ticket_type_id": "t1", "quantity": 2}],
    })


def test_a_free_event_skips_the_gateway(db, monkeypatch):
    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    monkeypatch.setattr(waafipay, "is_api_configured", lambda: True)
    run(_event(db, price=0))
    result = run(cart.checkout(CheckoutRequest(payment_method="waafi"), USER))
    ticket = run(db.tickets.find_one({"id": result["tickets"][0]["id"]}))
    assert (ticket["status"], ticket["payment_status"]) == ("valid", "free")


def test_checkout_without_gateway_in_production_keeps_the_seats(db, monkeypatch):
    monkeypatch.setattr(config, "ALLOW_SIMULATED_PAYMENTS", False)
    run(_event(db))
    refused(cart.checkout(CheckoutRequest(payment_method="waafi"), USER), 503)
    event = run(db.events.find_one({"id": "e1"}))
    assert event["ticket_types"][0]["sold"] == 0


@pytest.mark.parametrize("quantity", [0, -3])
def test_cart_quantity_must_be_positive(quantity):
    with pytest.raises(ValidationError):
        CartItemAdd(event_id="e1", ticket_type_id="t1", quantity=quantity)


# ---------- transport rules ----------

def test_past_dates_and_empty_parties_are_refused(db):
    refused(transport.book_train(train_booking(date="2020-01-01"), USER), 400)
    refused(transport.book_train(train_booking(passengers=[]), USER), 400)
    refused(transport.book_ferry(ferry_booking(date="2020-01-07"), USER), 400)


def _settings(db, **values):
    run(db.settings.update_one({"type": "transport"}, {"$set": values}))


def test_the_train_is_off_sale_until_the_admin_opens_it(db):
    # `active: true` is what production already holds: it must not open sales.
    _settings(db, train={"active": True})
    closed = run(transport.get_train_calendar(start=None, days=5))
    assert closed["on_sale"] is False
    assert not any(day["has_service"] or day["trips"] for day in closed["days"])
    refused(transport.book_train(train_booking(), USER), 400)
    assert run(admin.get_transport_settings(admin={}))["train"]["active"] is False

    run(admin.update_train_settings(admin={}, active=True))
    assert run(transport.get_train_calendar(start=None, days=5))["on_sale"] is True
    run(transport.book_train(train_booking(), USER))
    run(admin.update_train_settings(admin={}, active=False))
    refused(transport.book_train(train_booking(), USER), 400)


def test_a_crossing_stops_selling_once_it_has_left(db, monkeypatch):
    day = next_day(weekday=1)  # Tuesday: Tadjoura, 08:00 out and 12:00 back
    at = lambda time: monkeypatch.setattr(clock, "now_in_djibouti", lambda: datetime.fromisoformat(  # noqa: E731
        f"{day}T{time}:00+03:00"))

    def on_sale():
        return [t["trip_type"] for t in run(transport.get_ferry_trips(date=day, destination=None))["trips"]]

    at("07:59")
    assert on_sale() == ["aller", "retour"]
    at("08:00")
    assert on_sale() == ["retour"]
    refused(transport.book_ferry(ferry_booking(date=day), USER), 400)
    run(transport.book_ferry(ferry_booking(date=day, trip_type="retour"), USER))
    at("12:30")
    gone = run(transport.get_ferry_trips(date=day, destination=None))
    assert (gone["has_service"], gone["message"]) == (False, "Les traversées du jour sont déjà parties")
    refused(transport.book_ferry(ferry_booking(date=day, trip_type="retour"), USER), 400)


def test_unknown_vehicle_does_not_board_for_free(db):
    booking = ferry_booking(vehicles=[{"vehicle_type": "invente", "plate_number": "1"}])
    refused(transport.book_ferry(booking, USER), 400)


def test_the_ferry_organizer_opens_vehicle_sales(db, monkeypatch):
    from routes import transport_organizer as console
    monkeypatch.setattr(console, "db", db)
    boss = {"id": "o1", "role": "ferry_organizer"}
    car = {"vehicles": [{"vehicle_type": "voiture", "plate_number": "1D1"}]}

    def save(price, name=None):
        update = console.VehiclePriceUpdate(vehicle_type="voiture", price=price, name=name)
        return run(console.update_ferry_vehicle_prices([update], user=boss))["vehicle_types"]

    assert save(2000) == [], "an unnamed unknown type is a mistake, not a new type"
    assert save(0, "Voiture") == [{"type": "voiture", "name": "Voiture", "price": 0}]
    refused(transport.book_ferry(ferry_booking(**car), USER), 400)
    assert save(2000)[0]["price"] == 2000
    booked = run(transport.book_ferry(ferry_booking(**car), USER))
    assert booked["vehicle_total"] == 2000
    assert run(db.ferry_vehicles.find_one({}))["event_time"] == booked["trip"]["time"]
    with pytest.raises(ValidationError):
        console.VehiclePriceUpdate(vehicle_type="voiture", price=-1)


@pytest.mark.parametrize("way,title", [
    ("aller", "Ferry Djibouti - Tadjoura"), ("retour", "Ferry Tadjoura - Djibouti")])
def test_a_ferry_ticket_is_stored_with_its_direction(db, way, title):
    run(transport.book_ferry(ferry_booking(trip_type=way), USER))
    ticket = run(db.tickets.find_one({}))
    assert (ticket["event_title"], ticket["trip_type"]) == (title, way)


def test_a_baby_travels_free_on_the_ferry(db):
    booking = ferry_booking(passengers=[
        {"full_name": "Parent", "phone": "77", "passport_or_cni": "X", "age": 30},
        {"full_name": "Bebe", "phone": "77", "passport_or_cni": "X", "age": 0},
    ])
    result = run(transport.book_ferry(booking, USER))
    assert result["final_total"] == 1100


def test_train_calendar_matches_what_can_be_booked(db):
    days = run(transport.get_train_calendar(start=None, days=14))["days"]
    assert len(days) == 14
    for day in days:
        assert day["has_service"] == bool(day["trips"]) and (day["trips"] or day["message"])
        for trip in day["trips"]:
            booked = run(transport.book_train(train_booking(
                date=day["date"], departure=trip["departure"], arrival=trip["arrival"]), USER))
            assert booked["total"] == trip["price"]


def trips_on(date):
    trips, reason = train_trips(date, None)
    return {(t["departure"], t["arrival"]): t for t in trips}, reason


def test_the_train_leaves_nagad_on_even_days_and_comes_back_on_odd_days():
    out, _ = trips_on("2030-12-28")
    back, _ = trips_on("2030-12-29")
    assert out[NAGAD, "Dire Dawa"]["departure_time"] == "08:00"
    assert out[NAGAD, "Dire Dawa"]["international"] and not out[NAGAD, "Ali Sabieh"]["international"]
    assert set(back) == {("Ali Sabieh", NAGAD), ("Ali Sabieh", "Holl-Holl"), ("Holl-Holl", NAGAD)}
    assert trips_on("2031-01-01") == ({}, "Départ non confirmé le 1er du mois")


def test_a_stretch_stops_selling_once_its_train_has_left(monkeypatch):
    at = lambda time: monkeypatch.setattr(clock, "now_in_djibouti", lambda: datetime.fromisoformat(  # noqa: E731
        f"2030-12-28T{time}:00+03:00"))
    at("08:10")
    left, _ = trips_on("2030-12-28")
    assert (NAGAD, "Ali Sabieh") not in left and ("Holl-Holl", "Ali Sabieh") in left
    at("09:15")
    assert trips_on("2030-12-28") == ({}, "Le train est déjà parti")


@pytest.mark.parametrize("trip", [
    {"departure": "Ali Sabieh", "arrival": NAGAD},  # wrong way that day
    {"departure": "Dire Dawa", "arrival": NAGAD},  # no return ticket from Ethiopia
    {"departure": "Djibouti", "arrival": "Ali Sabieh"},  # name used before Nagad
])
def test_a_stretch_the_train_does_not_run_is_refused(db, trip):
    refused(transport.book_train(train_booking(**trip), USER), 400)
    assert run(db.tickets.count_documents({})) == 0


def test_every_stretch_shares_the_seats_of_the_train(db):
    _settings(db, train={"sales_open": True, "max_passengers_per_trip": 1})
    run(transport.book_train(train_booking(), USER))
    refused(transport.book_train(train_booking(arrival="Dire Dawa"), USER), 400)


def test_the_operator_sets_each_stretch_and_old_settings_are_ignored(db, monkeypatch):
    from routes import transport_organizer as console
    monkeypatch.setattr(console, "db", db)
    boss = {"id": "o1", "role": "train_organizer"}
    # What the single 06:00 / 500 DJF timetable left in production settings.
    _settings(db, train={"sales_open": True, "price": 500, "departure_time": "06:00"})
    assert run(transport.book_train(train_booking(), USER))["total"] == 724

    def save(section, **changes):
        update = console.TrainSectionUpdate(**{
            "price": 800, "departure_time": "08:05", "arrival_time": "09:20", **changes})
        return run(console.update_train_section(section, update, user=boss))["sections"]

    save("nagad-ali-sabieh")
    booked = run(transport.book_train(train_booking(), USER))
    assert (booked["total"], booked["trip"]["time"]) == (800, "08:05")
    assert len(save("nagad-ali-sabieh", active=False)) == 9
    refused(transport.book_train(train_booking(), USER), 400)
    assert run(transport.book_train(train_booking(arrival="Dire Dawa"), USER))["total"] == 3190
    refused(console.update_train_section("lune", console.TrainSectionUpdate(
        price=1, departure_time="08:00", arrival_time="09:00"), user=boss), 404)
    for wrong in ({"price": 0}, {"departure_time": "8h"}, {"arrival_time": "24:00"}):
        with pytest.raises(ValidationError):
            save("nagad-ali-sabieh", **wrong)


def test_cancelling_one_ferry_route_keeps_the_other(db):
    thursday = next_day(weekday=3)
    run(db.transport_announcements.insert_one({
        "id": "a1", "transport_type": "ferry", "active": True, "created_at": "2026",
        "announcement_type": "cancellation", "travel_date": thursday,
        "destination": "Obock", "title": "Obock annule",
    }))
    day = run(transport.get_ferry_trips(date=thursday, destination=None))
    assert day["has_service"] is True
    assert {trip["destination"] for trip in day["trips"]} == {"Tadjoura"}
    assert run(transport.get_ferry_trips(date=thursday, destination="Obock"))["has_service"] is False


# ---------- tickets ----------

async def _ticket(db, status="valid"):
    await db.tickets.insert_one({
        "id": "k1", "user_id": "u1", "event_title": "Train", "event_date": "2030-01-01",
        "event_time": "06:00", "event_venue": "Gare", "ticket_type": "Train", "price": 500,
        "status": status, "qr_code_data": "TRAIN-k1", "passenger_name": "Test",
        "passenger_id": "CNI-SECRET", "passenger_phone": "77000000",
    })


def test_shared_ticket_link_hides_personal_data(db):
    run(_ticket(db))
    view = run(tickets.get_ticket_view("k1"))
    assert view["passenger_name"] == "Test"
    assert view["qr_code_image"].startswith("data:image/png")
    assert not {"passenger_id", "passenger_phone", "user_id"} & set(view)
    assert "CNI-SECRET" not in str(view)


def test_no_pdf_for_an_unpaid_ticket_or_another_organizer(db):
    run(_ticket(db, status="pending"))
    refused(tickets.download_ticket_pdf("k1", USER), 409)
    run(db.tickets.update_one({"id": "k1"}, {"$set": {"status": "valid"}}))
    refused(tickets.download_ticket_pdf("k1", {"id": "o9", "role": "organizer"}), 403)
    assert run(tickets.download_ticket_pdf("k1", USER)).media_type == "application/pdf"


def test_a_ticket_opens_the_gate_once(db):
    run(_ticket(db))
    assert run(tickets.scanner_validate_ticket("TRAIN-k1"))["valid"] is True
    assert run(tickets.scanner_validate_ticket("TRAIN-k1"))["status"] == "already_used"


# ---------- content and partners ----------

def test_nothing_is_invented_when_the_database_is_empty(db):
    assert run(content.get_public_testimonials()) == []
    assert run(content.get_public_news()) == []


def test_partner_request_reaches_the_admin_and_drops_bots(db):
    form = {"full_name": "Hodan", "organization": "Asso", "phone": "77 00 00 00", "activity": "concerts"}
    run(partners.create_partner_request(partners.PartnerRequestCreate(**form)))
    run(partners.create_partner_request(partners.PartnerRequestCreate(**form, website="spam")))
    stored = run(partners.list_partner_requests(status=None, admin={"id": "a"}))
    assert [item["status"] for item in stored] == ["new"]
    run(partners.update_partner_request(
        stored[0]["id"], partners.PartnerRequestStatus(status="contacted"), {"id": "a"}))
    assert run(partners.list_partner_requests(status="contacted", admin={"id": "a"}))
    assert run(admin.get_admin_stats({"id": "a"}))["payment_success_rate"] is None


def test_partner_request_refuses_bad_contact_details():
    with pytest.raises(ValidationError):
        partners.PartnerRequestCreate(
            full_name="Hodan", organization="Asso", phone="abcdefgh", activity="concerts")


# ---------- figures and history ----------

async def _sales(db):
    now = transport.datetime.now(transport.timezone.utc).isoformat()
    await db.events.insert_one({
        "id": "e1", "organizer_id": "o1", "title": "Concert", "status": "approved",
        "date": next_day(), "ticket_types": [],
    })
    rows = [("t1", "event", "e1", 1000, "valid"), ("t2", "event", "e1", 1000, "used"),
            ("t3", "event", "e1", 1000, "pending"), ("t4", "train", "train", 500, "valid"),
            ("t5", "ferry", "ferry", 1100, "valid"), ("t6", "ferry", "ferry", 1100, "cancelled")]
    for ticket_id, kind, event_id, price, status in rows:
        await db.tickets.insert_one({
            "id": ticket_id, "type": kind, "event_id": event_id, "event_title": "Concert",
            "price": price, "status": status, "user_id": "u1", "created_at": now,
        })


def test_admin_lists_title_ferry_returns_in_their_direction(db):
    run(_sales(db))
    run(db.users.insert_one({"id": "u1", "full_name": "Omar"}))
    run(db.tickets.update_one({"id": "t5"}, {"$set": {
        "event_title": "Ferry Djibouti - Obock", "destination": "Obock", "trip_type": "retour"}}))
    boss = {"id": "a", "role": "admin"}
    sales = run(admin.get_transactions(boss, payment_method=None, days=30))["transactions"]
    history = run(admin.get_user_details("u1", boss))["purchase_history"]
    for rows in (sales, history):
        titles = {row["id"]: row["event_title"] for row in rows}
        assert titles["t5"] == "Ferry Obock - Djibouti" and titles["t1"] == "Concert"
    assert next(row for row in sales if row["id"] == "t5")["buyer_name"] == "Omar"


def test_admin_figures_include_ferry_vehicles(db):
    run(_sales(db))
    run(db.users.insert_one({"id": "u1", "full_name": "Omar", "role": "user"}))
    now = transport.datetime.now(transport.timezone.utc).isoformat()
    for vehicle_id, status in (("v1", "valid"), ("v2", "used"), ("v3", "pending"), ("v4", "cancelled")):
        run(db.ferry_vehicles.insert_one({
            "id": vehicle_id, "destination": "Obock", "trip_type": "retour", "vehicle_name": "4x4",
            "plate_number": "1D1", "price": 7000, "status": status, "user_id": "u1",
            "payment_method": "waafi", "created_at": now}))
    boss = {"id": "a", "role": "admin"}
    stats = run(admin.get_admin_stats(boss))
    assert stats["by_service"]["ferry"] == {"tickets": 3, "revenue": 1100 + 14000}
    assert (stats["total_tickets_sold"], stats["total_revenue"]) == (6, 17600)

    sales = run(admin.get_transactions(boss, payment_method=None, days=30))
    assert (sales["total_count"], sales["total_amount"], sales["pending_count"]) == (6, 17600, 2)
    row = next(row for row in sales["transactions"] if row["id"] == "v1")
    assert (row["event_title"], row["ticket_type"], row["amount"], row["buyer_name"]) == (
        "Ferry Obock - Djibouti", "Véhicule - 4x4", 7000, "Omar")
    waafi = run(admin.get_transactions(boss, payment_method="waafi", days=30))
    assert waafi["summary"] == {"waafi": {"count": 2, "total": 14000}}

    history = run(admin.get_user_details("u1", boss))
    assert (history["tickets_count"], history["total_spent"]) == (6, 17600)
    assert not any("qr_code" in row or "_id" in row for row in history["purchase_history"])
    listed = run(admin.get_all_users(admin=boss, role=None, search=None))[0]
    assert (listed["tickets_purchased"], listed["total_spent"]) == (6, 17600)


def test_a_carrier_pays_no_commission_on_unpaid_bookings(db, monkeypatch):
    from routes import transport_organizer as console
    monkeypatch.setattr(console, "db", db)
    now = transport.datetime.now(transport.timezone.utc).isoformat()
    for kind in ("ferry", "train"):
        for status in ("valid", "used", "pending", "cancelled"):
            run(db.tickets.insert_one({
                "id": kind + status, "type": kind, "price": 1000, "status": status, "created_at": now}))
    for status in ("valid", "pending", "cancelled"):
        run(db.ferry_vehicles.insert_one({"id": status, "price": 7000, "status": status, "created_at": now}))
    boss = {"id": "f", "role": "admin"}
    ferry = run(console.get_ferry_dashboard(boss))
    assert (ferry["revenue"]["total"], ferry["revenue"]["commission"]) == (9000, 900)
    assert ferry["stats"]["total"]["passengers"] == 2 and ferry["stats"]["today"]["vehicles"] == 1
    train = run(console.get_train_dashboard(boss))
    assert (train["revenue"]["total"], train["revenue"]["commission"]) == (2000, 200)
    assert run(console.get_ferry_bookings(user=boss, date=None, destination=None, limit=100))["total_revenue"] == 9000
    assert run(console.get_train_bookings(user=boss, date=None, limit=100))["total_revenue"] == 2000


def test_admin_figures_only_count_confirmed_tickets_of_every_service(db):
    run(_sales(db))
    stats = run(admin.get_admin_stats({"id": "admin1", "role": "admin"}))
    assert stats["by_service"]["event"] == {"tickets": 2, "revenue": 2000}
    assert stats["by_service"]["train"] == {"tickets": 1, "revenue": 500}
    assert stats["by_service"]["ferry"] == {"tickets": 1, "revenue": 1100}
    assert stats["revenue_by_event"][0]["revenue"] == 2000
    assert stats["revenue_by_event"][0]["count"] == 2


def test_sales_chart_has_one_point_per_day_and_only_own_sales(db):
    run(_sales(db))
    chart = run(organizer.get_sales_chart(days=7, user={"id": "o1", "role": "organizer"}))
    assert len(chart["data"]) == 7
    assert chart["data"][-1]["revenue"] == 2000 and chart["data"][-1]["tickets"] == 2
    other = run(organizer.get_sales_chart(days=7, user={"id": "o2", "role": "organizer"}))
    assert sum(day["tickets"] for day in other["data"]) == 0


def test_a_customer_only_lists_their_own_payments(db):
    for payment_id, owner in (("p1", "u1"), ("p2", "u2")):
        run(db.payments.insert_one({
            "id": payment_id, "user_id": owner, "reference_id": payment_id, "amount": 500,
            "status": "paid", "hpp_url": "https://secret", "created_at": "2026-12-01T00:00:00+00:00",
        }))
    mine = run(payment_routes.list_my_payments(USER))
    assert [payment["reference_id"] for payment in mine] == ["p1"]
    assert "hpp_url" not in mine[0] and "user_id" not in mine[0]


def test_simulated_flag_goes_away_with_a_real_gateway(db, monkeypatch):
    assert run(payment_routes.payments_config())["simulated"] is True
    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    assert run(payment_routes.payments_config())["simulated"] is False


# ---------- organizer back office ----------

ORGANIZER = {"id": "o1", "role": "organizer", "full_name": "Orga"}


async def _paid_sales(db):
    for event_id, owner in (("e1", "o1"), ("e2", "o2")):
        await db.events.insert_one({
            "id": event_id, "organizer_id": owner, "title": event_id, "status": "approved",
            "date": next_day(), "ticket_types": [],
        })
    await db.users.insert_one({"id": "u1", "full_name": "=HYPERLINK(1)", "phone": "77000001", "role": "guest"})
    rows = [("t1", "e1", "paid", "valid", 9000), ("t2", "e1", "paid", "used", 10000),
            ("t3", "e1", "pending", "pending", 10000), ("t4", "e1", "simulated", "valid", 10000),
            ("t5", "e2", "paid", "valid", 10000)]
    for ticket_id, event_id, payment_status, status, paid in rows:
        await db.tickets.insert_one({
            "id": ticket_id, "event_id": event_id, "event_title": event_id, "event_date": next_day(),
            "user_id": "u1", "price": 10000, "amount_paid": paid, "status": status,
            "payment_status": payment_status, "created_at": "2026-12-01T00:00:00+00:00",
        })


def test_balance_only_holds_money_really_collected(db, monkeypatch):
    run(_paid_sales(db))
    monkeypatch.setattr(organizer, "ALLOW_SIMULATED_PAYMENTS", False)
    finances = run(organizer.get_finances(ORGANIZER))
    # t1 after its promo code + t2. Neither the unpaid seat, the simulated
    # ticket, nor the other organizer's sale.
    assert finances["total_revenue"] == 19000
    assert finances["commission"] == 1520
    assert finances["available_balance"] == 17480


def test_custom_commission_is_applied(db, monkeypatch):
    run(_paid_sales(db))
    monkeypatch.setattr(organizer, "ALLOW_SIMULATED_PAYMENTS", False)
    finances = run(organizer.get_finances({**ORGANIZER, "custom_commission": 5}))
    assert finances["commission"] == 950


def test_a_withdrawal_cannot_exceed_the_balance_nor_be_asked_twice(db, monkeypatch):
    run(_paid_sales(db))
    monkeypatch.setattr(organizer, "ALLOW_SIMULATED_PAYMENTS", False)
    ask = lambda amount: organizer.request_withdrawal(  # noqa: E731
        organizer.WithdrawalRequest(amount=amount, payment_method="waafi", account_info="77000000"), ORGANIZER)
    refused(ask(500), 400)
    refused(ask(17481), 400)
    run(ask(17480))
    refused(ask(1000), 400)
    # The request lands where the administrator looks for it.
    assert run(admin.get_payouts(admin={"id": "admin1"}, status=None))[0]["amount"] == 17480


def test_guest_list_stays_within_the_organizers_events(db):
    run(_paid_sales(db))
    everyone = run(organizer.get_participants(event_id=None, search=None, user=ORGANIZER))
    assert {person["ticket_id"] for person in everyone["participants"]} == {"t1", "t2", "t4"}
    assert run(organizer.get_participants(event_id="e2", search=None, user=ORGANIZER))["total"] == 0
    exported = run(organizer.export_participants(event_id=None, user=ORGANIZER)).body.decode()
    assert "'=HYPERLINK(1)" in exported


def test_admin_scan_follows_the_gate_rules(db):
    run(_ticket(db))
    ticket_id = run(db.tickets.find_one({}))["id"]
    assert run(admin.admin_scan_ticket(ticket_id=ticket_id, admin={}))["ticket"]["id"] == ticket_id
    refused(admin.admin_scan_ticket(ticket_id=ticket_id, admin={}), 409)
    refused(admin.admin_scan_ticket(ticket_id="nope", admin={}), 404)


def test_expired_promo_code_is_refused(db):
    run(db.promo_codes.insert_one({"code": "OLD", "uses": 0, "max_uses": 10, "discount_type": "percentage",
                                   "discount_value": 50, "valid_until": "2026-01-01"}))
    refused(cart.apply_promo_code(promo_code="old", user=USER), 400)


def test_admin_sees_the_ferry_schedule_customers_can_book(db):
    schedule = run(admin.get_ferry_schedule(admin={}))["schedule"]
    assert schedule == transport._get_default_ferry_schedule()
    settings = run(admin.get_transport_settings(admin={}))
    assert settings["ferry"]["passenger_price"] == transport.FERRY_PASSENGER_PRICE


def test_categories_accept_the_old_plain_names(db):
    run(db.settings.insert_one({"type": "platform", "categories": ["Cinéma"]}))
    run(admin.add_category(name="Théâtre", color="#112233", admin={}))
    refused(admin.add_category(name="theatre", color="#112233", admin={}), 400)
    assert [item["id"] for item in run(admin.get_platform_settings(admin={}))["categories"]] == ["cinema", "theatre"]
    run(admin.delete_category(category_id="cinema", admin={}))
    assert [item["id"] for item in run(admin.get_platform_settings(admin={}))["categories"]] == ["theatre"]


def test_ticket_scanner_may_open_the_camera():
    """The staff scan page is served with these headers; `camera=()` blocks it."""
    import main
    from fastapi.testclient import TestClient

    policy = TestClient(main.app).get("/api/health").headers["Permissions-Policy"]
    assert "camera=(self)" in policy
    nginx = os.path.join(os.path.dirname(BACKEND_DIR), "deploy", "digitalocean", "nginx.conf")
    with open(nginx, encoding="utf-8") as handle:
        assert "camera=()" not in handle.read()


# ---------- train and ferry capacity ----------

VEHICLES = [{"type": "car", "name": "Voiture", "price": 3000}]


def _party(count):
    return [{"full_name": f"P{i}", "phone": "77000000", "passport_or_cni": f"X{i}"} for i in range(count)]


def _transport(db, train=None, ferry=None):
    _settings(db, train={"sales_open": True, **(train or {})}, ferry=ferry or {})


def _ferry_trip(way="aller"):
    trips = run(transport.get_ferry_trips(date=next_day(weekday=1), destination=None))["trips"]
    return next(t for t in trips if t["trip_type"] == way)


def test_the_train_stops_selling_when_full(db):
    _transport(db, train={"max_passengers_per_trip": 5})
    run(transport.book_train(train_booking(passengers=_party(4)), USER))
    assert "Places restantes : 1" in refused(
        transport.book_train(train_booking(passengers=_party(2)), USER), 400).detail
    run(transport.book_train(train_booking(), USER))
    assert "complet" in refused(transport.book_train(train_booking(), USER), 400).detail
    assert run(db.tickets.count_documents({})) == 5
    assert run(transport.get_train_trips(date=next_day(odd=False)))["trips"][0]["seats_remaining"] == 0


def test_a_train_limit_set_late_counts_earlier_sales(db):
    run(transport.book_train(train_booking(passengers=_party(3)), USER))
    assert run(transport.get_train_trips(date=next_day(odd=False)))["trips"][0]["seats_remaining"] is None
    _transport(db, train={"max_passengers_per_trip": 3})
    refused(transport.book_train(train_booking(), USER), 400)


def test_tickets_sold_before_the_counter_existed_are_counted(db):
    _transport(db, train={"max_passengers_per_trip": 2})
    day = next_day(odd=False)
    for index, status in enumerate(["valid", "used", "cancelled"]):
        run(db.tickets.insert_one({"id": f"old{index}", "type": "train", "event_date": day, "status": status}))
    refused(transport.book_train(train_booking(), USER), 400)


def test_ferry_outbound_and_return_have_their_own_seats(db):
    _transport(db, ferry={"max_passengers_per_trip": 2})
    run(transport.book_ferry(ferry_booking(passengers=_party(2)), USER))
    refused(transport.book_ferry(ferry_booking(destination="tadjoura"), USER), 400)
    assert (_ferry_trip("aller")["seats_remaining"], _ferry_trip("retour")["seats_remaining"]) == (0, 2)
    run(transport.book_ferry(ferry_booking(trip_type="retour"), USER))


def test_a_full_car_deck_takes_no_passenger_seat(db):
    _transport(db, ferry={"max_passengers_per_trip": 10, "max_vehicles_per_trip": 1, "vehicle_types": VEHICLES})
    car = [{"vehicle_type": "car", "plate_number": "1D1", "passenger_names": ["Ami"]}]
    run(transport.book_ferry(ferry_booking(vehicles=car), USER))
    refused(transport.book_ferry(ferry_booking(vehicles=car), USER), 400)
    trip = _ferry_trip()
    assert (trip["seats_remaining"], trip["vehicles_remaining"]) == (8, 0)
    run(transport.book_ferry(ferry_booking(), USER))  # still room on foot


@pytest.mark.parametrize("answer", ["declined", "timeout"])
def test_a_failed_payment_gives_the_seats_back(db, monkeypatch, answer):
    async def purchase(**_):
        if answer == "timeout":
            raise waafipay.WaafiPayError("timeout")
        return {"approved": False, "state": "DECLINED", "message": "Solde insuffisant"}

    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    monkeypatch.setattr(waafipay, "is_api_configured", lambda: True)
    monkeypatch.setattr(waafipay, "api_purchase", purchase)
    _transport(db, train={"max_passengers_per_trip": 4}, ferry={"max_passengers_per_trip": 4, "vehicle_types": VEHICLES})
    status = 402 if answer == "declined" else 502
    refused(transport.book_train(train_booking(passengers=_party(4), payer_phone="77"), USER), status)
    refused(transport.book_ferry(ferry_booking(
        payer_phone="77", vehicles=[{"vehicle_type": "car", "plate_number": "1"}]), USER), status)
    counters = run(db.departures.find({}).to_list(None))
    assert [(c["seats"], c["vehicles"]) for c in counters] == [(0, 0), (0, 0)]


def test_an_abandoned_payment_page_releases_seats_only_once(db, monkeypatch):
    async def session(**_):
        return {"hpp_url": "https://pay.example", "order_id": "o1"}

    monkeypatch.setattr(waafipay, "is_available", lambda: True)
    monkeypatch.setattr(waafipay, "create_hpp_purchase", session)
    _transport(db, train={"max_passengers_per_trip": 4})
    first = run(transport.book_train(train_booking(passengers=_party(2)), USER))
    run(transport.book_train(train_booking(passengers=_party(2)), USER))
    stale = run(db.payments.find_one({"reference_id": first["reference_id"]}))
    # The callback and a manual check both read the payment while it was pending.
    for _ in range(2):
        assert run(payments._cancel_payment(dict(stale), "customer_aborted"))["status"] == "cancelled"
    assert run(transport.get_train_trips(date=next_day(odd=False)))["trips"][0]["seats_remaining"] == 2


def test_no_seat_is_held_when_the_order_cannot_be_paid(db, monkeypatch):
    monkeypatch.setattr(config, "ALLOW_SIMULATED_PAYMENTS", False)
    refused(transport.book_train(train_booking(), USER), 503)
    assert run(db.departures.count_documents({})) == 0


def test_a_zero_seat_train_is_not_a_valid_setting():
    from routes.transport_organizer import TrainSettingsUpdate
    with pytest.raises(ValidationError):
        TrainSettingsUpdate(max_passengers_per_trip=0)
