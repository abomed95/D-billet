"""
Services package for D-Billet API
"""
from .auth import (
    verify_password, hash_password, create_access_token, create_staff_token,
    generate_otp, generate_staff_password,
    get_current_user, get_admin_user, get_organizer_user, get_current_staff, decode_token,
    find_staff, staff_services, staff_username_taken,
    security
)
from .pdf import generate_ticket_pdf
from .seed import seed_demo_data
from .seo import slugify, generate_unique_event_slug, ensure_event_slug, event_public_url
from .inventory import (
    departure_key, departure_usage, release_departure, release_event_seats,
    reserve_departure, reserve_event_seats,
)
from .qr import (
    build_payload as build_qr_payload,
    parse_payload as parse_qr_payload,
    public_key_b64 as ticket_public_key,
)
from .passes import (
    boarding_place, ferry_title, find_pass, find_vehicles, holder_of, with_title,
)
from .rate_limit import rate_limited
from .indexes import ensure_indexes, ensure_indexes_in_background
from . import waafipay
from .payments import start_waafi_payment, resolve_waafi_payment, pay_with_waafi_wallet

__all__ = [
    'verify_password', 'hash_password', 'create_access_token', 'create_staff_token',
    'generate_otp', 'generate_staff_password',
    'get_current_user', 'get_admin_user', 'get_organizer_user', 'get_current_staff', 'decode_token',
    'find_staff', 'staff_services', 'staff_username_taken',
    'security', 'generate_ticket_pdf',
    'seed_demo_data',
    'slugify', 'generate_unique_event_slug', 'ensure_event_slug', 'event_public_url',
    'rate_limited',
    'boarding_place', 'ferry_title', 'with_title', 'find_pass', 'find_vehicles', 'holder_of',
    'build_qr_payload',
    'parse_qr_payload',
    'ticket_public_key',
    'reserve_event_seats',
    'release_event_seats',
    'ensure_indexes', 'ensure_indexes_in_background',
    'waafipay',
    'start_waafi_payment', 'resolve_waafi_payment', 'pay_with_waafi_wallet',
]
