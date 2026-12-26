from __future__ import annotations

import logging
import os
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from threading import Lock

from fastapi import Depends, Header, HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token

logger = logging.getLogger("babybaton.auth")

VALID_ISSUERS = {"accounts.google.com", "https://accounts.google.com"}


@dataclass(frozen=True)
class AuthenticatedUser:
    sub: str
    email: str
    name: str
    picture: str | None = None


class SlidingWindowRateLimiter:
    """In-memory per-user sliding-window rate limiter (minute + hour windows)."""

    def __init__(self, per_minute: int = 20, per_hour: int = 120) -> None:
        self.per_minute = per_minute
        self.per_hour = per_hour
        self._minute_hits: dict[str, deque[float]] = defaultdict(deque)
        self._hour_hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = Lock()

    def check(self, user_key: str) -> None:
        now = time.monotonic()
        with self._lock:
            m_q = self._minute_hits[user_key]
            while m_q and now - m_q[0] > 60.0:
                m_q.popleft()
            if len(m_q) >= self.per_minute:
                retry_after = max(1, int(60.0 - (now - m_q[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please pause a moment before asking BabyBaton again.",
                    headers={"Retry-After": str(retry_after)},
                )

            h_q = self._hour_hits[user_key]
            while h_q and now - h_q[0] > 3600.0:
                h_q.popleft()
            if len(h_q) >= self.per_hour:
                retry_after = max(1, int(3600.0 - (now - h_q[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Hourly AI request quota reached for your account. Please try again later.",
                    headers={"Retry-After": str(retry_after)},
                )

            m_q.append(now)
            h_q.append(now)


rate_limiter = SlidingWindowRateLimiter(
    per_minute=int(os.getenv("RATE_LIMIT_PER_MINUTE", "20")),
    per_hour=int(os.getenv("RATE_LIMIT_PER_HOUR", "120")),
)

_google_request = google_requests.Request()


def _get_allowed_client_ids() -> list[str]:
    raw = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    if not raw:
        return []
    return [cid.strip() for cid in raw.split(",") if cid.strip()]


async def verify_google_id_token(
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    """Verify Authorization: Bearer <google_id_token> via google.oauth2.id_token."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or malformed Authorization header. Sign in with Google to use AI features.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = authorization[len("Bearer ") :].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    allowed_audiences = _get_allowed_client_ids()

    try:
        # Always verify cryptographic signature & expiry with Google's public certs.
        # When GOOGLE_CLIENT_ID is configured, also strictly validate audience.
        if len(allowed_audiences) == 1:
            idinfo = id_token.verify_oauth2_token(
                token, _google_request, audience=allowed_audiences[0]
            )
        else:
            idinfo = id_token.verify_oauth2_token(token, _google_request, audience=None)
            if allowed_audiences and idinfo.get("aud") not in allowed_audiences:
                raise ValueError("Token audience does not match configured GOOGLE_CLIENT_ID.")
    except ValueError as exc:
        logger.warning("Google ID token verification failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Google ID token. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except Exception as exc:
        logger.error("Unexpected error verifying Google ID token: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not verify Google sign-in token. Please retry.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    issuer = idinfo.get("iss")
    if issuer not in VALID_ISSUERS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Untrusted token issuer.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    email = idinfo.get("email")
    sub = idinfo.get("sub")
    if not email or not sub or idinfo.get("email_verified") is False:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified Google account email is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return AuthenticatedUser(
        sub=str(sub),
        email=str(email),
        name=str(idinfo.get("name") or email.split("@")[0]),
        picture=idinfo.get("picture"),
    )


async def require_authenticated_user(
    user: AuthenticatedUser = Depends(verify_google_id_token),
) -> AuthenticatedUser:
    """FastAPI dependency enforcing verified Google ID token + per-user rate limit."""
    rate_limiter.check(user.sub)
    return user
