import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Baby,
  CheckCircle2,
  Clock,
  Compass,
  Info,
  LocateFixed,
  MapPin,
  Printer,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  BirthChartData,
  BirthChartRashiBox,
  FamilyProfile,
} from '../types';
import { buildBirthChartCacheKey, generateBirthChartApi } from '../services/apiClient';
import {
  formatLocalDateTime,
  getBrowserTimeZoneLabel,
  localDateTimeInputToUtcIso,
  utcIsoToLocalDateInput,
  utcIsoToLocalTimeInput,
} from '../services/defaults';

interface BirthChartViewProps {
  profile: FamilyProfile;
  savedChart: BirthChartData | null;
  autoCaptureNonce?: number;
  onSaveBirthDetailsAndChart: (
    updatedProfileFields: {
      baby_name: string;
      is_baby_born: boolean;
      due_or_birth_date: string;
      birth_time: string;
      birth_timezone: string;
      birth_datetime_iso: string;
      birth_latitude: number | null;
      birth_longitude: number | null;
      delivery_city: string;
      delivery_country: string;
    },
    chart: BirthChartData,
    wasNewlyMarkedBorn: boolean
  ) => Promise<void>;
}

function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function captureCurrentDeviceDateTime(): {
  date: string;
  time: string;
  timezone: string;
  utcIso: string;
} {
  const now = new Date();
  now.setSeconds(0, 0);
  const date = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return { date, time, timezone, utcIso: now.toISOString() };
}

function composeUtcIso(dateStr: string, timeStr: string): string {
  const safeTime = timeStr && timeStr.length >= 5 ? timeStr.slice(0, 5) : '12:00';
  const converted = localDateTimeInputToUtcIso(`${dateStr}T${safeTime}`);
  return converted || new Date().toISOString();
}

function formatDisplayBirthTime(iso: string): string {
  const local = formatLocalDateTime(iso);
  return local ? `${local} (${getBrowserTimeZoneLabel()})` : iso;
}

/**
 * Authentic Karnataka / Mysore South Indian 4x4 Fixed-Sign Kundali Grid.
 * Clockwise from top row col 2: Mesha(0), Vrishabha(1), Mithuna(2), Karkataka(3),
 * Simha(4), Kanya(5), Tula(6), Vrishchika(7), Dhanu(8), Makara(9), Kumbha(10), Meena(11).
 */
const SouthIndianChartGrid: React.FC<{
  boxes: BirthChartRashiBox[];
  chartTitle: string;
  chartTitleKannada: string;
  babyName: string;
  familyName: string;
  birthDisplay: string;
  birthPlace: string;
  lagnaLabel: string;
  rashiLabel: string;
  nakshatraLabel: string;
}> = ({
  boxes,
  chartTitle,
  chartTitleKannada,
  babyName,
  familyName,
  birthDisplay,
  birthPlace,
  lagnaLabel,
  rashiLabel,
  nakshatraLabel,
}) => {
  const byIndex = useMemo(() => {
    const map = new Map<number, BirthChartRashiBox>();
    for (const b of boxes) map.set(b.rashi_index, b);
    return map;
  }, [boxes]);

  const renderCell = (rashiIndex: number) => {
    const box = byIndex.get(rashiIndex);
    if (!box) return <div key={rashiIndex} className="border border-honey/40 bg-linen/50 p-2" />;

    return (
      <div
        key={rashiIndex}
        className={`relative flex min-h-[96px] flex-col justify-between border border-honey/45 p-2 sm:min-h-[118px] sm:p-2.5 ${
          box.is_lagna
            ? 'bg-honey-soft/75'
            : box.is_moon_rashi
            ? 'bg-sage-soft/55'
            : 'bg-white'
        }`}
      >
        {/* Classic Karnataka / Mysore double diagonal Lagna mark */}
        {box.is_lagna && (
          <svg
            viewBox="0 0 28 28"
            className="pointer-events-none absolute left-0 top-0 h-7 w-7 text-terracotta"
            aria-hidden="true"
          >
            <line x1="0" y1="16" x2="16" y2="0" stroke="currentColor" strokeWidth="1.8" />
            <line x1="0" y1="24" x2="24" y2="0" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        )}

        <div className="flex items-start justify-between gap-1 pl-3">
          <div className="leading-tight">
            <span className="block text-[10px] font-bold uppercase tracking-wide text-ink-muted">
              {box.rashi_sanskrit}
            </span>
            <span className="block text-[10px] text-ink-muted/85">{box.rashi_kannada}</span>
          </div>
          {box.is_moon_rashi && (
            <span className="rounded bg-sage px-1.5 py-0.5 text-[9px] font-bold text-white">
              Rashi
            </span>
          )}
        </div>

        <div className="mt-1.5 flex flex-wrap gap-1">
          {box.occupants.length === 0 ? (
            <span className="text-[10px] text-sand">—</span>
          ) : (
            box.occupants.map((occ) => {
              const isLagna = occ === 'Lagna';
              const isMoon = occ.startsWith('Chandra');
              return (
                <span
                  key={occ}
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none sm:text-[11px] ${
                    isLagna
                      ? 'bg-terracotta text-white'
                      : isMoon
                      ? 'bg-sage text-white'
                      : 'bg-oat text-ink'
                  }`}
                >
                  {isLagna ? 'Lagna · ಲಗ್ನ' : occ}
                </span>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border-2 border-honey/60 bg-white shadow-card">
      <div className="grid grid-cols-4">
        {/* Row 1: Meena (11), Mesha (0), Vrishabha (1), Mithuna (2) */}
        {renderCell(11)}
        {renderCell(0)}
        {renderCell(1)}
        {renderCell(2)}

        {/* Row 2: Kumbha (10), Center 2x2 info square, Karkataka (3) */}
        {renderCell(10)}
        <div className="col-span-2 row-span-2 flex flex-col items-center justify-center border border-honey/45 bg-linen/90 p-3 text-center sm:p-5">
          <p className="text-[11px] font-semibold tracking-wider text-terracotta">
            ಶ್ರೀ · {chartTitleKannada}
          </p>
          <h3 className="mt-0.5 font-display text-lg font-semibold text-ink sm:text-xl">
            {chartTitle}
          </h3>
          <p className="mt-1 text-xs font-semibold text-ink">
            {babyName || familyName}
          </p>
          <p className="mt-1 font-mono text-[10px] text-ink-muted sm:text-[11px]">
            {birthDisplay}
          </p>
          <p className="text-[10px] text-ink-muted">{birthPlace}</p>

          <div className="mt-3 w-full space-y-1 rounded-xl border border-sand bg-white/90 px-2.5 py-2 text-[10px] sm:text-[11px]">
            <p className="truncate">
              <span className="text-ink-muted">Lagna: </span>
              <strong className="text-terracotta-dark">{lagnaLabel.split(' · ')[0]}</strong>
            </p>
            <p className="truncate">
              <span className="text-ink-muted">Rashi: </span>
              <strong className="text-sage-dark">{rashiLabel.split(' · ')[0]}</strong>
            </p>
            <p className="truncate">
              <span className="text-ink-muted">Nakshatra: </span>
              <strong className="text-ink">{nakshatraLabel}</strong>
            </p>
          </div>

          <p className="mt-2 text-[10px] font-medium text-ink-muted">
            Karnataka / Mysore · Sidereal Lahiri
          </p>
        </div>
        {renderCell(3)}

        {/* Row 3: Makara (9), (Center continues), Simha (4) */}
        {renderCell(9)}
        {renderCell(4)}

        {/* Row 4: Dhanu (8), Vrishchika (7), Tula (6), Kanya (5) */}
        {renderCell(8)}
        {renderCell(7)}
        {renderCell(6)}
        {renderCell(5)}
      </div>
    </div>
  );
};

export const BirthChartView: React.FC<BirthChartViewProps> = ({
  profile,
  savedChart,
  autoCaptureNonce = 0,
  onSaveBirthDetailsAndChart,
}) => {
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const storedBirthIso = savedChart?.birth_datetime_iso || profile.birth_datetime_iso || '';

  const [babyName, setBabyName] = useState(profile.baby_name || '');
  const [birthDate, setBirthDate] = useState(
    (storedBirthIso && utcIsoToLocalDateInput(storedBirthIso)) ||
      profile.due_or_birth_date ||
      captureCurrentDeviceDateTime().date
  );
  const [birthTime, setBirthTime] = useState(
    (storedBirthIso && utcIsoToLocalTimeInput(storedBirthIso)) ||
      profile.birth_time ||
      captureCurrentDeviceDateTime().time
  );
  const [birthTimezone, setBirthTimezone] = useState(
    profile.birth_timezone || savedChart?.birth_timezone || deviceTz
  );
  const [birthCity, setBirthCity] = useState(
    savedChart?.birth_city || profile.delivery_city || ''
  );
  const [birthCountry, setBirthCountry] = useState(
    savedChart?.birth_country || profile.delivery_country || ''
  );
  const initialLat =
    profile.birth_latitude ??
    (savedChart?.coordinates?.source === 'exact' ? savedChart.coordinates.latitude : null);
  const initialLon =
    profile.birth_longitude ??
    (savedChart?.coordinates?.source === 'exact' ? savedChart.coordinates.longitude : null);
  const [birthLatInput, setBirthLatInput] = useState<string>(
    initialLat !== null && initialLat !== undefined ? String(initialLat) : ''
  );
  const [birthLonInput, setBirthLonInput] = useState<string>(
    initialLon !== null && initialLon !== undefined ? String(initialLon) : ''
  );
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(
    initialLat !== null && initialLon !== null
      ? `Exact coordinates ready: ${formatCoords(initialLat, initialLon)}`
      : null
  );

  const [chartTab, setChartTab] = useState<'rashi' | 'navamsha'>('rashi');
  const [capturedNowBanner, setCapturedNowBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedLat = useMemo(() => {
    if (!birthLatInput.trim()) return null;
    const n = Number(birthLatInput);
    return Number.isFinite(n) && n >= -90 && n <= 90 ? Number(n.toFixed(4)) : null;
  }, [birthLatInput]);

  const parsedLon = useMemo(() => {
    if (!birthLonInput.trim()) return null;
    const n = Number(birthLonInput);
    return Number.isFinite(n) && n >= -180 && n <= 180 ? Number(n.toFixed(4)) : null;
  }, [birthLonInput]);

  const captureDeviceGeolocation = useCallback((): Promise<{ lat: number; lon: number } | null> => {
    return new Promise((resolve) => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setGpsStatus('Device GPS unavailable — enter latitude/longitude manually or use city coordinates.');
        resolve(null);
        return;
      }
      setLocatingGps(true);
      setGpsStatus('Detecting exact GPS location…');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(4));
          const lon = Number(pos.coords.longitude.toFixed(4));
          setBirthLatInput(String(lat));
          setBirthLonInput(String(lon));
          const acc = Math.round(pos.coords.accuracy || 0);
          setGpsStatus(
            `Exact GPS captured: ${formatCoords(lat, lon)}${acc > 0 ? ` (±${acc}m)` : ''}`
          );
          setLocatingGps(false);
          resolve({ lat, lon });
        },
        (geoErr) => {
          setLocatingGps(false);
          if (geoErr.code === geoErr.PERMISSION_DENIED) {
            setGpsStatus(
              'Location permission declined — allow GPS for exact Lagna or enter latitude/longitude manually.'
            );
          } else {
            setGpsStatus(
              'Could not read device GPS right now — retry or enter latitude/longitude manually.'
            );
          }
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    });
  }, []);

  const handleCaptureDeviceNow = useCallback(() => {
    const captured = captureCurrentDeviceDateTime();
    setBirthDate(captured.date);
    setBirthTime(captured.time);
    setBirthTimezone(captured.timezone);
    setCapturedNowBanner(
      `Captured your device local time (${captured.date} at ${captured.time}) and requesting exact GPS location for Lagna calculation.`
    );
    setError(null);
    void captureDeviceGeolocation();
  }, [captureDeviceGeolocation]);

  useEffect(() => {
    if (autoCaptureNonce > 0) {
      handleCaptureDeviceNow();
    }
  }, [autoCaptureNonce, handleCaptureDeviceNow]);

  const currentIso = useMemo(
    () => composeUtcIso(birthDate, birthTime),
    [birthDate, birthTime]
  );

  const currentCacheKey = useMemo(
    () => buildBirthChartCacheKey(currentIso, birthCity, birthCountry, parsedLat, parsedLon),
    [currentIso, birthCity, birthCountry, parsedLat, parsedLon]
  );

  const isExactCacheHit = Boolean(savedChart && savedChart.cache_key === currentCacheKey);

  const runBirthChartPreparation = async (forceRegenerate = false) => {
    setError(null);
    if (!birthDate || !birthTime || !birthCity.trim() || !birthCountry.trim()) {
      setError('Please enter birth date, exact birth time, city, and country.');
      return;
    }

    // Strictly avoid calling AI again when exact birth datetime + place + coordinates are already cached in Drive
    if (!forceRegenerate && savedChart && savedChart.cache_key === currentCacheKey) {
      return;
    }

    setBusy(true);
    try {
      const chart = await generateBirthChartApi({
        baby_name: babyName.trim(),
        family_name: profile.family_name,
        birth_datetime_iso: currentIso,
        birth_timezone: birthTimezone,
        birth_city: birthCity.trim(),
        birth_country: birthCountry.trim(),
        latitude: parsedLat,
        longitude: parsedLon,
      });

      const wasNewlyMarkedBorn = !profile.is_baby_born;
      await onSaveBirthDetailsAndChart(
        {
          baby_name: babyName.trim(),
          is_baby_born: true,
          due_or_birth_date: birthDate,
          birth_time: birthTime,
          birth_timezone: birthTimezone,
          birth_datetime_iso: currentIso,
          birth_latitude: parsedLat,
          birth_longitude: parsedLon,
          delivery_city: birthCity.trim(),
          delivery_country: birthCountry.trim(),
        },
        chart,
        wasNewlyMarkedBorn
      );
      setCapturedNowBanner(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to prepare birth chart.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="birth-chart-heading" className="space-y-6">
      {/* Header + One-Tap Baby Born Now Capture */}
      <div className="rounded-3xl border border-sand bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-terracotta">
              Karnataka / Mysore Tradition · ಜನ್ಮ ಕುಂಡಲಿ
            </p>
            <h2
              id="birth-chart-heading"
              className="mt-0.5 font-display text-2xl font-semibold text-ink sm:text-3xl"
            >
              Birth Time &amp; Janma Kundali
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              Capture baby&apos;s exact arrival time and GPS coordinates from your device to prepare
              a Karnataka / Mysore style birth chart. Once generated, it is cached in your Family
              Hub so AI is never reloaded for the same birth time and location.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCaptureDeviceNow}
            disabled={busy || locatingGps}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-sage px-5 py-2.5 text-sm font-semibold text-white shadow-card transition hover:bg-sage-dark disabled:opacity-55"
          >
            <Baby className="h-4 w-4" />
            Baby Is Born! Use Current Time &amp; GPS
          </button>
        </div>

        {capturedNowBanner && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-sage/30 bg-sage-soft px-4 py-3 text-xs font-medium text-sage-dark">
            <Clock className="h-4 w-4 shrink-0" />
            <span>{capturedNowBanner}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
          >
            {error}
          </div>
        )}

        {/* Birth Datetime (Local Device Time) & Place Form */}
        <div className="mt-5 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="bc-baby-name" className="block text-xs font-semibold text-ink-muted">
              Baby Name (Optional)
            </label>
            <input
              id="bc-baby-name"
              type="text"
              value={babyName}
              onChange={(e) => setBabyName(e.target.value)}
              placeholder="e.g., Aarav"
              className="mt-1 w-full rounded-xl border border-sand bg-linen px-3 py-2.5 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="bc-date" className="block text-xs font-semibold text-ink-muted">
              Actual Birth Date (Local) *
            </label>
            <input
              id="bc-date"
              type="date"
              required
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-sand bg-linen px-3 py-2.5 font-mono text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="bc-time" className="block text-xs font-semibold text-ink-muted">
              Exact Birth Time (Local) *
            </label>
            <input
              id="bc-time"
              type="time"
              required
              value={birthTime}
              onChange={(e) => setBirthTime(e.target.value)}
              className="mt-1 w-full rounded-xl border border-sand bg-linen px-3 py-2.5 font-mono text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="bc-city" className="block text-xs font-semibold text-ink-muted">
              Birth City *
            </label>
            <input
              id="bc-city"
              type="text"
              required
              value={birthCity}
              onChange={(e) => setBirthCity(e.target.value)}
              placeholder="e.g., Mysuru or Mountain View"
              className="mt-1 w-full rounded-xl border border-sand bg-linen px-3 py-2.5 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
          </div>
          <div>
            <label htmlFor="bc-country" className="block text-xs font-semibold text-ink-muted">
              Country *
            </label>
            <input
              id="bc-country"
              type="text"
              required
              value={birthCountry}
              onChange={(e) => setBirthCountry(e.target.value)}
              placeholder="e.g., India or USA"
              className="mt-1 w-full rounded-xl border border-sand bg-linen px-3 py-2.5 text-sm text-ink outline-none focus:border-terracotta focus:bg-white"
            />
          </div>
        </div>

        {/* Exact Geo-Location Row for Precise Lagna (Ascendant) Calculation */}
        <div className="mt-4 rounded-2xl border border-sand/80 bg-linen/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-ink">
              <LocateFixed className="h-4 w-4 text-terracotta" />
              <span>Exact Birth Geo-Location (Latitude &amp; Longitude for Precise Lagna)</span>
            </div>
            <button
              type="button"
              disabled={locatingGps || busy}
              onClick={() => void captureDeviceGeolocation()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-terracotta/30 bg-white px-3.5 py-1.5 text-xs font-semibold text-terracotta-dark transition hover:bg-terracotta-soft disabled:opacity-50"
            >
              <LocateFixed className={`h-3.5 w-3.5 ${locatingGps ? 'animate-pulse' : ''}`} />
              {locatingGps ? 'Detecting GPS…' : 'Use Current GPS Location'}
            </button>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="bc-lat" className="block text-[11px] font-semibold text-ink-muted">
                Latitude (-90 to 90)
              </label>
              <input
                id="bc-lat"
                type="number"
                step="0.0001"
                min={-90}
                max={90}
                value={birthLatInput}
                onChange={(e) => setBirthLatInput(e.target.value)}
                placeholder="e.g., 12.2958 (auto-filled by GPS)"
                className="mt-1 w-full rounded-xl border border-sand bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-terracotta"
              />
            </div>
            <div>
              <label htmlFor="bc-lon" className="block text-[11px] font-semibold text-ink-muted">
                Longitude (-180 to 180)
              </label>
              <input
                id="bc-lon"
                type="number"
                step="0.0001"
                min={-180}
                max={180}
                value={birthLonInput}
                onChange={(e) => setBirthLonInput(e.target.value)}
                placeholder="e.g., 76.6394 (auto-filled by GPS)"
                className="mt-1 w-full rounded-xl border border-sand bg-white px-3 py-2 font-mono text-xs text-ink outline-none focus:border-terracotta"
              />
            </div>
          </div>

          {gpsStatus && (
            <p className="mt-2 text-[11px] font-medium text-ink-muted">{gpsStatus}</p>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-sand/70 pt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <MapPin className="h-3.5 w-3.5 text-terracotta" />
            <span>
              Your local timezone: <strong className="font-mono text-ink">{birthTimezone}</strong>
            </span>
            {isExactCacheHit && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2.5 py-0.5 font-semibold text-sage-dark">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Saved in Family Hub · Cached (no AI reload)
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isExactCacheHit ? (
              <>
                <span className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-sage/30 bg-sage-soft px-5 py-2 text-xs font-semibold text-sage-dark">
                  <CheckCircle2 className="h-4 w-4" />
                  Chart Ready (Using Cached Copy)
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runBirthChartPreparation(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-sand bg-white px-3.5 py-2 text-xs font-semibold text-ink-muted hover:bg-oat hover:text-ink disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                  Refresh Notes
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => runBirthChartPreparation(false)}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-full bg-terracotta px-6 py-2.5 text-sm font-semibold text-white shadow-card transition hover:bg-terracotta-dark disabled:opacity-55"
              >
                <Sparkles className="h-4 w-4" />
                {busy
                  ? 'Calculating Sidereal Lahiri Chart…'
                  : savedChart
                  ? 'Update Birth Time & Prepare New Chart'
                  : 'Prepare Karnataka / Mysore Birth Chart'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Rendered Karnataka / Mysore Birth Chart */}
      {savedChart && (
        <div className="space-y-5">
          {!isExactCacheHit && (
            <div className="rounded-2xl border border-honey/40 bg-honey-soft px-4 py-3 text-xs font-medium text-ink">
              Showing your previously saved chart for{' '}
              <span className="font-mono">
                {formatDisplayBirthTime(savedChart.birth_datetime_iso)}
              </span>
              . Click <strong>Update Birth Time &amp; Prepare New Chart</strong> above to save your
              edited date/time.
            </div>
          )}

          {/* Chart Switcher + Print Button */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full border border-sand bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setChartTab('rashi')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  chartTab === 'rashi'
                    ? 'bg-terracotta text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Rashi Chakra (D1 · ರಾಶಿ)
              </button>
              <button
                type="button"
                onClick={() => setChartTab('navamsha')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  chartTab === 'navamsha'
                    ? 'bg-terracotta text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Navamsha (D9 · ನವಾಂಶ)
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink shadow-xs hover:bg-oat print:hidden"
            >
              <Printer className="h-3.5 w-3.5 text-terracotta" />
              Print / Save Keepsake
            </button>
          </div>

          <div className="grid items-start gap-5 lg:grid-cols-12">
            {/* South Indian 4x4 Kundali Grid */}
            <div className="lg:col-span-7">
              <SouthIndianChartGrid
                boxes={chartTab === 'rashi' ? savedChart.rashi_chart : savedChart.navamsha_chart}
                chartTitle={chartTab === 'rashi' ? 'Rashi Chakra (D1)' : 'Navamsha Chakra (D9)'}
                chartTitleKannada={chartTab === 'rashi' ? 'ರಾಶಿ ಚಕ್ರ' : 'ನವಾಂಶ ಚಕ್ರ'}
                babyName={babyName || profile.baby_name}
                familyName={profile.family_name}
                birthDisplay={formatDisplayBirthTime(savedChart.birth_datetime_iso)}
                birthPlace={`${savedChart.birth_city}, ${savedChart.birth_country}`}
                lagnaLabel={savedChart.panchanga.lagna}
                rashiLabel={savedChart.panchanga.janma_rashi}
                nakshatraLabel={`${savedChart.panchanga.nakshatra.split(' (')[0]} P${savedChart.panchanga.nakshatra_pada}`}
              />
            </div>

            {/* Panchanga & Namakarana Akshara Card */}
            <div className="space-y-4 lg:col-span-5">
              <div className="rounded-3xl border border-sand bg-white p-5 shadow-card">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Sun className="h-4 w-4 text-honey" />
                  <span>Janma Panchanga · ಜನ್ಮ ಪಂಚಾಂಗ</span>
                </div>

                <dl className="mt-3.5 divide-y divide-sand/60 text-xs">
                  {[
                    ['Janma Nakshatra', `${savedChart.panchanga.nakshatra} · Pada ${savedChart.panchanga.nakshatra_pada}`],
                    ['Janma Rashi', savedChart.panchanga.janma_rashi],
                    ['Lagna (Ascendant)', `${savedChart.panchanga.lagna} (${savedChart.panchanga.lagna_degree})`],
                    ['Vara (Weekday)', savedChart.panchanga.vara],
                    ['Tithi', savedChart.panchanga.tithi],
                    ['Yoga & Karana', `${savedChart.panchanga.yoga} · ${savedChart.panchanga.karana}`],
                    ['Dasha at Birth', savedChart.panchanga.vimshottari_dasha_at_birth],
                    [
                      'Coordinates Used',
                      `${formatCoords(savedChart.coordinates.latitude, savedChart.coordinates.longitude)} (${
                        savedChart.coordinates.source === 'exact' ? 'Exact GPS' : 'City Lookup'
                      })`,
                    ],
                    ['Ayanamsha', savedChart.ayanamsha],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-3 py-2 first:pt-0 last:pb-0">
                      <dt className="text-ink-muted">{k}</dt>
                      <dd className="text-right font-semibold text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              {/* Namakarana Starting Akshara & Suggested Names */}
              <div className="rounded-3xl border border-terracotta/25 bg-terracotta-soft/45 p-5 shadow-card">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-terracotta-dark">
                      Namakarana Akshara · ನಾಮಕರಣ ಅಕ್ಷರ
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Pada {savedChart.panchanga.nakshatra_pada} starting syllable
                    </p>
                  </div>
                  <span className="flex h-12 min-w-[48px] items-center justify-center rounded-2xl bg-terracotta px-3 font-display text-2xl font-bold text-white shadow-sm">
                    {savedChart.panchanga.namakarana_pada_syllable}
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-ink">
                  {savedChart.namakarana_guidance}
                </p>

                {savedChart.suggested_names.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {savedChart.suggested_names.map((name) => (
                      <span
                        key={name}
                        className="rounded-full border border-terracotta/25 bg-white px-3 py-1 text-xs font-semibold text-ink"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Cultural Summary & Auspicious Highlights */}
          <div className="rounded-3xl border border-sand bg-white p-5 shadow-card sm:p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Compass className="h-4 w-4 text-sage" />
              <span>Karnataka / Mysore Keepsake Overview</span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink">{savedChart.cultural_summary}</p>
            {savedChart.auspicious_highlights.length > 0 && (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {savedChart.auspicious_highlights.map((h) => (
                  <li
                    key={h}
                    className="rounded-2xl border border-sand/80 bg-linen px-3.5 py-2.5 text-xs leading-relaxed text-ink"
                  >
                    {h}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Graha Sthiti Planetary Table */}
          <div className="overflow-hidden rounded-3xl border border-sand bg-white shadow-card">
            <div className="border-b border-sand px-5 py-3.5">
              <h3 className="font-display text-lg font-semibold text-ink">
                Graha Sthiti · ಗ್ರಹ ಸ್ಥಿತಿ (Planetary Positions)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-linen text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-2.5">Graha</th>
                    <th className="px-4 py-2.5">Rashi (D1)</th>
                    <th className="px-4 py-2.5">Degree</th>
                    <th className="px-4 py-2.5">House</th>
                    <th className="px-4 py-2.5">Nakshatra</th>
                    <th className="px-4 py-2.5">Navamsha (D9)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand/60">
                  {savedChart.planets.map((p) => (
                    <tr key={p.name} className="hover:bg-linen/50">
                      <td className="px-4 py-2.5 font-semibold text-ink">
                        {p.name}{' '}
                        <span className="font-normal text-ink-muted">({p.kannada_name})</span>
                        {p.retrograde && p.name !== 'Rahu' && p.name !== 'Ketu' && (
                          <span className="ml-1 rounded bg-honey-soft px-1 text-[10px] font-bold text-honey">
                            R
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-ink">
                        {p.rashi_name} <span className="text-ink-muted">({p.rashi_kannada})</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-ink">{p.degree}</td>
                      <td className="px-4 py-2.5 font-mono text-ink-muted">H{p.house_from_lagna}</td>
                      <td className="px-4 py-2.5 text-ink">
                        {p.nakshatra} <span className="font-mono text-ink-muted">P{p.pada}</span>
                      </td>
                      <td className="px-4 py-2.5 text-ink-muted">{p.navamsha_rashi_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-sand bg-linen px-4 py-3 text-[11px] leading-relaxed text-ink-muted">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
            <p>{savedChart.disclaimer}</p>
          </div>
        </div>
      )}
    </section>
  );
};
