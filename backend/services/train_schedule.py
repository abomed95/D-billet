"""
Train timetable: stretches sold, their hours and fares.

Nagad - Holl-Holl - Ali Sabieh both ways, and one way to Dire Dawa. The hours
and fares below are what the operator's own booking site (passenger.edrsc.com)
showed on 26 December 2026 for a Djiboutian passenger, in DJF rounded up. That
site converts from Ethiopian birr, so its DJF figures drift with the exchange
rate: every value can be changed per stretch in `settings.train.sections`.
"""
from datetime import datetime

from .clock import has_left

NAGAD = "Djibouti (Nagad)"
HOLL = "Holl-Holl"
ALI_SABIEH = "Ali Sabieh"
DIRE_DAWA = "Dire Dawa"


def _section(section_id, departure, arrival, leaves, arrives, price, outbound):
    return {
        "id": section_id, "departure": departure, "arrival": arrival,
        "departure_time": leaves, "arrival_time": arrives, "price": price,
        "outbound": outbound, "international": DIRE_DAWA in (departure, arrival),
        "active": True,
    }


SECTIONS = [
    # Even days: train K2, from Nagad towards Dire Dawa.
    _section("nagad-ali-sabieh", NAGAD, ALI_SABIEH, "08:00", "09:15", 724, True),
    _section("nagad-dire-dawa", NAGAD, DIRE_DAWA, "08:00", "14:00", 3190, True),
    _section("nagad-holl-holl", NAGAD, HOLL, "08:00", "08:35", 367, True),
    _section("holl-holl-ali-sabieh", HOLL, ALI_SABIEH, "08:35", "09:15", 357, True),
    _section("holl-holl-dire-dawa", HOLL, DIRE_DAWA, "08:35", "14:00", 2824, True),
    _section("ali-sabieh-dire-dawa", ALI_SABIEH, DIRE_DAWA, "09:15", "14:00", 2468, True),
    # Odd days: train K1, back to Nagad.
    _section("ali-sabieh-nagad", ALI_SABIEH, NAGAD, "13:40", "14:30", 724, False),
    _section("ali-sabieh-holl-holl", ALI_SABIEH, HOLL, "13:40", "14:20", 357, False),
    _section("holl-holl-nagad", HOLL, NAGAD, "14:20", "14:30", 374, False),
]
EDITABLE = ("price", "departure_time", "arrival_time", "active")

NOT_ON_SALE = "Le train n'est pas disponible à la réservation pour le moment"
RULE = "Jours pairs : Djibouti (Nagad) vers Dire Dawa | Jours impairs : retour vers Djibouti (Nagad)"


def is_outbound(day) -> bool:
    return day.day % 2 == 0


def train_heading(date: str) -> str:
    """Name of the day's train, whatever stretch a passenger travels."""
    outbound = is_outbound(datetime.strptime(date, "%Y-%m-%d"))
    return f"Train direction {DIRE_DAWA if outbound else NAGAD}"


def train_sections(train_settings: dict | None) -> list:
    """Every stretch, with the values the operator saved over the defaults."""
    saved = (train_settings or {}).get("sections") or {}
    return [
        {**section, **{k: v for k, v in (saved.get(section["id"]) or {}).items() if k in EDITABLE}}
        for section in SECTIONS
    ]


def train_on_sale(train_settings: dict | None) -> bool:
    """
    Closed until someone opens it: the operator sells its own tickets, and ours
    are only worth something at the station once an agreement is signed. The
    older `active` flag, saved as true by default, does not count as opening.
    """
    return bool((train_settings or {}).get("sales_open"))


def train_trips(date: str, train_settings: dict | None) -> tuple:
    """(stretches still on sale that day, reason when there is none)."""
    day = datetime.strptime(date, "%Y-%m-%d")
    # After a 31st come two odd days in a row: the direction is not known.
    if day.day == 1:
        return [], "Départ non confirmé le 1er du mois"

    sections = [
        section for section in train_sections(train_settings)
        if section["active"] and section["outbound"] == is_outbound(day)
    ]
    ahead = [section for section in sections if not has_left(date, section["departure_time"])]
    if ahead:
        return ahead, None
    return [], "Le train est déjà parti" if sections else "Pas de train en vente ce jour"
