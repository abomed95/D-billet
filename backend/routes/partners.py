"""
Partnership requests: event organisers asking to sell on D-Billet.

The public form only records a request. Opening an organizer account stays a
deliberate admin action, so nothing here grants any access.
"""
import re
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from config import db
from services import get_admin_user, rate_limited

router = APIRouter(tags=["Partners"])

STATUSES = ("new", "contacted", "accepted", "declined")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class PartnerRequestCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    organization: str = Field(min_length=2, max_length=160)
    phone: str = Field(min_length=8, max_length=24)
    email: Optional[str] = Field(default=None, max_length=160)
    activity: Literal["concerts", "cinema", "football", "conferences", "transport", "autre"]
    message: Optional[str] = Field(default=None, max_length=1500)
    # Hidden field: people never see it, so only a bot fills it in.
    website: Optional[str] = Field(default=None, max_length=200)

    @field_validator("full_name", "organization", "phone", "email", "message", mode="before")
    @classmethod
    def _strip(cls, value):
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value):
        if value and not _EMAIL.match(value):
            raise ValueError("Adresse email invalide")
        return value

    @field_validator("phone")
    @classmethod
    def _valid_phone(cls, value):
        if len(re.sub(r"\D", "", value)) < 8:
            raise ValueError("Numéro de téléphone invalide")
        return value


class PartnerRequestStatus(BaseModel):
    status: Literal["new", "contacted", "accepted", "declined"]


@router.post(
    "/partners/requests",
    status_code=201,
    dependencies=[Depends(rate_limited("partner-request", max_calls=5, period_seconds=3600))],
)
async def create_partner_request(data: PartnerRequestCreate):
    request_id = str(uuid.uuid4())
    if not data.website:
        now = datetime.now(timezone.utc).isoformat()
        await db.partner_requests.insert_one({
            "id": request_id,
            **data.model_dump(exclude={"website"}),
            "status": "new",
            "created_at": now,
            "updated_at": now,
        })
    return {"id": request_id, "message": "Demande enregistrée"}


@router.get("/admin/partner-requests")
async def list_partner_requests(
    status: Optional[str] = None,
    admin: dict = Depends(get_admin_user),
):
    if status and status not in STATUSES:
        raise HTTPException(status_code=400, detail="Statut invalide")
    query = {"status": status} if status else {}
    return await db.partner_requests.find(query, {"_id": 0}).sort("created_at", -1).to_list(200)


@router.put("/admin/partner-requests/{request_id}")
async def update_partner_request(
    request_id: str,
    data: PartnerRequestStatus,
    admin: dict = Depends(get_admin_user),
):
    result = await db.partner_requests.update_one(
        {"id": request_id},
        {"$set": {
            "status": data.status,
            "handled_by": admin["id"],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Demande introuvable")
    return {"message": "Statut mis à jour", "status": data.status}
