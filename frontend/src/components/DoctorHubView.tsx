import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileText,
  Film,
  FolderHeart,
  HeartPulse,
  HelpCircle,
  Link2,
  Lock,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import type {
  BabyBatonData,
  DoctorHubData,
  DoctorQuestion,
  DoctorVisitAttachment,
  DoctorVisitRecord,
  DriveHubMeta,
  SanitizedDoctorReport,
  TrustedReportViewer,
  UserIdentity,
  VisitAttachmentKind,
} from '../types';
import {
  dateToLocalDateTimeInput,
  formatLocalDateTime,
  formatShortDate,
  localDateTimeInputToUtcIso,
  toUtcIso,
} from '../services/defaults';
import {
  buildDoctorReportHtml,
  buildDoctorWhatsAppText,
  buildMetricsSummaryForAi,
  buildSanitizedDoctorReport,
  buildVisitsSummaryForAi,
  getDoctorHub,
} from '../services/doctorReport';
import {
  deleteDriveFile,
  enablePublicDoctorReportLink,
  getDriveFileObjectUrl,
  revokePublicDoctorReportLink,
  revokeTrustedReportViewer,
  shareDoctorReportWithTrustedEmail,
  syncIsolatedDoctorReportFiles,
  uploadDoctorVisitAttachment,
} from '../services/driveStorage';
import { generateDoctorSummaryApi } from '../services/apiClient';
import { getAccessToken, hasValidAccessToken } from '../services/googleAuth';
import { ConfirmDialog } from './ConfirmDialog';
import { PreDeliveryDocsVault } from './PreDeliveryDocsVault';

interface DoctorHubViewProps {
  data: BabyBatonData;
  hubMeta: DriveHubMeta;
  user: UserIdentity;
  windowDays: 1 | 3 | 7 | 14;
  onChangeWindowDays: (days: 1 | 3 | 7 | 14) => void;
  onUpdateDoctorHub: (
    updater: (current: DoctorHubData) => DoctorHubData,
    toastText?: string
  ) => Promise<void>;
  onOpenDoctorReportView: () => void;
}

type DoctorSubTab = 'docs' | 'report' | 'visits' | 'questions';

interface StagedFile {
  id: string;
  blob: Blob;
  fileName: string;
  mimeType: string;
  kind: VisitAttachmentKind;
  previewUrl?: string;
}

function classifyMimeKind(mimeType: string, fileName: string): VisitAttachmentKind {
  const m = (mimeType || '').toLowerCase();
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(ext)) {
    return 'photo';
  }
  if (m.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (m.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac'].includes(ext)) {
    return 'audio';
  }
  return 'document';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatRecordingTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const DoctorHubView: React.FC<DoctorHubViewProps> = ({
  data,
  hubMeta,
  user,
  windowDays,
  onChangeWindowDays,
  onUpdateDoctorHub,
  onOpenDoctorReportView,
}) => {
  const doctorHub = useMemo(() => getDoctorHub(data), [data]);
  const liveReport: SanitizedDoctorReport = useMemo(
    () => buildSanitizedDoctorReport(data, windowDays),
    [data, windowDays]
  );

  const [subTab, setSubTab] = useState<DoctorSubTab>(() =>
    data.family_profile.is_baby_born ? 'report' : 'docs'
  );
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Way 1: Trusted viewer form
  const [viewerName, setViewerName] = useState('');
  const [viewerEmail, setViewerEmail] = useState('');
  const [viewerRole, setViewerRole] = useState('Pediatrician');
  const [pendingAddViewer, setPendingAddViewer] = useState<{
    name: string;
    email: string;
    role: string;
  } | null>(null);
  const [pendingRevokeViewer, setPendingRevokeViewer] = useState<TrustedReportViewer | null>(null);

  // Way 2: Public revocable link confirmations
  const [confirmEnablePublic, setConfirmEnablePublic] = useState(false);
  const [confirmRevokePublic, setConfirmRevokePublic] = useState(false);

  // Care team form
  const [editingTeam, setEditingTeam] = useState(false);
  const [pedName, setPedName] = useState(doctorHub.primary_pediatrician);
  const [pedClinic, setPedClinic] = useState(doctorHub.pediatrician_clinic);
  const [pedPhone, setPedPhone] = useState(doctorHub.pediatrician_phone);
  const [obgynName, setObgynName] = useState(doctorHub.obgyn_name);
  const [obgynPhone, setObgynPhone] = useState(doctorHub.obgyn_phone || '');
  const [triagePhone, setTriagePhone] = useState(doctorHub.hospital_triage_phone || '');
  const [momBloodGroup, setMomBloodGroup] = useState(doctorHub.mother_blood_group || '');
  const [dadBloodGroup, setDadBloodGroup] = useState(doctorHub.father_blood_group || '');

  useEffect(() => {
    setPedName(doctorHub.primary_pediatrician);
    setPedClinic(doctorHub.pediatrician_clinic);
    setPedPhone(doctorHub.pediatrician_phone);
    setObgynName(doctorHub.obgyn_name);
    setObgynPhone(doctorHub.obgyn_phone || '');
    setTriagePhone(doctorHub.hospital_triage_phone || '');
    setMomBloodGroup(doctorHub.mother_blood_group || '');
    setDadBloodGroup(doctorHub.father_blood_group || '');
  }, [doctorHub]);

  // Questions state
  const [newQuestion, setNewQuestion] = useState('');
  const [answeringQuestionId, setAnsweringQuestionId] = useState<string | null>(null);
  const [answerDraft, setAnswerDraft] = useState('');

  // Visit modal state
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);
  const [vDateLocal, setVDateLocal] = useState(() => dateToLocalDateTimeInput(new Date()));
  const [vDoctor, setVDoctor] = useState('');
  const [vSpecialty, setVSpecialty] = useState('Pediatrician');
  const [vClinic, setVClinic] = useState('');
  const [vReason, setVReason] = useState('');
  const [vWeight, setVWeight] = useState('');
  const [vLength, setVLength] = useState('');
  const [vHead, setVHead] = useState('');
  const [vTemp, setVTemp] = useState('');
  const [vNotes, setVNotes] = useState('');
  const [vPlan, setVPlan] = useState('');
  const [vNextDate, setVNextDate] = useState('');
  const [vIncludeInReport, setVIncludeInReport] = useState(true);
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);

  // In-app Audio Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  // Loaded attachment blob URLs for inline viewing/playback
  const [loadedMediaUrls, setLoadedMediaUrls] = useState<Record<string, string>>({});
  const [loadingMediaIds, setLoadingMediaIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteVisit, setPendingDeleteVisit] = useState<DoctorVisitRecord | null>(null);
  const [pendingDeleteAttachment, setPendingDeleteAttachment] = useState<{
    visit: DoctorVisitRecord;
    attachment: DoctorVisitAttachment;
  } | null>(null);

  const shareState = doctorHub.share_state;
  const publicReportUrl = shareState.json_file_id
    ? `${window.location.origin}/?report=${encodeURIComponent(shareState.json_file_id)}`
    : null;

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2400);
    } catch {
      setErrorMsg('Could not copy automatically — please copy the link manually.');
    }
  };

  // Helper: sync isolated report files (returns fresh IDs)
  const ensureSyncedIsolatedFiles = async (
    reportOverride?: SanitizedDoctorReport
  ): Promise<{ jsonFileId: string; docFileId: string; docWebViewLink: string }> => {
    const targetReport = reportOverride || liveReport;
    const html = buildDoctorReportHtml(targetReport);
    return syncIsolatedDoctorReportFiles(
      targetReport,
      html,
      shareState.json_file_id,
      shareState.doc_file_id
    );
  };

  const handleSyncReportFiles = async () => {
    setErrorMsg(null);
    setBusyMessage('Syncing sanitized clinical report to isolated Google Drive files…');
    try {
      const synced = await ensureSyncedIsolatedFiles();
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            report_window_days: windowDays,
            json_file_id: synced.jsonFileId,
            doc_file_id: synced.docFileId,
            doc_web_view_link: synced.docWebViewLink,
            last_synced_at: toUtcIso(new Date()),
            last_synced_by: user.name,
          },
        }),
        'Synced latest care logs to your read-only Doctor Report.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync doctor report.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleGenerateAiSummary = async () => {
    setErrorMsg(null);
    setBusyMessage('Generating concise AI clinical handoff…');
    try {
      const summary = await generateDoctorSummaryApi({
        baby_name: data.family_profile.baby_name,
        is_baby_born: data.family_profile.is_baby_born,
        due_or_birth_date: data.family_profile.due_or_birth_date,
        feeding_preference: data.family_profile.feeding_preference,
        window_days: windowDays,
        metrics_summary: buildMetricsSummaryForAi(liveReport),
        recent_visits_summary: buildVisitsSummaryForAi(liveReport),
        parent_questions: doctorHub.questions.filter((q) => !q.answered).map((q) => q.question),
      });
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            report_window_days: windowDays,
            ai_clinical_summary: summary,
          },
        }),
        'AI Clinical Handoff generated and saved to your report.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate AI summary.');
    } finally {
      setBusyMessage(null);
    }
  };

  // Way 1: Add trusted viewer
  const handleRequestAddViewer = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanedEmail = viewerEmail.trim().toLowerCase();
    if (!cleanedEmail || !cleanedEmail.includes('@')) {
      setErrorMsg('Please enter a valid Google / Gmail address for the trusted viewer.');
      return;
    }
    if (
      shareState.trusted_viewers.some((tv) => tv.email.toLowerCase() === cleanedEmail)
    ) {
      setErrorMsg('This email already has read-only access to the clinical report.');
      return;
    }
    setPendingAddViewer({
      name: viewerName.trim() || cleanedEmail.split('@')[0],
      email: cleanedEmail,
      role: viewerRole,
    });
  };

  const confirmAddTrustedViewer = async () => {
    if (!pendingAddViewer) return;
    setErrorMsg(null);
    setBusyMessage(`Sharing read-only clinical report with ${pendingAddViewer.email}…`);
    try {
      const synced = await ensureSyncedIsolatedFiles();
      const perms = await shareDoctorReportWithTrustedEmail(
        synced.docFileId,
        synced.jsonFileId,
        pendingAddViewer.email
      );
      const newViewer: TrustedReportViewer = {
        email: pendingAddViewer.email,
        name: pendingAddViewer.name,
        role_label: pendingAddViewer.role,
        doc_permission_id: perms.docPermissionId,
        json_permission_id: perms.jsonPermissionId,
        shared_at: toUtcIso(new Date()),
      };
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            report_window_days: windowDays,
            json_file_id: synced.jsonFileId,
            doc_file_id: synced.docFileId,
            doc_web_view_link: synced.docWebViewLink,
            last_synced_at: toUtcIso(new Date()),
            last_synced_by: user.name,
            trusted_viewers: [newViewer, ...curr.share_state.trusted_viewers],
          },
        }),
        `Shared read-only clinical report with ${pendingAddViewer.name}.`
      );
      setViewerName('');
      setViewerEmail('');
      setPendingAddViewer(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to share report with trusted user.');
      setPendingAddViewer(null);
    } finally {
      setBusyMessage(null);
    }
  };

  const confirmRevokeTrustedViewer = async () => {
    if (!pendingRevokeViewer) return;
    setErrorMsg(null);
    setBusyMessage(`Revoking read-only access for ${pendingRevokeViewer.email}…`);
    try {
      await revokeTrustedReportViewer(
        shareState.doc_file_id,
        shareState.json_file_id,
        pendingRevokeViewer.doc_permission_id,
        pendingRevokeViewer.json_permission_id
      );
      const removedEmail = pendingRevokeViewer.email.toLowerCase();
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            trusted_viewers: curr.share_state.trusted_viewers.filter(
              (tv) => tv.email.toLowerCase() !== removedEmail
            ),
          },
        }),
        `Revoked read-only report access for ${pendingRevokeViewer.name}.`
      );
      setPendingRevokeViewer(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke viewer access.');
      setPendingRevokeViewer(null);
    } finally {
      setBusyMessage(null);
    }
  };

  // Way 2: Enable / Revoke public shareable link
  const handleEnablePublicLink = async () => {
    setErrorMsg(null);
    setBusyMessage('Enabling revocable read-only report link…');
    try {
      const synced = await ensureSyncedIsolatedFiles();
      const { permissionId } = await enablePublicDoctorReportLink(synced.jsonFileId);
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            report_window_days: windowDays,
            json_file_id: synced.jsonFileId,
            doc_file_id: synced.docFileId,
            doc_web_view_link: synced.docWebViewLink,
            public_link_enabled: true,
            public_permission_id: permissionId,
            last_synced_at: toUtcIso(new Date()),
            last_synced_by: user.name,
          },
        }),
        'Revocable read-only Doctor Report link is now active.'
      );
      setConfirmEnablePublic(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to enable public report link.');
      setConfirmEnablePublic(false);
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRevokePublicLink = async () => {
    setErrorMsg(null);
    setBusyMessage('Revoking shareable report link immediately…');
    try {
      if (shareState.json_file_id) {
        await revokePublicDoctorReportLink(
          shareState.json_file_id,
          shareState.public_permission_id
        );
      }
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          share_state: {
            ...curr.share_state,
            public_link_enabled: false,
            public_permission_id: null,
          },
        }),
        'Shareable report link revoked — anyone opening the old URL is now blocked.'
      );
      setConfirmRevokePublic(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke report link.');
      setConfirmRevokePublic(false);
    } finally {
      setBusyMessage(null);
    }
  };

  // Care team save
  const handleSaveCareTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyMessage('Saving care team details…');
    try {
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          primary_pediatrician: pedName.trim(),
          pediatrician_clinic: pedClinic.trim(),
          pediatrician_phone: pedPhone.trim(),
          obgyn_name: obgynName.trim(),
          obgyn_phone: obgynPhone.trim(),
          hospital_triage_phone: triagePhone.trim(),
          mother_blood_group: momBloodGroup.trim(),
          father_blood_group: dadBloodGroup.trim(),
        }),
        'Doctor, emergency & blood group details saved.'
      );
      setEditingTeam(false);
    } finally {
      setBusyMessage(null);
    }
  };

  // Questions handlers
  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const qText = newQuestion.trim();
    if (!qText) return;
    const nowIso = toUtcIso(new Date());
    const item: DoctorQuestion = {
      id: `dq_${crypto.randomUUID().slice(0, 8)}`,
      question: qText,
      answered: false,
      answer_note: '',
      created_at: nowIso,
      updated_at: nowIso,
      added_by_name: user.name,
    };
    setNewQuestion('');
    await onUpdateDoctorHub(
      (curr) => ({ ...curr, questions: [item, ...curr.questions] }),
      'Added question for your next doctor visit.'
    );
  };

  const handleToggleQuestion = async (q: DoctorQuestion) => {
    const nowIso = toUtcIso(new Date());
    await onUpdateDoctorHub((curr) => ({
      ...curr,
      questions: curr.questions.map((item) =>
        item.id === q.id ? { ...item, answered: !item.answered, updated_at: nowIso } : item
      ),
    }));
  };

  const handleSaveQuestionAnswer = async (qId: string) => {
    const nowIso = toUtcIso(new Date());
    await onUpdateDoctorHub(
      (curr) => ({
        ...curr,
        questions: curr.questions.map((item) =>
          item.id === qId
            ? { ...item, answered: true, answer_note: answerDraft.trim(), updated_at: nowIso }
            : item
        ),
      }),
      'Saved doctor answer.'
    );
    setAnsweringQuestionId(null);
    setAnswerDraft('');
  };

  const handleDeleteQuestion = async (qId: string) => {
    await onUpdateDoctorHub((curr) => ({
      ...curr,
      questions: curr.questions.filter((item) => item.id !== qId),
    }));
  };

  // Visit modal open/reset
  const openNewVisitModal = () => {
    setEditingVisitId(null);
    setVDateLocal(dateToLocalDateTimeInput(new Date()));
    setVDoctor(doctorHub.primary_pediatrician || '');
    setVSpecialty('Pediatrician');
    setVClinic(doctorHub.pediatrician_clinic || data.family_profile.delivery_hospital || '');
    setVReason('');
    setVWeight('');
    setVLength('');
    setVHead('');
    setVTemp('');
    setVNotes('');
    setVPlan('');
    setVNextDate('');
    setVIncludeInReport(true);
    setStagedFiles([]);
    setVisitModalOpen(true);
  };

  const openEditVisitModal = (v: DoctorVisitRecord) => {
    setEditingVisitId(v.id);
    setVDateLocal(dateToLocalDateTimeInput(new Date(v.visit_date)));
    setVDoctor(v.doctor_name);
    setVSpecialty(v.specialty);
    setVClinic(v.clinic_or_hospital);
    setVReason(v.reason);
    setVWeight(v.weight_kg != null ? String(v.weight_kg) : '');
    setVLength(v.length_cm != null ? String(v.length_cm) : '');
    setVHead(v.head_cm != null ? String(v.head_cm) : '');
    setVTemp(v.temperature_c != null ? String(v.temperature_c) : '');
    setVNotes(v.diagnosis_and_notes);
    setVPlan(v.prescriptions_and_plan);
    setVNextDate(v.next_visit_date || '');
    setVIncludeInReport(v.include_in_report !== false);
    setStagedFiles([]);
    setVisitModalOpen(true);
  };

  const stopAudioRecording = () => {
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startAudioRecording = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Audio recording is not supported on this browser. You can upload an audio file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = recorder.mimeType || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(audioChunksRef.current, { type: mime });
        if (blob.size > 0) {
          const previewUrl = URL.createObjectURL(blob);
          const timestampLabel = new Date().toTimeString().slice(0, 5).replace(':', '');
          setStagedFiles((prev) => [
            ...prev,
            {
              id: `rec_${crypto.randomUUID().slice(0, 8)}`,
              blob,
              fileName: `Doctor_Voice_Note_${timestampLabel}.${ext}`,
              mimeType: mime,
              kind: 'audio',
              previewUrl,
            },
          ]);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSec(0);
      setIsRecording(true);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg(
        'Microphone permission was denied. Allow microphone access or use "Upload Audio" to attach a voice memo.'
      );
    }
  };

  const handleStageFiles = (files: FileList | null, forcedKind?: VisitAttachmentKind) => {
    if (!files || files.length === 0) return;
    const next: StagedFile[] = [];
    for (const file of Array.from(files)) {
      const kind = forcedKind || classifyMimeKind(file.type, file.name);
      const previewUrl =
        kind === 'photo' || kind === 'audio' ? URL.createObjectURL(file) : undefined;
      next.push({
        id: `st_${crypto.randomUUID().slice(0, 8)}`,
        blob: file,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        kind,
        previewUrl,
      });
    }
    setStagedFiles((prev) => [...prev, ...next]);
  };

  const handleSaveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRecording) stopAudioRecording();
    setErrorMsg(null);
    const visitId = editingVisitId || `visit_${crypto.randomUUID().slice(0, 8)}`;
    const nowIso = toUtcIso(new Date());
    const visitDateUtc = localDateTimeInputToUtcIso(vDateLocal) || nowIso;

    try {
      if (!hasValidAccessToken()) {
        setBusyMessage('Reconnecting Google Drive…');
        await getAccessToken({ interactive: true, forceFresh: true });
      }

      setBusyMessage(
        stagedFiles.length > 0
          ? `Uploading ${stagedFiles.length} reference file(s) to private Google Drive folder…`
          : 'Saving doctor visit record…'
      );

      const uploadedAttachments: DoctorVisitAttachment[] = [];
      for (const sf of stagedFiles) {
        const up = await uploadDoctorVisitAttachment(
          hubMeta.hubFolderId,
          visitId,
          sf.blob,
          sf.fileName,
          sf.mimeType
        );
        uploadedAttachments.push({
          id: `att_${crypto.randomUUID().slice(0, 8)}`,
          file_name: up.fileName,
          mime_type: up.mimeType,
          kind: sf.kind,
          size_bytes: up.sizeBytes,
          drive_file_id: up.fileId,
          uploaded_at: toUtcIso(new Date()),
          uploaded_by_email: user.email,
          uploaded_by_name: user.name,
        });
      }

      const parseNum = (val: string): number | null => {
        const n = Number(val);
        return val.trim() !== '' && Number.isFinite(n) ? n : null;
      };

      await onUpdateDoctorHub(
        (curr) => {
          const existing = curr.visits.find((v) => v.id === visitId);
          const record: DoctorVisitRecord = {
            id: visitId,
            visit_date: visitDateUtc,
            doctor_name: vDoctor.trim() || 'Doctor Visit',
            specialty: vSpecialty,
            clinic_or_hospital: vClinic.trim(),
            reason: vReason.trim(),
            weight_kg: parseNum(vWeight),
            length_cm: parseNum(vLength),
            head_cm: parseNum(vHead),
            temperature_c: parseNum(vTemp),
            diagnosis_and_notes: vNotes.trim(),
            prescriptions_and_plan: vPlan.trim(),
            next_visit_date: vNextDate.trim() || null,
            attachments: [...(existing?.attachments || []), ...uploadedAttachments],
            include_in_report: vIncludeInReport,
            created_at: existing?.created_at || nowIso,
            updated_at: nowIso,
            recorded_by_email: existing?.recorded_by_email || user.email,
            recorded_by_name: existing?.recorded_by_name || user.name,
          };
          const others = curr.visits.filter((v) => v.id !== visitId);
          return {
            ...curr,
            visits: [record, ...others].sort(
              (a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()
            ),
          };
        },
        editingVisitId
          ? 'Doctor visit & attachments updated.'
          : 'Doctor visit & reference files saved privately to Drive.'
      );

      stagedFiles.forEach((sf) => {
        if (sf.previewUrl) URL.revokeObjectURL(sf.previewUrl);
      });
      setStagedFiles([]);
      setVisitModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save doctor visit.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleLoadAttachmentPreview = async (att: DoctorVisitAttachment) => {
    if (loadedMediaUrls[att.id]) return;
    setLoadingMediaIds((prev) => ({ ...prev, [att.id]: true }));
    setErrorMsg(null);
    try {
      const url = await getDriveFileObjectUrl(att.drive_file_id);
      setLoadedMediaUrls((prev) => ({ ...prev, [att.id]: url }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load attachment from Drive.');
    } finally {
      setLoadingMediaIds((prev) => ({ ...prev, [att.id]: false }));
    }
  };

  const confirmDeleteAttachmentNow = async () => {
    if (!pendingDeleteAttachment) return;
    const { visit, attachment } = pendingDeleteAttachment;
    setBusyMessage(`Removing ${attachment.file_name} from Drive…`);
    try {
      await deleteDriveFile(attachment.drive_file_id);
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          visits: curr.visits.map((v) =>
            v.id === visit.id
              ? {
                  ...v,
                  attachments: v.attachments.filter((a) => a.id !== attachment.id),
                  updated_at: toUtcIso(new Date()),
                }
              : v
          ),
        }),
        'Removed attachment from visit record.'
      );
      setPendingDeleteAttachment(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete attachment.');
      setPendingDeleteAttachment(null);
    } finally {
      setBusyMessage(null);
    }
  };

  const confirmDeleteVisitNow = async () => {
    if (!pendingDeleteVisit) return;
    setBusyMessage('Deleting visit record and its Drive attachments…');
    try {
      for (const att of pendingDeleteVisit.attachments || []) {
        await deleteDriveFile(att.drive_file_id);
      }
      const removeId = pendingDeleteVisit.id;
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          visits: curr.visits.filter((v) => v.id !== removeId),
        }),
        'Doctor visit record deleted.'
      );
      setPendingDeleteVisit(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete visit.');
      setPendingDeleteVisit(null);
    } finally {
      setBusyMessage(null);
    }
  };

  const m = liveReport.metrics;
  const gapStr =
    m.avg_feed_gap_min != null
      ? `${Math.floor(m.avg_feed_gap_min / 60)}h ${m.avg_feed_gap_min % 60}m`
      : '—';

  return (
    <div className="space-y-5">
      {/* Hero Banner with Direct On-Device Redirect to Doctor Report */}
      <section className="rounded-3xl border border-sand bg-white p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-sage-soft px-3 py-1 text-xs font-semibold text-sage">
              <Stethoscope className="h-3.5 w-3.5" />
              Doctor &amp; Clinic Hub
            </div>
            <h2 className="mt-2 font-display text-2xl font-semibold text-ink sm:text-3xl">
              Clinical Reports &amp; Treatment Vault
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-ink-muted sm:text-sm">
              Show a clean read-only summary straight to your doctor on this device, share revocable
              clinical reports with trusted people, and store private visit photos, videos, audio
              notes, and prescriptions in Google Drive.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenDoctorReportView}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-terracotta px-4 py-2.5 text-sm font-semibold text-white shadow-soft transition hover:bg-terracotta-dark"
            >
              <ExternalLink className="h-4 w-4" />
              Show to Doctor (Open Report Page)
            </button>
          </div>
        </div>

        {/* Sub-navigation Pills */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-sand/70 pt-4">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                {
                  id: 'docs',
                  label: `Docs, Scans & Receipts (${(doctorHub.documents || []).length})`,
                  icon: FolderHeart,
                },
                { id: 'report', label: 'Share & Clinical Report', icon: ShieldCheck },
                {
                  id: 'visits',
                  label: `Doctor Visits & Media (${doctorHub.visits.length})`,
                  icon: HeartPulse,
                },
                {
                  id: 'questions',
                  label: `Questions (${doctorHub.questions.filter((q) => !q.answered).length})`,
                  icon: HelpCircle,
                },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-ink text-white shadow-soft'
                      : 'border border-sand bg-linen text-ink hover:bg-oat'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {subTab === 'report' && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink-muted">Window:</span>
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
            </div>
          )}
        </div>
      </section>

      {busyMessage && (
        <div className="flex items-center gap-2 rounded-2xl border border-sage/30 bg-sage-soft/50 px-4 py-3 text-xs font-semibold text-sage">
          <RefreshCw className="h-4 w-4 animate-spin" />
          {busyMessage}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* SUB-TAB 0: PRE-DELIVERY DOCS, SCANS, LAB REPORTS & RECEIPTS VAULT */}
      {subTab === 'docs' && (
        <PreDeliveryDocsVault
          doctorHub={doctorHub}
          hubMeta={hubMeta}
          user={user}
          defaultHospital={data.family_profile.delivery_hospital}
          isBabyBorn={data.family_profile.is_baby_born}
          familyProfile={data.family_profile}
          onOpenContacts={() => {
            setSubTab('visits');
            setEditingTeam(true);
          }}
          onUpdateDoctorHub={onUpdateDoctorHub}
        />
      )}

      {/* SUB-TAB 1: CLINICAL REPORT & TWO-WAY REVOCABLE SHARING */}
      {subTab === 'report' && (
        <div className="space-y-5">
          {/* Snapshot Metrics + Quick Exports */}
          <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-semibold text-ink">
                  Last {windowDays === 1 ? '24 Hours' : `${windowDays} Days`} Clinical Snapshot
                </h3>
                <p className="text-xs text-ink-muted">
                  Auto-computed from your Care Board logs. Only clinical stats are shared—never
                  checklists, birth chart, or private media.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyMessage)}
                  onClick={handleGenerateAiSummary}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-sage/40 bg-sage-soft/60 px-3 py-1.5 text-xs font-semibold text-sage hover:bg-sage-soft disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {liveReport.ai_clinical_summary ? 'Refresh AI Handoff' : 'AI Clinical Handoff'}
                </button>
                <button
                  type="button"
                  onClick={() => copyToClipboard(buildDoctorWhatsAppText(liveReport), 'whatsapp')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
                >
                  {copiedId === 'whatsapp' ? (
                    <Check className="h-3.5 w-3.5 text-sage" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" />
                  )}
                  {copiedId === 'whatsapp' ? 'Copied for WhatsApp' : 'Copy for WhatsApp'}
                </button>
                <button
                  type="button"
                  onClick={onOpenDoctorReportView}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-ink px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-ink/90"
                >
                  <Printer className="h-3.5 w-3.5" />
                  View / Print PDF
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-sand/80 bg-linen/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase text-ink-muted">Feeding</p>
                <p className="mt-1 font-display text-2xl font-bold text-ink">
                  {m.total_feeds}{' '}
                  <span className="text-xs font-normal text-ink-muted">({m.feeds_per_day}/d)</span>
                </p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Gap {gapStr} · Breast {m.breast_feeds} / Bottle {m.bottle_or_pumped_feeds}
                </p>
              </div>
              <div className="rounded-2xl border border-sand/80 bg-linen/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase text-ink-muted">Diapers</p>
                <p className="mt-1 font-display text-2xl font-bold text-ink">
                  {m.wet_diapers}W / {m.dirty_diapers}D
                </p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Avg {m.avg_wet_per_day} wet · {m.avg_dirty_per_day} dirty / day
                </p>
              </div>
              <div className="rounded-2xl border border-sand/80 bg-linen/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase text-ink-muted">Medicine</p>
                <p className="mt-1 font-display text-2xl font-bold text-ink">{m.medicine_doses}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">Logged doses</p>
              </div>
              <div className="rounded-2xl border border-sand/80 bg-linen/70 p-3.5">
                <p className="text-[11px] font-semibold uppercase text-ink-muted">Naps / Sleep</p>
                <p className="mt-1 font-display text-2xl font-bold text-ink">{m.nap_sessions}</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  {m.total_nap_min > 0 ? `${m.total_nap_min} min total` : 'Logged sessions'}
                </p>
              </div>
            </div>

            {liveReport.ai_clinical_summary && (
              <div className="mt-4 rounded-2xl border border-sage/30 bg-sage-soft/30 p-4 text-xs">
                <p className="font-semibold text-sage">AI Clinical Handoff Included in Report</p>
                <p className="mt-1 text-ink">{liveReport.ai_clinical_summary.observations}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-ink">
                  {liveReport.ai_clinical_summary.summary_bullets.map((b, idx) => (
                    <li key={idx}>{b}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Sync Status Strip */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sand bg-oat/50 px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-ink">
              <ShieldCheck className="h-4 w-4 shrink-0 text-sage" />
              <span>
                <strong>Isolated Read-Only Report Files:</strong>{' '}
                {shareState.last_synced_at
                  ? `Last synced ${formatLocalDateTime(shareState.last_synced_at)}${shareState.last_synced_by ? ` by ${shareState.last_synced_by}` : ''}`
                  : 'Not synced yet — sync whenever you want to publish or refresh shared reports.'}
              </span>
            </div>
            <button
              type="button"
              disabled={Boolean(busyMessage)}
              onClick={handleSyncReportFiles}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-ink px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync Latest Logs
            </button>
          </section>

          {/* Two-Way Sharing Grid */}
          <div className="grid gap-5 lg:grid-cols-2">
            {/* WAY 1: Trusted Users (Specific Gmail + Individual Revoke) */}
            <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-sage-soft text-sage">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sage">
                    Way 1 · Private by Email
                  </span>
                  <h3 className="font-display text-xl font-semibold text-ink">
                    Trusted Viewers (Read-Only)
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Share an isolated, read-only clinical Google Doc + report directly with specific
                    trusted Gmail addresses (doctor, lactation consultant, or family). Revoke anyone
                    individually anytime.
                  </p>
                </div>
              </div>

              {shareState.doc_web_view_link && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sand bg-linen px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-ink">Isolated Google Doc Report</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={shareState.doc_web_view_link}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-terracotta hover:underline"
                    >
                      Open Doc <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(shareState.doc_web_view_link!, 'gdoc')}
                      className="rounded-lg border border-sand bg-white px-2.5 py-1 font-semibold text-ink hover:bg-oat"
                    >
                      {copiedId === 'gdoc' ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                </div>
              )}

              {/* Current Trusted Viewers */}
              <div className="mt-4 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Authorized Read-Only Viewers ({shareState.trusted_viewers.length})
                </p>
                {shareState.trusted_viewers.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-sand bg-linen/40 p-3 text-xs text-ink-muted">
                    No trusted viewers added yet.
                  </p>
                ) : (
                  shareState.trusted_viewers.map((tv) => (
                    <div
                      key={tv.email}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-sand/80 bg-linen/60 p-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {tv.name}{' '}
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-sage">
                            {tv.role_label}
                          </span>
                        </p>
                        <p className="truncate text-xs text-ink-muted">
                          {tv.email} · Shared {formatShortDate(tv.shared_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(busyMessage)}
                        onClick={() => setPendingRevokeViewer(tv)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Revoke
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Add Trusted Viewer Form */}
              <form
                onSubmit={handleRequestAddViewer}
                className="mt-4 space-y-2.5 rounded-2xl border border-sand bg-oat/40 p-3.5"
              >
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <UserPlus className="h-3.5 w-3.5 text-terracotta" />
                  Grant Read-Only Report Access
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={viewerName}
                    onChange={(e) => setViewerName(e.target.value)}
                    placeholder="Name (e.g., Dr. Kavitha)"
                    className="rounded-xl border border-sand bg-white px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                  <select
                    value={viewerRole}
                    onChange={(e) => setViewerRole(e.target.value)}
                    className="rounded-xl border border-sand bg-white px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    <option value="Pediatrician">Pediatrician</option>
                    <option value="OB-GYN">OB-GYN</option>
                    <option value="Lactation Consultant">Lactation Consultant</option>
                    <option value="Trusted Family">Trusted Family</option>
                    <option value="Specialist">Specialist</option>
                  </select>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="email"
                    required
                    value={viewerEmail}
                    onChange={(e) => setViewerEmail(e.target.value)}
                    placeholder="doctor.or.trusted@gmail.com"
                    className="flex-1 rounded-xl border border-sand bg-white px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                  <button
                    type="submit"
                    disabled={Boolean(busyMessage)}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-sage px-4 py-2 text-xs font-semibold text-white hover:bg-sage/90 disabled:opacity-60"
                  >
                    Share Read-Only
                  </button>
                </div>
              </form>
            </section>

            {/* WAY 2: Revocable Read-Only Web Report Link */}
            <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
                    <Link2 className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-terracotta">
                      Way 2 · Zero-Login Web Link
                    </span>
                    <h3 className="font-display text-xl font-semibold text-ink">
                      Revocable Shareable Report Link
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Generate a clean web link a doctor or trusted person can open on any phone
                      with zero login. Revoke it in 1 tap after the appointment.
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                    shareState.public_link_enabled
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-oat text-ink-muted'
                  }`}
                >
                  {shareState.public_link_enabled ? 'Link Active' : 'Revoked / Off'}
                </span>
              </div>

              {shareState.public_link_enabled && publicReportUrl ? (
                <div className="mt-4 space-y-3">
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5">
                    <p className="text-[11px] font-semibold text-emerald-800">
                      Active Read-Only Web Report URL
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={publicReportUrl}
                        className="flex-1 truncate rounded-xl border border-emerald-200 bg-white px-3 py-2 font-mono text-[11px] text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => copyToClipboard(publicReportUrl, 'publink')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink/90"
                      >
                        {copiedId === 'publink' ? (
                          <Check className="h-3.5 w-3.5 text-sage-soft" />
                        ) : (
                          <ClipboardCopy className="h-3.5 w-3.5" />
                        )}
                        {copiedId === 'publink' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <a
                      href={publicReportUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sand bg-linen px-3.5 py-2 text-xs font-semibold text-ink hover:bg-oat"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Shared Report Page
                    </a>
                    {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                      <button
                        type="button"
                        onClick={() =>
                          navigator
                            .share({
                              title: `BabyBaton Clinical Report — ${data.family_profile.baby_name}`,
                              text: 'Read-only newborn clinical summary from BabyBaton:',
                              url: publicReportUrl,
                            })
                            .catch(() => {})
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-sand bg-white px-3.5 py-2 text-xs font-semibold text-ink hover:bg-oat"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        Share Link
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={Boolean(busyMessage)}
                      onClick={() => setConfirmRevokePublic(true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Revoke Link Now
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-2xl border border-sand bg-linen/70 p-4">
                  <p className="text-xs text-ink-muted">
                    Public web link sharing is currently <strong>off</strong>. Enable it when you
                    want to text or WhatsApp an interactive read-only report link to your doctor,
                    and revoke it anytime afterward.
                  </p>
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => setConfirmEnablePublic(true)}
                    className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60"
                  >
                    <Link2 className="h-4 w-4" />
                    Enable Revocable Read-Only Link
                  </button>
                </div>
              )}

              <div className="mt-4 rounded-2xl border border-sand/70 bg-oat/40 p-3 text-[11px] text-ink-muted">
                <strong className="text-ink">Tip for Clinic Visits:</strong> If you are right next
                to the doctor, you don&apos;t even need to enable a link—just tap{' '}
                <button
                  type="button"
                  onClick={onOpenDoctorReportView}
                  className="font-semibold text-terracotta underline"
                >
                  Show to Doctor
                </button>{' '}
                to open the clean report directly on your phone.
              </div>
            </section>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: DOCTOR VISITS & PRIVATE TREATMENT MEDIA VAULT */}
      {subTab === 'visits' && (
        <div className="space-y-5">
          {/* Saved Care Team Details */}
          <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold text-ink">
                Your Doctors &amp; Clinic Contacts
              </h3>
              <button
                type="button"
                onClick={() => setEditingTeam((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
              >
                <Pencil className="h-3.5 w-3.5" />
                {editingTeam ? 'Cancel' : 'Edit Contacts'}
              </button>
            </div>

            {editingTeam ? (
              <form onSubmit={handleSaveCareTeam} className="mt-3 grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={pedName}
                  onChange={(e) => setPedName(e.target.value)}
                  placeholder="Primary Pediatrician (e.g., Dr. Kavitha Rao)"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <input
                  type="text"
                  value={pedClinic}
                  onChange={(e) => setPedClinic(e.target.value)}
                  placeholder="Clinic / Hospital Name"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <input
                  type="tel"
                  value={pedPhone}
                  onChange={(e) => setPedPhone(e.target.value)}
                  placeholder="Pediatrician / Clinic Phone"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <input
                  type="tel"
                  value={triagePhone}
                  onChange={(e) => setTriagePhone(e.target.value)}
                  placeholder="Hospital Labor / Triage Emergency Line"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <input
                  type="text"
                  value={obgynName}
                  onChange={(e) => setObgynName(e.target.value)}
                  placeholder="OB-GYN / Midwife Name"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <input
                  type="tel"
                  value={obgynPhone}
                  onChange={(e) => setObgynPhone(e.target.value)}
                  placeholder="OB-GYN Phone Number"
                  className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={momBloodGroup}
                    onChange={(e) => setMomBloodGroup(e.target.value)}
                    className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    <option value="">Mother Blood Group…</option>
                    {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                      <option key={`mb-${bg}`} value={bg}>
                        Mom: {bg}
                      </option>
                    ))}
                  </select>
                  <select
                    value={dadBloodGroup}
                    onChange={(e) => setDadBloodGroup(e.target.value)}
                    className="rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    <option value="">Father Blood Group…</option>
                    {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                      <option key={`fb-${bg}`} value={bg}>
                        Dad: {bg}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center sm:justify-end">
                  <button
                    type="submit"
                    className="rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-ink/90"
                  >
                    Save Contacts &amp; Blood Group
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-2xl border border-sand/70 bg-linen/60 p-3">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">Pediatrician</p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {doctorHub.primary_pediatrician || 'Not saved yet'}
                  </p>
                  {doctorHub.pediatrician_clinic && (
                    <p className="text-ink-muted">{doctorHub.pediatrician_clinic}</p>
                  )}
                </div>
                <div className="rounded-2xl border border-sand/70 bg-linen/60 p-3">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">
                    Clinic / Triage Line
                  </p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {doctorHub.hospital_triage_phone || doctorHub.pediatrician_phone || 'Not saved yet'}
                  </p>
                  {doctorHub.hospital_triage_phone && doctorHub.pediatrician_phone && (
                    <p className="text-ink-muted">Clinic: {doctorHub.pediatrician_phone}</p>
                  )}
                </div>
                <div className="rounded-2xl border border-sand/70 bg-linen/60 p-3">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">OB-GYN / Midwife</p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {doctorHub.obgyn_name || 'Not saved yet'}
                  </p>
                  {doctorHub.obgyn_phone && (
                    <p className="text-ink-muted">{doctorHub.obgyn_phone}</p>
                  )}
                </div>
                <div className="rounded-2xl border border-sand/70 bg-linen/60 p-3">
                  <p className="text-[11px] font-semibold uppercase text-ink-muted">Blood Groups</p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {doctorHub.mother_blood_group
                      ? `Mom ${doctorHub.mother_blood_group}${doctorHub.father_blood_group ? ` · Dad ${doctorHub.father_blood_group}` : ''}`
                      : 'Not saved yet'}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Add Visit Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-semibold text-ink">
                Doctor Visits, Prescriptions &amp; Treatment Media
              </h3>
              <p className="text-xs text-ink-muted">
                Capture photos of prescriptions, symptom videos, audio recordings of doctor
                instructions, and lab PDFs. Stored privately inside{' '}
                <span className="font-mono">BabyBaton_Family_Hub/doctor_visits/</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewVisitModal}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-terracotta px-4 py-2 text-sm font-semibold text-white shadow-soft hover:bg-terracotta-dark"
            >
              <Plus className="h-4 w-4" />
              Record Doctor Visit
            </button>
          </div>

          {/* Visits List */}
          {doctorHub.visits.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-sand bg-white p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
                <HeartPulse className="h-6 w-6" />
              </div>
              <h4 className="mt-3 font-display text-lg font-semibold text-ink">
                No doctor visits recorded yet
              </h4>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
                Log checkups, weight &amp; length measurements, prescriptions, voice recordings of
                doctor instructions, symptom videos, and lab reports all in one place.
              </p>
              <button
                type="button"
                onClick={openNewVisitModal}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-ink/90"
              >
                <Plus className="h-4 w-4" />
                Add First Visit Record
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {doctorHub.visits.map((visit) => (
                <article
                  key={visit.id}
                  className="rounded-3xl border border-sand bg-white p-5 shadow-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-[11px] font-semibold text-sage">
                          {visit.specialty}
                        </span>
                        <span className="text-xs font-medium text-ink-muted">
                          {formatLocalDateTime(visit.visit_date)}
                        </span>
                        {visit.include_in_report && (
                          <span className="rounded-full bg-oat px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                            Text included in Doctor Report
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1.5 font-display text-xl font-semibold text-ink">
                        {visit.doctor_name}
                        {visit.clinic_or_hospital ? (
                          <span className="text-sm font-normal text-ink-muted">
                            {' '}
                            · {visit.clinic_or_hospital}
                          </span>
                        ) : null}
                      </h4>
                      {visit.reason && (
                        <p className="mt-0.5 text-xs text-ink-muted">Reason: {visit.reason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditVisitModal(visit)}
                        className="inline-flex items-center gap-1 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit / Add Files
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteVisit(visit)}
                        aria-label="Delete visit"
                        className="rounded-xl p-2 text-ink-muted hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Vitals strip */}
                  {(visit.weight_kg != null ||
                    visit.length_cm != null ||
                    visit.head_cm != null ||
                    visit.temperature_c != null) && (
                    <div className="mt-3 flex flex-wrap gap-2 text-xs">
                      {visit.weight_kg != null && (
                        <span className="rounded-xl border border-sand bg-linen px-3 py-1 font-semibold text-ink">
                          Weight: {visit.weight_kg} kg
                        </span>
                      )}
                      {visit.length_cm != null && (
                        <span className="rounded-xl border border-sand bg-linen px-3 py-1 font-semibold text-ink">
                          Length: {visit.length_cm} cm
                        </span>
                      )}
                      {visit.head_cm != null && (
                        <span className="rounded-xl border border-sand bg-linen px-3 py-1 font-semibold text-ink">
                          Head: {visit.head_cm} cm
                        </span>
                      )}
                      {visit.temperature_c != null && (
                        <span className="rounded-xl border border-sand bg-linen px-3 py-1 font-semibold text-ink">
                          Temp: {visit.temperature_c} °C
                        </span>
                      )}
                    </div>
                  )}

                  {/* Clinical Notes & Treatment Plan */}
                  {(visit.diagnosis_and_notes || visit.prescriptions_and_plan) && (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {visit.diagnosis_and_notes && (
                        <div className="rounded-2xl border border-sand/70 bg-linen/50 p-3 text-xs">
                          <p className="font-semibold text-ink">Doctor&apos;s Notes &amp; Diagnosis</p>
                          <p className="mt-1 whitespace-pre-wrap text-ink-muted">
                            {visit.diagnosis_and_notes}
                          </p>
                        </div>
                      )}
                      {visit.prescriptions_and_plan && (
                        <div className="rounded-2xl border border-sand/70 bg-linen/50 p-3 text-xs">
                          <p className="font-semibold text-ink">Prescriptions &amp; Treatment Plan</p>
                          <p className="mt-1 whitespace-pre-wrap text-ink-muted">
                            {visit.prescriptions_and_plan}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {visit.next_visit_date && (
                    <p className="mt-2.5 text-xs font-semibold text-sage">
                      Next Follow-Up: {visit.next_visit_date}
                    </p>
                  )}

                  {/* Private Media & Reference Files Gallery */}
                  {visit.attachments && visit.attachments.length > 0 && (
                    <div className="mt-4 border-t border-sand/70 pt-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <Lock className="h-3 w-3 text-sage" />
                        Private Treatment Reference Files ({visit.attachments.length})
                      </p>
                      <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                        {visit.attachments.map((att) => {
                          const loadedUrl = loadedMediaUrls[att.id];
                          const isLoading = Boolean(loadingMediaIds[att.id]);
                          const KindIcon =
                            att.kind === 'photo'
                              ? Camera
                              : att.kind === 'video'
                                ? Film
                                : att.kind === 'audio'
                                  ? Volume2
                                  : FileText;

                          return (
                            <div
                              key={att.id}
                              className="rounded-2xl border border-sand bg-linen/60 p-3 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-terracotta shadow-xs">
                                    <KindIcon className="h-4 w-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="truncate font-semibold text-ink">
                                      {att.file_name}
                                    </p>
                                    <p className="text-[11px] text-ink-muted">
                                      {att.kind.toUpperCase()} · {formatBytes(att.size_bytes)}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDeleteAttachment({ visit, attachment: att })
                                  }
                                  aria-label={`Delete ${att.file_name}`}
                                  className="rounded-lg p-1 text-ink-muted hover:bg-red-50 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              {loadedUrl ? (
                                <div className="mt-2.5 space-y-2">
                                  {att.kind === 'photo' && (
                                    <a href={loadedUrl} target="_blank" rel="noreferrer">
                                      <img
                                        src={loadedUrl}
                                        alt={att.file_name}
                                        className="max-h-56 w-full rounded-xl border border-sand object-contain bg-white"
                                      />
                                    </a>
                                  )}
                                  {att.kind === 'video' && (
                                    <video
                                      src={loadedUrl}
                                      controls
                                      playsInline
                                      className="max-h-60 w-full rounded-xl bg-black"
                                    />
                                  )}
                                  {att.kind === 'audio' && (
                                    <audio src={loadedUrl} controls className="w-full" />
                                  )}
                                  <div className="flex items-center gap-3">
                                    <a
                                      href={loadedUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-semibold text-terracotta hover:underline"
                                    >
                                      Open Full <ExternalLink className="h-3 w-3" />
                                    </a>
                                    <a
                                      href={loadedUrl}
                                      download={att.file_name}
                                      className="font-semibold text-ink-muted hover:text-ink hover:underline"
                                    >
                                      Download
                                    </a>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isLoading}
                                  onClick={() => handleLoadAttachmentPreview(att)}
                                  className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat disabled:opacity-60"
                                >
                                  {isLoading
                                    ? 'Loading from Drive…'
                                    : att.kind === 'audio'
                                      ? 'Play Audio Recording'
                                      : att.kind === 'video'
                                        ? 'Load & Play Video'
                                        : att.kind === 'photo'
                                          ? 'View Photo'
                                          : 'Open / Download File'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: QUESTIONS FOR DOCTOR */}
      {subTab === 'questions' && (
        <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
          <h3 className="font-display text-xl font-semibold text-ink">
            Questions for Next Doctor Visit
          </h3>
          <p className="mt-1 text-xs text-ink-muted">
            Jot down questions whenever they come up—unanswered items automatically appear on your
            Doctor Report Page so you never forget at the clinic.
          </p>

          <form onSubmit={handleAddQuestion} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="e.g., Is 6 wet diapers/day on track? When is the next vaccination?"
              className="flex-1 rounded-xl border border-sand bg-linen/50 px-3.5 py-2.5 text-sm outline-none focus:border-terracotta"
            />
            <button
              type="submit"
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark"
            >
              <Plus className="h-4 w-4" />
              Add Question
            </button>
          </form>

          <div className="mt-4 space-y-2.5">
            {doctorHub.questions.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-sand p-4 text-center text-xs text-ink-muted">
                No questions saved yet.
              </p>
            ) : (
              doctorHub.questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-2xl border border-sand/80 bg-linen/50 p-3.5 text-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => handleToggleQuestion(q)}
                      className="flex items-start gap-2.5 text-left"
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
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          Added by {q.added_by_name} · {formatShortDate(q.created_at)}
                        </p>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAnsweringQuestionId(q.id);
                          setAnswerDraft(q.answer_note || '');
                        }}
                        className="rounded-lg border border-sand bg-white px-2.5 py-1 text-[11px] font-semibold text-ink hover:bg-oat"
                      >
                        {q.answer_note ? 'Edit Answer' : 'Log Answer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(q.id)}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {q.answer_note && answeringQuestionId !== q.id && (
                    <p className="mt-2 rounded-xl bg-sage-soft/50 px-3 py-2 text-xs text-ink">
                      <strong className="text-sage">Doctor&apos;s answer:</strong> {q.answer_note}
                    </p>
                  )}

                  {answeringQuestionId === q.id && (
                    <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={answerDraft}
                        onChange={(e) => setAnswerDraft(e.target.value)}
                        placeholder="Record doctor's answer or guidance…"
                        className="flex-1 rounded-xl border border-sand bg-white px-3 py-1.5 text-xs outline-none focus:border-terracotta"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveQuestionAnswer(q.id)}
                        className="rounded-xl bg-sage px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setAnsweringQuestionId(null)}
                        className="rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* RECORD / EDIT DOCTOR VISIT + MEDIA CAPTURE MODAL */}
      {visitModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-sand bg-white p-5 shadow-lifted sm:rounded-3xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-2xl font-semibold text-ink">
                  {editingVisitId ? 'Edit Doctor Visit & Add Media' : 'Record Doctor Visit'}
                </h3>
                <p className="text-xs text-ink-muted">
                  Attach photos, videos, live audio recordings, or PDFs for treatment reference
                  (saved privately to your Google Drive).
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (isRecording) stopAudioRecording();
                  setVisitModalOpen(false);
                }}
                className="rounded-full p-2 text-ink-muted hover:bg-oat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVisit} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Visit Date &amp; Time (Local)
                  </label>
                  <input
                    type="datetime-local"
                    required
                    value={vDateLocal}
                    onChange={(e) => setVDateLocal(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink">Specialty</label>
                  <select
                    value={vSpecialty}
                    onChange={(e) => setVSpecialty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    <option value="Pediatrician">Pediatrician</option>
                    <option value="OB-GYN">OB-GYN / Postpartum</option>
                    <option value="Vaccination">Vaccination Clinic</option>
                    <option value="Lactation">Lactation Consultant</option>
                    <option value="Lab / Diagnostics">Lab / Diagnostics</option>
                    <option value="Specialist">Specialist / ER</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink">Doctor Name</label>
                  <input
                    type="text"
                    required
                    value={vDoctor}
                    onChange={(e) => setVDoctor(e.target.value)}
                    placeholder="e.g., Dr. Kavitha Rao"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink">Clinic / Hospital</label>
                  <input
                    type="text"
                    value={vClinic}
                    onChange={(e) => setVClinic(e.target.value)}
                    placeholder="e.g., Cloudnine / Rainbow Children's"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink">Reason for Visit</label>
                <input
                  type="text"
                  value={vReason}
                  onChange={(e) => setVReason(e.target.value)}
                  placeholder="e.g., 2-week newborn weight check, jaundice follow-up, rash check"
                  className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
              </div>

              {/* Vitals */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted">Weight (kg)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={vWeight}
                    onChange={(e) => setVWeight(e.target.value)}
                    placeholder="3.45"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted">Length (cm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={vLength}
                    onChange={(e) => setVLength(e.target.value)}
                    placeholder="51.2"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted">Head (cm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={vHead}
                    onChange={(e) => setVHead(e.target.value)}
                    placeholder="34.5"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-ink-muted">Temp (°C)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="30"
                    max="45"
                    value={vTemp}
                    onChange={(e) => setVTemp(e.target.value)}
                    placeholder="36.8"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Doctor&apos;s Notes &amp; Diagnosis
                  </label>
                  <textarea
                    rows={3}
                    value={vNotes}
                    onChange={(e) => setVNotes(e.target.value)}
                    placeholder="What did the doctor examine or observe?"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Prescriptions &amp; Treatment Plan
                  </label>
                  <textarea
                    rows={3}
                    value={vPlan}
                    onChange={(e) => setVPlan(e.target.value)}
                    placeholder="Medicines, dosage, feeding adjustments, tests…"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/40 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Next Follow-Up Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={vNextDate}
                    onChange={(e) => setVNextDate(e.target.value)}
                    className="mt-1 rounded-xl border border-sand bg-linen/40 px-3 py-1.5 text-xs outline-none focus:border-terracotta"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={vIncludeInReport}
                    onChange={(e) => setVIncludeInReport(e.target.checked)}
                    className="h-4 w-4 rounded accent-terracotta"
                  />
                  Include text summary in Doctor Report (media stays private)
                </label>
              </div>

              {/* RICH MEDIA & FILES CAPTURE */}
              <div className="rounded-2xl border border-sand bg-oat/40 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Paperclip className="h-4 w-4 text-terracotta" />
                  Attach Treatment Reference Files (Photos, Videos, Audio, PDFs — max 25 MB each)
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <Camera className="h-3.5 w-3.5 text-terracotta" />
                    Add Photos
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleStageFiles(e.target.files, 'photo');
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <Video className="h-3.5 w-3.5 text-terracotta" />
                    Add Videos
                    <input
                      type="file"
                      accept="video/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleStageFiles(e.target.files, 'video');
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {!isRecording ? (
                    <button
                      type="button"
                      onClick={startAudioRecording}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-terracotta/40 bg-terracotta-soft px-3 py-2 text-xs font-semibold text-terracotta hover:bg-terracotta-soft/80"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      Record Audio Note
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopAudioRecording}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white animate-pulse"
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop Recording ({formatRecordingTimer(recordingSec)})
                    </button>
                  )}

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <Volume2 className="h-3.5 w-3.5 text-sage" />
                    Upload Audio
                    <input
                      type="file"
                      accept="audio/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleStageFiles(e.target.files, 'audio');
                        e.target.value = '';
                      }}
                    />
                  </label>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <FileText className="h-3.5 w-3.5 text-ink-muted" />
                    Add PDF / Any File
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleStageFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {stagedFiles.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="text-[11px] font-semibold text-ink-muted">
                      Ready to Upload ({stagedFiles.length})
                    </p>
                    {stagedFiles.map((sf) => (
                      <div
                        key={sf.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sand bg-white p-2.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {sf.kind === 'photo' && sf.previewUrl && (
                            <img
                              src={sf.previewUrl}
                              alt={sf.fileName}
                              className="h-10 w-10 rounded-lg object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{sf.fileName}</p>
                            <p className="text-[11px] text-ink-muted">
                              {sf.kind.toUpperCase()} · {formatBytes(sf.blob.size)}
                            </p>
                          </div>
                        </div>
                        {sf.kind === 'audio' && sf.previewUrl && (
                          <audio src={sf.previewUrl} controls className="h-8 max-w-[200px]" />
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (sf.previewUrl) URL.revokeObjectURL(sf.previewUrl);
                            setStagedFiles((prev) => prev.filter((item) => item.id !== sf.id));
                          }}
                          className="rounded-lg p-1 text-ink-muted hover:bg-red-50 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (isRecording) stopAudioRecording();
                    setVisitModalOpen(false);
                  }}
                  className="rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-oat"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyMessage)}
                  className="rounded-xl bg-terracotta px-5 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60"
                >
                  {busyMessage ? 'Saving…' : 'Save Doctor Visit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRMATION DIALOGS FOR EXTERNAL DRIVE SHARING & REVOCATION */}
      <ConfirmDialog
        open={Boolean(pendingAddViewer)}
        title="Share Read-Only Clinical Report?"
        actionLabel="Grant Drive Reader access (isolated report only)"
        targetLabel={pendingAddViewer ? `${pendingAddViewer.name} (${pendingAddViewer.email})` : ''}
        affectedCount={2}
        description={
          pendingAddViewer
            ? `BabyBaton will share ONLY the isolated, sanitized clinical report (Google Doc + JSON summary) with ${pendingAddViewer.name} (${pendingAddViewer.email}) as a Read-Only Viewer. Your private BabyBaton_Family_Hub folder, checklists, birth chart, and visit media attachments will NEVER be shared.`
            : ''
        }
        confirmText="Share Read-Only Report"
        busy={Boolean(busyMessage)}
        onConfirm={confirmAddTrustedViewer}
        onCancel={() => setPendingAddViewer(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingRevokeViewer)}
        title="Revoke Trusted Viewer Access?"
        actionLabel="Revoke Drive Reader permission"
        targetLabel={
          pendingRevokeViewer ? `${pendingRevokeViewer.name} (${pendingRevokeViewer.email})` : ''
        }
        affectedCount={2}
        description={
          pendingRevokeViewer
            ? `Immediately revoke Google Drive read-only access for ${pendingRevokeViewer.name} (${pendingRevokeViewer.email})? They will no longer be able to open the shared clinical report.`
            : ''
        }
        confirmText="Revoke Access Now"
        destructive
        busy={Boolean(busyMessage)}
        onConfirm={confirmRevokeTrustedViewer}
        onCancel={() => setPendingRevokeViewer(null)}
      />

      <ConfirmDialog
        open={confirmEnablePublic}
        title="Enable Revocable Read-Only Web Link?"
        actionLabel="Enable link-only Reader permission"
        targetLabel="Isolated BabyBaton Doctor Report JSON"
        affectedCount={1}
        description="This creates a read-only link (?report=...) for your isolated clinical report JSON so a doctor or trusted person can open it with zero login. Only sanitized feeding, diaper, medicine, sleep, and opt-in visit text notes are included—never your private Family Hub or media files. You can revoke this link in 1 tap at any time."
        confirmText="Enable Shareable Link"
        busy={Boolean(busyMessage)}
        onConfirm={handleEnablePublicLink}
        onCancel={() => setConfirmEnablePublic(false)}
      />

      <ConfirmDialog
        open={confirmRevokePublic}
        title="Revoke Shareable Report Link?"
        actionLabel="Remove public link permission"
        targetLabel="Isolated BabyBaton Doctor Report JSON"
        affectedCount={1}
        description="This removes public read access from the isolated report file in Google Drive immediately. Anyone opening the previously shared URL will see that the report has been revoked."
        confirmText="Revoke Link Now"
        destructive
        busy={Boolean(busyMessage)}
        onConfirm={handleRevokePublicLink}
        onCancel={() => setConfirmRevokePublic(false)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteAttachment)}
        title="Delete Reference Attachment?"
        actionLabel="Delete file from Google Drive"
        targetLabel={pendingDeleteAttachment?.attachment.file_name || ''}
        affectedCount={1}
        description={
          pendingDeleteAttachment
            ? `Permanently delete "${pendingDeleteAttachment.attachment.file_name}" from this visit and from Google Drive?`
            : ''
        }
        confirmText="Delete File"
        destructive
        busy={Boolean(busyMessage)}
        onConfirm={confirmDeleteAttachmentNow}
        onCancel={() => setPendingDeleteAttachment(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteVisit)}
        title="Delete Doctor Visit Record?"
        actionLabel="Delete visit record & Drive files"
        targetLabel={pendingDeleteVisit?.doctor_name || ''}
        affectedCount={1 + (pendingDeleteVisit?.attachments.length || 0)}
        description={
          pendingDeleteVisit
            ? `Delete the visit with ${pendingDeleteVisit.doctor_name} and all ${pendingDeleteVisit.attachments.length} attached reference file(s) from Google Drive?`
            : ''
        }
        confirmText="Delete Visit"
        destructive
        busy={Boolean(busyMessage)}
        onConfirm={confirmDeleteVisitNow}
        onCancel={() => setPendingDeleteVisit(null)}
      />
    </div>
  );
};
