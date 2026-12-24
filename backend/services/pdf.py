"""
PDF ticket: same layout as the on-screen ticket, readable once printed in
black and white.
"""
from datetime import datetime
from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas

from .passes import boarding_place

NAVY = HexColor("#101B35")
GOLD = HexColor("#D6B56D")
WHITE = HexColor("#FFFFFF")
SLATE = HexColor("#56627A")
LINE = HexColor("#D5DBE6")

WIDTH, HEIGHT = 100 * mm, 200 * mm
MARGIN = 10 * mm
MONTHS = ("janvier", "février", "mars", "avril", "mai", "juin", "juillet",
          "août", "septembre", "octobre", "novembre", "décembre")


def format_date(value: str) -> str:
    """`2026-12-21` -> `21 décembre 2026`; anything else is returned as is."""
    try:
        day = datetime.strptime(str(value)[:10], "%Y-%m-%d")
    except ValueError:
        return str(value)
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def format_price(value) -> str:
    amount = int(value or 0)
    return f"{amount:,} DJF".replace(",", " ") if amount else "Gratuit"


def ticket_reference(ticket: dict) -> str:
    return ticket["id"].replace("-", "")[:10].upper()


def _wrap(text: str, font: str, size: int, width: float, max_lines: int) -> list:
    lines, current = [], ""
    for word in str(text).split():
        candidate = f"{current} {word}".strip()
        if current and stringWidth(candidate, font, size) > width:
            lines.append(current)
            current = word
        else:
            current = candidate
    lines.append(current)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] += "…"
    return lines


def _draw_mark(p, x: float, y: float, unit: float) -> None:
    """The brand mark: two hollow squares and two dots, `unit` per module."""
    p.setFillColor(GOLD)
    for left, bottom, size in ((0, 4, 4), (4, 0, 4), (5.2, 5.4, 1.4), (1.4, 1.2, 1.4)):
        p.rect(x + left * unit, y + bottom * unit, size * unit, size * unit, fill=1, stroke=0)
    p.setFillColor(NAVY)
    for left, bottom in ((1.3, 5.3), (5.3, 1.3)):
        p.rect(x + left * unit, y + bottom * unit, 1.4 * unit, 1.4 * unit, fill=1, stroke=0)


def _field(p, label: str, value, x: float, y: float, width: float) -> None:
    p.setFillColor(SLATE)
    p.setFont("Helvetica", 7.5)
    p.drawString(x, y, label)
    p.setFillColor(NAVY)
    p.setFont("Helvetica-Bold", 10.5)
    p.drawString(x, y - 4.6 * mm, _wrap(value or "-", "Helvetica-Bold", 10.5, width, 1)[0])


def _qr_image(data: str):
    try:
        import qrcode
    except ImportError:
        return None
    qr = qrcode.QRCode(box_size=8, border=2)
    qr.add_data(data)
    qr.make(fit=True)
    buffer = BytesIO()
    qr.make_image(fill_color="black", back_color="white").save(buffer, format="PNG")
    buffer.seek(0)
    return ImageReader(buffer)


def generate_ticket_pdf(ticket: dict) -> BytesIO:
    """Generate a PDF ticket with QR code"""
    buffer = BytesIO()
    p = canvas.Canvas(buffer, pagesize=(WIDTH, HEIGHT))
    p.setTitle(f"Billet {ticket_reference(ticket)}")
    p.setAuthor("D-BILLET")
    inner = WIDTH - 2 * MARGIN

    # Header
    header = 52 * mm
    p.setFillColor(NAVY)
    p.rect(0, HEIGHT - header, WIDTH, header, fill=1, stroke=0)
    _draw_mark(p, MARGIN, HEIGHT - 19 * mm, 1.15 * mm)
    p.setFillColor(WHITE)
    p.setFont("Helvetica-Bold", 14)
    p.drawString(MARGIN + 13 * mm, HEIGHT - 16.2 * mm, "D-BILLET")
    p.setFillColor(GOLD)
    p.setFont("Helvetica", 9)
    p.drawRightString(WIDTH - MARGIN, HEIGHT - 16.2 * mm, str(ticket.get("ticket_type") or "Standard"))
    p.setFillColor(WHITE)
    p.setFont("Helvetica-Bold", 15)
    y = HEIGHT - 32 * mm
    for line in _wrap(ticket["event_title"], "Helvetica-Bold", 15, inner, 2):
        p.drawString(MARGIN, y, line)
        y -= 6.5 * mm

    # Details
    half = inner / 2
    y = HEIGHT - header - 11 * mm
    _field(p, "Date", format_date(ticket["event_date"]), MARGIN, y, half - 3 * mm)
    _field(p, "Heure", ticket["event_time"], MARGIN + half, y, half)
    y -= 14 * mm
    _field(p, "Embarquement" if ticket.get("type") in ("train", "ferry") else "Lieu", boarding_place(ticket), MARGIN, y, inner)
    y -= 14 * mm
    holder = ticket.get("plate_number") or ticket.get("passenger_name") or ticket.get("holder_name")
    if holder:
        label = "Voyageur" if ticket.get("type") else "Titulaire"
        _field(p, "Immatriculation" if ticket.get("plate_number") else label, holder, MARGIN, y, half - 3 * mm)
        _field(p, "Prix", format_price(ticket.get("price")), MARGIN + half, y, half)
    else:
        _field(p, "Prix", format_price(ticket.get("price")), MARGIN, y, half)

    # Perforation
    y -= 13 * mm
    p.setStrokeColor(LINE)
    p.setDash(3, 3)
    p.line(MARGIN, y, WIDTH - MARGIN, y)
    p.setDash()

    # QR code, as large as the page allows: easier to scan from paper
    size = 58 * mm
    left = (WIDTH - size) / 2
    y -= size + 4 * mm
    image = _qr_image(ticket["qr_code_data"])
    if image is not None:
        p.drawImage(image, left, y, size, size)
    else:
        p.setStrokeColor(LINE)
        p.rect(left, y, size, size)
    p.setFillColor(NAVY)
    p.setFont("Helvetica-Bold", 10)
    p.drawCentredString(WIDTH / 2, y - 4 * mm, f"Réf. {ticket_reference(ticket)}")
    p.setFillColor(SLATE)
    p.setFont("Helvetica", 7.5)
    p.drawCentredString(WIDTH / 2, y - 8.5 * mm, "Présentez ce QR code au contrôle. Il n'est valable qu'une fois.")
    p.drawCentredString(WIDTH / 2, 6 * mm, "Assistance : +253 77 69 48 12  -  contact@d-billet.com")

    p.showPage()
    p.save()
    buffer.seek(0)
    return buffer
