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
from datetime import timedelta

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
from routes import admin, auth, cart, content, partners, tickets, transport  # noqa: E402
from services import hash_password, waafipay  # noqa: E402

USER = {"id": "u1", "role": "user", "phone": None}


@pytest.fixture
def db(monkeypatch):
    path = tempfile.NamedTemporaryFile(suffix=".json", delete=False).name
    database = LocalAsyncDatabase(path)
    for module in (config, auth_service, inventory, payments, admin, auth, cart,
                   content, partners, tickets, transport):
        monkeypatch.setattr(module, "db", database, raising=False)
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
    while (odd is not None and (day.day % 2 == 1) != odd) or (
        weekday is not None and day.weekday() != weekday
    ):
        day += timedelta(days=1)
    return day.isoformat()


def train_booking(**overrides):
    return TrainBookingRequest(**{
        "date": next_day(odd=True),
        "departure": "Djibouti",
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


def test_a_suspended_train_cannot_be_booked(db):
    run(db.settings.insert_one({"type": "transport", "train": {"active": False}}))
    refused(transport.book_train(train_booking(), USER), 400)


def test_unknown_vehicle_does_not_board_for_free(db):
    booking = ferry_booking(vehicles=[{"vehicle_type": "invente", "plate_number": "1"}])
    refused(transport.book_ferry(booking, USER), 400)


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
        trip = day["trips"][0]
        run(transport.book_train(train_booking(
            date=day["date"], departure=trip["departure"], arrival=trip["arrival"]), USER))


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
