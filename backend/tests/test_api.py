from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.auth import AuthenticatedUser, verify_google_id_token
from backend.main import app

client = TestClient(app)

SAMPLE_PROFILE = {
    "family_name": "Sharma Family",
    "baby_name": "Aarav",
    "due_or_birth_date": "2026-12-28",
    "is_baby_born": False,
    "delivery_hospital": "El Camino Health",
    "delivery_city": "Mountain View, CA",
    "delivery_country": "United States",
    "citizenship_visa_context": "Indian citizens in USA on H-1B needing newborn US passport and Indian OCI",
    "household_care_setup": "Parents + visiting grandparents",
    "feeding_preference": "combo",
}


def test_health_and_security_headers() -> None:
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "Content-Security-Policy" in resp.headers
    assert resp.headers["X-Content-Type-Options"] == "nosniff"


def test_unauthenticated_requests_rejected() -> None:
    resp = client.post("/api/generate-plan", json=SAMPLE_PROFILE)
    assert resp.status_code == 401

    resp_ask = client.post(
        "/api/ask",
        json={
            "question": "What documents do I need before leaving the hospital?",
            "context_type": "checklist_stage",
            "family_profile": SAMPLE_PROFILE,
        },
    )
    assert resp_ask.status_code == 401


def test_authenticated_generate_plan_and_ask() -> None:
    fake_user = AuthenticatedUser(sub="sub-123", email="priya@gmail.com", name="Priya")
    app.dependency_overrides[verify_google_id_token] = lambda: fake_user
    try:
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
            resp = client.post("/api/generate-plan", json=SAMPLE_PROFILE)
            assert resp.status_code == 200
            data = resp.json()
            assert len(data["stages"]) == 4
            assert [s["stage_key"] for s in data["stages"]] == [
                "pre_delivery",
                "delivery_hospital",
                "post_birth_docs",
                "newborn_routine",
            ]
            # Verify cross-border passport/OCI awareness in Stage 3
            post_docs = " ".join(t["title"] for t in data["stages"][2]["tasks"]).lower()
            assert "passport" in post_docs
            assert "birth certificate" in post_docs

            resp_ask = client.post(
                "/api/ask",
                json={
                    "question": "What documents do I need before leaving the hospital for a newborn passport?",
                    "context_type": "checklist_stage",
                    "context_title": "Post-Birth Documentation & Legal",
                    "family_profile": SAMPLE_PROFILE,
                },
            )
            assert resp_ask.status_code == 200
            ask_data = resp_ask.json()
            assert "disclaimer" in ask_data
            assert len(ask_data["key_takeaways"]) >= 3
            assert len(ask_data["suggested_documents"]) >= 2
    finally:
        app.dependency_overrides.clear()


def test_sample_schema_json_valid() -> None:
    root = Path(__file__).resolve().parent.parent.parent
    schema = json.loads((root / "schema" / "babybaton_data.schema.json").read_text())
    sample = json.loads((root / "schema" / "sample_babybaton_data.json").read_text())
    for key in schema["required"]:
        assert key in sample, f"Missing required key: {key}"


def test_birth_chart_endpoint_karnataka_mysore() -> None:
    # Unauthenticated rejected
    payload = {
        "baby_name": "Aarav",
        "family_name": "Sharma Family",
        "birth_datetime_iso": "2026-12-22T20:00:00-08:00",
        "birth_timezone": "America/Los_Angeles",
        "birth_city": "Mysuru",
        "birth_country": "India",
    }
    assert client.post("/api/birth-chart", json=payload).status_code == 401

    fake_user = AuthenticatedUser(sub="sub-123", email="priya@gmail.com", name="Priya")
    app.dependency_overrides[verify_google_id_token] = lambda: fake_user
    try:
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
            resp = client.post("/api/birth-chart", json=payload)
            assert resp.status_code == 200
            chart = resp.json()
            assert "Karnataka / Mysore" in chart["style"]
            assert len(chart["rashi_chart"]) == 12
            assert len(chart["navamsha_chart"]) == 12
            assert len(chart["planets"]) == 9
            assert chart["panchanga"]["nakshatra_pada"] in (1, 2, 3, 4)
            assert chart["panchanga"]["namakarana_pada_syllable"]
            assert chart["cache_key"].endswith("|karnataka_mysore")
            # Confirm exactly one Lagna box in D1 Rashi chart
            lagna_boxes = [b for b in chart["rashi_chart"] if b["is_lagna"]]
            assert len(lagna_boxes) == 1
    finally:
        app.dependency_overrides.clear()


def test_doctor_summary_and_public_report_proxy() -> None:
    payload = {
        "baby_name": "Aarav",
        "is_baby_born": True,
        "due_or_birth_date": "2026-12-22",
        "feeding_preference": "combo",
        "window_days": 7,
        "metrics_summary": "Feeding: 42 total (6/day, avg gap 3h 15m). Diapers: 38 wet, 14 dirty.",
        "parent_questions": ["Is 6 wet diapers/day sufficient?"],
    }
    assert client.post("/api/doctor-summary", json=payload).status_code == 401

    fake_user = AuthenticatedUser(sub="sub-123", email="priya@gmail.com", name="Priya")
    app.dependency_overrides[verify_google_id_token] = lambda: fake_user
    try:
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
            resp = client.post("/api/doctor-summary", json=payload)
            assert resp.status_code == 200
            body = resp.json()
            assert body["window_days"] == 7
            assert len(body["summary_bullets"]) >= 3
            assert "disclaimer" in body
    finally:
        app.dependency_overrides.clear()

    # Invalid Drive file ID rejected
    assert client.get("/api/public-report/bad!id").status_code == 400

    class _FakeResp:
        def __init__(self, status_code: int, content: bytes) -> None:
            self.status_code = status_code
            self.content = content

        def json(self):
            return json.loads(self.content.decode("utf-8"))

    # Revoked report (Drive redirects to HTML sign-in) -> 404 + no-store
    with patch("backend.main.requests.get", return_value=_FakeResp(200, b"<html>Sign in</html>")):
        revoked = client.get("/api/public-report/1AbCdEfGhIjKlMnOpQrStUvWxYz")
        assert revoked.status_code == 404
        assert revoked.headers.get("cache-control") == "no-store"

    # Valid sanitized doctor report JSON -> 200 + no-store
    valid_doc = {
        "schema_type": "babybaton_doctor_report_v1",
        "generated_at": "2026-12-26T03:00:00Z",
        "window_days": 7,
        "baby_summary": {"baby_name": "Aarav"},
    }
    with patch(
        "backend.main.requests.get",
        return_value=_FakeResp(200, json.dumps(valid_doc).encode("utf-8")),
    ):
        ok = client.get("/api/public-report/1AbCdEfGhIjKlMnOpQrStUvWxYz")
        assert ok.status_code == 200
        assert ok.headers.get("cache-control") == "no-store"
        assert ok.json()["schema_type"] == "babybaton_doctor_report_v1"


def test_gemini_response_schemas_compatible_with_mldev() -> None:
    """Ensure every Pydantic response_schema passes google-genai's Gemini API (mldev) schema transformer."""
    from google import genai
    from google.genai import _transformers as genai_transformers

    from backend.schemas import (
        AskStructuredSchema,
        BirthChartInsightSchema,
        DoctorSummaryStructuredSchema,
        GeneratedPlanSchema,
    )

    dummy_client = genai.Client(api_key="test-key-not-sent")
    for schema_cls in (
        GeneratedPlanSchema,
        AskStructuredSchema,
        BirthChartInsightSchema,
        DoctorSummaryStructuredSchema,
    ):
        transformed = genai_transformers.t_schema(dummy_client._api_client, schema_cls)
        assert transformed is not None


