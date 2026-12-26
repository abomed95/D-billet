"""Local time in Djibouti, and whether a departure is already gone."""
from datetime import datetime, timedelta, timezone

DJIBOUTI_TZ = timezone(timedelta(hours=3))


def now_in_djibouti() -> datetime:
    return datetime.now(DJIBOUTI_TZ)


def has_left(date: str, time: str | None) -> bool:
    """A departure without a readable time is judged on its date alone."""
    now = now_in_djibouti()
    try:
        leaves = datetime.strptime(f"{date} {time}", "%Y-%m-%d %H:%M").replace(tzinfo=DJIBOUTI_TZ)
    except ValueError:
        return date < now.date().isoformat()
    return leaves <= now
