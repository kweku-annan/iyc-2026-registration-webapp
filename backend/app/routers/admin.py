"""Admin API endpoints for organizers."""

from __future__ import annotations

import csv
import io
import os
import uuid
from typing import IO, Any

from fastapi import APIRouter, Depends, Query, UploadFile, File
from fastapi.responses import StreamingResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_organizer, verify_csrf
from app.core.exceptions import AppError
from app.models.registration import Registration
from app.models.settings import Settings
from app.models.sms_log import SmsLog
from app.models.testimonial import Testimonial
from app.models.partner import Partner
from app.models.user import User
from app.core.security import hash_password
from app.services.sms import send_sms
from app.schemas.admin import (
    AdminRegistrationResponse,
    AdminStatsResponse,
    BroadcastSmsRequest,
    BroadcastSmsResponse,
    BroadcastSmsSummaryResponse,
    PaginatedRegistrations,
    SettingsUpdate,
    UserAdminResponse,
    UserCreate,
    UserUpdate,
)
from app.schemas.partner import Partner as PartnerSchema, PartnerCreate, PartnerUpdate
from app.schemas.testimonial import TestimonialAdmin, TestimonialUpdate

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_organizer)])


@router.get("/stats", response_model=AdminStatsResponse)
def get_stats(db: Session = Depends(get_db)) -> AdminStatsResponse:  # noqa: B008
    """Get dashboard stats."""
    total_registered = db.query(func.count(Registration.id)).scalar() or 0
    checked_in = db.query(func.count(Registration.id)).filter(Registration.checked_in_at.is_not(None)).scalar() or 0
    walk_ins = db.query(func.count(Registration.id)).filter(Registration.source == "walk_in").scalar() or 0
    pending_testimonials = db.query(func.count(Testimonial.id)).filter(Testimonial.status == "pending").scalar() or 0

    return AdminStatsResponse(
        total_registered=total_registered,
        checked_in=checked_in,
        walk_ins=walk_ins,
        pending_testimonials=pending_testimonials,
        donations_success=0,
        donations_amount_minor=0,
    )


@router.get("/registrations", response_model=PaginatedRegistrations)
def get_registrations(
    search: str = "",
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db)  # noqa: B008
) -> PaginatedRegistrations:
    """Get a paginated list of registrations with optional search."""
    query = db.query(Registration)

    if search:
        clean_search = search.strip()
        if clean_search:
            lower_search = clean_search.lower()
            search_pattern = f"%{lower_search}%"
            code_pattern = f"%{clean_search.replace('-', '').lower()}%"
            first_last = func.lower(Registration.first_name + " " + Registration.last_name)
            query = query.filter(
                or_(
                    func.lower(Registration.first_name).like(search_pattern),
                    func.lower(Registration.last_name).like(search_pattern),
                    func.lower(func.coalesce(Registration.other_names, "")).like(search_pattern),
                    first_last.like(search_pattern),
                    func.lower(Registration.church).like(search_pattern),
                    func.lower(Registration.phone_e164).like(search_pattern),
                    func.lower(Registration.ticket_code).like(code_pattern),
                )
            )

    total = query.count()
    items = query.order_by(Registration.registered_at.desc()).offset(skip).limit(limit).all()

    # We use model_validate inside a list comp, but returning a dict works with FastAPI's serialization
    return PaginatedRegistrations(
        items=[AdminRegistrationResponse.model_validate(item) for item in items],
        total=total,
        skip=skip,
        limit=limit
    )


@router.get("/registrations/export.csv")
def export_registrations_csv(db: Session = Depends(get_db)) -> StreamingResponse:  # noqa: B008
    """Export all registrations as a CSV file."""
    registrations = db.query(Registration).order_by(Registration.registered_at.desc()).all()

    # Use StringIO to hold CSV data
    output = io.StringIO()
    writer = csv.writer(output)

    # Header
    writer.writerow([
        "ID", "First Name", "Last Name", "Other Names", "Date of Birth",
        "Age", "Profession", "Student", "School", "Location", "Accommodation Preference",
        "Invited By Someone", "Invited By",
        "Phone (E.164)", "Email", "Church", "Attended Before", "Ticket Code", "Source",
        "Registered At", "Verified At", "Checked In At"
    ])

    # Rows
    for reg in registrations:
        writer.writerow([
            reg.id,
            reg.first_name,
            reg.last_name,
            reg.other_names or "",
            reg.date_of_birth,
            reg.age,
            reg.profession,
            "Yes" if reg.student_status else "No",
            reg.school_name or "",
            reg.location or "",
            reg.accommodation_preference or "",
            "Yes" if reg.invitation_by_someone else "No",
            reg.invitation_by_who or "",
            reg.phone_e164,
            reg.email or "",
            reg.church,
            "Yes" if reg.attended_before else "No",
            reg.ticket_code,
            reg.source,
            reg.registered_at.isoformat() if reg.registered_at else "",
            reg.phone_verified_at.isoformat() if reg.phone_verified_at else "",
            reg.checked_in_at.isoformat() if reg.checked_in_at else ""
        ])

    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=iyc-2026-registrations.csv"}
    )


@router.get("/registrations/export.xlsx")
def export_registrations_excel(db: Session = Depends(get_db)) -> StreamingResponse:  # noqa: B008
    """Export all registrations as an Excel file."""
    import openpyxl
    from openpyxl.utils import get_column_letter

    registrations = db.query(Registration).order_by(Registration.registered_at.desc()).all()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Registrations"

    headers = [
        "ID", "First Name", "Last Name", "Other Names", "Date of Birth",
        "Age", "Profession", "Student", "School", "Location", "Accommodation Preference",
        "Invited By Someone", "Invited By",
        "Phone (E.164)", "Email", "Church", "Attended Before", "Ticket Code", "Source",
        "Registered At", "Verified At", "Checked In At"
    ]
    ws.append(headers)

    for reg in registrations:
        row = [
            reg.id,
            reg.first_name,
            reg.last_name,
            reg.other_names or "",
            str(reg.date_of_birth) if reg.date_of_birth else "",
            reg.age,
            reg.profession,
            "Yes" if reg.student_status else "No",
            reg.school_name or "",
            reg.location or "",
            reg.accommodation_preference or "",
            "Yes" if reg.invitation_by_someone else "No",
            reg.invitation_by_who or "",
            reg.phone_e164,
            reg.email or "",
            reg.church,
            "Yes" if reg.attended_before else "No",
            reg.ticket_code,
            reg.source,
            reg.registered_at.isoformat() if reg.registered_at else "",
            reg.phone_verified_at.isoformat() if reg.phone_verified_at else "",
            reg.checked_in_at.isoformat() if reg.checked_in_at else ""
        ]
        ws.append(row)

    # Auto-adjust column widths
    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_length = 0
        col_letter = get_column_letter(col_idx)
        for cell in col_cells:
            try:
                if len(str(cell.value)) > max_length:
                    max_length = len(str(cell.value))
            except (TypeError, AttributeError):
                pass
        ws.column_dimensions[col_letter].width = max_length + 2

    # Save workbook to memory
    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=iyc-2026-registrations.xlsx"}
    )


@router.patch("/settings", dependencies=[Depends(verify_csrf)])
def update_settings(
    payload: SettingsUpdate,
    db: Session = Depends(get_db)  # noqa: B008
) -> dict[str, Any]:
    """Update global settings like registration close time."""
    settings_row = db.get(Settings, 1)
    if not settings_row:
        raise AppError("Settings row not found.", code="not_found", status_code=404)

    if payload.registration_open is not None:
        settings_row.registration_open = payload.registration_open
    if payload.registration_closes_at is not None:
        settings_row.registration_closes_at = payload.registration_closes_at

    db.commit()
    return {"detail": "Settings updated"}


@router.delete("/registrations/{reg_id}", dependencies=[Depends(verify_csrf)])
def anonymize_registration(
    reg_id: int,
    db: Session = Depends(get_db)  # noqa: B008
) -> dict[str, str]:
    """Anonymize a registration per privacy request."""
    reg = db.get(Registration, reg_id)
    if not reg:
        raise AppError("Registration not found", code="not_found", status_code=404)

    # Overwrite PII, keeping structural integrity
    reg.first_name = "Anonymized"
    reg.last_name = "User"
    reg.other_names = None
    reg.date_of_birth = "01-01"  # Anonymized — year intentionally omitted
    reg.age = None
    reg.profession = "Anonymized"
    reg.student_status = False
    reg.school_name = None
    reg.invitation_by_someone = False
    reg.invitation_by_who = None
    reg.phone_e164 = f"anon-{reg.ticket_code}"
    reg.church = "Anonymized"

    db.commit()
    return {"detail": f"Registration {reg.ticket_code} anonymized successfully"}


@router.get("/testimonials", response_model=list[TestimonialAdmin])
def get_admin_testimonials(
    db: Session = Depends(get_db)  # noqa: B008
):
    """List all testimonials for moderation."""
    stmt = select(Testimonial).order_by(Testimonial.created_at.desc())
    return db.execute(stmt).scalars().all()


@router.patch("/testimonials/{t_id}", response_model=TestimonialAdmin, dependencies=[Depends(verify_csrf)])
def update_testimonial(
    t_id: int,
    payload: TestimonialUpdate,
    db: Session = Depends(get_db)  # noqa: B008
):
    """Approve/Reject or feature a testimonial."""
    testimonial = db.get(Testimonial, t_id)
    if not testimonial:
        raise AppError("Testimonial not found", code="not_found", status_code=404)

    if payload.body is not None:
        testimonial.body = payload.body
    if payload.status is not None:
        testimonial.status = payload.status
    if payload.featured is not None:
        testimonial.featured = payload.featured

    db.commit()
    db.refresh(testimonial)
    return testimonial

# ── Partners ──────────────────────────────────────────────────────────────────

@router.get("/partners", response_model=list[PartnerSchema])
def get_admin_partners(db: Session = Depends(get_db)):  # noqa: B008
    """List all partners, including inactive."""
    stmt = select(Partner).order_by(Partner.sort_order.asc(), Partner.name.asc())
    return db.execute(stmt).scalars().all()

@router.post("/partners", response_model=PartnerSchema, dependencies=[Depends(verify_csrf)])
def create_partner(
    payload: PartnerCreate,
    db: Session = Depends(get_db)  # noqa: B008
):
    """Create a new partner."""
    partner = Partner(
        name=payload.name,
        logo_url=payload.logo_url,
        website_url=payload.website_url,
        location=payload.location,
        sort_order=payload.sort_order,
        is_active=payload.is_active,
    )
    db.add(partner)
    db.commit()
    db.refresh(partner)
    return partner

@router.patch("/partners/{p_id}", response_model=PartnerSchema, dependencies=[Depends(verify_csrf)])
def update_partner(
    p_id: int,
    payload: PartnerUpdate,
    db: Session = Depends(get_db)  # noqa: B008
):
    """Update a partner."""
    partner = db.get(Partner, p_id)
    if not partner:
        raise AppError("Partner not found", code="not_found", status_code=404)
        
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(partner, key, value)
        
    db.commit()
    db.refresh(partner)
    return partner

@router.delete("/partners/{p_id}", dependencies=[Depends(verify_csrf)])
def delete_partner(
    p_id: int,
    db: Session = Depends(get_db)  # noqa: B008
):
    """Delete a partner."""
    partner = db.get(Partner, p_id)
    if not partner:
        raise AppError("Partner not found", code="not_found", status_code=404)
        
    db.delete(partner)
    db.commit()
    return {"detail": "Partner deleted"}

# ── Users (Organizers & Volunteers) ───────────────────────────────────────────

@router.get("/users", response_model=list[UserAdminResponse])
def get_admin_users(db: Session = Depends(get_db)):  # noqa: B008
    """List all staff users."""
    return db.execute(select(User).order_by(User.created_at.desc())).scalars().all()

@router.post("/users", response_model=UserAdminResponse, dependencies=[Depends(verify_csrf)])
def create_admin_user(
    payload: UserCreate,
    db: Session = Depends(get_db)  # noqa: B008
):
    """Create a new staff user."""
    normalized_email = str(payload.email).strip().lower()
    # Check if email exists (case-insensitive)
    if db.execute(select(User).where(func.lower(User.email) == normalized_email)).scalar_one_or_none():
        raise AppError("User with this email already exists.", code="email_exists", status_code=400)

    user = User(
        name=payload.name.strip(),
        email=normalized_email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

@router.patch("/users/{u_id}", response_model=UserAdminResponse, dependencies=[Depends(verify_csrf)])
def update_admin_user(
    u_id: int,
    payload: UserUpdate,
    db: Session = Depends(get_db),  # noqa: B008
    current_user: User = Depends(require_organizer),  # noqa: B008
):
    """Update a staff user (role, status, reset password)."""
    user = db.get(User, u_id)
    if not user:
        raise AppError("User not found", code="not_found", status_code=404)

    if u_id == current_user.id:
        if payload.is_active is False:
            raise AppError("You cannot deactivate your own account.", code="cannot_deactivate_self", status_code=400)
        if payload.role is not None and payload.role != current_user.role:
            raise AppError("You cannot change your own role.", code="cannot_change_own_role", status_code=400)

    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.role is not None:
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
    if payload.password is not None and payload.password.strip():
        user.password_hash = hash_password(payload.password)

    db.commit()
    db.refresh(user)
    return user

@router.delete("/users/{u_id}", dependencies=[Depends(verify_csrf)])
def delete_admin_user(
    u_id: int,
    db: Session = Depends(get_db),  # noqa: B008
    current_user: User = Depends(require_organizer),  # noqa: B008
):
    """Delete a staff user if they haven't checked anyone in."""
    if u_id == current_user.id:
        raise AppError("You cannot delete your own account.", code="cannot_delete_self", status_code=400)

    user = db.get(User, u_id)
    if not user:
        raise AppError("User not found", code="not_found", status_code=404)

    # Check if they have checked anyone in
    checked_in_count = db.execute(
        select(func.count(Registration.id)).where(Registration.checked_in_by == u_id)
    ).scalar() or 0

    if checked_in_count > 0:
        raise AppError(
            "Cannot delete a user who has checked in attendees. Please deactivate their account instead.", 
            code="user_has_history", 
            status_code=400
        )

    db.delete(user)
    db.commit()
    return {"detail": "User deleted"}


# ── Uploads ───────────────────────────────────────────────────────────────────

# 5 MB hard limit on uploaded images.
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB

# Only allow safe, browser-renderable raster image types.
_ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "gif", "webp"}
_ALLOWED_CONTENT_TYPES = {
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
}
# Map content-type → canonical extension so we never rely on the client filename.
_CONTENT_TYPE_TO_EXT: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/gif": "gif",
    "image/webp": "webp",
}


@router.post("/upload/image", dependencies=[Depends(verify_csrf)])
def upload_image(file: UploadFile = File(...)):
    """Upload an image and return its public URL.

    Enforces:
    - Allowed content-types: JPEG, PNG, GIF, WebP.
    - Maximum file size: 5 MB.
    - Extension is derived from the validated content-type, never from the
      client-supplied filename, to prevent extension-spoofing attacks.
    """
    # 1. Validate content-type (defence-in-depth; clients can spoof this, but
    #    it stops the common case of accidentally uploading wrong file types).
    content_type = (file.content_type or "").lower().split(";")[0].strip()
    if content_type not in _ALLOWED_CONTENT_TYPES:
        raise AppError(
            f"Unsupported file type. Allowed types: {', '.join(sorted(_ALLOWED_CONTENT_TYPES))}.",
            code="invalid_file_type",
            status_code=400,
        )

    # 2. Read the file into memory up to the size limit + 1 byte so we can
    #    detect oversized files without loading the whole thing.
    chunk: IO[bytes] = file.file
    data = chunk.read(_MAX_UPLOAD_BYTES + 1)
    if len(data) > _MAX_UPLOAD_BYTES:
        raise AppError(
            "File too large. Maximum allowed size is 5 MB.",
            code="file_too_large",
            status_code=413,
        )

    # 3. Derive a safe extension from the validated content-type.
    ext = _CONTENT_TYPE_TO_EXT.get(content_type, "jpg")
    filename = f"{uuid.uuid4().hex}.{ext}"
    backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    upload_dir = os.environ.get("UPLOAD_DIR", os.path.join(backend_dir, "uploads"))
    filepath = os.path.join(upload_dir, filename)

    # 4. Write to disk.
    with open(filepath, "wb") as buffer:
        buffer.write(data)

    return {"url": f"/uploads/{filename}"}


# ── Broadcast SMS ─────────────────────────────────────────────────────────────

def _format_broadcast_message(template: str, first_name: str) -> str:
    """Personalize a broadcast SMS with the registrant's first name."""
    clean_name = first_name.strip() or "Friend"
    clean_body = template.strip()
    if "{first_name}" in clean_body:
        return clean_body.replace("{first_name}", clean_name)
    return f"Hi {clean_name},\n{clean_body}"


@router.get("/sms/broadcast/summary", response_model=BroadcastSmsSummaryResponse)
def get_broadcast_sms_summary(db: Session = Depends(get_db)):  # noqa: B008
    """Return eligible recipient counts by audience and recent broadcast SMS logs."""
    active_filter = ~Registration.phone_e164.startswith("anon-")

    total_all = db.execute(
        select(func.count(Registration.id)).where(active_filter)
    ).scalar() or 0
    total_checked_in = db.execute(
        select(func.count(Registration.id)).where(active_filter, Registration.checked_in_at.is_not(None))
    ).scalar() or 0
    total_not_checked_in = db.execute(
        select(func.count(Registration.id)).where(active_filter, Registration.checked_in_at.is_(None))
    ).scalar() or 0

    recent_logs = db.execute(
        select(SmsLog)
        .where(SmsLog.template == "broadcast")
        .order_by(SmsLog.created_at.desc())
        .limit(20)
    ).scalars().all()

    return BroadcastSmsSummaryResponse(
        total_all=total_all,
        total_checked_in=total_checked_in,
        total_not_checked_in=total_not_checked_in,
        recent_logs=recent_logs,
    )


@router.post("/sms/broadcast", response_model=BroadcastSmsResponse, dependencies=[Depends(verify_csrf)])
def send_broadcast_sms(
    payload: BroadcastSmsRequest,
    db: Session = Depends(get_db),  # noqa: B008
):
    """Send a personalized broadcast SMS (including first name) to registrants."""
    if not payload.message.strip():
        raise AppError("Message cannot be empty.", code="empty_message", status_code=400)

    stmt = select(Registration).where(~Registration.phone_e164.startswith("anon-"))
    if payload.audience == "checked_in":
        stmt = stmt.where(Registration.checked_in_at.is_not(None))
    elif payload.audience == "not_checked_in":
        stmt = stmt.where(Registration.checked_in_at.is_(None))

    recipients = db.execute(stmt.order_by(Registration.id.asc())).scalars().all()
    if not recipients:
        raise AppError("No eligible recipients found for this audience.", code="no_recipients", status_code=400)

    sent = 0
    failed = 0
    for reg in recipients:
        personalized = _format_broadcast_message(payload.message, reg.first_name)
        result = send_sms(
            db=db,
            to_phone=reg.phone_e164,
            template="broadcast",
            message=personalized,
            registration_id=reg.id,
        )
        if result.status == "sent":
            sent += 1
        else:
            failed += 1

    return BroadcastSmsResponse(
        total_recipients=len(recipients),
        sent=sent,
        failed=failed,
        detail=f"Broadcast finished: {sent} sent, {failed} failed.",
    )
