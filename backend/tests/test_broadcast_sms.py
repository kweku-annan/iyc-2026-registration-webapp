from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import get_db
from app.core.security import create_signed_session_token, generate_csrf_token, hash_password
from app.main import app
from app.models.base import Base
from app.models.registration import Registration
from app.models.sms_log import SmsLog
from app.models.user import User

engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


@pytest.fixture()
def db():
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()

    org = User(name="Org", email="org@test.com", password_hash=hash_password("test"), role="organizer")
    vol = User(name="Vol", email="vol@test.com", password_hash=hash_password("test"), role="volunteer")
    session.add_all([org, vol])

    r1 = Registration(
        first_name="Kofi",
        last_name="Mensah",
        date_of_birth="1995-04-12",
        age=31,
        profession="Teacher",
        student_status=False,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="+233241111111",
        church="Grace",
        attended_before=False,
        ticket_code="CODE0001",
        ticket_token="tok-1",
        source="online",
        checked_in_at=datetime.now(timezone.utc),
    )
    r2 = Registration(
        first_name="Ama",
        last_name="Boateng",
        date_of_birth="07-20",
        age=None,
        profession="Nurse",
        student_status=False,
        location="Kumasi",
        accommodation_preference="hotel",
        invitation_by_someone=False,
        phone_e164="+233242222222",
        church="Beacon",
        attended_before=True,
        ticket_code="CODE0002",
        ticket_token="tok-2",
        source="online",
        checked_in_at=None,
    )
    r_anon = Registration(
        first_name="Anonymized",
        last_name="User",
        date_of_birth="01-01",
        age=None,
        profession="Anonymized",
        student_status=False,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="anon-CODE0003",
        church="Anonymized",
        attended_before=False,
        ticket_code="CODE0003",
        ticket_token="tok-3",
        source="online",
    )
    session.add_all([r1, r2, r_anon])
    session.commit()

    yield session
    session.close()
    Base.metadata.drop_all(engine)
    engine.dispose()


@pytest.fixture()
def client(db: Session) -> TestClient:
    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app, base_url="https://testserver") as c:
        yield c
    app.dependency_overrides.clear()


def get_auth_headers(db: Session, email: str) -> dict[str, str]:
    user = db.query(User).filter_by(email=email).first()
    csrf = generate_csrf_token()
    token = create_signed_session_token(user.id, user.role, csrf)
    return {"cookie": f"session_token={token}", "X-CSRF-Token": csrf}


def test_broadcast_summary_counts(client: TestClient, db: Session):
    headers = get_auth_headers(db, "org@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    res = client.get("/admin/sms/broadcast/summary", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    data = res.json()
    assert data["total_all"] == 2
    assert data["total_checked_in"] == 1
    assert data["total_not_checked_in"] == 1


def test_broadcast_sms_with_placeholder_and_auto_prefix(client: TestClient, db: Session, monkeypatch):
    monkeypatch.setattr("app.services.sms.settings.sms_provider", "console")
    sent_messages: list[tuple[str, str]] = []

    from app.services import sms as sms_service
    orig_send = sms_service.ConsoleSmsProvider.send

    def spy_send(self, to_e164: str, message: str):
        sent_messages.append((to_e164, message))
        return orig_send(self, to_e164, message)

    monkeypatch.setattr(sms_service.ConsoleSmsProvider, "send", spy_send)

    headers = get_auth_headers(db, "org@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    # 1. With {first_name} placeholder to all
    res = client.post(
        "/admin/sms/broadcast",
        json={"message": "Hello {first_name}, session starts at 6pm!", "audience": "all"},
        headers={"X-CSRF-Token": headers["X-CSRF-Token"]},
    )
    assert res.status_code == 200
    assert res.json()["total_recipients"] == 2
    assert res.json()["sent"] == 2
    assert ("+233241111111", "Hello Kofi, session starts at 6pm!") in sent_messages
    assert ("+233242222222", "Hello Ama, session starts at 6pm!") in sent_messages

    # 2. Without {first_name} placeholder to checked_in only -> auto-prepends Hi <first_name>,
    sent_messages.clear()
    res2 = client.post(
        "/admin/sms/broadcast",
        json={"message": "Dinner is served in the main hall.", "audience": "checked_in"},
        headers={"X-CSRF-Token": headers["X-CSRF-Token"]},
    )
    assert res2.status_code == 200
    assert res2.json()["total_recipients"] == 1
    assert sent_messages == [("+233241111111", "Hi Kofi,\nDinner is served in the main hall.")]

    logs = db.query(SmsLog).filter_by(template="broadcast").all()
    assert len(logs) == 3


def test_volunteer_cannot_broadcast_sms(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    res = client.post(
        "/admin/sms/broadcast",
        json={"message": "Test", "audience": "all"},
        headers={"X-CSRF-Token": headers["X-CSRF-Token"]},
    )
    assert res.status_code == 403
