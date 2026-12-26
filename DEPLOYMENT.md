# BabyBaton — Step-by-Step Google Cloud Deployment Guide

This guide walks through deploying **BabyBaton** on Google Cloud with **zero central database cost** (Bring Your Own Google Drive):

- **Google Drive API (v3)** + **Google Identity Services (OAuth 2.0)** using minimal `https://www.googleapis.com/auth/drive.file` scope
- **Google Cloud Secret Manager** for `GEMINI_API_KEY`
- **Google Cloud Run** for the Python 3.12 FastAPI AI Proxy (`/backend`)
- **Firebase Hosting** for the React + Vite PWA (`/frontend`)

> **Note for Starter Tier Projects:** On a free Google Cloud Starter Tier project (`aerobic-flight-n3zd3`), Cloud Run and the Google Drive API (`drive.googleapis.com`) are pre-enabled out of the box, and both `/frontend/dist` and `/backend` can run together on a single Cloud Run URL. Adding **Secret Manager (`--set-secrets`)** or custom scaling requires upgrading your Starter Tier project to a standard billed Google Cloud project.

---

## Step 1: Set Your Google Cloud Project & Enable Required APIs

For a **standard billed (BYOP) Google Cloud project**, enable the required APIs once:

```bash
export PROJECT_ID="YOUR_PROJECT_ID"
export REGION="us-east1"

gcloud config set project "${PROJECT_ID}" --quiet

gcloud services enable \
  drive.googleapis.com \
  run.googleapis.com \
  secretmanager.googleapis.com \
  cloudbuild.googleapis.com \
  firebasehosting.googleapis.com \
  --project="${PROJECT_ID}" --quiet
```

*(Skip `gcloud services enable` on Starter Tier — `drive.googleapis.com` and `run.googleapis.com` are already pre-enabled.)*

---

## Step 2: Configure the Google OAuth 2.0 Consent Screen & Web Client ID

1. Open **Google Auth Platform → Branding / Audience** in Google Cloud Console:
   - `https://console.cloud.google.com/auth/audience?project=YOUR_PROJECT_ID`
   - Choose **External** user type, set App Name to **BabyBaton**, and enter your support email.
   - Under **Test users** (while in Testing mode), add the Gmail addresses of parents, partners, and grandparents who will test the app.
2. Add the minimal OAuth scope under **Data Access**:
   - `https://www.googleapis.com/auth/drive.file` (per-file access only — BabyBaton cannot see unrelated Drive files)
   - `openid`, `email`, `profile`
3. Open **Clients** (`https://console.cloud.google.com/auth/clients?project=YOUR_PROJECT_ID`) and create an **OAuth 2.0 Client ID** of type **Web application**:
   - **Authorized JavaScript origins**:
     - `http://localhost:5173` (local Vite dev)
     - `http://localhost:8080` (local unified backend)
     - `https://YOUR_FIREBASE_SITE.web.app` (Firebase Hosting domain)
     - `https://YOUR_CLOUD_RUN_URL.run.app` (Cloud Run URL, if hosting unified)
   - Copy the **Client ID** (`<id>.apps.googleusercontent.com`). **Never** copy or store the Client Secret in the frontend.

---

## Step 3: Store `GEMINI_API_KEY` in Google Cloud Secret Manager

1. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Store it securely in Secret Manager (never commit it to git or pass it as a plaintext env var in production):

```bash
printf '%s' "YOUR_GEMINI_API_KEY" | gcloud secrets create GEMINI_API_KEY \
  --data-file=- \
  --replication-policy="automatic" \
  --project="${PROJECT_ID}" --quiet
```

3. Grant your Cloud Run runtime service account access to read the secret:

```bash
PROJECT_NUMBER=$(gcloud projects describe "${PROJECT_ID}" --format="value(projectNumber)" --quiet)
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

gcloud secrets add-iam-policy-binding GEMINI_API_KEY \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/secretmanager.secretAccessor" \
  --project="${PROJECT_ID}" --quiet
```

---

## Step 4: Deploy the Python FastAPI Backend to Cloud Run

### Option A: Standard GCP Project (Dockerfile + Secret Manager)

```bash
export GOOGLE_CLIENT_ID="YOUR_CLIENT_ID.apps.googleusercontent.com"
export FIREBASE_ORIGIN="https://${PROJECT_ID}.web.app"

gcloud run deploy babybaton-api \
  --source ./backend \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --allow-unauthenticated \
  --set-secrets="GEMINI_API_KEY=GEMINI_API_KEY:latest" \
  --set-env-vars="GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID},ALLOWED_ORIGINS=${FIREBASE_ORIGIN}" \
  --quiet
```

Capture the live backend URL:

```bash
BACKEND_URL=$(gcloud run services describe babybaton-api \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format="value(status.url)" --quiet)
echo "Backend URL: ${BACKEND_URL}"
```

### Option B: Starter Tier Unified Cloud Run Deployment (No Build / Zero Billing)

Build `/frontend/dist`, vendor Python dependencies into `./vendor`, and deploy the unified service:

```bash
cd frontend && npm ci && npm run build && cd ..
pip install --target ./vendor -r backend/requirements.txt \
  --platform manylinux2014_x86_64 --implementation cp \
  --python-version 3.13 --only-binary=:all: --quiet

CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy babybaton \
  --project="${PROJECT_ID}" \
  --source . --no-build --base-image=python313 --run-upload \
  --region="${REGION}" --allow-unauthenticated \
  --max=1 --no-cpu-boost \
  --update-env-vars="PYTHONPATH=./vendor:." \
  --labels=managed-by=antigravity --quiet
```

---

## Step 5: Deploy the React PWA to Firebase Hosting

1. Configure `/frontend/.env.production` with your public OAuth Client ID and Cloud Run backend URL:

```env
VITE_GOOGLE_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com
VITE_API_BASE_URL=https://babybaton-api-xxxxx-ue.a.run.app
```

2. Build the production PWA bundle (generates `sw.js`, `manifest.webmanifest`, and precached assets):

```bash
cd frontend
npm ci
npm run build
cd ..
```

3. Deploy to Firebase Hosting (uses the root `firebase.json` with enforced HSTS, CSP headers, and SPA rewrites):

```bash
npx firebase-tools deploy --only hosting --project "${PROJECT_ID}"
```

4. Verify your live deployment:
   - Check `GET ${BACKEND_URL}/api/health` returns `{"status":"ok","gemini_configured":true,"oauth_audience_configured":true}`.
   - Open your HTTPS PWA URL on mobile Safari / Chrome and test **Add to Home Screen** (PWA install), Google Sign-In, Drive folder creation (`BabyBaton_Family_Hub`), AI 4-stage plan generation, and sharing with a second Gmail account.
