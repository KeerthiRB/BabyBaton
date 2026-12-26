export type FeedingPreference = 'breastfeeding' | 'formula' | 'combo' | 'undecided';
export type CaregiverRole = 'primary_parent' | 'partner' | 'grandparent' | 'helper';
export type StageKey =
  | 'pre_delivery'
  | 'delivery_hospital'
  | 'post_birth_docs'
  | 'newborn_routine';
export type TaskPriority = 'essential' | 'recommended' | 'optional';
export type CareItemType =
  | 'feeding'
  | 'diaper'
  | 'medicine'
  | 'bath'
  | 'nap'
  | 'tummy_time'
  | 'skin_care'
  | 'custom';

export interface UserIdentity {
  sub: string;
  email: string;
  name: string;
  picture: string | null;
}

export interface FamilyProfile {
  family_name: string;
  baby_name: string;
  due_or_birth_date: string;
  is_baby_born: boolean;
  birth_time?: string | null;
  birth_timezone?: string | null;
  birth_datetime_iso?: string | null;
  birth_latitude?: number | null;
  birth_longitude?: number | null;
  delivery_hospital: string;
  delivery_city: string;
  delivery_country: string;
  citizenship_visa_context: string;
  household_care_setup: string;
  feeding_preference: FeedingPreference;
  ai_plan_source: 'gemini' | 'situational_template' | 'manual';
  ai_generated_at: string | null;
}

export interface AllowedUser {
  email: string;
  name: string;
  role: CaregiverRole;
  avatar_url: string | null;
  drive_permission_id: string | null;
  added_at: string;
}

export interface ChecklistTask {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: TaskPriority;
  suggested_timeline: string;
  required_documents: string[];
  completed: boolean;
  completed_at: string | null;
  completed_by_email: string | null;
  completed_by_name: string | null;
  notes: string;
  updated_at: string;
}

export interface ChecklistStage {
  id: string;
  stage_key: StageKey;
  title: string;
  subtitle: string;
  timeframe: string;
  tasks: ChecklistTask[];
}

export interface CareItem {
  id: string;
  title: string;
  type: CareItemType;
  interval_minutes: number;
  sort_order: number;
  icon_key: string;
  image_drive_file_id: string | null;
  default_image_path: string | null;
  quick_options: string[];
  track_amount_ml: boolean;
  track_duration_min: boolean;
  active: boolean;
  updated_at: string;
}

export interface CareLog {
  id: string;
  care_item_id: string;
  care_item_title: string;
  care_item_type: string;
  detail_label: string;
  amount_ml: number | null;
  duration_min: number | null;
  notes: string;
  logged_at: string;
  recorded_at?: string | null;
  caregiver_email: string;
  caregiver_name: string;
  caregiver_avatar: string | null;
}

export interface TimelineEvent {
  id: string;
  kind:
    | 'care_log'
    | 'checklist_completed'
    | 'family_member_added'
    | 'plan_generated'
    | 'baby_born';
  title: string;
  detail: string;
  timestamp: string;
  recorded_at?: string | null;
  actor_email: string;
  actor_name: string;
  actor_avatar: string | null;
  ref_id: string | null;
}

export interface BirthChartRashiBox {
  rashi_index: number;
  rashi_sanskrit: string;
  rashi_english: string;
  rashi_kannada: string;
  is_lagna: boolean;
  is_moon_rashi: boolean;
  occupants: string[];
}

export interface BirthChartPlanet {
  name: string;
  english_name: string;
  kannada_name: string;
  short_code: string;
  rashi_index: number;
  rashi_name: string;
  rashi_kannada: string;
  navamsha_rashi_index: number;
  navamsha_rashi_name: string;
  degree: string;
  house_from_lagna: number;
  nakshatra: string;
  nakshatra_kannada: string;
  pada: number;
  retrograde: boolean;
}

export interface BirthChartPanchanga {
  vara: string;
  tithi: string;
  nakshatra: string;
  nakshatra_pada: number;
  janma_rashi: string;
  lagna: string;
  lagna_degree: string;
  lagna_nakshatra: string;
  yoga: string;
  karana: string;
  vimshottari_dasha_at_birth: string;
  namakarana_pada_syllable: string;
  namakarana_all_syllables: string[];
}

export interface BirthChartData {
  cache_key: string;
  generated_at: string;
  birth_datetime_iso: string;
  birth_timezone: string;
  birth_city: string;
  birth_country: string;
  style: string;
  ayanamsha: string;
  coordinates: {
    latitude: number;
    longitude: number;
    source: string;
  };
  panchanga: BirthChartPanchanga;
  rashi_chart: BirthChartRashiBox[];
  navamsha_chart: BirthChartRashiBox[];
  planets: BirthChartPlanet[];
  cultural_summary: string;
  namakarana_guidance: string;
  suggested_names: string[];
  auspicious_highlights: string[];
  ai_source: 'gemini' | 'situational_template';
  model: string;
  disclaimer: string;
}

export type VisitAttachmentKind = 'photo' | 'video' | 'audio' | 'document';

export interface DoctorVisitAttachment {
  id: string;
  file_name: string;
  mime_type: string;
  kind: VisitAttachmentKind;
  size_bytes: number;
  drive_file_id: string;
  uploaded_at: string;
  uploaded_by_email: string;
  uploaded_by_name: string;
  caption?: string;
}

export interface DoctorVisitRecord {
  id: string;
  visit_date: string; // UTC ISO
  doctor_name: string;
  specialty: string;
  clinic_or_hospital: string;
  reason: string;
  weight_kg: number | null;
  length_cm: number | null;
  head_cm: number | null;
  temperature_c: number | null;
  diagnosis_and_notes: string;
  prescriptions_and_plan: string;
  next_visit_date: string | null;
  attachments: DoctorVisitAttachment[];
  include_in_report: boolean;
  created_at: string;
  updated_at: string;
  recorded_by_email: string;
  recorded_by_name: string;
}

export interface DoctorQuestion {
  id: string;
  question: string;
  answered: boolean;
  answer_note: string;
  created_at: string;
  updated_at: string;
  added_by_name: string;
}

export interface TrustedReportViewer {
  email: string;
  name: string;
  role_label: string;
  doc_permission_id: string | null;
  json_permission_id: string | null;
  shared_at: string;
}

export interface DoctorClinicalAiSummary {
  generated_at: string;
  window_days: number;
  summary_bullets: string[];
  observations: string;
  questions_to_ask: string[];
  ai_source: 'gemini' | 'situational_template';
  model: string;
  disclaimer: string;
}

export interface DoctorReportShareState {
  report_window_days: 1 | 3 | 7 | 14;
  json_file_id: string | null;
  doc_file_id: string | null;
  doc_web_view_link: string | null;
  public_link_enabled: boolean;
  public_permission_id: string | null;
  trusted_viewers: TrustedReportViewer[];
  last_synced_at: string | null;
  last_synced_by: string | null;
  ai_clinical_summary?: DoctorClinicalAiSummary | null;
}

export type MedicalDocumentCategory =
  | 'ultrasound_scan'
  | 'lab_report'
  | 'hospital_pre_reg'
  | 'prescription'
  | 'receipt_bill'
  | 'insurance_claim'
  | 'maternal_note'
  | 'other';

export type MedicalDocumentSubject = 'mother' | 'baby' | 'both' | 'admin';

export interface MedicalDocumentRecord {
  id: string;
  title: string;
  category: MedicalDocumentCategory;
  subject: MedicalDocumentSubject;
  document_date: string; // YYYY-MM-DD
  provider_or_hospital: string;
  amount_paid?: string;
  notes: string;
  file_name: string;
  mime_type: string;
  kind: VisitAttachmentKind;
  size_bytes: number;
  drive_file_id: string;
  uploaded_at: string; // UTC ISO
  uploaded_by_email: string;
  uploaded_by_name: string;
  ai_extracted_summary?: string | null;
  group_id?: string | null;
  group_title?: string | null;
  page_number?: number | null;
  page_count?: number | null;
}

export interface MaternalBabyContextSummary {
  updated_at: string;
  mother_status_summary: string;
  baby_status_summary: string;
  key_metrics_and_findings: string[];
  active_medications_and_supplements: string[];
  suggested_app_improvements: string[];
  disclaimer: string;
}

export interface DoctorHubData {
  primary_pediatrician: string;
  pediatrician_clinic: string;
  pediatrician_phone: string;
  obgyn_name: string;
  obgyn_phone?: string;
  hospital_triage_phone?: string;
  emergency_transport_contact?: string;
  emergency_transport_phone?: string;
  mother_blood_group?: string;
  father_blood_group?: string;
  visits: DoctorVisitRecord[];
  documents?: MedicalDocumentRecord[];
  questions: DoctorQuestion[];
  share_state: DoctorReportShareState;
  processed_attachment_ids?: string[];
  clinical_context_summary?: MaternalBabyContextSummary | null;
}

export interface SanitizedDoctorReportDailyRow {
  date_key: string;
  date_label: string;
  feeds: number;
  ml_total: number;
  wet_diapers: number;
  dirty_diapers: number;
  meds: number;
  naps: number;
}

export interface SanitizedDoctorReport {
  schema_type: 'babybaton_doctor_report_v1';
  generated_at: string;
  window_days: 1 | 3 | 7 | 14;
  baby_summary: {
    baby_name: string;
    family_name: string;
    is_baby_born: boolean;
    due_or_birth_date: string;
    birth_datetime_iso: string | null;
    delivery_city: string;
    delivery_country: string;
    delivery_hospital: string;
    feeding_preference: FeedingPreference;
  };
  doctor_info: {
    primary_pediatrician: string;
    pediatrician_clinic: string;
    obgyn_name: string;
  };
  metrics: {
    total_feeds: number;
    feeds_per_day: number;
    avg_feed_gap_min: number | null;
    breast_feeds: number;
    bottle_or_pumped_feeds: number;
    total_ml: number;
    avg_ml_per_bottle: number | null;
    total_diapers: number;
    wet_diapers: number;
    dirty_diapers: number;
    mixed_diapers: number;
    avg_wet_per_day: number;
    avg_dirty_per_day: number;
    medicine_doses: number;
    nap_sessions: number;
    total_nap_min: number;
  };
  daily_breakdown: SanitizedDoctorReportDailyRow[];
  recent_logs: Array<{
    id: string;
    care_item_title: string;
    care_item_type: string;
    detail_label: string;
    amount_ml: number | null;
    duration_min: number | null;
    notes: string;
    logged_at: string;
    recorded_at: string | null;
    caregiver_first_name: string;
  }>;
  recent_visits: Array<{
    id: string;
    visit_date: string;
    doctor_name: string;
    specialty: string;
    clinic_or_hospital: string;
    reason: string;
    weight_kg: number | null;
    length_cm: number | null;
    head_cm: number | null;
    temperature_c: number | null;
    diagnosis_and_notes: string;
    prescriptions_and_plan: string;
    next_visit_date: string | null;
    attachment_count: number;
  }>;
  open_questions: Array<{
    id: string;
    question: string;
    answered: boolean;
    answer_note: string;
  }>;
  ai_clinical_summary: DoctorClinicalAiSummary | null;
  disclaimer: string;
}

export interface BabyBatonData {
  schema_version: '1.0.0';
  hub_id: string;
  created_at: string;
  updated_at: string;
  revision: number;
  family_profile: FamilyProfile;
  allowed_users: AllowedUser[];
  checklist_stages: ChecklistStage[];
  care_items: CareItem[];
  care_logs: CareLog[];
  timeline_events: TimelineEvent[];
  birth_chart?: BirthChartData | null;
  doctor_hub?: DoctorHubData | null;
}

export interface DriveHubMeta {
  hubFolderId: string;
  hubName: string;
  imagesFolderId: string;
  dataFileId: string;
  headRevisionId: string | null;
  modifiedTime: string | null;
  shared: boolean;
}

export interface AskContext {
  contextType: 'checklist_stage' | 'checklist_task' | 'care_item' | 'general';
  contextTitle?: string;
  contextDetails?: string;
  suggestedPrompts?: string[];
}

export interface GeneratePlanApiResponse {
  ai_source: 'gemini' | 'situational_template';
  model: string;
  stages: Array<{
    stage_key: StageKey;
    title: string;
    subtitle: string;
    timeframe: string;
    tasks: Array<{
      title: string;
      description: string;
      category: string;
      priority: TaskPriority;
      suggested_timeline: string;
      required_documents: string[];
    }>;
  }>;
  disclaimer: string;
}

export interface AskApiResponse {
  answer: string;
  key_takeaways: string[];
  suggested_documents: string[];
  ai_source: 'gemini' | 'situational_template';
  model: string;
  disclaimer: string;
}
