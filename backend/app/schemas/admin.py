"""Schemas for the organizer admin API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field


class AdminStatsResponse(BaseModel):
    """Counts for the dashboard."""
    total_registered: int
    checked_in: int
    walk_ins: int
    pending_testimonials: int
    donations_success: int = 0
    donations_amount_minor: int = 0


class SettingsUpdate(BaseModel):
    """Payload to update site settings."""
    registration_open: bool | None = None
    registration_closes_at: datetime | None = None


class AdminRegistrationResponse(BaseModel):
    """Registration object for the admin table."""
    model_config = {"from_attributes": True}
    id: int
    first_name: str
    last_name: str
    other_names: str | None
    date_of_birth: str
    age: int | None
    profession: str
    student_status: bool
    school_name: str | None
    location: str
    accommodation_preference: str
    invitation_by_someone: bool
    invitation_by_who: str | None
    phone_e164: str
    email: str | None
    church: str
    attended_before: bool
    ticket_code: str
    source: str
    phone_verified_at: datetime | None
    registered_at: datetime
    checked_in_at: datetime | None


class PaginatedRegistrations(BaseModel):
    """Paginated list of registrations."""
    items: list[AdminRegistrationResponse]
    total: int
    skip: int
    limit: int

class UserAdminResponse(BaseModel):
    model_config = {"from_attributes": True}
    id: int
    name: str
    email: str
    role: str
    is_active: bool
    created_at: datetime

class UserCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    email: EmailStr
    password: str = Field(..., min_length=6)
    role: Literal["organizer", "volunteer"] = "volunteer"

class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    role: Literal["organizer", "volunteer"] | None = None
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=6)


class BroadcastSmsRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=480)
    audience: Literal["all", "checked_in", "not_checked_in"] = "all"


class BroadcastSmsResponse(BaseModel):
    total_recipients: int
    sent: int
    failed: int
    detail: str


class BroadcastSmsLogItem(BaseModel):
    model_config = {"from_attributes": True}
    id: int
    registration_id: int | None
    to_phone: str
    status: str
    created_at: datetime


class BroadcastSmsSummaryResponse(BaseModel):
    total_all: int
    total_checked_in: int
    total_not_checked_in: int
    recent_logs: list[BroadcastSmsLogItem]
