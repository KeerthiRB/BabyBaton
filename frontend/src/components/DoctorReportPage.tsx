import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Droplets,
  HeartPulse,
  HelpCircle,
  Lock,
  Milk,
  Moon,
  Pill,
  Printer,
  Share2,
  ShieldCheck,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type { SanitizedDoctorReport } from '../types';
import {
  formatLocalDateTime,
  formatShortDate,
  formatShortTime,
  getBrowserTimeZoneLabel,
} from '../services/defaults';
import { buildDoctorWhatsAppText } from '../services/doctorReport';
import { fetchPublicDoctorReportApi } from '../services/apiClient';
import { loadPrivateDoctorReportViaDrive } from '../services/driveStorage';
import { getAccessToken } from '../services/googleAuth';

interface DoctorReportPageProps {
  /** If provided, renders immediately (On-Device "Show to Doctor" mode). */
  report?: SanitizedDoctorReport | null;
  /** If provided without `report`, fetches from public revocable endpoint or Drive. */
  reportFileId?: string | null;
  /** Shows "Exit Doctor View" button when opened from the parent's own device. */
  onExit?: () => void;
  /** Optional window switcher when viewing on-device. */
  windowDays?: 1 | 3 | 7 | 14;
  onChangeWindowDays?: (days: 1 | 3 | 7 | 14) => void;
}

export const DoctorReportPage: React.FC<DoctorReportPageProps> = ({
  report: propReport,
  reportFileId,
  onExit,
  windowDays,
  onChangeWindowDays,
}) => {
  const [loadedReport, setLoadedReport] = useState<SanitizedDoctorReport | null>(propReport ?? null);
  const [loading, setLoading] = useState<boolean>(!propReport && Boolean(reportFileId));
  const [error, setError] = useState<string | null>(null);
  const [isRevoked, setIsRevoked] = useState(false);
  const [privateAuthBusy, setPrivateAuthBusy] = useState(false);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  const report = propReport ?? loadedReport;

  useEffect(() => {
    if (propReport) {
      setLoadedReport(propReport);
      setLoading(false);
      setError(null);
      setIsRevoked(false);
      return;
    }
    if (!reportFileId) return;

    let cancelled = false;
    setLoading(true);
    setError(null);
    setIsRevoked(false);

    fetchPublicDoctorReportApi(reportFileId)
      .then((data) => {
        if (!cancelled) {
          setLoadedReport(data);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('REVOKED:')) {
          setIsRevoked(true);
          setError(msg.replace(/^REVOKED:\s*/, ''));
        } else {
          setError(msg);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [propReport, reportFileId]);

  const handleSignInAsTrustedViewer = async () => {
    if (!reportFileId) return;
    setPrivateAuthBusy(true);
    setError(null);
    try {
      await getAccessToken({ interactive: true });
      const data = await loadPrivateDoctorReportViaDrive(reportFileId);
      setLoadedReport(data);
      setIsRevoked(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Your Google account does not have read access to this report, or access was revoked.'
      );
    } finally {
      setPrivateAuthBusy(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(buildDoctorWhatsAppText(report));
      setCopiedWhatsApp(true);
      window.setTimeout(() => setCopiedWhatsApp(false), 2400);
    } catch {
      // Fallback ignored
    }
  };

  const handleNativeShare = async () => {
    if (!report || !navigator.share) return;
    try {
      await navigator.share({
        title: `BabyBaton Clinical Report — ${report.baby_summary.baby_name}`,
        text: buildDoctorWhatsAppText(report),
        url: window.location.href,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-linen px-4">
        <div className="w-full max-w-md rounded-3xl border border-sand bg-white p-8 text-center shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sage-soft text-sage">
            <Stethoscope className="h-6 w-6 animate-pulse" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
            Loading Clinical Report…
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            Verifying read-only report access with Google Drive.
          </p>
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-linen px-4 py-10">
        <div className="w-full max-w-lg rounded-3xl border border-sand bg-white p-7 text-center shadow-lifted">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700">
            {isRevoked ? <Lock className="h-7 w-7" /> : <AlertTriangle className="h-7 w-7" />}
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold text-ink">
            {isRevoked ? 'Report Link Revoked or Private' : 'Could Not Load Report'}
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            {error ||
              'This read-only clinical report is either private to specific trusted Gmail viewers or has been revoked by the family.'}
          </p>

          {reportFileId && (
            <div className="mt-6 rounded-2xl border border-sand bg-linen p-4 text-left">
              <p className="text-xs font-semibold text-ink">
                Invited privately by email as a Trusted Viewer?
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                If the family shared this report specifically with your Google account (without enabling a public link), sign in with that Google account to view it read-only.
              </p>
              <button
                type="button"
                disabled={privateAuthBusy}
                onClick={handleSignInAsTrustedViewer}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                {privateAuthBusy
                  ? 'Checking Google Drive access…'
                  : 'Sign In with Google as Trusted Viewer'}
              </button>
            </div>
          )}

          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="mt-5 inline-flex items-center gap-1.5 rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-oat"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to BabyBaton
            </button>
          )}
        </div>
      </div>
    );
  }

  const m = report.metrics;
  const gapStr =
    m.avg_feed_gap_min != null
      ? `${Math.floor(m.avg_feed_gap_min / 60)}h ${m.avg_feed_gap_min % 60}m`
      : '—';
  const tzLabel = getBrowserTimeZoneLabel();

  return (
    <div className="min-h-screen bg-linen pb-16">
      {/* Sticky Read-Only Clinical Top Bar */}
      <header className="sticky top-0 z-30 border-b border-sand/80 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            {onExit ? (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
              >
                <ArrowLeft className="h-4 w-4" />
                Exit Doctor View
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sage text-white">
                  <Stethoscope className="h-4 w-4" />
                </div>
                <span className="font-display text-lg font-semibold text-ink">BabyBaton</span>
              </div>
            )}
            <span className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2.5 py-1 text-[11px] font-semibold text-sage">
              <ShieldCheck className="h-3.5 w-3.5" />
              Read-Only Clinical Report
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onChangeWindowDays && windowDays && (
              <div className="flex rounded-xl border border-sand bg-linen p-0.5 text-[11px] font-semibold">
                {([1, 3, 7, 14] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onChangeWindowDays(d)}
                    className={`rounded-lg px-2.5 py-1 transition ${
                      windowDays === d
                        ? 'bg-ink text-white'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {d === 1 ? '24h' : `${d}d`}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleCopyWhatsApp}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
            >
              {copiedWhatsApp ? (
                <Check className="h-3.5 w-3.5 text-sage" />
              ) : (
                <ClipboardCopy className="h-3.5 w-3.5" />
              )}
              {copiedWhatsApp ? 'Copied' : 'Copy Text'}
            </button>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-ink px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-ink/90"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 pt-5">
        {/* Clinical Header Card */}
        <section className="rounded-3xl border border-sand bg-white p-6 shadow-card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1 text-[11px] font-semibold text-sage">
                <Stethoscope className="h-3.5 w-3.5" />
                Pediatric &amp; Newborn Care Summary · Last {report.window_days} Day
                {report.window_days > 1 ? 's' : ''}
              </div>
              <h1 className="mt-2 font-display text-3xl font-semibold text-ink">
                {report.baby_summary.baby_name || 'Newborn'}
                {report.baby_summary.family_name ? (
                  <span className="text-lg font-normal text-ink-muted">
                    {' '}
                    · {report.baby_summary.family_name}
                  </span>
                ) : null}
              </h1>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
                <span>
                  <strong className="text-ink">
                    {report.baby_summary.is_baby_born ? 'Born:' : 'Expected Due:'}
                  </strong>{' '}
                  {report.baby_summary.birth_datetime_iso
                    ? formatLocalDateTime(report.baby_summary.birth_datetime_iso)
                    : report.baby_summary.due_or_birth_date || 'N/A'}
                </span>
                {report.baby_summary.delivery_hospital && (
                  <span>
                    <strong className="text-ink">Hospital:</strong>{' '}
                    {report.baby_summary.delivery_hospital}
                  </span>
                )}
                <span>
                  <strong className="text-ink">Feeding Plan:</strong>{' '}
                  {report.baby_summary.feeding_preference}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-sand bg-linen px-4 py-3 text-xs">
              <p className="font-semibold text-ink">Report Snapshot</p>
              <p className="mt-0.5 text-ink-muted">
                Updated: {formatLocalDateTime(report.generated_at)}
              </p>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Times shown in local timezone ({tzLabel})
              </p>
              {report.doctor_info.primary_pediatrician && (
                <p className="mt-1.5 text-ink">
                  <strong>Doctor:</strong> {report.doctor_info.primary_pediatrician}
                  {report.doctor_info.pediatrician_clinic
                    ? ` · ${report.doctor_info.pediatrician_clinic}`
                    : ''}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* 4 Clinical KPI Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-sand bg-white p-4 shadow-soft">
            <div className="flex items-center gap-2 text-xs font-semibold text-terracotta">
              <Milk className="h-4 w-4" />
              Feeding
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-ink">
              {m.total_feeds}
              <span className="ml-1 text-xs font-normal text-ink-muted">
                ({m.feeds_per_day}/day)
              </span>
            </p>
            <p className="mt-1 text-[11px] text-ink-muted">
              Avg gap: <strong className="text-ink">{gapStr}</strong>
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Breast: {m.breast_feeds} · Bottle: {m.bottle_or_pumped_feeds}
              {m.total_ml > 0 ? ` · ${m.total_ml} ml` : ''}
            </p>
          </div>

          <div className="rounded-2xl border border-sand bg-white p-4 shadow-soft">
            <div className="flex items-center gap-2 text-xs font-semibold text-sage">
              <Droplets className="h-4 w-4" />
              Diaper Output
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-ink">
              {m.wet_diapers}W / {m.dirty_diapers}D
            </p>
            <p className="mt-1 text-[11px] text-ink-muted">
              Avg/day: <strong className="text-ink">{m.avg_wet_per_day} wet</strong> ·{' '}
              <strong className="text-ink">{m.avg_dirty_per_day} dirty</strong>
            </p>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              {m.total_diapers} total changes logged
            </p>
          </div>

          <div className="rounded-2xl border border-sand bg-white p-4 shadow-soft">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700">
              <Pill className="h-4 w-4" />
              Medicine / Drops
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-ink">{m.medicine_doses}</p>
            <p className="mt-1 text-[11px] text-ink-muted">
              Doses logged in last {report.window_days}d
            </p>
          </div>

          <div className="rounded-2xl border border-sand bg-white p-4 shadow-soft">
            <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
              <Moon className="h-4 w-4" />
              Sleep / Naps
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-ink">{m.nap_sessions}</p>
            <p className="mt-1 text-[11px] text-ink-muted">
              {m.total_nap_min > 0
                ? `${Math.round((m.total_nap_min / 60) * 10) / 10} hrs total logged`
                : 'Sessions logged'}
            </p>
          </div>
        </section>

        {/* Optional AI Clinical Handoff */}
        {report.ai_clinical_summary && (
          <section className="rounded-3xl border border-sage/30 bg-sage-soft/35 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
                <Sparkles className="h-4 w-4 text-sage" />
                Clinical Handoff Highlights
              </h2>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-ink-muted">
                {report.ai_clinical_summary.ai_source === 'gemini'
                  ? `AI Summary · ${report.ai_clinical_summary.model}`
                  : 'Structured Summary'}
              </span>
            </div>
            <p className="mt-2 text-sm text-ink">{report.ai_clinical_summary.observations}</p>
            <ul className="mt-3 space-y-1.5 text-sm text-ink">
              {report.ai_clinical_summary.summary_bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sage" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Day-by-Day Clinical Table */}
        <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <Calendar className="h-4 w-4 text-terracotta" />
            Day-by-Day Care Breakdown
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[500px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-sand text-[11px] uppercase tracking-wider text-ink-muted">
                  <th className="py-2 pr-3">Date</th>
                  <th className="px-2 py-2">Feeds</th>
                  <th className="px-2 py-2">Volume</th>
                  <th className="px-2 py-2">Wet</th>
                  <th className="px-2 py-2">Dirty</th>
                  <th className="px-2 py-2">Meds</th>
                  <th className="pl-2 py-2">Naps</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand/60">
                {report.daily_breakdown.map((row) => (
                  <tr key={row.date_key} className="hover:bg-linen/50">
                    <td className="py-2.5 pr-3 font-semibold text-ink">{row.date_label}</td>
                    <td className="px-2 py-2.5 text-ink">{row.feeds}</td>
                    <td className="px-2 py-2.5 text-ink-muted">
                      {row.ml_total > 0 ? `${row.ml_total} ml` : '—'}
                    </td>
                    <td className="px-2 py-2.5 font-semibold text-sage">{row.wet_diapers}</td>
                    <td className="px-2 py-2.5 font-semibold text-amber-800">
                      {row.dirty_diapers}
                    </td>
                    <td className="px-2 py-2.5 text-ink">{row.meds}</td>
                    <td className="pl-2 py-2.5 text-ink">{row.naps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Recorded Clinic Visits & Growth */}
        {report.recent_visits.length > 0 && (
          <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
              <HeartPulse className="h-4 w-4 text-terracotta" />
              Previous Doctor Visits &amp; Vitals
            </h2>
            <div className="mt-3 space-y-3">
              {report.recent_visits.map((v) => (
                <div
                  key={v.id}
                  className="rounded-2xl border border-sand/80 bg-linen/60 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink">
                      {v.doctor_name}{' '}
                      <span className="font-normal text-ink-muted">
                        ({v.specialty})
                        {v.clinic_or_hospital ? ` · ${v.clinic_or_hospital}` : ''}
                      </span>
                    </p>
                    <span className="text-[11px] font-medium text-ink-muted">
                      {formatLocalDateTime(v.visit_date)}
                    </span>
                  </div>
                  {v.reason && (
                    <p className="mt-1 text-ink">
                      <strong>Reason:</strong> {v.reason}
                    </p>
                  )}
                  {(v.weight_kg != null ||
                    v.length_cm != null ||
                    v.head_cm != null ||
                    v.temperature_c != null) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {v.weight_kg != null && (
                        <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-ink">
                          Weight: {v.weight_kg} kg
                        </span>
                      )}
                      {v.length_cm != null && (
                        <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-ink">
                          Length: {v.length_cm} cm
                        </span>
                      )}
                      {v.head_cm != null && (
                        <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-ink">
                          Head: {v.head_cm} cm
                        </span>
                      )}
                      {v.temperature_c != null && (
                        <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-ink">
                          Temp: {v.temperature_c} °C
                        </span>
                      )}
                    </div>
                  )}
                  {v.diagnosis_and_notes && (
                    <p className="mt-2 whitespace-pre-wrap text-ink-muted">
                      <strong className="text-ink">Doctor Notes:</strong> {v.diagnosis_and_notes}
                    </p>
                  )}
                  {v.prescriptions_and_plan && (
                    <p className="mt-1 whitespace-pre-wrap text-ink-muted">
                      <strong className="text-ink">Treatment / Plan:</strong>{' '}
                      {v.prescriptions_and_plan}
                    </p>
                  )}
                  {v.next_visit_date && (
                    <p className="mt-1.5 text-[11px] font-semibold text-sage">
                      Next follow-up: {v.next_visit_date}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Parent Questions for Doctor */}
        {report.open_questions.length > 0 && (
          <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
              <HelpCircle className="h-4 w-4 text-terracotta" />
              Parents&apos; Questions for Doctor
            </h2>
            <ul className="mt-3 space-y-2 text-sm">
              {report.open_questions.map((q) => (
                <li
                  key={q.id}
                  className="flex items-start gap-2.5 rounded-xl border border-sand/70 bg-linen/50 p-3"
                >
                  <CheckCircle2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      q.answered ? 'text-sage' : 'text-ink-muted/40'
                    }`}
                  />
                  <div>
                    <p className={q.answered ? 'text-ink-muted line-through' : 'font-medium text-ink'}>
                      {q.question}
                    </p>
                    {q.answer_note && (
                      <p className="mt-1 text-xs text-sage">Doctor&apos;s answer: {q.answer_note}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Recent Sanitized Care Logs */}
        <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
            <Clock className="h-4 w-4 text-terracotta" />
            Recent Care Activity Log ({report.recent_logs.length})
          </h2>
          {report.recent_logs.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">
              No care activities logged in the selected {report.window_days}-day window.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-sand/60">
              {report.recent_logs.slice(0, 45).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-ink">{log.care_item_title}</span>
                    {log.detail_label && (
                      <span className="ml-1.5 rounded-md bg-oat px-2 py-0.5 text-[11px] font-medium text-ink">
                        {log.detail_label}
                      </span>
                    )}
                    {log.amount_ml ? (
                      <span className="ml-1.5 font-semibold text-terracotta">
                        {log.amount_ml} ml
                      </span>
                    ) : null}
                    {log.duration_min ? (
                      <span className="ml-1.5 text-ink-muted">{log.duration_min} min</span>
                    ) : null}
                    {log.notes && (
                      <p className="mt-0.5 text-[11px] text-ink-muted">{log.notes}</p>
                    )}
                  </div>
                  <div className="shrink-0 text-right text-[11px] text-ink-muted">
                    <span className="font-medium text-ink">
                      {formatShortDate(log.logged_at)} · {formatShortTime(log.logged_at)}
                    </span>
                    <span className="ml-1.5">({log.caregiver_first_name})</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Disclaimer & Privacy Footer */}
        <footer className="rounded-2xl border border-sand bg-oat/50 p-4 text-[11px] leading-relaxed text-ink-muted">
          <p>{report.disclaimer}</p>
          <p className="mt-1">
            <strong>Privacy boundary:</strong> This read-only view contains only sanitized clinical
            care metrics and parent-approved visit summaries. Personal checklists, family
            documents, birth charts, and private visit media attachments remain strictly inside the
            family&apos;s private Google Drive.
          </p>
        </footer>
      </main>
    </div>
  );
};
