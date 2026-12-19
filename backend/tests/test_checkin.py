import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from datetime import date
from app.core.database import get_db
from app.main import app
from app.models.base import Base
from app.models.registration import Registration
from app.models.sms_log import SmsLog
from app.models.user import User
from app.core.security import generate_csrf_token, create_signed_session_token, hash_password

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
    vol = User(email="vol@test.com", password_hash=hash_password("test"), role="volunteer")
    session.add(vol)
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

def test_lookup_registration(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])
    
    reg = Registration(
        first_name="John",
        last_name="Doe",
        date_of_birth=date(1990, 1, 1),
        age=30,
        profession="Engineer",
        student_status=False,
        location="Test City",
        accommodation_preference="Hotel",
        invitation_by_someone=False,
        phone_e164="+233201234567",
        church="Grace",
        attended_before=False,
        ticket_code="TESTCODE",
        ticket_token="tok1",
        source="online"
    )
    db.add(reg)
    db.commit()

    res = client.get("/checkin/lookup/TESTCODE", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    assert res.json()["first_name"] == "John"
    assert res.json()["last_name"] == "Doe"

def test_search_registration(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    reg = Registration(
        first_name="John",
        last_name="Doe",
        date_of_birth=date(1990, 1, 1),
        age=30,
        profession="Engineer",
        student_status=False,
        location="Test City",
        accommodation_preference="Hotel",
        invitation_by_someone=False,
        phone_e164="+233201234567",
        church="Grace",
        attended_before=False,
        ticket_code="TESTCODE",
        ticket_token="tok1",
        source="online"
    )
    db.add(reg)
    db.commit()

    res = client.get("/checkin/search?q=John", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    assert len(res.json()) >= 1
    assert res.json()[0]["first_name"] == "John"
    assert res.json()[0]["last_name"] == "Doe"

def test_confirm_checkin(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])
    
    reg = Registration(
        first_name="John",
        last_name="Doe",
        date_of_birth=date(1990, 1, 1),
        age=30,
        profession="Engineer",
        student_status=False,
        location="Test City",
        accommodation_preference="Hotel",
        invitation_by_someone=False,
        phone_e164="+233201234567",
        church="Grace",
        attended_before=False,
        ticket_code="TESTCODE",
        ticket_token="tok1",
        source="online"
    )
    db.add(reg)
    db.commit()

    res = client.post("/checkin/confirm/TESTCODE", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    assert "checked_in_at" in res.json()

    # Second time should fail
    res2 = client.post("/checkin/confirm/TESTCODE", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res2.status_code == 400
    assert "Already checked in at" in res2.json()["detail"]

def test_walk_in(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    payload = {
        "first_name": "John",
        "last_name": "Doe",
        "date_of_birth": "1990-01-01",
        "profession": "Engineer",
        "student_status": False,
        "location": "Test City",
        "accommodation_preference": "Hotel",
        "invitation_by_someone": False,
        "phone": "0540001111",
        "church": "ICGC",
        "attended_before": True
    }

    res = client.post("/checkin/walk-in", json=payload, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    data = res.json()
    assert data["first_name"] == "John"
    assert data["last_name"] == "Doe"
    assert data["source"] == "walk_in"
    assert data["checked_in_at"] is not None

def test_walk_in_duplicate_phone(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    payload = {
        "first_name": "John",
        "last_name": "Doe",
        "date_of_birth": "1990-01-01",
        "profession": "Engineer",
        "student_status": False,
        "location": "Test City",
        "accommodation_preference": "Hotel",
        "invitation_by_someone": False,
        "phone": "0540001111", # same local phone
        "church": "ICGC",
        "attended_before": True
    }
    
    client.post("/checkin/walk-in", json=payload, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})

    res = client.post("/checkin/walk-in", json=payload, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 400
    assert "already registered" in res.json()["detail"]

def test_hyphenated_code_lookup_and_confirm(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    reg = Registration(
        first_name="Alice",
        last_name="Mensah",
        date_of_birth="1995-05-10",
        age=31,
        profession="Nurse",
        student_status=False,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="+233241112222",
        church="Central",
        attended_before=False,
        ticket_code="ABCD1234",
        ticket_token="tok-hyphen",
        source="online",
    )
    db.add(reg)
    db.commit()

    lookup_res = client.get("/checkin/lookup/abcd-1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert lookup_res.status_code == 200
    assert lookup_res.json()["ticket_code"] == "ABCD1234"

    confirm_res = client.post("/checkin/confirm/abcd-1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert confirm_res.status_code == 200
    assert confirm_res.json()["checked_in_at"] is not None

def test_organizer_can_checkin_and_walkin(client: TestClient, db: Session, monkeypatch):
    monkeypatch.setattr("app.services.sms.settings.sms_provider", "console")
    org = User(email="org@test.com", password_hash=hash_password("test"), role="organizer")
    db.add(org)
    db.commit()

    headers = get_auth_headers(db, "org@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    payload = {
        "first_name": "Kwame",
        "last_name": "Boateng",
        "date_of_birth": "1992-03-15",
        "profession": "Teacher",
        "student_status": False,
        "location": "Kumasi",
        "accommodation_preference": "hostel",
        "invitation_by_someone": False,
        "phone": "0243334444",
        "church": "Grace",
        "attended_before": False,
    }
    res = client.post("/checkin/walk-in", json=payload, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    assert res.json()["source"] == "walk_in"
    assert res.json()["checked_in_at"] is not None

    # Verify SMS was logged for walk-in check-in
    sms = db.query(SmsLog).filter_by(to_phone="+233243334444", template="checkin_walkin").first()
    assert sms is not None
    assert sms.status == "sent"

def test_confirm_checkin_sends_sms(client: TestClient, db: Session, monkeypatch):
    monkeypatch.setattr("app.services.sms.settings.sms_provider", "console")
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    reg = Registration(
        first_name="Ama",
        last_name="Serwaa",
        date_of_birth="06-15",
        age=None,
        profession="Designer",
        student_status=False,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="+233249998888",
        church="Grace",
        attended_before=True,
        ticket_code="SMS12345",
        ticket_token="tok-sms",
        source="online",
    )
    db.add(reg)
    db.commit()

    res = client.post("/checkin/confirm/SMS12345", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200

    sms = db.query(SmsLog).filter_by(registration_id=reg.id, template="checkin_success").first()
    assert sms is not None
    assert sms.status == "sent"

def test_walk_in_schema_matches_online_registration(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    # Partial date MM-DD and optional email should be accepted
    valid_partial = {
        "first_name": "Kofi",
        "last_name": "Appiah",
        "date_of_birth": "08-21",
        "profession": "Accountant",
        "student_status": False,
        "location": "Tema",
        "accommodation_preference": "hotel",
        "invitation_by_someone": False,
        "phone": "0245556666",
        "email": "kofi@example.com",
        "church": "Beacon",
        "attended_before": False,
    }
    res = client.post("/checkin/walk-in", json=valid_partial, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert res.status_code == 200
    assert res.json()["age"] is None
    assert res.json()["email"] == "kofi@example.com"

    # Invalid date_of_birth format should be rejected with 422
    bad_dob = {**valid_partial, "phone": "0245556667", "date_of_birth": "21/08/1995"}
    bad_res = client.post("/checkin/walk-in", json=bad_dob, headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert bad_res.status_code == 422


def test_uncheck_in_flow(client: TestClient, db: Session, monkeypatch):
    monkeypatch.setattr("app.services.sms.settings.sms_provider", "console")
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    reg = Registration(
        first_name="Yaw",
        last_name="Mensah",
        date_of_birth="1994-09-12",
        age=32,
        profession="Developer",
        student_status=False,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="+233247778888",
        church="Grace",
        attended_before=False,
        ticket_code="UNDO1234",
        ticket_token="tok-undo",
        source="online",
    )
    db.add(reg)
    db.commit()

    # Uncheck before check-in -> 400
    err_res = client.post("/checkin/uncheck/UNDO-1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert err_res.status_code == 400

    # Check in
    confirm_res = client.post("/checkin/confirm/UNDO1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert confirm_res.status_code == 200

    # Uncheck -> 200, clears checked_in_at & checked_in_by
    undo_res = client.post("/checkin/uncheck/UNDO-1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert undo_res.status_code == 200
    assert undo_res.json()["detail"] == "Check-in undone successfully."

    db.expire_all()
    updated = db.query(Registration).filter_by(ticket_code="UNDO1234").first()
    assert updated.checked_in_at is None
    assert updated.checked_in_by is None

    # Can check in again later
    reconfirm_res = client.post("/checkin/confirm/UNDO1234", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
    assert reconfirm_res.status_code == 200


def test_case_insensitive_search(client: TestClient, db: Session):
    headers = get_auth_headers(db, "vol@test.com")
    client.cookies.set("session_token", headers["cookie"].split("=")[1])

    reg = Registration(
        first_name="Christabel",
        last_name="Osei",
        other_names="Akua",
        date_of_birth="1998-02-14",
        age=28,
        profession="Student",
        student_status=True,
        location="Accra",
        accommodation_preference="camp_site",
        invitation_by_someone=False,
        phone_e164="+233240009999",
        church="Lighthouse Chapel",
        attended_before=False,
        ticket_code="CASE9876",
        ticket_token="tok-case",
        source="online",
    )
    db.add(reg)
    db.commit()

    for query in ("christabel", "CHRISTABEL", "oSeI", "christabel osei", "lighthouse", "case-9876"):
        res = client.get(f"/checkin/search?q={query}", headers={"X-CSRF-Token": headers["X-CSRF-Token"]})
        assert res.status_code == 200, f"Failed for query={query}"
        data = res.json()
        assert len(data) == 1, f"Expected 1 result for query={query}, got {len(data)}"
        assert data[0]["ticket_code"] == "CASE9876"
