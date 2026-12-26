from __future__ import annotations

import logging
import os
import re
import time
from collections import defaultdict, deque
from pathlib import Path

import requests
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .ai_service import (
    ask_babybaton,
    generate_doctor_clinical_summary,
    generate_karnataka_birth_chart,
    generate_phased_plan,
)
from .auth import AuthenticatedUser, require_authenticated_user
from .schemas import (
    AskRequest,
    AskResponse,
    BirthChartRequest,
    BirthChartResponse,
    DoctorSummaryRequest,
    DoctorSummaryResponse,
    FamilyProfileInput,
    GeneratePlanResponse,
)

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("babybaton.api")

_DRIVE_FILE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{10,80}$")
_PUBLIC_REPORT_MAX_BYTES = 256 * 1024
_PUBLIC_REPORT_RATE_WINDOW_SEC = 60
_PUBLIC_REPORT_MAX_PER_MIN = 30
_public_report_hits: dict[str, deque[float]] = defaultdict(deque)

app = FastAPI(
    title="BabyBaton AI API",
    version="1.0.0",
    description="Authenticated Gemini AI proxy for BabyBaton Pre-Delivery & Newborn Care PWA.",
)


def _parse_allowed_origins() -> list[str]:
    raw = os.getenv("ALLOWED_ORIGINS", "").strip()
    if raw:
        return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    return [
        "http://localhost:5173",
        "http://localhost:8080",
        "http://localhost:4173",
    ]


app.add_middleware(
    CORSMiddleware,
    allow_origins=_parse_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    max_age=600,
)

CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self' https://accounts.google.com https://apis.google.com; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com; "
    "font-src 'self' https://fonts.gstatic.com data:; "
    "img-src 'self' data: blob: https://*.googleusercontent.com https://lh3.googleusercontent.com https://www.googleapis.com; "
    "media-src 'self' blob: data:; "
    "connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com; "
    "frame-src 'self' blob: https://accounts.google.com; "
    "worker-src 'self'; "
    "manifest-src 'self'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "frame-ancestors 'self';"
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next) -> Response:
    response = await call_next(request)
    response.headers["Content-Security-Policy"] = CSP_HEADER
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=(self)"
    if request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https":
        response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains; preload"
    return response


@app.get("/api/health")
async def health_check() -> dict[str, object]:
    return {
        "status": "ok",
        "service": "babybaton-api",
        "version": "1.0.0",
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY", "").strip()),
        "oauth_audience_configured": bool(os.getenv("GOOGLE_CLIENT_ID", "").strip()),
    }


@app.post("/api/generate-plan", response_model=GeneratePlanResponse)
async def api_generate_plan(
    profile: FamilyProfileInput,
    user: AuthenticatedUser = Depends(require_authenticated_user),
) -> GeneratePlanResponse:
    logger.info(
        "Generating 4-stage plan for user=%s city=%s country=%s",
        user.email,
        profile.delivery_city,
        profile.delivery_country,
    )
    return generate_phased_plan(profile)


@app.post("/api/ask", response_model=AskResponse)
async def api_ask_babybaton(
    payload: AskRequest,
    user: AuthenticatedUser = Depends(require_authenticated_user),
) -> AskResponse:
    logger.info(
        "Ask BabyBaton query for user=%s context=%s",
        user.email,
        payload.context_type,
    )
    return ask_babybaton(payload)


@app.post("/api/birth-chart", response_model=BirthChartResponse)
async def api_generate_birth_chart(
    payload: BirthChartRequest,
    user: AuthenticatedUser = Depends(require_authenticated_user),
) -> BirthChartResponse:
    logger.info(
        "Generating Karnataka/Mysore birth chart for user=%s datetime=%s city=%s",
        user.email,
        payload.birth_datetime_iso,
        payload.birth_city,
    )
    return generate_karnataka_birth_chart(payload)


@app.post("/api/doctor-summary", response_model=DoctorSummaryResponse)
async def api_generate_doctor_summary(
    payload: DoctorSummaryRequest,
    user: AuthenticatedUser = Depends(require_authenticated_user),
) -> DoctorSummaryResponse:
    logger.info(
        "Generating doctor clinical summary for user=%s window_days=%s",
        user.email,
        payload.window_days,
    )
    return generate_doctor_clinical_summary(payload)


def _enforce_public_report_rate_limit(client_key: str) -> None:
    now = time.monotonic()
    hits = _public_report_hits[client_key]
    while hits and now - hits[0] > _PUBLIC_REPORT_RATE_WINDOW_SEC:
        hits.popleft()
    if len(hits) >= _PUBLIC_REPORT_MAX_PER_MIN:
        raise HTTPException(
            status_code=429,
            detail="Too many report lookups from this device. Please wait a minute.",
        )
    hits.append(now)


@app.get("/api/public-report/{file_id}")
async def api_get_public_doctor_report(file_id: str, request: Request) -> JSONResponse:
    """
    Read-only proxy for revocable BabyBaton Doctor Report JSON files stored in Google Drive.
    When the family revokes the Drive permission or deletes the file, Google Drive stops
    serving it publicly and this endpoint immediately returns 404 (with Cache-Control: no-store).
    """
    if not _DRIVE_FILE_ID_RE.match(file_id):
        raise HTTPException(status_code=400, detail="Invalid report identifier.")

    forwarded_for = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded_for or (request.client.host if request.client else "unknown")
    _enforce_public_report_rate_limit(client_ip)

    url = f"https://drive.google.com/uc?export=download&id={file_id}"
    try:
        resp = requests.get(url, timeout=10, allow_redirects=True)
    except requests.RequestException as exc:
        logger.warning("Failed fetching public doctor report %s: %s", file_id, exc)
        raise HTTPException(
            status_code=502,
            detail="Could not reach Google Drive to load this report right now.",
        ) from exc

    revoked_response = JSONResponse(
        status_code=404,
        content={"detail": "This report link is unavailable or has been revoked by the family."},
        headers={"Cache-Control": "no-store"},
    )

    if resp.status_code != 200:
        return revoked_response

    if len(resp.content) > _PUBLIC_REPORT_MAX_BYTES:
        return revoked_response

    try:
        data = resp.json()
    except ValueError:
        # When revoked, Drive redirects to an HTML sign-in page instead of returning JSON.
        return revoked_response

    if not isinstance(data, dict) or data.get("schema_type") != "babybaton_doctor_report_v1":
        return revoked_response

    return JSONResponse(
        status_code=200,
        content=data,
        headers={"Cache-Control": "no-store"},
    )


# Serve built React PWA from ../frontend/dist when deployed as a unified Cloud Run service.
FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"

if FRONTEND_DIST.is_dir():
    for static_subdir in ("assets", "illustrations", "icons"):
        subdir_path = FRONTEND_DIST / static_subdir
        if subdir_path.is_dir():
            app.mount(f"/{static_subdir}", StaticFiles(directory=subdir_path), name=static_subdir)

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "API endpoint not found"})
        candidate = (FRONTEND_DIST / full_path).resolve()
        if (
            full_path
            and candidate.is_file()
            and FRONTEND_DIST.resolve() in candidate.parents
        ):
            return FileResponse(candidate)
        index_file = FRONTEND_DIST / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        return JSONResponse(status_code=404, content={"detail": "Frontend build not found"})
