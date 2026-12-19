"""Check-in and walk-in registration schemas."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


class CheckinLookupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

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
    attended_before: bool
    phone_e164: str
    email: str | None
    church: str
    ticket_code: str
    registered_at: datetime
    checked_in_at: datetime | None
    source: str


class WalkInRegistrationCreate(BaseModel):
    """Walk-in registration payload — mirrors RegistrationCreate schema rules."""

    first_name: str = Field(..., min_length=2, max_length=150, description="First name of registrant")
    last_name: str = Field(..., min_length=2, max_length=150, description="Last name of registrant")
    other_names: str | None = Field(None, min_length=2, max_length=150, description="Other names of registrant")
    date_of_birth: str = Field(
        ...,
        description="Date of birth. Full date: YYYY-MM-DD. Partial (year optional): MM-DD.",
    )
    profession: str = Field(..., min_length=2, max_length=150, description="Profession of registrant")
    student_status: bool = Field(..., description="Whether the registrant is a student")
    school_name: str | None = Field(None, min_length=2, max_length=150, description="Name of the school if student_status is True")
    location: str = Field(..., min_length=2, max_length=150, description="Location or City of the registrant")
    accommodation_preference: str = Field(..., description="Camp Site Accommodation, Hotel, or Hostel")
    invitation_by_someone: bool = Field(..., description="Whether the registrant was invited by someone")
    invitation_by_who: str | None = Field(None, min_length=2, max_length=150, description="Name of the person who invited the registrant if invitation_by_someone is True")
    phone: str = Field(..., description="Phone number")
    email: EmailStr | None = Field(None, description="Optional email address")
    church: str = Field(..., min_length=2, max_length=150, description="Name of the church")
    attended_before: bool = Field(..., description="Has the person attended IYC before?")

    @model_validator(mode="before")
    @classmethod
    def empty_optional_strings_to_none(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for field in ("other_names", "school_name", "invitation_by_who", "email"):
                if data.get(field) == "":
                    data[field] = None
        return data

    @field_validator("date_of_birth")
    @classmethod
    def validate_date_of_birth(cls, v: str) -> str:
        """Accept YYYY-MM-DD or MM-DD. Reject anything else."""
        full = re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])", v)
        partial = re.fullmatch(r"(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])", v)
        if not full and not partial:
            raise ValueError(
                "date_of_birth must be YYYY-MM-DD (full) or MM-DD (partial, year omitted)"
            )
        return v


class CheckinConfirmResponse(BaseModel):
    detail: str
    checked_in_at: datetime
