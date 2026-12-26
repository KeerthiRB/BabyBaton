import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ambulance,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Droplets,
  MapPin,
  Pencil,
  Phone,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import type { DoctorHubData, FamilyProfile } from '../types';
import {
  computeGestationalStatus,
  extractDistanceNote,
  interpretMaternalBloodGroup,
} from '../services/preDeliveryUtils';

interface LaborGoNowCardProps {
  profile: FamilyProfile;
  doctorHub: DoctorHubData;
  onUpdateDoctorHub: (
    updater: (current: DoctorHubData) => DoctorHubData,
    toastText?: string
  ) => Promise<void>;
}

interface ContractionEntry {
  id: string;
  startedAtMs: number;
  endedAtMs: number;
  durationSec: number;
}

interface KickSession {
  dateKey: string;
  startedAtMs: number | null;
  count: number;
  lastKickMs: number | null;
}

const CONTRACTIONS_STORAGE_KEY = 'babybaton_labor_contractions_v1';
const KICKS_STORAGE_KEY = 'babybaton_kick_counter_v1';

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${String(rem).padStart(2, '0')}s` : `${rem}s`;
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function sanitizeTelHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

const BLOOD_GROUPS = ['', 'O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

export const LaborGoNowCard: React.FC<LaborGoNowCardProps> = ({
  profile,
  doctorHub,
  onUpdateDoctorHub,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [editingContacts, setEditingContacts] = useState(false);
  const [saving, setSaving] = useState(false);

  // Editable emergency fields (synced to Google Drive via doctor_hub)
  const [hospitalPhone, setHospitalPhone] = useState(doctorHub.hospital_triage_phone || '');
  const [obgynName, setObgynName] = useState(doctorHub.obgyn_name || '');
  const [obgynPhone, setObgynPhone] = useState(doctorHub.obgyn_phone || '');
  const [transportName, setTransportName] = useState(doctorHub.emergency_transport_contact || '');
  const [transportPhone, setTransportPhone] = useState(doctorHub.emergency_transport_phone || '');
  const [momBlood, setMomBlood] = useState(doctorHub.mother_blood_group || '');
  const [dadBlood, setDadBlood] = useState(doctorHub.father_blood_group || '');

  useEffect(() => {
    setHospitalPhone(doctorHub.hospital_triage_phone || '');
    setObgynName(doctorHub.obgyn_name || '');
    setObgynPhone(doctorHub.obgyn_phone || '');
    setTransportName(doctorHub.emergency_transport_contact || '');
    setTransportPhone(doctorHub.emergency_transport_phone || '');
    setMomBlood(doctorHub.mother_blood_group || '');
    setDadBlood(doctorHub.father_blood_group || '');
  }, [doctorHub]);

  // Instant offline Contraction Timer (localStorage)
  const [contractions, setContractions] = useState<ContractionEntry[]>(() => {
    try {
      const raw = localStorage.getItem(CONTRACTIONS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ContractionEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [activeStartMs, setActiveStartMs] = useState<number | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [copiedLog, setCopiedLog] = useState(false);

  // Instant offline Kick Counter (localStorage)
  const [kickSession, setKickSession] = useState<KickSession>(() => {
    try {
      const raw = localStorage.getItem(KICKS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as KickSession;
        if (parsed.dateKey === todayKey()) return parsed;
      }
    } catch {
      // ignore
    }
    return { dateKey: todayKey(), startedAtMs: null, count: 0, lastKickMs: null };
  });

  useEffect(() => {
    try {
      localStorage.setItem(CONTRACTIONS_STORAGE_KEY, JSON.stringify(contractions.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [contractions]);

  useEffect(() => {
    try {
      localStorage.setItem(KICKS_STORAGE_KEY, JSON.stringify(kickSession));
    } catch {
      // ignore
    }
  }, [kickSession]);

  useEffect(() => {
    if (!activeStartMs) {
      setLiveElapsedSec(0);
      return;
    }
    const tick = () => setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - activeStartMs) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [activeStartMs]);

  const gestational = useMemo(
    () => computeGestationalStatus(profile.due_or_birth_date, profile.is_baby_born),
    [profile.due_or_birth_date, profile.is_baby_born]
  );

  const distanceNote = useMemo(
    () => extractDistanceNote(profile.household_care_setup),
    [profile.household_care_setup]
  );

  const momRh = useMemo(
    () => interpretMaternalBloodGroup(doctorHub.mother_blood_group),
    [doctorHub.mother_blood_group]
  );

  const mapsDestination = [profile.delivery_hospital, profile.delivery_city, profile.delivery_country]
    .filter(Boolean)
    .join(', ');
  const mapsUrl = mapsDestination
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapsDestination)}`
    : null;

  // Compute average contraction frequency (minutes between starts of recent 4 contractions)
  const avgIntervalMin = useMemo(() => {
    const recent = contractions.slice(0, 4);
    if (recent.length < 2) return null;
    let sumMin = 0;
    for (let i = 0; i < recent.length - 1; i += 1) {
      sumMin += (recent[i].startedAtMs - recent[i + 1].startedAtMs) / 60_000;
    }
    return Math.round((sumMin / (recent.length - 1)) * 10) / 10;
  }, [contractions]);

  const handleToggleContraction = () => {
    if (activeStartMs) {
      const endMs = Date.now();
      const durationSec = Math.max(1, Math.round((endMs - activeStartMs) / 1000));
      setContractions((prev) => [
        {
          id: `cnt_${endMs}`,
          startedAtMs: activeStartMs,
          endedAtMs: endMs,
          durationSec,
        },
        ...prev,
      ]);
      setActiveStartMs(null);
    } else {
      setActiveStartMs(Date.now());
    }
  };

  const handleRecordKick = () => {
    const now = Date.now();
    setKickSession((prev) => ({
      dateKey: todayKey(),
      startedAtMs: prev.dateKey === todayKey() && prev.startedAtMs ? prev.startedAtMs : now,
      count: prev.dateKey === todayKey() ? prev.count + 1 : 1,
      lastKickMs: now,
    }));
  };

  const handleCopyContractions = async () => {
    const lines = [
      `BabyBaton Labor & Kick Log (${new Date().toLocaleDateString()})`,
      `Hospital: ${profile.delivery_hospital || profile.delivery_city}`,
      doctorHub.mother_blood_group ? `Mother Blood Group: ${doctorHub.mother_blood_group}` : '',
      avgIntervalMin != null ? `Avg Contraction Interval: ~${avgIntervalMin} min apart` : '',
      '',
      ...contractions.slice(0, 10).map((c, idx) => {
        const prev = contractions[idx + 1];
        const gapMin = prev
          ? Math.round(((c.startedAtMs - prev.startedAtMs) / 60_000) * 10) / 10
          : null;
        return `• ${formatClock(c.startedAtMs)} — lasted ${formatSec(c.durationSec)}${gapMin != null ? ` (${gapMin}m after previous)` : ''}`;
      }),
      kickSession.count > 0
        ? `\nFetal Kicks Today: ${kickSession.count} kick(s) since ${kickSession.startedAtMs ? formatClock(kickSession.startedAtMs) : 'today'}`
        : '',
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedLog(true);
      window.setTimeout(() => setCopiedLog(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleSaveContacts = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          hospital_triage_phone: hospitalPhone.trim(),
          obgyn_name: obgynName.trim(),
          obgyn_phone: obgynPhone.trim(),
          emergency_transport_contact: transportName.trim(),
          emergency_transport_phone: transportPhone.trim(),
          mother_blood_group: momBlood.trim(),
          father_blood_group: dadBlood.trim(),
        }),
        'Saved Labor Go-Now emergency contacts & blood groups to Google Drive.'
      );
      setEditingContacts(false);
    } finally {
      setSaving(false);
    }
  };

  if (profile.is_baby_born) return null;

  return (
    <section className="rounded-3xl border border-terracotta/30 bg-gradient-to-br from-white via-linen to-terracotta-soft/45 p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-terracotta px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              <Ambulance className="h-3 w-3" />
              Labor Go-Now Mode
            </span>
            {gestational && (
              <span className="rounded-full border border-terracotta/25 bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-terracotta-dark">
                ~{gestational.weeks}w {gestational.days}d · {gestational.termLabel}
                {gestational.daysUntilDue >= 0 ? ` (${gestational.daysUntilDue}d to EDD)` : ''}
              </span>
            )}
            {distanceNote && (
              <span className="rounded-full border border-honey/35 bg-honey-soft px-2.5 py-0.5 text-[11px] font-semibold text-honey">
                Travel Buffer: {distanceNote} to Hospital
              </span>
            )}
            {doctorHub.mother_blood_group && (
              <span className="inline-flex items-center gap-1 rounded-full border border-sage/30 bg-sage-soft px-2.5 py-0.5 text-[11px] font-semibold text-sage-dark">
                <Droplets className="h-3 w-3" />
                Mom {doctorHub.mother_blood_group}
                {doctorHub.father_blood_group ? ` · Dad ${doctorHub.father_blood_group}` : ''}
              </span>
            )}
          </div>
          <h3 className="mt-2 font-display text-lg font-semibold text-ink sm:text-xl">
            {profile.delivery_hospital || `${profile.delivery_city} Delivery Hospital`}
          </h3>
          {momRh.isRhPositive === true && (
            <p className="mt-0.5 text-[11px] font-medium text-sage-dark">{momRh.badgeText}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-terracotta px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-terracotta-dark"
            >
              <MapPin className="h-3.5 w-3.5" />
              Maps Route
            </a>
          )}
          <button
            type="button"
            onClick={() => setEditingContacts((v) => !v)}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
          >
            <Pencil className="h-3.5 w-3.5" />
            {editingContacts ? 'Close' : 'Edit Contacts'}
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink/90"
          >
            <Timer className="h-3.5 w-3.5" />
            {expanded ? 'Hide Timers' : 'Contraction & Kick Timer'}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Quick 1-Tap Emergency Call Strip */}
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sand/80 bg-white/90 px-3 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Hospital Triage
            </p>
            <p className="truncate font-semibold text-ink">
              {doctorHub.hospital_triage_phone || 'Tap Edit to add phone'}
            </p>
          </div>
          {doctorHub.hospital_triage_phone && (
            <a
              href={sanitizeTelHref(doctorHub.hospital_triage_phone)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sage px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sage-dark"
            >
              <Phone className="h-3 w-3" />
              Call
            </a>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sand/80 bg-white/90 px-3 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              OB-GYN {doctorHub.obgyn_name ? `· ${doctorHub.obgyn_name}` : ''}
            </p>
            <p className="truncate font-semibold text-ink">
              {doctorHub.obgyn_phone || (doctorHub.obgyn_name ? 'Add phone' : 'Tap Edit to add')}
            </p>
          </div>
          {doctorHub.obgyn_phone && (
            <a
              href={sanitizeTelHref(doctorHub.obgyn_phone)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-sage px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sage-dark"
            >
              <Phone className="h-3 w-3" />
              Call
            </a>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 rounded-2xl border border-sand/80 bg-white/90 px-3 py-2.5 text-xs">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              {doctorHub.emergency_transport_contact || 'Backup Driver / Ambulance'}
            </p>
            <p className="truncate font-semibold text-ink">
              {doctorHub.emergency_transport_phone || 'Tap Edit to add number'}
            </p>
          </div>
          {doctorHub.emergency_transport_phone && (
            <a
              href={sanitizeTelHref(doctorHub.emergency_transport_phone)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-terracotta px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-terracotta-dark"
            >
              <Phone className="h-3 w-3" />
              Call
            </a>
          )}
        </div>
      </div>

      {/* Inline Emergency Contact & Blood Group Editor */}
      {editingContacts && (
        <form
          onSubmit={handleSaveContacts}
          className="mt-3 grid gap-2.5 rounded-2xl border border-sand bg-white p-3.5 text-xs sm:grid-cols-2"
        >
          <div>
            <label className="block font-semibold text-ink">Hospital Triage / Labor Phone</label>
            <input
              type="tel"
              value={hospitalPhone}
              onChange={(e) => setHospitalPhone(e.target.value)}
              placeholder="e.g., +91 816 227 0000"
              className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-3 py-2 outline-none focus:border-terracotta"
            />
          </div>
          <div>
            <label className="block font-semibold text-ink">OB-GYN Name</label>
            <input
              type="text"
              value={obgynName}
              onChange={(e) => setObgynName(e.target.value)}
              placeholder="e.g., Dr. Anitha"
              className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-3 py-2 outline-none focus:border-terracotta"
            />
          </div>
          <div>
            <label className="block font-semibold text-ink">OB-GYN Direct / Clinic Phone</label>
            <input
              type="tel"
              value={obgynPhone}
              onChange={(e) => setObgynPhone(e.target.value)}
              placeholder="e.g., +91 98450 XXXXX"
              className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-3 py-2 outline-none focus:border-terracotta"
            />
          </div>
          <div>
            <label className="block font-semibold text-ink">Backup Driver / Ambulance Name</label>
            <input
              type="text"
              value={transportName}
              onChange={(e) => setTransportName(e.target.value)}
              placeholder="e.g., Ravi (Car) or 108 Ambulance"
              className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-3 py-2 outline-none focus:border-terracotta"
            />
          </div>
          <div>
            <label className="block font-semibold text-ink">Backup Driver / Ambulance Phone</label>
            <input
              type="tel"
              value={transportPhone}
              onChange={(e) => setTransportPhone(e.target.value)}
              placeholder="e.g., +91 99000 XXXXX"
              className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-3 py-2 outline-none focus:border-terracotta"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold text-ink">Mother Blood Group</label>
              <select
                value={momBlood}
                onChange={(e) => setMomBlood(e.target.value)}
                className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-2.5 py-2 outline-none focus:border-terracotta"
              >
                {BLOOD_GROUPS.map((bg) => (
                  <option key={`m-${bg}`} value={bg}>
                    {bg || 'Select…'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-ink">Father Blood Group</label>
              <select
                value={dadBlood}
                onChange={(e) => setDadBlood(e.target.value)}
                className="mt-1 w-full rounded-xl border border-sand bg-linen/60 px-2.5 py-2 outline-none focus:border-terracotta"
              >
                {BLOOD_GROUPS.map((bg) => (
                  <option key={`f-${bg}`} value={bg}>
                    {bg || 'Select…'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2">
            <button
              type="button"
              onClick={() => setEditingContacts(false)}
              className="rounded-xl px-3 py-1.5 font-semibold text-ink-muted hover:bg-oat"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-ink px-4 py-1.5 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save to Family Hub'}
            </button>
          </div>
        </form>
      )}

      {/* Expandable Contraction Timer & Fetal Kick Counter */}
      {expanded && (
        <div className="mt-3 grid gap-3 border-t border-sand/70 pt-3 sm:grid-cols-2">
          {/* Contraction Timer */}
          <div className="rounded-2xl border border-sand bg-white p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-terracotta-dark">
                <Timer className="h-3.5 w-3.5" />
                Contraction Timer
              </p>
              {contractions.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyContractions}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-sage hover:underline"
                  >
                    {copiedLog ? <Check className="h-3 w-3" /> : <ClipboardCopy className="h-3 w-3" />}
                    {copiedLog ? 'Copied' : 'Copy Log'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setContractions([])}
                    className="text-[11px] font-semibold text-ink-muted hover:text-red-600"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2.5 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleToggleContraction}
                className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-2xl px-4 py-2 text-xs font-bold text-white shadow-xs transition ${
                  activeStartMs
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-terracotta hover:bg-terracotta-dark'
                }`}
              >
                {activeStartMs ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop ({formatSec(liveElapsedSec)})
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Start Contraction
                  </>
                )}
              </button>
              {avgIntervalMin != null && (
                <div className="rounded-xl bg-linen px-3 py-1.5 text-right">
                  <p className="text-[10px] font-semibold uppercase text-ink-muted">Avg Gap</p>
                  <p className="font-mono text-sm font-bold text-ink">{avgIntervalMin}m</p>
                </div>
              )}
            </div>

            {distanceNote && (
              <p className="mt-2 rounded-xl bg-honey-soft/80 px-2.5 py-1.5 text-[11px] text-honey">
                With <strong>{distanceNote}</strong> travel distance, call your OB-GYN early (e.g.,
                regular contractions 7–10 min apart, water breaking, bleeding, or reduced fetal
                movement).
              </p>
            )}

            {contractions.length > 0 && (
              <ul className="mt-2.5 max-h-36 space-y-1 overflow-y-auto text-[11px]">
                {contractions.slice(0, 6).map((c, idx) => {
                  const prev = contractions[idx + 1];
                  const gapMin = prev
                    ? Math.round(((c.startedAtMs - prev.startedAtMs) / 60_000) * 10) / 10
                    : null;
                  return (
                    <li
                      key={c.id}
                      className="flex items-center justify-between rounded-lg bg-linen px-2.5 py-1 text-ink"
                    >
                      <span className="font-mono">{formatClock(c.startedAtMs)}</span>
                      <span className="font-semibold">Lasted {formatSec(c.durationSec)}</span>
                      <span className="text-ink-muted">
                        {gapMin != null ? `${gapMin}m apart` : 'First'}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Fetal Kick Counter */}
          <div className="flex flex-col justify-between rounded-2xl border border-sand bg-white p-3.5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sage">
                  <Activity className="h-3.5 w-3.5" />
                  Daily Kick Counter
                </p>
                {kickSession.count > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setKickSession({
                        dateKey: todayKey(),
                        startedAtMs: null,
                        count: 0,
                        lastKickMs: null,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink-muted hover:text-ink"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex items-baseline justify-between">
                <p className="font-display text-3xl font-bold text-ink">
                  {kickSession.count}{' '}
                  <span className="font-sans text-xs font-medium text-ink-muted">/ 10 target</span>
                </p>
                {kickSession.startedAtMs && (
                  <span className="text-[11px] text-ink-muted">
                    Started {formatClock(kickSession.startedAtMs)}
                  </span>
                )}
              </div>

              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-oat">
                <div
                  className="h-full rounded-full bg-sage transition-all"
                  style={{ width: `${Math.min(100, (kickSession.count / 10) * 100)}%` }}
                />
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleRecordKick}
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-2xl bg-sage px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-sage-dark"
              >
                +1 Kick Felt
              </button>
            </div>
            <p className="mt-2 text-[11px] text-ink-muted">
              Track 10 distinct movements within 2 hours during baby&apos;s active window. Contact
              your OB-GYN immediately if movements noticeably decrease.
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
