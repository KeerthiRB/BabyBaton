import type {
  AskApiResponse,
  AskContext,
  BirthChartData,
  DoctorClinicalAiSummary,
  FamilyProfile,
  GeneratePlanApiResponse,
  SanitizedDoctorReport,
} from '../types';
import { getIdToken } from './googleAuth';

function getApiBase(): string {
  return (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
}

export interface ApiHealthStatus {
  status: string;
  version: string;
  gemini_configured: boolean;
  oauth_audience_configured: boolean;
}

export async function fetchApiHealth(): Promise<ApiHealthStatus | null> {
  try {
    const res = await fetch(`${getApiBase()}/api/health`);
    if (!res.ok) return null;
    return (await res.json()) as ApiHealthStatus;
  } catch {
    return null;
  }
}

async function postAuthenticatedApi<T>(path: string, body: unknown): Promise<T> {
  const idToken = getIdToken();
  if (!idToken) {
    throw new Error(
      'Your Google Sign-In session expired. Please sign in with Google again to use AI features.'
    );
  }
  const res = await fetch(`${getApiBase()}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });

  if (res.status === 401) {
    throw new Error('401 Unauthorized: Please sign in with Google again to verify your session.');
  }
  if (res.status === 429) {
    const data = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(data.detail || 'Rate limit exceeded. Please wait a minute and try again.');
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(data.detail || `API request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function generateSmartPlan(
  profile: FamilyProfile
): Promise<GeneratePlanApiResponse> {
  return postAuthenticatedApi<GeneratePlanApiResponse>('/api/generate-plan', {
    family_name: profile.family_name,
    baby_name: profile.baby_name,
    due_or_birth_date: profile.due_or_birth_date,
    is_baby_born: profile.is_baby_born,
    delivery_hospital: profile.delivery_hospital,
    delivery_city: profile.delivery_city,
    delivery_country: profile.delivery_country,
    citizenship_visa_context: profile.citizenship_visa_context,
    household_care_setup: profile.household_care_setup,
    feeding_preference: profile.feeding_preference,
  });
}

export async function askBabyBatonApi(
  question: string,
  profile: FamilyProfile,
  ctx: AskContext
): Promise<AskApiResponse> {
  return postAuthenticatedApi<AskApiResponse>('/api/ask', {
    question,
    context_type: ctx.contextType,
    context_title: ctx.contextTitle || null,
    context_details: ctx.contextDetails || null,
    family_profile: {
      family_name: profile.family_name,
      baby_name: profile.baby_name,
      due_or_birth_date: profile.due_or_birth_date,
      is_baby_born: profile.is_baby_born,
      delivery_hospital: profile.delivery_hospital,
      delivery_city: profile.delivery_city,
      delivery_country: profile.delivery_country,
      citizenship_visa_context: profile.citizenship_visa_context,
      household_care_setup: profile.household_care_setup,
      feeding_preference: profile.feeding_preference,
    },
  });
}

export function buildBirthChartCacheKey(
  birthDatetimeIso: string,
  birthCity: string,
  birthCountry: string,
  latitude?: number | null,
  longitude?: number | null
): string {
  const coordPart =
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude)
      ? `${latitude.toFixed(4)},${longitude.toFixed(4)}`
      : 'city';
  return [
    birthDatetimeIso.trim(),
    birthCity.trim().toLowerCase(),
    birthCountry.trim().toLowerCase(),
    coordPart,
    'karnataka_mysore',
  ].join('|');
}

export async function generateBirthChartApi(payload: {
  baby_name: string;
  family_name: string;
  birth_datetime_iso: string;
  birth_timezone: string;
  birth_city: string;
  birth_country: string;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<BirthChartData> {
  return postAuthenticatedApi<BirthChartData>('/api/birth-chart', payload);
}

export async function generateDoctorSummaryApi(payload: {
  baby_name: string;
  is_baby_born: boolean;
  due_or_birth_date: string;
  feeding_preference: string;
  window_days: number;
  metrics_summary: string;
  recent_visits_summary?: string;
  parent_questions: string[];
}): Promise<DoctorClinicalAiSummary> {
  return postAuthenticatedApi<DoctorClinicalAiSummary>('/api/doctor-summary', payload);
}

export async function fetchPublicDoctorReportApi(
  fileId: string
): Promise<SanitizedDoctorReport> {
  const res = await fetch(
    `${getApiBase()}/api/public-report/${encodeURIComponent(fileId)}`,
    { cache: 'no-store' }
  );
  if (res.status === 404) {
    throw new Error(
      'REVOKED: This report link is unavailable or has been revoked by the family.'
    );
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(data.detail || `Could not load shared report (${res.status}).`);
  }
  return (await res.json()) as SanitizedDoctorReport;
}

