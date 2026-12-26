import type {
  BabyBatonData,
  CareItem,
  CareLog,
  ChecklistStage,
  FamilyProfile,
  GeneratePlanApiResponse,
  UserIdentity,
} from '../types';

export function createDefaultCareItems(): CareItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'care_feeding',
      title: 'Feeding',
      type: 'feeding',
      interval_minutes: 180,
      sort_order: 0,
      icon_key: 'bottle',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_feeding.jpg',
      quick_options: ['Breast (Left)', 'Breast (Right)', 'Bottle (Pumped Milk)', 'Bottle (Formula)'],
      track_amount_ml: true,
      track_duration_min: true,
      active: true,
      updated_at: now,
    },
    {
      id: 'care_diaper',
      title: 'Diaper Change',
      type: 'diaper',
      interval_minutes: 150,
      sort_order: 1,
      icon_key: 'diaper',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_diaper.jpg',
      quick_options: ['Wet', 'Dirty', 'Wet + Dirty', 'Dry Check'],
      track_amount_ml: false,
      track_duration_min: false,
      active: true,
      updated_at: now,
    },
    {
      id: 'care_nap',
      title: 'Nap & Sleep',
      type: 'nap',
      interval_minutes: 120,
      sort_order: 2,
      icon_key: 'moon',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_sleep.jpg',
      quick_options: ['Bassinet Nap', 'Contact Nap', 'Swaddled Sleep', 'Woke Up'],
      track_amount_ml: false,
      track_duration_min: true,
      active: true,
      updated_at: now,
    },
    {
      id: 'care_medicine',
      title: 'Vitamin D & Drops',
      type: 'medicine',
      interval_minutes: 1440,
      sort_order: 3,
      icon_key: 'medicine',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_wellness.jpg',
      quick_options: ['Vitamin D (400 IU)', 'Gas Drops', 'Saline Drops', 'Prescribed Dose'],
      track_amount_ml: false,
      track_duration_min: false,
      active: true,
      updated_at: now,
    },
    {
      id: 'care_bath',
      title: 'Bath & Skin Care',
      type: 'bath',
      interval_minutes: 2880,
      sort_order: 4,
      icon_key: 'bath',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_bath.jpg',
      quick_options: ['Sponge Bath', 'Warm Tub Bath', 'Umbilical Check', 'Gentle Lotion'],
      track_amount_ml: false,
      track_duration_min: false,
      active: true,
      updated_at: now,
    },
    {
      id: 'care_tummy',
      title: 'Tummy Time',
      type: 'tummy_time',
      interval_minutes: 720,
      sort_order: 5,
      icon_key: 'tummy',
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_tummy.jpg',
      quick_options: ['Play Mat', 'Chest-to-Chest', 'High-Contrast Cards'],
      track_amount_ml: false,
      track_duration_min: true,
      active: true,
      updated_at: now,
    },
  ];
}

export function hydrateStagesFromApi(plan: GeneratePlanApiResponse): ChecklistStage[] {
  const now = new Date().toISOString();
  return plan.stages.map((stage) => ({
    id: `stage_${stage.stage_key}`,
    stage_key: stage.stage_key,
    title: stage.title,
    subtitle: stage.subtitle,
    timeframe: stage.timeframe,
    tasks: stage.tasks.map((t, idx) => ({
      id: `task_${stage.stage_key}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
      title: t.title,
      description: t.description,
      category: t.category,
      priority: t.priority,
      suggested_timeline: t.suggested_timeline,
      required_documents: t.required_documents || [],
      completed: false,
      completed_at: null,
      completed_by_email: null,
      completed_by_name: null,
      notes: '',
      updated_at: now,
    })),
  }));
}

export function buildInitialHubData(
  hubFolderId: string,
  owner: UserIdentity,
  profile: FamilyProfile,
  stages: ChecklistStage[]
): BabyBatonData {
  const now = new Date().toISOString();
  return {
    schema_version: '1.0.0',
    hub_id: hubFolderId,
    created_at: now,
    updated_at: now,
    revision: 1,
    family_profile: {
      ...profile,
      ai_generated_at: now,
    },
    allowed_users: [
      {
        email: owner.email,
        name: owner.name,
        role: 'primary_parent',
        avatar_url: owner.picture,
        drive_permission_id: 'owner',
        added_at: now,
      },
    ],
    checklist_stages: stages,
    care_items: createDefaultCareItems(),
    care_logs: [],
    timeline_events: [
      {
        id: `evt_init_${Date.now()}`,
        kind: 'plan_generated',
        title: `Created ${profile.family_name} Hub`,
        detail: `Tailored 4-stage roadmap for ${profile.delivery_city}, ${profile.delivery_country}.`,
        timestamp: now,
        actor_email: owner.email,
        actor_name: owner.name,
        actor_avatar: owner.picture,
        ref_id: null,
      },
    ],
  };
}

export type CareStatus = 'done' | 'due_soon' | 'overdue' | 'pending';

export function parseUtcIso(iso: string): Date {
  const trimmed = (iso || '').trim();
  if (!trimmed) return new Date(NaN);
  // Treat timezone-naive ISO strings as UTC so stored UTC values are never misparsed as local.
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(trimmed);
  return new Date(hasZone ? trimmed : `${trimmed}Z`);
}

export function toUtcIso(date: Date): string {
  return date.toISOString();
}

export function dateToLocalDateTimeInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function localDateTimeInputToUtcIso(localDateTimeStr: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    localDateTimeStr.trim()
  );
  if (!m) return null;
  const [, y, mo, d, hh, mm, ss] = m;
  const localDate = new Date(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    ss ? Number(ss) : 0,
    0
  );
  if (Number.isNaN(localDate.getTime())) return null;
  return localDate.toISOString();
}

export function utcIsoToLocalDateInput(iso: string): string {
  const d = parseUtcIso(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function utcIsoToLocalTimeInput(iso: string): string {
  const d = parseUtcIso(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getBrowserTimeZoneLabel(): string {
  try {
    const iana = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    const shortPart =
      new Intl.DateTimeFormat([], { timeZoneName: 'short' })
        .formatToParts(new Date())
        .find((p) => p.type === 'timeZoneName')?.value || '';
    return shortPart ? `${shortPart} · ${iana}` : iana;
  } catch {
    return 'Browser local time';
  }
}

export function computeCareCardState(
  item: CareItem,
  logs: CareLog[],
  nowMs = Date.now()
): {
  status: CareStatus;
  latestLog: CareLog | null;
  elapsedMinutes: number | null;
  nextDueMinutes: number | null;
  nextDueAtIso: string | null;
  progressPercent: number;
} {
  const latestLog =
    logs
      .filter((l) => l.care_item_id === item.id)
      .sort((a, b) => parseUtcIso(b.logged_at).getTime() - parseUtcIso(a.logged_at).getTime())[0] ||
    null;

  if (!latestLog) {
    return {
      status: 'pending',
      latestLog: null,
      elapsedMinutes: null,
      nextDueMinutes: null,
      nextDueAtIso: null,
      progressPercent: 0,
    };
  }

  const lastMs = parseUtcIso(latestLog.logged_at).getTime();
  const intervalMin = Math.max(15, item.interval_minutes);
  const elapsedMinutes = Math.max(0, Math.floor((nowMs - lastMs) / 60_000));
  const ratio = elapsedMinutes / intervalMin;
  const nextDueMinutes = intervalMin - elapsedMinutes;
  const nextDueAtIso = new Date(lastMs + intervalMin * 60_000).toISOString();
  const progressPercent = Math.min(100, Math.max(0, Math.round(ratio * 100)));

  if (ratio >= 1.0) {
    return {
      status: 'overdue',
      latestLog,
      elapsedMinutes,
      nextDueMinutes,
      nextDueAtIso,
      progressPercent: 100,
    };
  }
  if (ratio >= 0.78) {
    return {
      status: 'due_soon',
      latestLog,
      elapsedMinutes,
      nextDueMinutes,
      nextDueAtIso,
      progressPercent,
    };
  }
  return {
    status: 'done',
    latestLog,
    elapsedMinutes,
    nextDueMinutes,
    nextDueAtIso,
    progressPercent,
  };
}

export function formatDurationCompact(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(Math.abs(totalMinutes)));
  if (mins < 1) return '<1m';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs < 24) return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  const remHrs = hrs % 24;
  return remHrs > 0 ? `${days}d ${remHrs}h` : `${days}d`;
}

export function formatRelativeMinutes(minutes: number): string {
  if (minutes < 1) return 'just now';
  return `${formatDurationCompact(minutes)} ago`;
}

export function formatShortTime(iso: string): string {
  try {
    const d = parseUtcIso(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function formatShortDate(iso: string): string {
  try {
    const d = parseUtcIso(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

export function formatLocalDateTime(iso: string): string {
  try {
    const d = parseUtcIso(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return '';
  }
}

export function getFirstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}
