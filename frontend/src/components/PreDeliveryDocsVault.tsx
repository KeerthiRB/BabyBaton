import React, { useMemo, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  FileText,
  Film,
  FolderHeart,
  Lock,
  Paperclip,
  Plus,
  Receipt,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DoctorHubData,
  DriveHubMeta,
  MedicalDocumentCategory,
  MedicalDocumentRecord,
  MedicalDocumentSubject,
  UserIdentity,
  VisitAttachmentKind,
} from '../types';
import { formatLocalDateTime, toUtcIso, utcIsoToLocalDateInput } from '../services/defaults';
import {
  deleteDriveFile,
  getDriveFileObjectUrl,
  uploadMedicalDocumentToDrive,
} from '../services/driveStorage';
import { getAccessToken, hasValidAccessToken } from '../services/googleAuth';
import { ConfirmDialog } from './ConfirmDialog';

interface PreDeliveryDocsVaultProps {
  doctorHub: DoctorHubData;
  hubMeta: DriveHubMeta;
  user: UserIdentity;
  defaultHospital: string;
  isBabyBorn: boolean;
  onUpdateDoctorHub: (
    updater: (current: DoctorHubData) => DoctorHubData,
    toastText?: string
  ) => Promise<void>;
}

const CATEGORY_META: Record<
  MedicalDocumentCategory,
  { label: string; short: string; colorClass: string }
> = {
  ultrasound_scan: {
    label: 'Ultrasound / Scan Report',
    short: 'Scan Report',
    colorClass: 'bg-indigo-50 text-indigo-700',
  },
  lab_report: {
    label: 'Lab / Blood Report',
    short: 'Lab Report',
    colorClass: 'bg-sky-50 text-sky-700',
  },
  hospital_pre_reg: {
    label: 'Hospital Data & Pre-Reg',
    short: 'Hospital Data',
    colorClass: 'bg-sage-soft text-sage',
  },
  prescription: {
    label: 'Prescription / OB-GYN Notes',
    short: 'Prescription',
    colorClass: 'bg-terracotta-soft text-terracotta-dark',
  },
  receipt_bill: {
    label: 'Receipt / Medical Bill',
    short: 'Receipt / Bill',
    colorClass: 'bg-amber-50 text-amber-800',
  },
  insurance_claim: {
    label: 'Insurance / Claim Document',
    short: 'Insurance',
    colorClass: 'bg-emerald-50 text-emerald-700',
  },
  maternal_note: {
    label: 'Maternal Health Note',
    short: 'Maternal Note',
    colorClass: 'bg-rose-50 text-rose-700',
  },
  other: {
    label: 'Other Medical Document',
    short: 'Other',
    colorClass: 'bg-oat text-ink-muted',
  },
};

const SUBJECT_META: Record<MedicalDocumentSubject, { label: string }> = {
  mother: { label: 'Mother' },
  baby: { label: 'Baby' },
  both: { label: 'Mother & Baby' },
  admin: { label: 'Hospital / Admin' },
};

function classifyMimeKind(mimeType: string, fileName: string): VisitAttachmentKind {
  const m = (mimeType || '').toLowerCase();
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (m.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic'].includes(ext)) {
    return 'photo';
  }
  if (m.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (m.startsWith('audio/') || ['mp3', 'wav', 'm4a', 'ogg', 'aac'].includes(ext)) {
    return 'audio';
  }
  return 'document';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const ANTIGRAVITY_SCAN_PROMPT =
  'Scan my new BabyBaton pre-delivery documents, scans, receipts, and doctor visit files in Google Drive, summarize Mother & Baby condition, add follow-up tasks, and suggest any improvements to BabyBaton.';

export const PreDeliveryDocsVault: React.FC<PreDeliveryDocsVaultProps> = ({
  doctorHub,
  hubMeta,
  user,
  defaultHospital,
  isBabyBorn,
  onUpdateDoctorHub,
}) => {
  const docs = doctorHub.documents || [];
  const processedSet = useMemo(
    () => new Set(doctorHub.processed_attachment_ids || []),
    [doctorHub.processed_attachment_ids]
  );

  const [categoryFilter, setCategoryFilter] = useState<'all' | MedicalDocumentCategory>('all');
  const [subjectFilter, setSubjectFilter] = useState<'all' | MedicalDocumentSubject>('all');
  const [uploadOpen, setUploadOpen] = useState(false);

  // Upload form state
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<MedicalDocumentCategory>('ultrasound_scan');
  const [docSubject, setDocSubject] = useState<MedicalDocumentSubject>('both');
  const [docDate, setDocDate] = useState(() => utcIsoToLocalDateInput(new Date().toISOString()));
  const [docProvider, setDocProvider] = useState(defaultHospital || '');
  const [docAmount, setDocAmount] = useState('');
  const [docNotes, setDocNotes] = useState('');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [loadedUrls, setLoadedUrls] = useState<Record<string, string>>({});
  const [loadingIds, setLoadingIds] = useState<Record<string, boolean>>({});
  const [pendingDeleteDoc, setPendingDeleteDoc] = useState<MedicalDocumentRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    doc: MedicalDocumentRecord;
    url: string;
  } | null>(null);

  const filteredDocs = useMemo(() => {
    return docs.filter((d) => {
      if (categoryFilter !== 'all' && d.category !== categoryFilter) return false;
      if (subjectFilter !== 'all' && d.subject !== subjectFilter) return false;
      return true;
    });
  }, [docs, categoryFilter, subjectFilter]);

  const unanalyzedCount = useMemo(
    () => docs.filter((d) => !processedSet.has(d.drive_file_id)).length,
    [docs, processedSet]
  );

  const openUploadModal = (presetCategory?: MedicalDocumentCategory) => {
    setDocTitle('');
    setDocCategory(presetCategory || 'ultrasound_scan');
    setDocSubject(
      presetCategory === 'receipt_bill' ||
        presetCategory === 'hospital_pre_reg' ||
        presetCategory === 'insurance_claim'
        ? 'admin'
        : presetCategory === 'maternal_note'
          ? 'mother'
          : 'both'
    );
    setDocDate(utcIsoToLocalDateInput(new Date().toISOString()));
    setDocProvider(doctorHub.pediatrician_clinic || defaultHospital || '');
    setDocAmount('');
    setDocNotes('');
    setSelectedFiles([]);
    setErrorMsg(null);
    setUploadOpen(true);
  };

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    // Snapshot synchronously BEFORE e.target.value = '' mutates the live FileList!
    const snapshot = Array.from(fileList);
    if (snapshot.length === 0) return;
    setSelectedFiles((prev) => [...prev, ...snapshot]);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      setErrorMsg('Please select at least one photo, PDF, scan report, receipt, or audio/video file.');
      return;
    }
    setErrorMsg(null);

    try {
      // Refresh Google Drive token SYNCHRONOUSLY inside the user's tap gesture BEFORE any async
      // image processing or Drive folder lookup, so Mobile Chrome never auto-blocks the OAuth popup.
      if (!hasValidAccessToken()) {
        setBusyMsg('Reconnecting Google Drive…');
        await getAccessToken({ interactive: true, forceFresh: true });
      }

      setBusyMsg(
        `Uploading ${selectedFiles.length} document${selectedFiles.length > 1 ? 's' : ''} privately to BabyBaton_Family_Hub/pre_delivery_docs/…`
      );

      const createdRecords: MedicalDocumentRecord[] = [];
      for (const file of selectedFiles) {
        const up = await uploadMedicalDocumentToDrive(
          hubMeta.hubFolderId,
          docCategory,
          file,
          file.name,
          file.type || 'application/octet-stream'
        );
        const derivedTitle =
          selectedFiles.length === 1 && docTitle.trim()
            ? docTitle.trim()
            : docTitle.trim()
              ? `${docTitle.trim()} — ${file.name.replace(/\.[^.]+$/, '')}`
              : file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');

        createdRecords.push({
          id: `mdoc_${crypto.randomUUID().slice(0, 8)}`,
          title: derivedTitle,
          category: docCategory,
          subject: docSubject,
          document_date: docDate || utcIsoToLocalDateInput(new Date().toISOString()),
          provider_or_hospital: docProvider.trim(),
          amount_paid: docAmount.trim() || undefined,
          notes: docNotes.trim(),
          file_name: up.fileName,
          mime_type: up.mimeType,
          kind: classifyMimeKind(up.mimeType, up.fileName),
          size_bytes: up.sizeBytes,
          drive_file_id: up.fileId,
          uploaded_at: toUtcIso(new Date()),
          uploaded_by_email: user.email,
          uploaded_by_name: user.name,
          ai_extracted_summary: null,
        });
      }

      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          documents: [...createdRecords, ...(curr.documents || [])],
        }),
        `Uploaded ${createdRecords.length} document${createdRecords.length > 1 ? 's' : ''} privately to Google Drive.`
      );

      setSelectedFiles([]);
      setUploadOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to upload documents.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleLoadPreview = async (doc: MedicalDocumentRecord) => {
    if (loadedUrls[doc.id]) {
      setPreviewDoc({ doc, url: loadedUrls[doc.id] });
      return;
    }
    setLoadingIds((prev) => ({ ...prev, [doc.id]: true }));
    setErrorMsg(null);
    try {
      if (!hasValidAccessToken()) {
        await getAccessToken({ interactive: true, forceFresh: true });
      }
      const url = await getDriveFileObjectUrl(doc.drive_file_id);
      setLoadedUrls((prev) => ({ ...prev, [doc.id]: url }));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load document from Drive.');
    } finally {
      setLoadingIds((prev) => ({ ...prev, [doc.id]: false }));
    }
  };

  const confirmDeleteDocument = async () => {
    if (!pendingDeleteDoc) return;
    const target = pendingDeleteDoc;
    setBusyMsg(`Deleting "${target.title}" from Google Drive…`);
    try {
      await deleteDriveFile(target.drive_file_id);
      await onUpdateDoctorHub(
        (curr) => ({
          ...curr,
          documents: (curr.documents || []).filter((d) => d.id !== target.id),
          processed_attachment_ids: (curr.processed_attachment_ids || []).filter(
            (id) => id !== target.drive_file_id
          ),
        }),
        `Removed "${target.title}" from vault and Google Drive.`
      );
      setPendingDeleteDoc(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete document.');
      setPendingDeleteDoc(null);
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(ANTIGRAVITY_SCAN_PROMPT);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2500);
    } catch {
      // ignore
    }
  };

  const clinicalContext = doctorHub.clinical_context_summary;

  return (
    <div className="space-y-5">
      {/* Header + Quick Category Upload Buttons */}
      <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-terracotta-soft px-3 py-1 text-[11px] font-semibold text-terracotta-dark">
              <FolderHeart className="h-3.5 w-3.5" />
              {isBabyBorn
                ? 'Maternal, Pre-Delivery & Medical Vault'
                : 'Ready Now · Pre-Delivery Medical & Hospital Vault'}
            </div>
            <h3 className="mt-2 font-display text-xl font-semibold text-ink sm:text-2xl">
              Upload Scans, Lab Reports, Hospital Data &amp; Receipts
            </h3>
            <p className="mt-1 max-w-2xl text-xs text-ink-muted">
              Store all ultrasound scans, OB-GYN blood/glucose reports, hospital pre-registration
              papers, prescriptions, and bills privately in{' '}
              <span className="font-mono">BabyBaton_Family_Hub/pre_delivery_docs/</span>—100% in
              your Google Drive, never shared externally.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openUploadModal()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-terracotta px-4 py-2 text-sm font-semibold text-white shadow-soft hover:bg-terracotta-dark"
          >
            <Upload className="h-4 w-4" />
            Upload Documents
          </button>
        </div>

        {/* 1-Tap Quick Upload Shortcuts */}
        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              ['ultrasound_scan', '+ Scan Report'],
              ['lab_report', '+ Lab / Blood Report'],
              ['hospital_pre_reg', '+ Hospital Pre-Reg / Data'],
              ['prescription', '+ Prescription'],
              ['receipt_bill', '+ Receipt / Bill'],
              ['insurance_claim', '+ Insurance Doc'],
            ] as const
          ).map(([cat, label]) => (
            <button
              key={cat}
              type="button"
              onClick={() => openUploadModal(cat)}
              className="rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-terracotta hover:bg-white"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Antigravity Zero-API-Cost Analysis Strip */}
      <section className="rounded-3xl border border-sage/35 bg-sage-soft/35 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sage">
              <Sparkles className="h-4 w-4" />
              Antigravity On-Demand Analysis ($0 Gemini API Cost)
            </p>
            <p className="mt-1 text-xs text-ink">
              {unanalyzedCount > 0 ? (
                <>
                  You have{' '}
                  <strong>
                    {unanalyzedCount} new document{unanalyzedCount > 1 ? 's' : ''}
                  </strong>{' '}
                  ready for Antigravity to review. Open a new Antigravity chat and paste the prompt
                  below—Antigravity will read directly from Google Drive, summarize Mother &amp;
                  Baby&apos;s condition, add follow-up tasks, and suggest improvements to BabyBaton.
                </>
              ) : (
                <>
                  After uploading scans, hospital data, or receipts here, open a new Antigravity
                  chat with the prompt below so Antigravity understands Mother &amp; Baby&apos;s
                  condition and suggests tailored improvements—at zero Gemini API cost.
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyPrompt}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white hover:bg-ink/90"
          >
            {copiedPrompt ? (
              <Check className="h-3.5 w-3.5 text-sage-soft" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" />
            )}
            {copiedPrompt ? 'Prompt Copied!' : 'Copy Antigravity Scan Prompt'}
          </button>
        </div>
      </section>

      {/* Mother & Baby Clinical Context Card (Populated by Antigravity Scan) */}
      {clinicalContext && (
        <section className="rounded-3xl border border-sand bg-white p-5 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
              <CheckCircle2 className="h-5 w-5 text-sage" />
              Mother &amp; Baby Clinical Context (Analyzed by Antigravity)
            </h4>
            <span className="text-[11px] text-ink-muted">
              Updated {formatLocalDateTime(clinicalContext.updated_at)}
            </span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-rose-100 bg-rose-50/40 p-3.5 text-xs">
              <p className="font-bold uppercase tracking-wider text-rose-700">Mother&apos;s Condition</p>
              <p className="mt-1 leading-relaxed text-ink">
                {clinicalContext.mother_status_summary || 'No notes recorded yet.'}
              </p>
            </div>
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3.5 text-xs">
              <p className="font-bold uppercase tracking-wider text-indigo-700">Baby&apos;s Condition</p>
              <p className="mt-1 leading-relaxed text-ink">
                {clinicalContext.baby_status_summary || 'No notes recorded yet.'}
              </p>
            </div>
          </div>

          {clinicalContext.key_metrics_and_findings.length > 0 && (
            <div className="mt-3 rounded-2xl border border-sand bg-linen/60 p-3.5 text-xs">
              <p className="font-semibold text-ink">Key Findings &amp; Measurements</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-muted">
                {clinicalContext.key_metrics_and_findings.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {clinicalContext.active_medications_and_supplements.length > 0 && (
            <div className="mt-3 rounded-2xl border border-sand bg-linen/60 p-3.5 text-xs">
              <p className="font-semibold text-ink">Active Medicines &amp; Supplements</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-muted">
                {clinicalContext.active_medications_and_supplements.map((med, idx) => (
                  <li key={idx}>{med}</li>
                ))}
              </ul>
            </div>
          )}

          {clinicalContext.suggested_app_improvements.length > 0 && (
            <div className="mt-3 rounded-2xl border border-sage/30 bg-sage-soft/30 p-3.5 text-xs">
              <p className="font-semibold text-sage">
                Suggested BabyBaton Improvements Based on Your Reports
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink">
                {clinicalContext.suggested_app_improvements.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}

          {clinicalContext.disclaimer && (
            <p className="mt-3 text-[11px] text-ink-muted">{clinicalContext.disclaimer}</p>
          )}
        </section>
      )}

      {busyMsg && (
        <div className="flex items-center gap-2 rounded-2xl border border-sage/30 bg-sage-soft/50 px-4 py-3 text-xs font-semibold text-sage">
          <RefreshCw className="h-4 w-4 animate-spin" />
          {busyMsg}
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

      {/* Filter Bar */}
      {docs.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                categoryFilter === 'all'
                  ? 'bg-ink text-white'
                  : 'border border-sand bg-white text-ink-muted hover:text-ink'
              }`}
            >
              All ({docs.length})
            </button>
            {(Object.keys(CATEGORY_META) as MedicalDocumentCategory[]).map((cat) => {
              const count = docs.filter((d) => d.category === cat).length;
              if (count === 0) return null;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    categoryFilter === cat
                      ? 'bg-ink text-white'
                      : 'border border-sand bg-white text-ink-muted hover:text-ink'
                  }`}
                >
                  {CATEGORY_META[cat].short} ({count})
                </button>
              );
            })}
          </div>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value as 'all' | MedicalDocumentSubject)}
            className="rounded-xl border border-sand bg-white px-3 py-1.5 text-xs font-semibold text-ink outline-none"
          >
            <option value="all">All Subjects</option>
            <option value="mother">Mother</option>
            <option value="baby">Baby</option>
            <option value="both">Mother &amp; Baby</option>
            <option value="admin">Hospital / Admin</option>
          </select>
        </div>
      )}

      {/* Documents List */}
      {docs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-sand bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-terracotta-soft text-terracotta">
            <FolderHeart className="h-6 w-6" />
          </div>
          <h4 className="mt-3 font-display text-lg font-semibold text-ink">
            No pre-delivery scans, reports, or receipts uploaded yet
          </h4>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
            Start uploading ultrasound scans, blood/glucose reports, hospital admission packages,
            OB-GYN prescriptions, and bills now—then ask Antigravity to analyze them anytime for
            free.
          </p>
          <button
            type="button"
            onClick={() => openUploadModal()}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-ink/90"
          >
            <Plus className="h-4 w-4" />
            Upload First Document
          </button>
        </div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2">
          {filteredDocs.map((doc) => {
            const catMeta = CATEGORY_META[doc.category] || CATEGORY_META.other;
            const isAnalyzed = processedSet.has(doc.drive_file_id);
            const loadedUrl = loadedUrls[doc.id];
            const isLoading = Boolean(loadingIds[doc.id]);
            const KindIcon =
              doc.kind === 'photo'
                ? Camera
                : doc.kind === 'video'
                  ? Film
                  : doc.kind === 'audio'
                    ? Volume2
                    : doc.category === 'receipt_bill'
                      ? Receipt
                      : FileText;

            return (
              <article
                key={doc.id}
                className="flex flex-col justify-between rounded-3xl border border-sand bg-white p-4 shadow-card"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${catMeta.colorClass}`}
                      >
                        {catMeta.short}
                      </span>
                      <span className="rounded-full bg-linen px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                        {SUBJECT_META[doc.subject]?.label || 'Mother & Baby'}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          isAnalyzed
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {isAnalyzed ? 'Analyzed' : 'Pending Scan'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteDoc(doc)}
                      aria-label={`Delete ${doc.title}`}
                      className="rounded-lg p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-start gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linen text-terracotta">
                      <KindIcon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h5 className="truncate text-sm font-semibold text-ink">{doc.title}</h5>
                      <p className="truncate text-[11px] text-ink-muted">
                        {doc.document_date}
                        {doc.provider_or_hospital ? ` · ${doc.provider_or_hospital}` : ''} ·{' '}
                        {formatBytes(doc.size_bytes)}
                      </p>
                    </div>
                  </div>

                  {doc.amount_paid && (
                    <p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                      <Receipt className="h-3.5 w-3.5" />
                      Amount: {doc.amount_paid}
                    </p>
                  )}

                  {doc.notes && (
                    <p className="mt-2 whitespace-pre-wrap text-xs text-ink-muted">{doc.notes}</p>
                  )}

                  {doc.ai_extracted_summary && (
                    <div className="mt-2.5 rounded-2xl border border-sage/30 bg-sage-soft/30 p-3 text-xs text-ink">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-sage">
                        Antigravity Summary
                      </p>
                      <p className="mt-1 whitespace-pre-wrap">{doc.ai_extracted_summary}</p>
                    </div>
                  )}
                </div>

                {/* Preview / Open from Google Drive */}
                <div className="mt-3 border-t border-sand/60 pt-3">
                  {loadedUrl ? (
                    <div className="space-y-2">
                      {doc.kind === 'photo' && (
                        <button
                          type="button"
                          onClick={() => setPreviewDoc({ doc, url: loadedUrl })}
                          className="block w-full text-left"
                        >
                          <img
                            src={loadedUrl}
                            alt={doc.title}
                            className="max-h-52 w-full rounded-xl border border-sand bg-linen object-contain"
                          />
                        </button>
                      )}
                      {doc.kind === 'video' && (
                        <video
                          src={loadedUrl}
                          controls
                          playsInline
                          className="max-h-52 w-full rounded-xl bg-black"
                        />
                      )}
                      {doc.kind === 'audio' && (
                        <audio src={loadedUrl} controls className="w-full" />
                      )}
                      <div className="flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc({ doc, url: loadedUrl })}
                          className="inline-flex items-center gap-1 font-semibold text-terracotta hover:underline"
                        >
                          Open Full <ExternalLink className="h-3 w-3" />
                        </button>
                        <a
                          href={loadedUrl}
                          download={doc.file_name}
                          className="font-semibold text-ink-muted hover:text-ink hover:underline"
                        >
                          Download
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => handleLoadPreview(doc)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-sand bg-linen px-3 py-1.5 text-xs font-semibold text-ink hover:bg-oat disabled:opacity-60"
                      >
                        {isLoading ? 'Loading from Drive…' : 'View / Download'}
                      </button>
                      <span className="inline-flex items-center gap-1 text-[10px] text-ink-muted">
                        <Lock className="h-3 w-3 text-sage" />
                        Private in Drive
                      </span>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* MULTI-FILE UPLOAD MODAL */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-sand bg-white p-5 shadow-lifted sm:rounded-3xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-2xl font-semibold text-ink">
                  Upload Pre-Delivery &amp; Medical Files
                </h3>
                <p className="text-xs text-ink-muted">
                  Select one or multiple scans, PDFs, lab reports, hospital forms, or receipts (max
                  25 MB each). Saved privately to your Google Drive.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-full p-2 text-ink-muted hover:bg-oat"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="mt-4 space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-ink">Document Category</label>
                  <select
                    value={docCategory}
                    onChange={(e) => setDocCategory(e.target.value as MedicalDocumentCategory)}
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    {(Object.keys(CATEGORY_META) as MedicalDocumentCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_META[cat].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink">Applies To</label>
                  <select
                    value={docSubject}
                    onChange={(e) => setDocSubject(e.target.value as MedicalDocumentSubject)}
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  >
                    <option value="both">Mother &amp; Baby</option>
                    <option value="mother">Mother</option>
                    <option value="baby">Baby</option>
                    <option value="admin">Hospital / Billing / Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Title (Optional for multi-file)
                  </label>
                  <input
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="e.g., 36-Week Growth Scan / OGTT Lab"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink">Document Date</label>
                  <input
                    type="date"
                    value={docDate}
                    onChange={(e) => setDocDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-ink">
                    Hospital / Lab / Clinic
                  </label>
                  <input
                    type="text"
                    value={docProvider}
                    onChange={(e) => setDocProvider(e.target.value)}
                    placeholder="e.g., Cloudnine / Apollo Diagnostics"
                    className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                  />
                </div>

                {(docCategory === 'receipt_bill' ||
                  docCategory === 'insurance_claim' ||
                  docCategory === 'hospital_pre_reg') && (
                  <div>
                    <label className="block text-xs font-semibold text-ink">
                      Amount Paid (Optional)
                    </label>
                    <input
                      type="text"
                      value={docAmount}
                      onChange={(e) => setDocAmount(e.target.value)}
                      placeholder="e.g., ₹4,500 or $150"
                      className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink">
                  Notes (Optional — e.g., doctor&apos;s verbal remarks)
                </label>
                <textarea
                  rows={2}
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  placeholder="Any context you want Antigravity or family to remember…"
                  className="mt-1 w-full rounded-xl border border-sand bg-linen/50 px-3 py-2 text-xs outline-none focus:border-terracotta"
                />
              </div>

              {/* File Picker */}
              <div className="rounded-2xl border border-sand bg-oat/40 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                  <Paperclip className="h-4 w-4 text-terracotta" />
                  Select Files (Multi-file supported)
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <Camera className="h-3.5 w-3.5 text-terracotta" />
                    Photos / Scans
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleAddFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sand bg-white px-3 py-2 text-xs font-semibold text-ink hover:bg-linen">
                    <FileText className="h-3.5 w-3.5 text-sage" />
                    PDFs / Lab Reports / Any Files
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      onChange={(e) => {
                        handleAddFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>

                {selectedFiles.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {selectedFiles.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-xl border border-sand bg-white px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">{f.name}</p>
                          <p className="text-[11px] text-ink-muted">{formatBytes(f.size)}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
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
                  onClick={() => setUploadOpen(false)}
                  className="rounded-xl border border-sand bg-white px-4 py-2 text-xs font-semibold text-ink hover:bg-oat"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyMsg) || selectedFiles.length === 0}
                  className="rounded-xl bg-terracotta px-5 py-2 text-xs font-semibold text-white hover:bg-terracotta-dark disabled:opacity-60"
                >
                  {busyMsg
                    ? 'Uploading…'
                    : `Upload ${selectedFiles.length || ''} File${selectedFiles.length === 1 ? '' : 's'} to Drive`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP FULLSCREEN FILE PREVIEW LIGHTBOX (no popup / no blank blob tab on Mobile Chrome) */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-sand bg-white shadow-lifted">
            <div className="flex items-center justify-between gap-3 border-b border-sand px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{previewDoc.doc.title}</p>
                <p className="truncate text-[11px] text-ink-muted">
                  {previewDoc.doc.file_name} · {formatBytes(previewDoc.doc.size_bytes)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={previewDoc.url}
                  download={previewDoc.doc.file_name}
                  className="rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink/90"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label="Close preview"
                  className="rounded-full p-2 text-ink-muted hover:bg-oat"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-linen p-4">
              {previewDoc.doc.kind === 'photo' ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.doc.title}
                  className="max-h-[76dvh] w-auto rounded-xl object-contain"
                />
              ) : previewDoc.doc.kind === 'video' ? (
                <video
                  src={previewDoc.url}
                  controls
                  playsInline
                  className="max-h-[76dvh] w-full rounded-xl bg-black"
                />
              ) : previewDoc.doc.kind === 'audio' ? (
                <audio src={previewDoc.url} controls className="w-full max-w-md" />
              ) : previewDoc.doc.mime_type === 'application/pdf' ? (
                <iframe
                  src={previewDoc.url}
                  title={previewDoc.doc.title}
                  className="h-[75dvh] w-full rounded-xl border border-sand bg-white"
                />
              ) : (
                <div className="text-center text-sm text-ink-muted">
                  <p>Inline preview is not available for this file format.</p>
                  <a
                    href={previewDoc.url}
                    download={previewDoc.doc.file_name}
                    className="mt-3 inline-flex rounded-xl bg-terracotta px-4 py-2 text-xs font-semibold text-white"
                  >
                    Download {previewDoc.doc.file_name}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteDoc)}
        title="Delete Medical Document?"
        actionLabel="Delete file from Google Drive"
        targetLabel={pendingDeleteDoc?.title || ''}
        affectedCount={1}
        description={
          pendingDeleteDoc
            ? `Permanently delete "${pendingDeleteDoc.title}" (${pendingDeleteDoc.file_name}) from BabyBaton and Google Drive?`
            : ''
        }
        confirmText="Delete Document"
        destructive
        busy={Boolean(busyMsg)}
        onConfirm={confirmDeleteDocument}
        onCancel={() => setPendingDeleteDoc(null)}
      />
    </div>
  );
};
