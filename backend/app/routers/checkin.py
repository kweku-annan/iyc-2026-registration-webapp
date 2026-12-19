"""Check-in and walk-in registration endpoints for volunteers and organizers."""

from __future__ import annotations

from datetime import datetime, timezone

import phonenumbers
from fastapi import APIRouter, Depends
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings as app_settings
from app.core.database import get_db
from app.core.dependencies import require_volunteer, verify_csrf
from app.core.exceptions import AppError
from app.models.registration import Registration
from app.models.user import User
from app.schemas.checkin import (
    CheckinConfirmResponse,
    CheckinLookupResponse,
    WalkInRegistrationCreate,
)
from app.services.phones import normalize_phone
from app.services.registration import calculate_age
from app.services.sms import send_sms
from app.services.tickets import generate_ticket_token, generate_unique_ticket_code

router = APIRouter(prefix="/checkin", tags=["checkin"], dependencies=[Depends(require_volunteer)])


def _normalize_ticket_code(code: str) -> str:
    """Strip hyphens/whitespace and uppercase a ticket code."""
    return code.replace("-", "").strip().upper()


@router.get("/lookup/{code}", response_model=CheckinLookupResponse)
def lookup_registration(code: str, db: Session = Depends(get_db)):
    """Lookup a registration by ticket code."""
    normalized = _normalize_ticket_code(code)
    reg = db.execute(select(Registration).where(Registration.ticket_code == normalized)).scalar_one_or_none()
    if not reg:
        raise AppError("Ticket not found.", code="not_found", status_code=404)
    return reg


@router.get("/search", response_model=list[CheckinLookupResponse])
def search_registrations(q: str, db: Session = Depends(get_db)):
    """Search for registrations by name, phone, or code."""
    search_term = f"%{q}%"
    code_search_term = f"%{_normalize_ticket_code(q)}%"

    # Try normalizing as phone
    phone_search = q
    try:
        parsed = phonenumbers.parse(q, "GH")
        if phonenumbers.is_valid_number(parsed):
            phone_search = phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
    except phonenumbers.NumberParseException:
        pass

    regs = db.execute(
        select(Registration)
        .where(
            or_(
                Registration.first_name.ilike(search_term),
                Registration.last_name.ilike(search_term),
                Registration.other_names.ilike(search_term),
                Registration.phone_e164.ilike(f"%{phone_search}%"),
                Registration.ticket_code.ilike(code_search_term),
            )
        )
        .order_by(Registration.first_name.asc(), Registration.last_name.asc())
        .limit(20)
    ).scalars().all()
    return regs


@router.post("/confirm/{code}", response_model=CheckinConfirmResponse, dependencies=[Depends(verify_csrf)])
def confirm_checkin(
    code: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_volunteer),
):
    """Confirm check-in for a ticket and send confirmation SMS."""
    normalized = _normalize_ticket_code(code)
    reg = db.execute(select(Registration).where(Registration.ticket_code == normalized)).scalar_one_or_none()
    if not reg:
        raise AppError("Ticket not found.", code="not_found", status_code=404)

    if reg.checked_in_at:
        raise AppError(
            f"Already checked in at {reg.checked_in_at.strftime('%Y-%m-%d %H:%M:%S')}",
            code="already_checked_in",
            status_code=400,
        )

    reg.checked_in_at = datetime.now(timezone.utc)
    reg.checked_in_by = current_user.id

    db.commit()
    db.refresh(reg)

    message = (
        f"Hi {reg.first_name.upper()}!\n"
        "You have successfully checked in for IYC-2026. Welcome!"
    )
    send_sms(db, reg.phone_e164, "checkin_success", message, registration_id=reg.id)

    return CheckinConfirmResponse(
        detail="Check-in confirmed successfully.",
        checked_in_at=reg.checked_in_at,
    )


@router.post("/walk-in", response_model=CheckinLookupResponse, dependencies=[Depends(verify_csrf)])
def walk_in_registration(
    payload: WalkInRegistrationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_volunteer),
):
    """Register and check in a walk-in attendee immediately."""
    e164_phone = normalize_phone(payload.phone)

    # Check for existing
    existing = db.execute(select(Registration).where(Registration.phone_e164 == e164_phone)).scalar_one_or_none()
    if existing:
        raise AppError(
            "This phone number is already registered. Please search and check in the existing record instead.",
            code="already_registered",
            status_code=400,
        )

    code = generate_unique_ticket_code(db)
    token = generate_ticket_token()
    now = datetime.now(timezone.utc)

    reg = Registration(
        first_name=payload.first_name,
        last_name=payload.last_name,
        other_names=payload.other_names,
        date_of_birth=payload.date_of_birth,
        profession=payload.profession,
        student_status=payload.student_status,
        school_name=payload.school_name,
        location=payload.location,
        accommodation_preference=payload.accommodation_preference,
        invitation_by_someone=payload.invitation_by_someone,
        invitation_by_who=payload.invitation_by_who,
        phone_e164=e164_phone,
        email=payload.email,
        church=payload.church,
        attended_before=payload.attended_before,
        age=calculate_age(payload.date_of_birth),
        ticket_code=code,
        ticket_token=token,
        source="walk_in",
        phone_verified_at=now,  # Assumed verified since staff is present
        checked_in_at=now,
        checked_in_by=current_user.id,
    )

    db.add(reg)
    db.commit()
    db.refresh(reg)

    url = f"{app_settings.frontend_origin}/ticket/{reg.ticket_token}"
    message = (
        f"Hi {reg.first_name.upper()}!\n"
        f"You have successfully checked in for IYC-2026. "
        f"Your ticket code is {reg.ticket_code}. View your ticket here: {url}"
    )
    send_sms(db, reg.phone_e164, "checkin_walkin", message, registration_id=reg.id)

    return reg
