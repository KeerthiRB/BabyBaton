import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Baby,
  Camera,
  Check,
  Clock,
  Plus,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { AskContext, CareItem, CareItemType, CareLog, UserIdentity } from '../types';
import {
  computeCareCardState,
  dateToLocalDateTimeInput,
  formatDurationCompact,
  formatRelativeMinutes,
  formatShortTime,
  getFirstName,
  localDateTimeInputToUtcIso,
  toUtcIso,
} from '../services/defaults';
import { getDriveImageObjectUrl, uploadCarePhotoToDrive } from '../services/driveStorage';

interface BatonCareBoardProps {
  careItems: CareItem[];
  careLogs: CareLog[];
  imagesFolderId: string;
  currentUser: UserIdentity;
  isBabyBorn: boolean;
  dueDate: string;
  onMarkBabyBornNow: () => void;
  onLogCare: (log: Omit<CareLog, 'id' | 'caregiver_email' | 'caregiver_name' | 'caregiver_avatar'>) => Promise<void>;
  onUpdateCareItems: (items: CareItem[]) => Promise<void>;
  onAskContext: (ctx: AskContext) => void;
}

const STATUS_BADGE = {
  done: {
    label: 'Done',
    classes: 'bg-sage-soft text-sage-dark border-sage/25',
  },
  due_soon: {
    label: 'Due Soon',
    classes: 'bg-honey-soft text-honey border-honey/30',
  },
  overdue: {
    label: 'Overdue',
    classes: 'bg-red-50 text-red-700 border-red-300',
  },
  pending: {
    label: 'Pending',
    classes: 'bg-terracotta-soft text-terracotta-dark border-terracotta/25',
  },
  ready: {
    label: 'Ready for Arrival',
    classes: 'bg-white/95 text-ink-muted border-sand',
  },
} as const;

const DriveCardImage: React.FC<{ item: CareItem }> = ({ item }) => {
  const [driveUrl, setDriveUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!item.image_drive_file_id) {
      setDriveUrl(null);
      return;
    }
    getDriveImageObjectUrl(item.image_drive_file_id)
      .then((url) => {
        if (active) setDriveUrl(url);
      })
      .catch(() => {
        if (active) setDriveUrl(null);
      });
    return () => {
      active = false;
    };
  }, [item.image_drive_file_id]);

  const src = driveUrl || item.default_image_path || '/illustrations/care_feeding.jpg';
  return (
    <img
      src={src}
      alt={item.title}
      loading="lazy"
      className="h-36 w-full object-cover transition duration-300 group-hover:scale-[1.03] sm:h-40"
    />
  );
};

export const BatonCareBoard: React.FC<BatonCareBoardProps> = ({
  careItems,
  careLogs,
  imagesFolderId,
  isBabyBorn,
  dueDate,
  onMarkBabyBornNow,
  onLogCare,
  onUpdateCareItems,
  onAskContext,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [selectedItem, setSelectedItem] = useState<CareItem | null>(null);
  const [selectedOption, setSelectedOption] = useState('');
  const [amountMl, setAmountMl] = useState<string>('');
  const [durationMin, setDurationMin] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [timeMode, setTimeMode] = useState<'now' | 'custom'>('now');
  const [activityDateTimeLocal, setActivityDateTimeLocal] = useState('');
  const [savingLog, setSavingLog] = useState(false);

  const [manageOpen, setManageOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<CareItemType>('custom');
  const [newIntervalHours, setNewIntervalHours] = useState('3');
  const [newOptionsCsv, setNewOptionsCsv] = useState('Completed, Partial, Skipped');
  const [uploadingItemId, setUploadingItemId] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetIdRef = useRef<string | null>(null);

  // Refresh live relative hand-off badges every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const activeItems = useMemo(
    () => careItems.filter((c) => c.active).sort((a, b) => a.sort_order - b.sort_order),
    [careItems]
  );

  const isDirectBreastfeedOption = (item: CareItem | null, option: string): boolean => {
    if (!item || item.type !== 'feeding') return false;
    const lower = option.toLowerCase();
    const isBottleOrPump =
      lower.includes('bottle') || lower.includes('pump') || lower.includes('expressed') || lower.includes('formula');
    return !isBottleOrPump && (lower.includes('breast') || lower.includes('nurs'));
  };

  const showAmountField = Boolean(
    selectedItem?.track_amount_ml && !isDirectBreastfeedOption(selectedItem, selectedOption)
  );

  const openLogModal = (item: CareItem) => {
    const firstOpt = item.quick_options[0] || 'Completed';
    const directBreast = isDirectBreastfeedOption(item, firstOpt);
    setSelectedItem(item);
    setSelectedOption(firstOpt);
    setAmountMl(item.track_amount_ml && !directBreast ? '60' : '');
    setDurationMin(item.track_duration_min ? '15' : '');
    setNotes('');
    setTimeMode('now');
    setActivityDateTimeLocal(dateToLocalDateTimeInput(new Date()));
  };

  const selectMinutesAgo = (minutesAgo: number) => {
    if (minutesAgo === 0) {
      setTimeMode('now');
      setActivityDateTimeLocal(dateToLocalDateTimeInput(new Date()));
      return;
    }
    const target = new Date(Date.now() - minutesAgo * 60_000);
    setTimeMode('custom');
    setActivityDateTimeLocal(dateToLocalDateTimeInput(target));
  };

  const handleSelectOption = (opt: string) => {
    setSelectedOption(opt);
    if (!selectedItem?.track_amount_ml) return;
    if (isDirectBreastfeedOption(selectedItem, opt)) {
      setAmountMl('');
    } else if (!amountMl.trim()) {
      setAmountMl('60');
    }
  };

  const handleConfirmLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    setSavingLog(true);
    try {
      const recordedNow = new Date();
      const recordedUtcIso = toUtcIso(recordedNow);
      let actualUtcIso = recordedUtcIso;
      if (timeMode === 'custom' && activityDateTimeLocal) {
        const convertedUtc = localDateTimeInputToUtcIso(activityDateTimeLocal);
        if (convertedUtc && new Date(convertedUtc).getTime() <= recordedNow.getTime()) {
          actualUtcIso = convertedUtc;
        }
      }
      await onLogCare({
        care_item_id: selectedItem.id,
        care_item_title: selectedItem.title,
        care_item_type: selectedItem.type,
        detail_label: selectedOption || 'Completed',
        amount_ml: showAmountField && amountMl.trim() !== '' ? Number(amountMl) : null,
        duration_min:
          selectedItem.track_duration_min && durationMin.trim() !== ''
            ? Number(durationMin)
            : null,
        notes: notes.trim(),
        logged_at: actualUtcIso,
        recorded_at: recordedUtcIso,
      });
      setSelectedItem(null);
    } finally {
      setSavingLog(false);
    }
  };

  const handleAddCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const opts = newOptionsCsv
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const intervalMin = Math.max(15, Math.round(Number(newIntervalHours || 3) * 60));
    const created: CareItem = {
      id: `care_${Date.now()}`,
      title: newTitle.trim(),
      type: newType,
      interval_minutes: intervalMin,
      sort_order: careItems.length,
      icon_key: newType,
      image_drive_file_id: null,
      default_image_path: '/illustrations/care_tummy.jpg',
      quick_options: opts.length > 0 ? opts : ['Completed'],
      track_amount_ml: newType === 'feeding',
      track_duration_min: newType === 'nap' || newType === 'tummy_time' || newType === 'feeding',
      active: true,
      updated_at: new Date().toISOString(),
    };
    await onUpdateCareItems([...careItems, created]);
    setNewTitle('');
    setNewOptionsCsv('Completed, Partial, Skipped');
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    const sorted = [...activeItems];
    const target = index + direction;
    if (target < 0 || target >= sorted.length) return;
    const [moved] = sorted.splice(index, 1);
    sorted.splice(target, 0, moved);
    const now = new Date().toISOString();
    const reordered = sorted.map((it, idx) => ({ ...it, sort_order: idx, updated_at: now }));
    const inactive = careItems.filter((c) => !c.active);
    await onUpdateCareItems([...reordered, ...inactive]);
  };

  const triggerPhotoUpload = (careItemId: string) => {
    uploadTargetIdRef.current = careItemId;
    fileInputRef.current?.click();
  };

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetIdRef.current;
    e.target.value = '';
    if (!file || !targetId) return;

    setUploadingItemId(targetId);
    setUploadNote(null);
    try {
      const { fileId, sizeBytes } = await uploadCarePhotoToDrive(imagesFolderId, targetId, file);
      const now = new Date().toISOString();
      const updated = careItems.map((it) =>
        it.id === targetId ? { ...it, image_drive_file_id: fileId, updated_at: now } : it
      );
      await onUpdateCareItems(updated);
      setUploadNote(`Photo compressed to ${Math.round(sizeBytes / 1024)} KB and saved to Drive images/.`);
    } catch (err) {
      setUploadNote(err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploadingItemId(null);
    }
  };

  return (
    <section aria-labelledby="care-board-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="care-board-heading" className="font-display text-2xl font-semibold text-ink sm:text-3xl">
            Baton Pass Care Board
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {isBabyBorn
              ? 'Tap any card to log in 2 seconds and hand off live status to the next caregiver.'
              : `Pre-delivery preview (due ${dueDate}) — customize cards or add nursery photos now; daily tracking starts once baby arrives.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isBabyBorn && (
            <button
              type="button"
              onClick={onMarkBabyBornNow}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-sage px-4 py-2 text-xs font-semibold text-white shadow-card transition hover:bg-sage-dark"
            >
              <Baby className="h-3.5 w-3.5" />
              Baby Is Born! Activate Board
            </button>
          )}
          <button
            type="button"
            onClick={() => setManageOpen(true)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink shadow-card transition hover:bg-oat"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-terracotta" />
            Customize Cards &amp; Photos
          </button>
        </div>
      </div>

      {/* Hidden photo input for <150KB WebP/JPEG Drive upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handlePhotoSelected}
      />

      {/* Image-First Care Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {activeItems.map((item) => {
          const {
            status,
            latestLog,
            elapsedMinutes,
            nextDueMinutes,
            nextDueAtIso,
            progressPercent,
          } = computeCareCardState(item, careLogs, nowMs);
          const effectiveStatus = !isBabyBorn && !latestLog ? 'ready' : status;
          const badge = STATUS_BADGE[effectiveStatus];

          const timerPillClass =
            effectiveStatus === 'overdue'
              ? 'border-red-200 bg-red-50 text-red-700'
              : effectiveStatus === 'due_soon'
              ? 'border-honey/30 bg-honey-soft text-honey'
              : 'border-sage/25 bg-sage-soft/75 text-sage-dark';

          const progressBarClass =
            effectiveStatus === 'overdue'
              ? 'bg-red-500'
              : effectiveStatus === 'due_soon'
              ? 'bg-honey'
              : 'bg-sage';

          return (
            <article
              key={item.id}
              className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-lifted ${
                effectiveStatus === 'overdue' ? 'border-red-300' : 'border-sand/90'
              }`}
            >
              <button
                type="button"
                onClick={() => openLogModal(item)}
                className="flex flex-1 flex-col text-left focus:outline-none"
              >
                <div className="relative overflow-hidden bg-oat">
                  <DriveCardImage item={item} />
                  <span
                    className={`absolute right-3 top-3 rounded-full border px-3 py-1 text-xs font-semibold backdrop-blur-sm ${badge.classes}`}
                  >
                    {badge.label}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
                  <div>
                    <h3 className="font-display text-xl font-semibold text-ink">{item.title}</h3>
                    {latestLog && elapsedMinutes !== null ? (
                      <div className="mt-2 space-y-2.5">
                        <div className="space-y-0.5">
                          <p className="text-sm font-medium text-ink">
                            <span className="font-mono text-terracotta-dark">
                              {formatRelativeMinutes(elapsedMinutes)}
                            </span>{' '}
                            by {getFirstName(latestLog.caregiver_name)}
                          </p>
                          <p className="text-xs text-ink-muted">
                            {latestLog.detail_label}
                            {latestLog.amount_ml ? ` · ${latestLog.amount_ml} ml` : ''}
                            {latestLog.duration_min ? ` · ${latestLog.duration_min} min` : ''}
                            {' · '}
                            <span className="font-mono">{formatShortTime(latestLog.logged_at)}</span>
                          </p>
                        </div>

                        {/* Live Countdown / Overdue Timer based on last activity time */}
                        {nextDueMinutes !== null && (
                          <div className="space-y-1.5">
                            <div
                              className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold ${timerPillClass}`}
                            >
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Clock className="h-3 w-3 shrink-0" />
                                {nextDueMinutes < 0
                                  ? `Overdue by ${formatDurationCompact(nextDueMinutes)}`
                                  : nextDueMinutes === 0
                                  ? 'Due right now'
                                  : `Due in ${formatDurationCompact(nextDueMinutes)}`}
                              </span>
                              {nextDueAtIso && (
                                <span className="font-mono text-[10px] opacity-85">
                                  {nextDueMinutes < 0 ? 'was ' : '~'}
                                  {formatShortTime(nextDueAtIso)}
                                </span>
                              )}
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-oat">
                              <div
                                className={`h-full rounded-full transition-all ${progressBarClass}`}
                                style={{ width: `${progressPercent}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    ) : !isBabyBorn ? (
                      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
                        <Baby className="h-3.5 w-3.5 text-sage" />
                        Activates once baby arrives
                      </p>
                    ) : (
                      <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-muted">
                        <Clock className="h-3.5 w-3.5" />
                        No logs yet — tap to start timer
                      </p>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-sand/60 pt-3">
                    <span className="text-xs font-semibold text-terracotta group-hover:underline">
                      {isBabyBorn ? 'Tap to log →' : 'Preview card →'}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted">
                      Every {Math.round((item.interval_minutes / 60) * 10) / 10}h
                    </span>
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAskContext({
                    contextType: 'care_item',
                    contextTitle: item.title,
                    contextDetails: latestLog
                      ? `Last logged ${latestLog.detail_label} at ${latestLog.logged_at} by ${latestLog.caregiver_name}.`
                      : `Daily newborn care card (${item.title}) with target cadence every ${item.interval_minutes} minutes.`,
                    suggestedPrompts: [
                      `What is a healthy newborn rhythm for ${item.title.toLowerCase()}?`,
                      `What warning signs around ${item.title.toLowerCase()} should prompt a call to our pediatrician?`,
                    ],
                  });
                }}
                aria-label={`Ask BabyBaton about ${item.title}`}
                className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-ink shadow-sm backdrop-blur-sm transition hover:bg-terracotta hover:text-white"
              >
                <Sparkles className="h-3 w-3" />
                Ask
              </button>
            </article>
          );
        })}
      </div>

      {/* 1-2 Tap Quick Log Modal */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-log-title"
        >
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-sand bg-white p-6 shadow-lifted sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-terracotta">
                  Quick Baton Pass
                </p>
                <h3 id="quick-log-title" className="font-display text-2xl font-semibold text-ink">
                  Log {selectedItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close log modal"
                className="rounded-full p-2 text-ink-muted hover:bg-oat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmLog} className="mt-5 space-y-5">
              <div>
                <span className="block text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Quick Details
                </span>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {selectedItem.quick_options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleSelectOption(opt)}
                      className={`min-h-[50px] rounded-2xl border px-3.5 py-2.5 text-sm font-semibold transition ${
                        selectedOption === opt
                          ? 'border-terracotta bg-terracotta-soft text-terracotta-dark shadow-sm'
                          : 'border-sand bg-linen text-ink hover:bg-oat'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {(showAmountField || selectedItem.track_duration_min) && (
                <div className={`grid gap-3 ${showAmountField && selectedItem.track_duration_min ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {showAmountField && (
                    <div>
                      <label htmlFor="log-amount-ml" className="block text-xs font-semibold text-ink-muted">
                        Amount (ml)
                      </label>
                      <input
                        id="log-amount-ml"
                        type="number"
                        min={0}
                        max={500}
                        value={amountMl}
                        onChange={(e) => setAmountMl(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 font-mono text-base text-ink outline-none focus:border-terracotta focus:bg-white"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[30, 60, 90, 120].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setAmountMl(String(v))}
                            className="rounded-lg bg-oat px-2 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-sand"
                          >
                            {v}ml
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedItem.track_duration_min && (
                    <div>
                      <label htmlFor="log-duration-min" className="block text-xs font-semibold text-ink-muted">
                        Duration (min)
                      </label>
                      <input
                        id="log-duration-min"
                        type="number"
                        min={0}
                        max={600}
                        value={durationMin}
                        onChange={(e) => setDurationMin(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 font-mono text-base text-ink outline-none focus:border-terracotta focus:bg-white"
                      />
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {[10, 15, 20, 30].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDurationMin(String(m))}
                            className="rounded-lg bg-oat px-2 py-1 font-mono text-[11px] font-semibold text-ink hover:bg-sand"
                          >
                            {m}m
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedItem.type === 'feeding' && !showAmountField && (
                <p className="rounded-xl bg-sage-soft/70 px-3.5 py-2 text-xs text-sage-dark">
                  Direct breastfeeding tracks side &amp; duration—no ml needed. Switch to{' '}
                  <strong>Bottle</strong> if feeding pumped breastmilk or formula.
                </p>
              )}

              {/* Activity Datetime Selector (Now or Previous Time) */}
              <div className="space-y-2 rounded-2xl border border-sand/80 bg-linen/70 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Clock className="h-3.5 w-3.5 text-terracotta" />
                    When did this happen?
                  </span>
                  <span className="text-[11px] font-medium text-ink-muted">
                    {timeMode === 'now' ? 'Right now' : 'Earlier time'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      [0, 'Now'],
                      [15, '15m ago'],
                      [30, '30m ago'],
                      [60, '1h ago'],
                    ] as const
                  ).map(([mins, label]) => {
                    const isNowActive = mins === 0 && timeMode === 'now';
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => selectMinutesAgo(mins)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                          isNowActive
                            ? 'bg-terracotta text-white'
                            : 'border border-sand bg-white text-ink hover:bg-oat'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setTimeMode('custom')}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                      timeMode === 'custom'
                        ? 'bg-terracotta text-white'
                        : 'border border-sand bg-white text-ink hover:bg-oat'
                    }`}
                  >
                    Pick Date &amp; Time
                  </button>
                </div>

                {timeMode === 'custom' && (
                  <div className="space-y-1.5 pt-1">
                    <label
                      htmlFor="log-actual-datetime"
                      className="block text-[11px] font-semibold text-ink-muted"
                    >
                      Actual activity date &amp; time
                    </label>
                    <input
                      id="log-actual-datetime"
                      type="datetime-local"
                      max={dateToLocalDateTimeInput(new Date())}
                      value={activityDateTimeLocal}
                      onChange={(e) => setActivityDateTimeLocal(e.target.value)}
                      className="w-full rounded-xl border border-sand bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-terracotta"
                      required
                    />
                    <p className="text-[11px] text-ink-muted">
                      Timeline will clearly show both when you logged it now and when the activity
                      was actually done.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="log-notes" className="block text-xs font-semibold text-ink-muted">
                  Hand-off Note (Optional)
                </label>
                <input
                  id="log-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Burped well, sleepy right after"
                  className="mt-1.5 w-full rounded-xl border border-sand bg-linen px-3.5 py-3 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={savingLog}
                className="inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl bg-terracotta px-6 py-3.5 text-base font-semibold text-white shadow-card transition hover:bg-terracotta-dark disabled:opacity-60"
              >
                <Check className="h-5 w-5" />
                {savingLog ? 'Saving to Family Hub…' : 'Pass the Baton · Log Now'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Custom Care Card & Photo Manager Drawer */}
      {manageOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-ink/45 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-cards-title"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-lifted">
            <div className="flex items-center justify-between border-b border-sand px-5 py-4">
              <div>
                <h3 id="manage-cards-title" className="font-display text-xl font-semibold text-ink">
                  Custom Care Cards
                </h3>
                <p className="text-xs text-ink-muted">
                  Upload photos (&lt;150 KB auto-compressed) or reorder cards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManageOpen(false)}
                className="rounded-full p-2 text-ink-muted hover:bg-oat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {uploadNote && (
                <div className="rounded-xl border border-sage/30 bg-sage-soft p-3 text-xs text-sage-dark">
                  {uploadNote}
                </div>
              )}

              <div className="space-y-2.5">
                {activeItems.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-sand bg-linen p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                      <p className="font-mono text-[11px] text-ink-muted">
                        Every {Math.round((item.interval_minutes / 60) * 10) / 10}h
                        {item.image_drive_file_id ? ' · Custom photo' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => triggerPhotoUpload(item.id)}
                        disabled={uploadingItemId === item.id}
                        title="Upload custom photo (<150 KB)"
                        className="inline-flex items-center gap-1 rounded-xl border border-sand bg-white px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-oat disabled:opacity-50"
                      >
                        <Camera className="h-3.5 w-3.5 text-terracotta" />
                        {uploadingItemId === item.id ? '…' : 'Photo'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorder(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${item.title} up`}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-sand/60 disabled:opacity-30"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReorder(idx, 1)}
                        disabled={idx === activeItems.length - 1}
                        aria-label={`Move ${item.title} down`}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-sand/60 disabled:opacity-30"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddCustomItem}
                className="space-y-3 rounded-2xl border border-sand bg-oat/50 p-4"
              >
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <Plus className="h-4 w-4 text-terracotta" />
                  Add New Care Card
                </p>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Card name (e.g., Umbilical Care or Pumping)"
                  className="w-full rounded-xl border border-sand bg-white px-3 py-2.5 text-sm outline-none focus:border-terracotta"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as CareItemType)}
                    className="rounded-xl border border-sand bg-white px-3 py-2.5 text-xs font-medium outline-none focus:border-terracotta"
                  >
                    <option value="custom">Custom Routine</option>
                    <option value="feeding">Feeding / Pumping</option>
                    <option value="medicine">Medicine / Drops</option>
                    <option value="skin_care">Umbilical / Skin Care</option>
                    <option value="bath">Bath</option>
                    <option value="tummy_time">Tummy Time</option>
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    max={168}
                    step={0.5}
                    value={newIntervalHours}
                    onChange={(e) => setNewIntervalHours(e.target.value)}
                    placeholder="Hours"
                    className="rounded-xl border border-sand bg-white px-3 py-2.5 font-mono text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <input
                  type="text"
                  value={newOptionsCsv}
                  onChange={(e) => setNewOptionsCsv(e.target.value)}
                  placeholder="Comma-separated quick buttons"
                  className="w-full rounded-xl border border-sand bg-white px-3 py-2.5 text-xs outline-none focus:border-terracotta"
                />
                <button
                  type="submit"
                  className="min-h-[44px] w-full rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark"
                >
                  Add Card to Board
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
