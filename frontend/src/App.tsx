import React, { useCallback, useEffect, useState } from 'react';
import {
  Baby,
  CheckSquare,
  Clock,
  Compass,
  FolderOpen,
  HeartHandshake,
  LogOut,
  RefreshCw,
  Sparkles,
  Stethoscope,
  Users,
} from 'lucide-react';
import type {
  AllowedUser,
  AskContext,
  BabyBatonData,
  BirthChartData,
  CareItem,
  CareLog,
  CaregiverRole,
  DoctorHubData,
  DriveHubMeta,
  FamilyProfile,
  StageKey,
  UserIdentity,
} from './types';
import {
  DRIVE_AUTH_EXPIRED_EVENT,
  clearAccessToken,
  getAccessToken,
  getCachedUser,
  revokeAccessToken,
} from './services/googleAuth';
import {
  createFamilyHub,
  findFamilyHubs,
  loadFamilyHub,
  revokeHubFolderPermission,
  saveFamilyHubData,
  shareHubFolderWithEmail,
} from './services/driveStorage';
import { generateSmartPlan } from './services/apiClient';
import { buildInitialHubData, hydrateStagesFromApi } from './services/defaults';
import { buildSanitizedDoctorReport, getDoctorHub } from './services/doctorReport';
import { WelcomeGate } from './components/WelcomeGate';
import { SetupWizard } from './components/SetupWizard';
import { BatonCareBoard } from './components/BatonCareBoard';
import { SmartChecklist } from './components/SmartChecklist';
import { AskBabyBatonDrawer } from './components/AskBabyBatonDrawer';
import { ActivityTimeline } from './components/ActivityTimeline';
import { BirthChartView } from './components/BirthChartView';
import { DoctorHubView } from './components/DoctorHubView';
import { DoctorReportPage } from './components/DoctorReportPage';
import { FamilyCircleModal } from './components/FamilyCircleModal';
import { GoogleAuthorizeButton } from './components/GoogleAuthorizeButton';

type ActiveTab = 'board' | 'planner' | 'doctor' | 'birth_chart' | 'timeline';

interface HubSummary {
  id: string;
  name: string;
  shared: boolean;
  modifiedTime?: string;
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserIdentity | null>(() => getCachedUser());
  const [hasDriveAccess, setHasDriveAccess] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [inviteHubId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('hub');
  });

  const [sharedReportId] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('report');
  });

  const [availableHubs, setAvailableHubs] = useState<HubSummary[]>([]);
  const [needsWizard, setNeedsWizard] = useState(false);
  const [regeneratingWizard, setRegeneratingWizard] = useState(false);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  const [hubMeta, setHubMeta] = useState<DriveHubMeta | null>(null);
  const [hubData, setHubData] = useState<BabyBatonData | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [doctorViewMode, setDoctorViewMode] = useState(false);
  const [reportWindowDays, setReportWindowDays] = useState<1 | 3 | 7 | 14>(7);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  const [familyModalOpen, setFamilyModalOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askContext, setAskContext] = useState<AskContext>({ contextType: 'general' });
  const [birthChartCaptureNonce, setBirthChartCaptureNonce] = useState(0);

  const showToast = useCallback((msg: string) => {
    setSyncNotice(msg);
    window.setTimeout(() => {
      setSyncNotice((curr) => (curr === msg ? null : curr));
    }, 4500);
  }, []);

  useEffect(() => {
    const onExpired = () => {
      setNeedsReauth(true);
      setBannerError(
        'Your Google Drive session expired. Tap "Reconnect Google Drive" below to continue without losing your screen.'
      );
    };
    window.addEventListener(DRIVE_AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(DRIVE_AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  const handleDriveError = useCallback((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    if (
      message.includes('401') ||
      message.includes('Not authenticated') ||
      message.includes('popup_blocked') ||
      message.includes('popup_closed') ||
      message.includes('popup_failed_to_open')
    ) {
      clearAccessToken();
      setNeedsReauth(true);
      setBannerError(
        'Your Google Drive session needs reconnecting. Tap "Reconnect Google Drive" below (if on mobile, open in Chrome rather than an in-app browser).'
      );
    } else {
      setBannerError(message);
    }
  }, []);

  const openSpecificHub = useCallback(
    async (folderId: string) => {
      setSyncing(true);
      setBannerError(null);
      try {
        const loaded = await loadFamilyHub(folderId);
        setHubMeta(loaded.meta);
        setHubData(loaded.data);
        setNeedsWizard(false);
        setAvailableHubs([]);
        setActiveTab(loaded.data.family_profile.is_baby_born ? 'board' : 'planner');
      } catch (err) {
        handleDriveError(err);
      } finally {
        setSyncing(false);
      }
    },
    [handleDriveError]
  );

  const handleAuthorizeDrive = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    setBannerError(null);
    try {
      // Called synchronously as the very first step inside the user's tap gesture so Mobile Chrome allows the popup.
      await getAccessToken({ interactive: true, forceFresh: true });
      setHasDriveAccess(true);
      setNeedsReauth(false);

      // If the workspace is already open, simply reconnect in place without resetting tabs or unsaved inputs!
      if (hubData && hubMeta) {
        showToast('Google Drive reconnected — you can continue now.');
        return;
      }

      if (inviteHubId) {
        await openSpecificHub(inviteHubId);
        return;
      }

      const hubs = await findFamilyHubs(false);
      if (hubs.length === 0) {
        setNeedsWizard(true);
      } else if (hubs.length === 1) {
        await openSpecificHub(hubs[0].id);
      } else {
        setAvailableHubs(hubs);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isPopupIssue =
        msg.includes('popup_closed') ||
        msg.includes('popup_blocked') ||
        msg.includes('popup_failed_to_open');
      const friendly = isPopupIssue
        ? 'Mobile Chrome blocked or closed the Google sign-in popup. Tap the button again (make sure you opened BabyBaton in Chrome, not WhatsApp/in-app browser, and allow pop-ups for this site).'
        : msg;
      if (hubData) {
        setNeedsReauth(true);
        setBannerError(friendly);
      } else {
        setAuthError(friendly);
      }
    } finally {
      setAuthBusy(false);
    }
  }, [hubData, hubMeta, inviteHubId, openSpecificHub, showToast]);

  const persistData = useCallback(
    async (updater: (current: BabyBatonData) => BabyBatonData, toastText?: string) => {
      if (!hubMeta || !hubData) return;
      setSyncing(true);
      setBannerError(null);
      try {
        const nextLocal = updater(hubData);
        const result = await saveFamilyHubData(hubMeta, nextLocal);
        setHubMeta(result.meta);
        setHubData(result.data);
        if (result.mergedConflict) {
          showToast('Synced & auto-merged concurrent updates from another caregiver.');
        } else if (toastText) {
          showToast(toastText);
        }
      } catch (err) {
        handleDriveError(err);
        throw err;
      } finally {
        setSyncing(false);
      }
    },
    [hubMeta, hubData, handleDriveError, showToast]
  );

  const handleRefreshFromDrive = useCallback(async () => {
    if (!hubMeta) return;
    setSyncing(true);
    setBannerError(null);
    try {
      const loaded = await loadFamilyHub(hubMeta.hubFolderId);
      setHubMeta(loaded.meta);
      setHubData(loaded.data);
      showToast('Synced latest updates from Google Drive.');
    } catch (err) {
      handleDriveError(err);
    } finally {
      setSyncing(false);
    }
  }, [hubMeta, handleDriveError, showToast]);

  // Periodic background sync when tab is visible
  useEffect(() => {
    if (!hubMeta || !hasDriveAccess || needsReauth) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadFamilyHub(hubMeta.hubFolderId)
          .then((loaded) => {
            if (loaded.meta.headRevisionId !== hubMeta.headRevisionId) {
              setHubMeta(loaded.meta);
              setHubData(loaded.data);
            }
          })
          .catch(() => {});
      }
    }, 45_000);
    return () => window.clearInterval(id);
  }, [hubMeta, hasDriveAccess, needsReauth]);

  const handleWizardComplete = async (profile: FamilyProfile) => {
    if (!user) return;
    setWizardBusy(true);
    setWizardError(null);
    try {
      const generated = await generateSmartPlan(profile);
      const hydratedStages = hydrateStagesFromApi(generated);
      const enrichedProfile: FamilyProfile = {
        ...profile,
        ai_plan_source: generated.ai_source,
        ai_generated_at: new Date().toISOString(),
      };

      if (regeneratingWizard && hubMeta && hubData) {
        await persistData(
          (curr) => ({
            ...curr,
            family_profile: {
              ...curr.family_profile,
              ...enrichedProfile,
            },
            checklist_stages: hydratedStages,
            timeline_events: [
              {
                id: `evt_regen_${Date.now()}`,
                kind: 'plan_generated',
                title: 'Regenerated 4-Stage Smart Plan',
                detail: `Updated checklist for ${enrichedProfile.delivery_city}, ${enrichedProfile.delivery_country}.`,
                timestamp: new Date().toISOString(),
                actor_email: user.email,
                actor_name: user.name,
                actor_avatar: user.picture,
                ref_id: null,
              },
              ...curr.timeline_events,
            ],
          }),
          'Tailored 4-stage checklist saved to Google Drive.'
        );
        setRegeneratingWizard(false);
      } else {
        const created = await createFamilyHub((folderId) =>
          buildInitialHubData(folderId, user, enrichedProfile, hydratedStages)
        );
        setHubMeta(created.meta);
        setHubData(created.data);
        setNeedsWizard(false);
        setActiveTab(enrichedProfile.is_baby_born ? 'board' : 'planner');
        showToast('Created BabyBaton_Family_Hub in your Google Drive.');
      }
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Failed to generate plan.');
    } finally {
      setWizardBusy(false);
    }
  };

  const handleLogCare = async (
    partial: Omit<CareLog, 'id' | 'caregiver_email' | 'caregiver_name' | 'caregiver_avatar'>
  ) => {
    if (!user) return;
    const logEntry: CareLog = {
      ...partial,
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      caregiver_email: user.email,
      caregiver_name: user.name,
      caregiver_avatar: user.picture,
    };
    const parts = [logEntry.care_item_title, logEntry.detail_label];
    if (logEntry.amount_ml) parts.push(`${logEntry.amount_ml} ml`);
    if (logEntry.duration_min) parts.push(`${logEntry.duration_min} min`);

    await persistData(
      (curr) => ({
        ...curr,
        care_logs: [logEntry, ...curr.care_logs],
        timeline_events: [
          {
            id: `evt_${logEntry.id}`,
            kind: 'care_log',
            title: parts.join(' · '),
            detail: logEntry.notes,
            timestamp: logEntry.logged_at,
            recorded_at: logEntry.recorded_at || new Date().toISOString(),
            actor_email: user.email,
            actor_name: user.name,
            actor_avatar: user.picture,
            ref_id: logEntry.id,
          },
          ...curr.timeline_events,
        ],
      }),
      `Logged ${logEntry.care_item_title} and synced to Drive.`
    );
  };

  const handleUpdateCareItems = async (items: CareItem[]) => {
    await persistData(
      (curr) => ({ ...curr, care_items: items }),
      'Care board layout saved.'
    );
  };

  const handleToggleTask = async (stageKey: StageKey, taskId: string) => {
    if (!user) return;
    const now = new Date().toISOString();
    let completedTitle: string | null = null;

    await persistData((curr) => {
      const nextStages = curr.checklist_stages.map((stage) => {
        if (stage.stage_key !== stageKey) return stage;
        return {
          ...stage,
          tasks: stage.tasks.map((t) => {
            if (t.id !== taskId) return t;
            const nextDone = !t.completed;
            if (nextDone) completedTitle = t.title;
            return {
              ...t,
              completed: nextDone,
              completed_at: nextDone ? now : null,
              completed_by_email: nextDone ? user.email : null,
              completed_by_name: nextDone ? user.name : null,
              updated_at: now,
            };
          }),
        };
      });

      const nextEvents = completedTitle
        ? [
            {
              id: `evt_task_${Date.now()}`,
              kind: 'checklist_completed' as const,
              title: `Completed: ${completedTitle}`,
              detail: '',
              timestamp: now,
              actor_email: user.email,
              actor_name: user.name,
              actor_avatar: user.picture,
              ref_id: taskId,
            },
            ...curr.timeline_events,
          ]
        : curr.timeline_events;

      return {
        ...curr,
        checklist_stages: nextStages,
        timeline_events: nextEvents,
      };
    });
  };

  const handleAddTask = async (
    stageKey: StageKey,
    title: string,
    category: string,
    timeline: string
  ) => {
    const now = new Date().toISOString();
    await persistData(
      (curr) => ({
        ...curr,
        checklist_stages: curr.checklist_stages.map((s) =>
          s.stage_key !== stageKey
            ? s
            : {
                ...s,
                tasks: [
                  ...s.tasks,
                  {
                    id: `task_custom_${Date.now()}`,
                    title,
                    description: '',
                    category,
                    priority: 'recommended',
                    suggested_timeline: timeline,
                    required_documents: [],
                    completed: false,
                    completed_at: null,
                    completed_by_email: null,
                    completed_by_name: null,
                    notes: '',
                    updated_at: now,
                  },
                ],
              }
        ),
      }),
      'Added custom task to checklist.'
    );
  };

  const handleUpdateTaskNote = async (stageKey: StageKey, taskId: string, notes: string) => {
    const now = new Date().toISOString();
    await persistData(
      (curr) => ({
        ...curr,
        checklist_stages: curr.checklist_stages.map((s) =>
          s.stage_key !== stageKey
            ? s
            : {
                ...s,
                tasks: s.tasks.map((t) =>
                  t.id === taskId ? { ...t, notes, updated_at: now } : t
                ),
              }
        ),
      }),
      'Saved task note.'
    );
  };

  const handleInviteCaregiver = async (email: string, name: string, role: CaregiverRole) => {
    if (!hubMeta || !user) return;
    const { permissionId } = await shareHubFolderWithEmail(hubMeta.hubFolderId, email);
    const now = new Date().toISOString();
    await persistData(
      (curr) => ({
        ...curr,
        allowed_users: [
          ...curr.allowed_users,
          {
            email,
            name,
            role,
            avatar_url: null,
            drive_permission_id: permissionId,
            added_at: now,
          },
        ],
        timeline_events: [
          {
            id: `evt_fam_${Date.now()}`,
            kind: 'family_member_added',
            title: `Invited ${name} to Family Circle`,
            detail: `${email} granted Drive editor access.`,
            timestamp: now,
            actor_email: user.email,
            actor_name: user.name,
            actor_avatar: user.picture,
            ref_id: permissionId,
          },
          ...curr.timeline_events,
        ],
      }),
      `Shared BabyBaton_Family_Hub with ${name}.`
    );
  };

  const handleRemoveCaregiver = async (member: AllowedUser) => {
    if (!hubMeta) return;
    if (member.drive_permission_id && member.drive_permission_id !== 'owner') {
      await revokeHubFolderPermission(hubMeta.hubFolderId, member.drive_permission_id);
    }
    await persistData(
      (curr) => ({
        ...curr,
        allowed_users: curr.allowed_users.filter(
          (u) => u.email.toLowerCase() !== member.email.toLowerCase()
        ),
      }),
      `Removed ${member.name} from Family Circle.`
    );
  };

  const handleSaveBirthDetailsAndChart = async (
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
  ) => {
    if (!user) return;
    const now = new Date().toISOString();
    await persistData(
      (curr) => ({
        ...curr,
        family_profile: {
          ...curr.family_profile,
          ...updatedProfileFields,
        },
        birth_chart: chart,
        timeline_events: [
          {
            id: `evt_born_${Date.now()}`,
            kind: 'baby_born',
            title: wasNewlyMarkedBorn
              ? `${updatedProfileFields.baby_name || 'Baby'} Arrived! Birth Chart Saved`
              : `Updated Birth Time & Karnataka/Mysore Kundali`,
            detail: `${updatedProfileFields.due_or_birth_date} at ${updatedProfileFields.birth_time} (${updatedProfileFields.birth_timezone}) · ${chart.panchanga.nakshatra} Pada ${chart.panchanga.nakshatra_pada}`,
            timestamp: now,
            actor_email: user.email,
            actor_name: user.name,
            actor_avatar: user.picture,
            ref_id: chart.cache_key,
          },
          ...curr.timeline_events,
        ],
      }),
      'Birth time & Karnataka/Mysore Birth Chart saved and cached in Google Drive.'
    );
  };

  const handleOpenBabyBornNow = () => {
    setBirthChartCaptureNonce((n) => n + 1);
    setActiveTab('birth_chart');
  };

  const handleUpdateDoctorHub = async (
    updater: (current: DoctorHubData) => DoctorHubData,
    toastText?: string
  ) => {
    await persistData(
      (curr) => ({
        ...curr,
        doctor_hub: updater(getDoctorHub(curr)),
      }),
      toastText
    );
  };

  const handleOpenDoctorViewMode = () => {
    setDoctorViewMode(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSignOut = () => {
    revokeAccessToken();
    setUser(null);
    setHasDriveAccess(false);
    setHubMeta(null);
    setHubData(null);
    setAvailableHubs([]);
    setNeedsWizard(false);
    setRegeneratingWizard(false);
    setDoctorViewMode(false);
    setNeedsReauth(false);
    setBannerError(null);
  };

  const openAskWithContext = (ctx: AskContext) => {
    setAskContext(ctx);
    setAskOpen(true);
  };

  // 0. Standalone Read-Only Shared Doctor Report (?report=<driveFileId>) — zero login required
  if (sharedReportId) {
    return (
      <DoctorReportPage
        reportFileId={sharedReportId}
        onExit={
          user && hasDriveAccess
            ? () => {
                const url = new URL(window.location.href);
                url.searchParams.delete('report');
                window.location.href = url.toString();
              }
            : undefined
        }
      />
    );
  }

  // 1. Unauthenticated or Drive not yet authorized
  if (!user || !hasDriveAccess) {
    return (
      <WelcomeGate
        user={user}
        hasDriveAccess={hasDriveAccess}
        inviteHubId={inviteHubId}
        authError={authError}
        busy={authBusy}
        onUserSignedIn={(u) => {
          setUser(u);
          setAuthError(null);
        }}
        onAuthorizeDrive={handleAuthorizeDrive}
      />
    );
  }

  // 2. Multiple Family Hubs found — let user choose or create new
  if (!hubData && availableHubs.length > 1 && !needsWizard) {
    return (
      <div className="min-h-dvh bg-linen px-4 py-12">
        <div className="mx-auto max-w-lg rounded-3xl border border-sand bg-white p-6 shadow-lifted sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
              <FolderOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold text-ink">
                Select Your Family Hub
              </h1>
              <p className="text-xs text-ink-muted">
                We found multiple BabyBaton hubs in your Google Drive.
              </p>
            </div>
          </div>
          <div className="mt-5 space-y-2.5">
            {availableHubs.map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => openSpecificHub(hub.id)}
                className="flex w-full items-center justify-between rounded-2xl border border-sand bg-linen p-4 text-left transition hover:border-terracotta hover:bg-white"
              >
                <div>
                  <p className="font-semibold text-ink">{hub.name}</p>
                  <p className="text-xs text-ink-muted">
                    {hub.shared ? 'Shared Family Hub' : 'Your Personal Hub'}
                  </p>
                </div>
                <span className="text-xs font-semibold text-terracotta">Open →</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setNeedsWizard(true)}
            className="mt-5 min-h-[46px] w-full rounded-2xl border border-sand bg-white px-4 py-2.5 text-sm font-semibold text-ink hover:bg-oat"
          >
            + Create a New Family Hub
          </button>
        </div>
      </div>
    );
  }

  // 3. First-time Setup Wizard or Regenerate Plan Wizard
  if (needsWizard || regeneratingWizard || !hubData || !hubMeta) {
    return (
      <div className="min-h-dvh bg-linen">
        <SetupWizard
          initialProfile={regeneratingWizard && hubData ? hubData.family_profile : undefined}
          busy={wizardBusy}
          error={wizardError}
          onComplete={handleWizardComplete}
          onCancel={regeneratingWizard ? () => setRegeneratingWizard(false) : undefined}
        />
      </div>
    );
  }

  // 3b. Instant On-Device "Show to Doctor" Read-Only Report Redirect
  if (doctorViewMode) {
    const liveSanitizedReport = buildSanitizedDoctorReport(hubData, reportWindowDays);
    return (
      <DoctorReportPage
        report={liveSanitizedReport}
        windowDays={reportWindowDays}
        onChangeWindowDays={setReportWindowDays}
        onExit={() => setDoctorViewMode(false)}
      />
    );
  }

  // 4. Main Multi-Module BabyBaton Workspace
  const babySubtitle = hubData.family_profile.baby_name
    ? `${hubData.family_profile.family_name} · ${hubData.family_profile.baby_name}`
    : hubData.family_profile.family_name;

  return (
    <div className="min-h-dvh bg-linen pb-24 sm:pb-12">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-sand/80 bg-white/90 backdrop-blur-md print:hidden">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icons/icon-192.png"
              alt="BabyBaton"
              className="h-9 w-9 shrink-0 rounded-xl shadow-xs"
            />
            <div className="min-w-0">
              <h1 className="truncate font-display text-lg font-semibold leading-tight text-ink sm:text-xl">
                {babySubtitle}
              </h1>
              <p className="truncate text-[11px] text-ink-muted">
                {hubData.family_profile.delivery_city}, {hubData.family_profile.delivery_country}
                {' · '}
                Rev <span className="font-mono">{hubData.revision}</span>
              </p>
            </div>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 rounded-full border border-sand bg-linen p-1 md:flex"
          >
            {(
              [
                ['board', 'Care Board', HeartHandshake],
                ['planner', 'Planner', CheckSquare],
                ['doctor', 'Doctor', Stethoscope],
                ['birth_chart', 'Kundali', Compass],
                ['timeline', 'Timeline', Clock],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  activeTab === key
                    ? 'bg-terracotta text-white shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleOpenDoctorViewMode}
              className="hidden items-center gap-1.5 rounded-full bg-sage-soft px-3 py-2 text-xs font-semibold text-sage transition hover:bg-sage hover:text-white lg:inline-flex"
              title="Open read-only Doctor Report view on this device"
            >
              <Stethoscope className="h-3.5 w-3.5" />
              Doctor View
            </button>
            <button
              type="button"
              onClick={() => openAskWithContext({ contextType: 'general' })}
              className="inline-flex items-center gap-1.5 rounded-full bg-terracotta-soft px-3 py-2 text-xs font-semibold text-terracotta-dark transition hover:bg-terracotta hover:text-white"
              title="Ask BabyBaton AI"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>
            <button
              type="button"
              onClick={() => setFamilyModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-sand bg-white px-2.5 py-2 text-xs font-semibold text-ink hover:bg-oat"
              title="Manage Family Circle & Drive sharing"
            >
              <Users className="h-3.5 w-3.5 text-sage" />
              <span className="hidden sm:inline">Family</span>
              <span className="font-mono text-[11px] text-ink-muted">
                {hubData.allowed_users.length}
              </span>
            </button>
            <button
              type="button"
              onClick={handleRefreshFromDrive}
              disabled={syncing}
              aria-label="Sync from Google Drive"
              className="rounded-full border border-sand bg-white p-2 text-ink-muted transition hover:bg-oat hover:text-ink"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin text-terracotta' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out and clear tokens"
              className="rounded-full border border-sand bg-white p-2 text-ink-muted transition hover:bg-oat hover:text-ink"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl space-y-5 px-4 pt-6 sm:px-6">
        {bannerError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
          >
            <span>{bannerError}</span>
            {needsReauth && (
              <GoogleAuthorizeButton
                onClick={handleAuthorizeDrive}
                label="Re-authorize Google Drive"
              />
            )}
          </div>
        )}

        {syncNotice && (
          <div
            role="status"
            className="rounded-2xl border border-sage/30 bg-sage-soft px-4 py-2.5 text-xs font-medium text-sage-dark print:hidden"
          >
            {syncNotice}
          </div>
        )}

        {/* Prominent 1-Tap "Baby Is Born!" Banner until actual birth time & chart are captured */}
        {!hubData.birth_chart && activeTab !== 'birth_chart' && activeTab !== 'doctor' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-sage/30 bg-gradient-to-r from-sage-soft/90 to-honey-soft/70 px-5 py-4 shadow-card print:hidden">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sage text-white shadow-xs">
                <Baby className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-ink">
                  {hubData.family_profile.is_baby_born
                    ? 'Capture exact birth time for Karnataka / Mysore Kundali'
                    : 'Did baby just arrive?'}
                </p>
                <p className="text-xs text-ink-muted">
                  Tap once to capture current device date &amp; time and generate a cached South
                  Indian Birth Chart.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleOpenBabyBornNow}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-sage px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-sage-dark"
            >
              <Baby className="h-4 w-4" />
              Baby Is Born! Capture Now
            </button>
          </div>
        )}

        {activeTab === 'board' && (
          <BatonCareBoard
            careItems={hubData.care_items}
            careLogs={hubData.care_logs}
            imagesFolderId={hubMeta.imagesFolderId}
            currentUser={user}
            isBabyBorn={hubData.family_profile.is_baby_born}
            dueDate={hubData.family_profile.due_or_birth_date}
            onMarkBabyBornNow={handleOpenBabyBornNow}
            onLogCare={handleLogCare}
            onUpdateCareItems={handleUpdateCareItems}
            onAskContext={openAskWithContext}
          />
        )}

        {activeTab === 'planner' && (
          <SmartChecklist
            profile={hubData.family_profile}
            stages={hubData.checklist_stages}
            doctorHub={getDoctorHub(hubData)}
            onUpdateDoctorHub={handleUpdateDoctorHub}
            onToggleTask={handleToggleTask}
            onAddTask={handleAddTask}
            onUpdateTaskNote={handleUpdateTaskNote}
            onOpenWizardToRegenerate={() => setRegeneratingWizard(true)}
            onAskContext={openAskWithContext}
          />
        )}

        {activeTab === 'doctor' && (
          <DoctorHubView
            data={hubData}
            hubMeta={hubMeta}
            user={user}
            windowDays={reportWindowDays}
            onChangeWindowDays={setReportWindowDays}
            onUpdateDoctorHub={handleUpdateDoctorHub}
            onOpenDoctorReportView={handleOpenDoctorViewMode}
          />
        )}

        {activeTab === 'birth_chart' && (
          <BirthChartView
            profile={hubData.family_profile}
            savedChart={hubData.birth_chart || null}
            autoCaptureNonce={birthChartCaptureNonce}
            onSaveBirthDetailsAndChart={handleSaveBirthDetailsAndChart}
          />
        )}

        {activeTab === 'timeline' && (
          <ActivityTimeline
            events={hubData.timeline_events}
            careLogs={hubData.care_logs}
            allowedUsers={hubData.allowed_users}
          />
        )}
      </main>

      {/* Mobile Sticky Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-sand bg-white/95 px-1.5 pt-2 pb-safe backdrop-blur-md md:hidden print:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('board')}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[10px] font-semibold ${
              activeTab === 'board' ? 'bg-terracotta-soft text-terracotta-dark' : 'text-ink-muted'
            }`}
          >
            <HeartHandshake className="h-5 w-5" />
            Care
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('planner')}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[10px] font-semibold ${
              activeTab === 'planner' ? 'bg-terracotta-soft text-terracotta-dark' : 'text-ink-muted'
            }`}
          >
            <CheckSquare className="h-5 w-5" />
            Planner
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('doctor')}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[10px] font-semibold ${
              activeTab === 'doctor' ? 'bg-sage-soft text-sage' : 'text-ink-muted'
            }`}
          >
            <Stethoscope className="h-5 w-5" />
            Doctor
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('birth_chart')}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[10px] font-semibold ${
              activeTab === 'birth_chart'
                ? 'bg-terracotta-soft text-terracotta-dark'
                : 'text-ink-muted'
            }`}
          >
            <Compass className="h-5 w-5" />
            Kundali
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className={`flex flex-col items-center gap-1 rounded-2xl py-2 text-[10px] font-semibold ${
              activeTab === 'timeline' ? 'bg-terracotta-soft text-terracotta-dark' : 'text-ink-muted'
            }`}
          >
            <Clock className="h-5 w-5" />
            Timeline
          </button>
        </div>
      </nav>

      {/* Contextual Ask BabyBaton AI Drawer */}
      <AskBabyBatonDrawer
        open={askOpen}
        profile={hubData.family_profile}
        context={askContext}
        onClose={() => setAskOpen(false)}
      />

      {/* Family Circle Settings & Drive Sharing Modal */}
      <FamilyCircleModal
        open={familyModalOpen}
        hubMeta={hubMeta}
        allowedUsers={hubData.allowed_users}
        currentUserEmail={user.email}
        onInviteCaregiver={handleInviteCaregiver}
        onRemoveCaregiver={handleRemoveCaregiver}
        onClose={() => setFamilyModalOpen(false)}
      />
    </div>
  );
};

export default App;
