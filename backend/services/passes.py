"""
Everything a customer shows at a gate: event and trip tickets, and ferry
vehicles.

Vehicles live in their own collection because they are counted and priced
apart. Here they are read as tickets, so the customer's screens, the PDF and
the scanners need no second code path.
"""
import config


def ferry_title(destination: str, trip_type: str) -> str:
    ends = ["Djibouti", destination or ""]
    return "Ferry " + " - ".join(reversed(ends) if trip_type == "retour" else ends)


def with_title(ticket: dict) -> dict:
    """Return tickets sold earlier are stored under the title of the way out."""
    if ticket.get("type") == "ferry" and ticket.get("destination"):
        return {**ticket, "event_title": ferry_title(ticket["destination"], ticket.get("trip_type"))}
    return ticket


def vehicle_as_ticket(vehicle: dict) -> dict:
    """A ferry vehicle under the field names of a ticket."""
    return {
        **vehicle,
        "type": "ferry",
        "event_id": "ferry",
        "event_title": ferry_title(vehicle.get("destination"), vehicle.get("trip_type")),
        "event_date": vehicle.get("date") or "",
        # Not stored on vehicles booked before they had a ticket of their own.
        "event_time": vehicle.get("event_time") or "",
        "event_venue": "Port de Djibouti",
        "ticket_type": f"Véhicule - {vehicle.get('vehicle_name') or vehicle.get('vehicle_type') or ''}",
    }


async def find_pass(ticket_id: str):
    """(ticket, collection it is stored in), or (None, None)."""
    ticket = await config.db.tickets.find_one({"id": ticket_id}, {"_id": 0})
    if ticket:
        return with_title(ticket), config.db.tickets
    vehicle = await config.db.ferry_vehicles.find_one({"id": ticket_id}, {"_id": 0})
    if vehicle:
        return vehicle_as_ticket(vehicle), config.db.ferry_vehicles
    return None, None


async def find_vehicles(query: dict) -> list:
    """Ferry vehicles matching `query` (stored field names), read as tickets."""
    vehicles = await config.db.ferry_vehicles.find(query, {"_id": 0}).to_list(None)
    return [vehicle_as_ticket(vehicle) for vehicle in vehicles]


def holder_of(ticket: dict) -> str:
    """Who or what the agent should see in front of them."""
    if ticket.get("plate_number"):
        return " - ".join([ticket["plate_number"], *(ticket.get("passenger_names") or [])])
    return ticket.get("passenger_name") or ""


def boarding_place(ticket: dict) -> str:
    """Where to show up. Ferry tickets all store the port of Djibouti, but the
    way back leaves from the other side."""
    if ticket.get("type") == "ferry" and ticket.get("trip_type") == "retour":
        return ticket.get("destination") or ""
    return ticket.get("event_venue") or ""
