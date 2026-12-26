import React, { useMemo, useState } from 'react';
import { Baby, Calendar, CheckCircle2, Droplets, Filter, Heart, Sparkles, UserPlus } from 'lucide-react';
import type { AllowedUser, CareLog, TimelineEvent } from '../types';
import {
  formatShortDate,
  formatShortTime,
  getBrowserTimeZoneLabel,
  getFirstName,
  parseUtcIso,
} from '../services/defaults';

interface ActivityTimelineProps {
  events: TimelineEvent[];
  careLogs: CareLog[];
  allowedUsers: AllowedUser[];
}

type DateFilter = 'today' | '7days' | 'all';

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({
  events,
  careLogs,
  allowedUsers,
}) => {
  const [dateFilter, setDateFilter] = useState<DateFilter>('today');
  const [caregiverFilter, setCaregiverFilter] = useState<string>('all');
  const browserTzLabel = useMemo(() => getBrowserTimeZoneLabel(), []);

  const startOfToday = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, []);

  const filteredEvents = useMemo(() => {
    const cutoff =
      dateFilter === 'today'
        ? startOfToday
        : dateFilter === '7days'
        ? Date.now() - 7 * 86400 * 1000
        : 0;

    return events
      .filter((e) => {
        const ts = parseUtcIso(e.timestamp).getTime();
        if (ts < cutoff) return false;
        if (
          caregiverFilter !== 'all' &&
          e.actor_email.toLowerCase() !== caregiverFilter.toLowerCase()
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => parseUtcIso(b.timestamp).getTime() - parseUtcIso(a.timestamp).getTime());
  }, [events, dateFilter, caregiverFilter, startOfToday]);

  const todayStats = useMemo(() => {
    const todaysLogs = careLogs.filter((l) => parseUtcIso(l.logged_at).getTime() >= startOfToday);
    const feeds = todaysLogs.filter((l) => l.care_item_type === 'feeding');
    const diapers = todaysLogs.filter((l) => l.care_item_type === 'diaper');
    const totalMl = feeds.reduce((sum, f) => sum + (f.amount_ml || 0), 0);
    return {
      feedCount: feeds.length,
      totalMl,
      diaperCount: diapers.length,
      totalEvents: todaysLogs.length,
    };
  }, [careLogs, startOfToday]);

  const renderIcon = (kind: TimelineEvent['kind']) => {
    switch (kind) {
      case 'care_log':
        return <Heart className="h-4 w-4 text-terracotta" />;
      case 'checklist_completed':
        return <CheckCircle2 className="h-4 w-4 text-sage" />;
      case 'family_member_added':
        return <UserPlus className="h-4 w-4 text-honey" />;
      case 'baby_born':
        return <Baby className="h-4 w-4 text-sage" />;
      default:
        return <Sparkles className="h-4 w-4 text-terracotta" />;
    }
  };

  return (
    <section aria-labelledby="timeline-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="timeline-heading" className="font-display text-2xl font-semibold text-ink sm:text-3xl">
            Activity Timeline
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            Chronological hand-off stream across every caregiver and completed milestone.
          </p>
        </div>
        <span className="rounded-full border border-sand bg-white px-3 py-1 font-mono text-[11px] font-medium text-ink-muted">
          Local time: {browserTzLabel}
        </span>
      </div>

      {/* Today's Care Rhythm Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-sand bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Feeds Today</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">
            {todayStats.feedCount}
          </p>
          {todayStats.totalMl > 0 && (
            <p className="font-mono text-[11px] text-terracotta">{todayStats.totalMl} ml total</p>
          )}
        </div>
        <div className="rounded-2xl border border-sand bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Diapers Today</p>
          <p className="mt-1 flex items-baseline gap-1 font-mono text-2xl font-semibold text-ink">
            {todayStats.diaperCount}
            <Droplets className="h-3.5 w-3.5 text-sage" />
          </p>
        </div>
        <div className="rounded-2xl border border-sand bg-white p-4 shadow-card">
          <p className="text-xs font-medium text-ink-muted">Care Logs Today</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-ink">{todayStats.totalEvents}</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sand bg-white p-3.5 shadow-card">
        <div className="flex items-center gap-1.5">
          <Calendar className="h-4 w-4 text-ink-muted" />
          {(
            [
              ['today', 'Today'],
              ['7days', 'Last 7 Days'],
              ['all', 'All Time'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDateFilter(key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                dateFilter === key
                  ? 'bg-terracotta text-white'
                  : 'bg-linen text-ink-muted hover:bg-oat hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Filter className="h-4 w-4 text-ink-muted" />
          <select
            aria-label="Filter by caregiver"
            value={caregiverFilter}
            onChange={(e) => setCaregiverFilter(e.target.value)}
            className="rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink outline-none focus:border-terracotta"
          >
            <option value="all">All Caregivers</option>
            {allowedUsers.map((u) => (
              <option key={u.email} value={u.email}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Feed */}
      <div className="rounded-3xl border border-sand bg-white p-5 shadow-card">
        {filteredEvents.length === 0 ? (
          <div className="py-10 text-center">
            <p className="font-display text-lg font-semibold text-ink">No activity in this window</p>
            <p className="mt-1 text-sm text-ink-muted">
              Log a feed, diaper, or checklist item to start your family&apos;s timeline.
            </p>
          </div>
        ) : (
          <ol className="divide-y divide-sand/60">
            {filteredEvents.map((evt) => {
              const eventMs = parseUtcIso(evt.timestamp).getTime();
              const recordedMs = evt.recorded_at ? parseUtcIso(evt.recorded_at).getTime() : NaN;
              const isBackdated =
                Boolean(evt.recorded_at) &&
                !Number.isNaN(recordedMs) &&
                Math.abs(recordedMs - eventMs) >= 120_000;
              const sameCalendarDay =
                isBackdated &&
                evt.recorded_at &&
                formatShortDate(evt.recorded_at) === formatShortDate(evt.timestamp);

              return (
                <li key={evt.id} className="flex items-start gap-3.5 py-3.5 first:pt-1 last:pb-1">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-linen">
                    {renderIcon(evt.kind)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-ink">{evt.title}</p>
                      {isBackdated && (
                        <span className="rounded-full border border-honey/30 bg-honey-soft px-2 py-0.5 text-[10px] font-semibold text-honey">
                          Logged later
                        </span>
                      )}
                    </div>
                    {evt.detail && <p className="mt-0.5 text-xs text-ink-muted">{evt.detail}</p>}

                    {isBackdated && evt.recorded_at ? (
                      <p className="mt-1.5 rounded-xl bg-linen px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-muted">
                        At{' '}
                        <span className="font-mono font-semibold text-ink">
                          {sameCalendarDay
                            ? formatShortTime(evt.recorded_at)
                            : `${formatShortDate(evt.recorded_at)}, ${formatShortTime(evt.recorded_at)}`}
                        </span>
                        ,{' '}
                        <strong className="font-semibold text-ink">
                          {getFirstName(evt.actor_name)}
                        </strong>{' '}
                        logged activity as done at{' '}
                        <span className="font-mono font-semibold text-terracotta-dark">
                          {formatShortDate(evt.timestamp)} at {formatShortTime(evt.timestamp)}
                        </span>
                      </p>
                    ) : (
                      <p className="mt-1 text-[11px] text-ink-muted">
                        By{' '}
                        <strong className="font-semibold text-ink">
                          {getFirstName(evt.actor_name)}
                        </strong>
                        {' · '}
                        <span className="font-mono">
                          {formatShortDate(evt.timestamp)} at {formatShortTime(evt.timestamp)}
                        </span>
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
};
