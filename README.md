# BabyBaton — AI-Powered Pre-Delivery & Newborn Care PWA

**BabyBaton** is a multi-tenant, mobile-first Progressive Web App (PWA) for expecting and new parents—and their extended family caregivers—from **2–4 weeks before delivery through newborn daily care and post-birth documentation**, powered by **Bring Your Own Google Drive (BYOD)** (zero central database cost) and **Google Gemini AI**.

## Repository Structure

```text
BabyBaton/
├── frontend/                   # React + Vite + TypeScript + Tailwind CSS + vite-plugin-pwa
│   ├── public/icons/           # Installable PWA icons (192x192, 512x512, Apple touch icon)
│   ├── public/illustrations/   # Bespoke nursery illustrations for care cards
│   └── src/
│       ├── components/         # WelcomeGate, SetupWizard, BatonCareBoard, SmartChecklist,
│       │                       # AskBabyBatonDrawer, ActivityTimeline, FamilyCircleModal, ConfirmDialog
│       └── services/           # googleAuth.ts (GSI in-memory tokens), driveStorage.ts (BYOD + OCC merge),
│                               # apiClient.ts (authenticated FastAPI client), defaults.ts
├── backend/                    # Python 3.12 + FastAPI AI proxy (Cloud Run ready)
│   ├── main.py                 # FastAPI routes (/api/health, /api/generate-plan, /api/ask), CORS & CSP
│   ├── auth.py                 # google.oauth2.id_token verification + per-user sliding-window rate limiter
│   ├── ai_service.py           # Official google-genai SDK with Pydantic structured outputs
│   ├── schemas.py              # Strict Pydantic v2 request/response and Gemini output schemas
│   ├── requirements.txt        # Pinned Python dependencies
│   └── Dockerfile              # Production Python 3.12 container for Cloud Run
├── schema/
│   ├── babybaton_data.schema.json  # Formal JSON Schema (Draft 2020-12) for babybaton_data.json
│   └── sample_babybaton_data.json  # Complete sample family hub dataset
├── firebase.json               # Firebase Hosting config with HSTS, CSP headers & SPA rewrites
├── Procfile                    # Unified Cloud Run --no-build entrypoint
└── DEPLOYMENT.md               # Step-by-step Google Cloud & Firebase deployment guide
```

## Key Security & Reliability Features

1. **Minimal Drive Scope (`drive.file`)**: BabyBaton only reads/writes the `BabyBaton_Family_Hub` folder it creates; unrelated personal Drive files remain private.
2. **In-Memory Tokens Only**: OAuth 2.0 access tokens and Google ID tokens live strictly in memory with a 5-minute expiry buffer and clear on sign-out or `401`.
3. **Optimistic Concurrency Control**: Before every save to `babybaton_data.json`, BabyBaton checks Drive `headRevisionId` and `modifiedTime`, automatically downloading and merging concurrent array updates (`care_logs`, `timeline_events`, `checklist_stages`, `care_items`, `allowed_users`) so simultaneous logs from two parents never overwrite each other.
4. **Client-Side Photo Compression**: Uploaded care card photos are compressed via `<canvas>` to `< 150 KB` WebP/JPEG before upload to `BabyBaton_Family_Hub/images/`.
5. **Verified Python API**: Every AI route verifies `Authorization: Bearer <google_id_token>` using `google.oauth2.id_token.verify_oauth2_token` and enforces per-user rate limiting.

## Local Development

```bash
# 1. Backend (FastAPI on :8080)
python3 -m venv .venv && source .venv/bin/activate
pip install -r backend/requirements.txt
export GEMINI_API_KEY="your-key"
export GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
uvicorn backend.main:app --reload --port 8080

# 2. Frontend (Vite PWA on :5173)
cd frontend
cp .env.example .env  # set VITE_GOOGLE_CLIENT_ID
npm install
npm run dev
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) for complete Google Cloud Run, Secret Manager, OAuth 2.0, and Firebase Hosting instructions.
