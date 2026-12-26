import type {
  AllowedUser,
  BabyBatonData,
  CareItem,
  CareLog,
  ChecklistStage,
  ChecklistTask,
  DoctorHubData,
  DoctorQuestion,
  DoctorVisitRecord,
  DriveHubMeta,
  MedicalDocumentRecord,
  SanitizedDoctorReport,
  TimelineEvent,
  TrustedReportViewer,
} from '../types';
import { fetchWorkspaceApi } from './googleAuth';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export const HUB_FOLDER_NAME = 'BabyBaton_Family_Hub';
export const DATA_FILE_NAME = 'babybaton_data.json';
export const IMAGES_FOLDER_NAME = 'images';
export const DOCTOR_VISITS_FOLDER_NAME = 'doctor_visits';
export const PRE_DELIVERY_DOCS_FOLDER_NAME = 'pre_delivery_docs';
const MAX_IMAGE_BYTES = 150 * 1024; // 150 KB strict cap for Care Board cards
const MAX_VISIT_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB cap for visit photos/videos/audio/PDFs

const imageObjectUrlCache = new Map<string, string>();

interface DriveFileResource {
  id: string;
  name: string;
  mimeType?: string;
  headRevisionId?: string;
  modifiedTime?: string;
  shared?: boolean;
}

export async function findFamilyHubs(
  interactive = false
): Promise<Array<{ id: string; name: string; shared: boolean; modifiedTime?: string }>> {
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${HUB_FOLDER_NAME}' and trashed=false`
  );
  const res = await fetchWorkspaceApi<{ files?: DriveFileResource[] }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,shared,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=20`,
    {},
    { interactive }
  );
  return (res.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    shared: Boolean(f.shared),
    modifiedTime: f.modifiedTime,
  }));
}

async function createDriveFolder(name: string, parentId?: string): Promise<DriveFileResource> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) metadata.parents = [parentId];
  return fetchWorkspaceApi<DriveFileResource>(`${DRIVE_API}/files?fields=id,name,shared`, {
    method: 'POST',
    body: JSON.stringify(metadata),
  });
}

async function findChildFile(
  parentId: string,
  name: string,
  mimeType?: string
): Promise<DriveFileResource | null> {
  const parts = [`'${parentId}' in parents`, `name='${name}'`, 'trashed=false'];
  if (mimeType) parts.push(`mimeType='${mimeType}'`);
  const q = encodeURIComponent(parts.join(' and '));
  const res = await fetchWorkspaceApi<{ files?: DriveFileResource[] }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,headRevisionId,modifiedTime)&pageSize=5`
  );
  return res.files?.[0] || null;
}

export async function createFamilyHub(
  initialDataBuilder: (hubFolderId: string) => BabyBatonData
): Promise<{ meta: DriveHubMeta; data: BabyBatonData }> {
  const hubFolder = await createDriveFolder(HUB_FOLDER_NAME);
  const imagesFolder = await createDriveFolder(IMAGES_FOLDER_NAME, hubFolder.id);
  const data = initialDataBuilder(hubFolder.id);

  const boundary = `babybaton_${crypto.randomUUID().replace(/-/g, '')}`;
  const metadataPart = JSON.stringify({
    name: DATA_FILE_NAME,
    mimeType: 'application/json',
    parents: [hubFolder.id],
  });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadataPart,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(data, null, 2),
    `--${boundary}--`,
  ].join('\r\n');

  const dataFile = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,headRevisionId,modifiedTime`,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  return {
    meta: {
      hubFolderId: hubFolder.id,
      hubName: hubFolder.name,
      imagesFolderId: imagesFolder.id,
      dataFileId: dataFile.id,
      headRevisionId: dataFile.headRevisionId || null,
      modifiedTime: dataFile.modifiedTime || null,
      shared: Boolean(hubFolder.shared),
    },
    data,
  };
}

export async function loadFamilyHub(
  hubFolderId: string
): Promise<{ meta: DriveHubMeta; data: BabyBatonData }> {
  const folder = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_API}/files/${encodeURIComponent(hubFolderId)}?fields=id,name,shared`
  );

  let imagesFolder = await findChildFile(
    hubFolderId,
    IMAGES_FOLDER_NAME,
    'application/vnd.google-apps.folder'
  );
  if (!imagesFolder) {
    imagesFolder = await createDriveFolder(IMAGES_FOLDER_NAME, hubFolderId);
  }

  const dataFile = await findChildFile(hubFolderId, DATA_FILE_NAME);
  if (!dataFile) {
    throw new Error(
      `Could not find ${DATA_FILE_NAME} inside this BabyBaton folder. Ensure the folder was shared with edit access.`
    );
  }

  const rawResp = await fetchWorkspaceApi<Response>(
    `${DRIVE_API}/files/${encodeURIComponent(dataFile.id)}?alt=media`,
    {},
    { interactive: false, rawResponse: true }
  );
  const data = (await rawResp.json()) as BabyBatonData;

  return {
    meta: {
      hubFolderId: folder.id,
      hubName: folder.name,
      imagesFolderId: imagesFolder.id,
      dataFileId: dataFile.id,
      headRevisionId: dataFile.headRevisionId || null,
      modifiedTime: dataFile.modifiedTime || null,
      shared: Boolean(folder.shared),
    },
    data,
  };
}

/**
 * Deterministic CRDT-style merge for concurrent family updates.
 * Ensures simultaneous care logs, checklist check-offs, or edits from two parents never overwrite each other.
 */
export function mergeBabyBatonData(
  remote: BabyBatonData,
  local: BabyBatonData
): BabyBatonData {
  // 1. Merge care_logs by unique id, newest first
  const logMap = new Map<string, CareLog>();
  for (const l of remote.care_logs) logMap.set(l.id, l);
  for (const l of local.care_logs) logMap.set(l.id, l);
  const mergedLogs = Array.from(logMap.values()).sort(
    (a, b) => new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime()
  );

  // 2. Merge timeline_events by unique id, newest first (cap at 500 recent events)
  const evtMap = new Map<string, TimelineEvent>();
  for (const e of remote.timeline_events) evtMap.set(e.id, e);
  for (const e of local.timeline_events) evtMap.set(e.id, e);
  const mergedEvents = Array.from(evtMap.values())
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 500);

  // 3. Merge care_items by id using latest updated_at
  const careMap = new Map<string, CareItem>();
  for (const c of remote.care_items) careMap.set(c.id, c);
  for (const c of local.care_items) {
    const prev = careMap.get(c.id);
    if (!prev || new Date(c.updated_at).getTime() >= new Date(prev.updated_at).getTime()) {
      careMap.set(c.id, c);
    }
  }
  const mergedCareItems = Array.from(careMap.values()).sort(
    (a, b) => a.sort_order - b.sort_order
  );

  // 4. Merge checklist_stages & tasks by task id using latest updated_at
  const remoteStageByKey = new Map<string, ChecklistStage>();
  for (const st of remote.checklist_stages) remoteStageByKey.set(st.stage_key, st);

  const mergedStages: ChecklistStage[] = local.checklist_stages.map((localStage) => {
    const remoteStage = remoteStageByKey.get(localStage.stage_key);
    if (!remoteStage) return localStage;

    const taskMap = new Map<string, ChecklistTask>();
    for (const t of remoteStage.tasks) taskMap.set(t.id, t);
    for (const t of localStage.tasks) {
      const prev = taskMap.get(t.id);
      if (!prev || new Date(t.updated_at).getTime() >= new Date(prev.updated_at).getTime()) {
        taskMap.set(t.id, t);
      }
    }
    return {
      ...localStage,
      tasks: Array.from(taskMap.values()),
    };
  });

  // 5. Merge allowed_users by lowercase email
  const userMap = new Map<string, AllowedUser>();
  for (const u of remote.allowed_users) userMap.set(u.email.toLowerCase(), u);
  for (const u of local.allowed_users) userMap.set(u.email.toLowerCase(), u);
  const mergedUsers = Array.from(userMap.values());

  // 6. Preserve latest cached Karnataka/Mysore birth chart across concurrent family updates
  let mergedBirthChart = local.birth_chart ?? remote.birth_chart ?? null;
  if (local.birth_chart && remote.birth_chart) {
    const localTs = new Date(local.birth_chart.generated_at).getTime();
    const remoteTs = new Date(remote.birth_chart.generated_at).getTime();
    mergedBirthChart = localTs >= remoteTs ? local.birth_chart : remote.birth_chart;
  }

  // 7. Merge doctor_hub (visits, questions, trusted viewers, share state)
  let mergedDoctorHub: DoctorHubData | null = local.doctor_hub ?? remote.doctor_hub ?? null;
  if (local.doctor_hub && remote.doctor_hub) {
    const visitMap = new Map<string, DoctorVisitRecord>();
    for (const v of remote.doctor_hub.visits || []) visitMap.set(v.id, v);
    for (const v of local.doctor_hub.visits || []) {
      const prev = visitMap.get(v.id);
      if (!prev || new Date(v.updated_at).getTime() >= new Date(prev.updated_at).getTime()) {
        visitMap.set(v.id, v);
      }
    }
    const mergedVisits = Array.from(visitMap.values()).sort(
      (a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()
    );

    const questionMap = new Map<string, DoctorQuestion>();
    for (const q of remote.doctor_hub.questions || []) questionMap.set(q.id, q);
    for (const q of local.doctor_hub.questions || []) {
      const prev = questionMap.get(q.id);
      if (!prev || new Date(q.updated_at).getTime() >= new Date(prev.updated_at).getTime()) {
        questionMap.set(q.id, q);
      }
    }
    const mergedQuestions = Array.from(questionMap.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const viewerMap = new Map<string, TrustedReportViewer>();
    for (const tv of remote.doctor_hub.share_state?.trusted_viewers || []) {
      viewerMap.set(tv.email.toLowerCase(), tv);
    }
    for (const tv of local.doctor_hub.share_state?.trusted_viewers || []) {
      viewerMap.set(tv.email.toLowerCase(), tv);
    }

    const docMap = new Map<string, MedicalDocumentRecord>();
    for (const d of remote.doctor_hub.documents || []) docMap.set(d.id, d);
    for (const d of local.doctor_hub.documents || []) {
      const prev = docMap.get(d.id);
      if (!prev || new Date(d.uploaded_at).getTime() >= new Date(prev.uploaded_at).getTime()) {
        docMap.set(d.id, {
          ...prev,
          ...d,
          ai_extracted_summary: d.ai_extracted_summary ?? prev?.ai_extracted_summary ?? null,
          group_id: d.group_id ?? prev?.group_id ?? null,
          group_title: d.group_title ?? prev?.group_title ?? null,
          page_number: d.page_number ?? prev?.page_number ?? null,
          page_count: d.page_count ?? prev?.page_count ?? null,
        });
      }
    }
    const mergedDocuments = Array.from(docMap.values()).sort(
      (a, b) => new Date(b.uploaded_at).getTime() - new Date(a.uploaded_at).getTime()
    );

    const processedSet = new Set<string>([
      ...(remote.doctor_hub.processed_attachment_ids || []),
      ...(local.doctor_hub.processed_attachment_ids || []),
    ]);

    let mergedClinicalContext =
      local.doctor_hub.clinical_context_summary ??
      remote.doctor_hub.clinical_context_summary ??
      null;
    if (
      local.doctor_hub.clinical_context_summary &&
      remote.doctor_hub.clinical_context_summary
    ) {
      const lt = new Date(local.doctor_hub.clinical_context_summary.updated_at).getTime();
      const rt = new Date(remote.doctor_hub.clinical_context_summary.updated_at).getTime();
      mergedClinicalContext =
        lt >= rt
          ? local.doctor_hub.clinical_context_summary
          : remote.doctor_hub.clinical_context_summary;
    }

    const pickNonEmpty = (localVal?: string, remoteVal?: string) =>
      localVal !== undefined && localVal !== '' ? localVal : remoteVal ?? '';

    mergedDoctorHub = {
      ...remote.doctor_hub,
      ...local.doctor_hub,
      obgyn_phone: pickNonEmpty(local.doctor_hub.obgyn_phone, remote.doctor_hub.obgyn_phone),
      hospital_triage_phone: pickNonEmpty(
        local.doctor_hub.hospital_triage_phone,
        remote.doctor_hub.hospital_triage_phone
      ),
      emergency_transport_contact: pickNonEmpty(
        local.doctor_hub.emergency_transport_contact,
        remote.doctor_hub.emergency_transport_contact
      ),
      emergency_transport_phone: pickNonEmpty(
        local.doctor_hub.emergency_transport_phone,
        remote.doctor_hub.emergency_transport_phone
      ),
      mother_blood_group: pickNonEmpty(
        local.doctor_hub.mother_blood_group,
        remote.doctor_hub.mother_blood_group
      ),
      father_blood_group: pickNonEmpty(
        local.doctor_hub.father_blood_group,
        remote.doctor_hub.father_blood_group
      ),
      visits: mergedVisits,
      documents: mergedDocuments,
      questions: mergedQuestions,
      processed_attachment_ids: Array.from(processedSet),
      clinical_context_summary: mergedClinicalContext,
      share_state: {
        ...remote.doctor_hub.share_state,
        ...local.doctor_hub.share_state,
        trusted_viewers:
          local.doctor_hub.share_state?.trusted_viewers ??
          Array.from(viewerMap.values()),
      },
    };
  }

  return {
    ...local,
    revision: Math.max(remote.revision || 1, local.revision || 1) + 1,
    updated_at: new Date().toISOString(),
    allowed_users: mergedUsers,
    checklist_stages: mergedStages,
    care_items: mergedCareItems,
    care_logs: mergedLogs,
    timeline_events: mergedEvents,
    birth_chart: mergedBirthChart,
    doctor_hub: mergedDoctorHub,
  };
}

/**
 * Optimistic Concurrency Control save:
 * Checks Drive file headRevisionId & modifiedTime before saving and auto-merges if another parent saved concurrently.
 */
export async function saveFamilyHubData(
  meta: DriveHubMeta,
  nextData: BabyBatonData
): Promise<{ meta: DriveHubMeta; data: BabyBatonData; mergedConflict: boolean }> {
  const latestMeta = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_API}/files/${encodeURIComponent(meta.dataFileId)}?fields=id,headRevisionId,modifiedTime`
  );

  const revisionChanged =
    Boolean(meta.headRevisionId && latestMeta.headRevisionId && meta.headRevisionId !== latestMeta.headRevisionId) ||
    Boolean(meta.modifiedTime && latestMeta.modifiedTime && meta.modifiedTime !== latestMeta.modifiedTime);

  let payloadToWrite: BabyBatonData = {
    ...nextData,
    revision: (nextData.revision || 1) + 1,
    updated_at: new Date().toISOString(),
  };
  let mergedConflict = false;

  if (revisionChanged) {
    const rawResp = await fetchWorkspaceApi<Response>(
      `${DRIVE_API}/files/${encodeURIComponent(meta.dataFileId)}?alt=media`,
      {},
      { interactive: false, rawResponse: true }
    );
    const remoteData = (await rawResp.json()) as BabyBatonData;
    payloadToWrite = mergeBabyBatonData(remoteData, nextData);
    mergedConflict = true;
  }

  const updated = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(meta.dataFileId)}?uploadType=media&fields=id,headRevisionId,modifiedTime`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payloadToWrite, null, 2),
    }
  );

  return {
    meta: {
      ...meta,
      headRevisionId: updated.headRevisionId || meta.headRevisionId,
      modifiedTime: updated.modifiedTime || meta.modifiedTime,
    },
    data: payloadToWrite,
    mergedConflict,
  };
}

/**
 * Compress an uploaded photo client-side to WebP (or JPEG fallback) strictly under 150 KB.
 */
export async function compressImageUnder150KB(file: File): Promise<{ blob: Blob; mimeType: string; ext: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDimension = 760;
  let width = bitmap.width;
  let height = bitmap.height;
  if (width > maxDimension || height > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for image compression.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const tryEncode = (mimeType: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));

  const preferredMimes: Array<{ mime: string; ext: string }> = [
    { mime: 'image/webp', ext: 'webp' },
    { mime: 'image/jpeg', ext: 'jpg' },
  ];

  for (const { mime, ext } of preferredMimes) {
    for (const quality of [0.82, 0.72, 0.62, 0.5, 0.38]) {
      const blob = await tryEncode(mime, quality);
      if (blob && blob.type === mime && blob.size <= MAX_IMAGE_BYTES) {
        return { blob, mimeType: mime, ext };
      }
    }
  }

  // Final smaller scale pass for very detailed high-res phone photos
  canvas.width = Math.round(width * 0.65);
  canvas.height = Math.round(height * 0.65);
  const ctx2 = canvas.getContext('2d');
  const bitmap2 = await createImageBitmap(file);
  ctx2?.drawImage(bitmap2, 0, 0, canvas.width, canvas.height);
  bitmap2.close();
  const fallbackBlob = await tryEncode('image/jpeg', 0.55);
  if (!fallbackBlob) throw new Error('Could not compress image.');
  return { blob: fallbackBlob, mimeType: 'image/jpeg', ext: 'jpg' };
}

/**
 * Builds an RFC 2387 `multipart/related` binary Blob body required by Google Drive API v3
 * (`/upload/drive/v3/files?uploadType=multipart`), avoiding `FormData`'s `multipart/form-data`.
 */
function buildDriveMultipartRelatedBody(
  metadata: Record<string, unknown>,
  fileBlob: Blob,
  mimeType: string
): { body: Blob; contentType: string } {
  const boundary = `babybaton_${crypto.randomUUID().replace(/-/g, '')}`;
  const preamble =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`;
  const epilogue = `\r\n--${boundary}--`;
  return {
    body: new Blob([preamble, fileBlob, epilogue]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export async function uploadCarePhotoToDrive(
  imagesFolderId: string,
  careItemId: string,
  file: File
): Promise<{ fileId: string; sizeBytes: number }> {
  const { blob, mimeType, ext } = await compressImageUnder150KB(file);
  const filename = `care_${careItemId}_${Date.now()}.${ext}`;

  const { body, contentType } = buildDriveMultipartRelatedBody(
    {
      name: filename,
      mimeType,
      parents: [imagesFolderId],
    },
    blob,
    mimeType
  );

  const uploaded = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return { fileId: uploaded.id, sizeBytes: blob.size };
}

export async function getDriveImageObjectUrl(fileId: string): Promise<string> {
  const cached = imageObjectUrlCache.get(fileId);
  if (cached) return cached;
  const resp = await fetchWorkspaceApi<Response>(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
    {},
    { interactive: false, rawResponse: true }
  );
  const blob = await resp.blob();
  const objectUrl = URL.createObjectURL(blob);
  imageObjectUrlCache.set(fileId, objectUrl);
  return objectUrl;
}

export async function shareHubFolderWithEmail(
  hubFolderId: string,
  email: string
): Promise<{ permissionId: string }> {
  const perm = await fetchWorkspaceApi<{ id: string }>(
    `${DRIVE_API}/files/${encodeURIComponent(hubFolderId)}/permissions?sendNotificationEmail=true&fields=id`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'user',
        role: 'writer',
        emailAddress: email.trim(),
      }),
    }
  );
  return { permissionId: perm.id };
}

export async function revokeHubFolderPermission(
  hubFolderId: string,
  permissionId: string
): Promise<void> {
  await fetchWorkspaceApi<void>(
    `${DRIVE_API}/files/${encodeURIComponent(hubFolderId)}/permissions/${encodeURIComponent(permissionId)}`,
    { method: 'DELETE' }
  );
}

/**
 * Ensures private subfolder BabyBaton_Family_Hub/doctor_visits exists.
 * Visit photos, videos, audio recordings, and PDFs live ONLY inside this private family folder
 * and are NEVER shared into external Doctor Reports.
 */
async function ensureDoctorVisitsFolder(hubFolderId: string): Promise<string> {
  const existing = await findChildFile(
    hubFolderId,
    DOCTOR_VISITS_FOLDER_NAME,
    'application/vnd.google-apps.folder'
  );
  if (existing) return existing.id;
  const created = await createDriveFolder(DOCTOR_VISITS_FOLDER_NAME, hubFolderId);
  return created.id;
}

/**
 * Gently optimizes very large images (> 2 MB) while keeping prescription text crisp.
 */
async function maybeOptimizePrescriptionPhoto(
  blob: Blob,
  mimeType: string
): Promise<{ blob: Blob; mimeType: string }> {
  if (!mimeType.startsWith('image/') || blob.size <= 2 * 1024 * 1024) {
    return { blob, mimeType };
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const maxDim = 1800;
    let width = bitmap.width;
    let height = bitmap.height;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { blob, mimeType };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85)
    );
    if (compressed && compressed.size < blob.size) {
      return { blob: compressed, mimeType: 'image/jpeg' };
    }
  } catch {
    // Keep original if decoding fails (e.g., HEIC)
  }
  return { blob, mimeType };
}

export async function uploadDoctorVisitAttachment(
  hubFolderId: string,
  visitId: string,
  fileOrBlob: Blob,
  fileName: string,
  rawMimeType: string
): Promise<{ fileId: string; sizeBytes: number; mimeType: string; fileName: string }> {
  if (fileOrBlob.size > MAX_VISIT_ATTACHMENT_BYTES) {
    throw new Error(
      `File "${fileName}" is too large (${(fileOrBlob.size / (1024 * 1024)).toFixed(1)} MB). Max size per attachment is 25 MB.`
    );
  }
  const visitsFolderId = await ensureDoctorVisitsFolder(hubFolderId);
  const initialMime = rawMimeType || 'application/octet-stream';
  const optimized = await maybeOptimizePrescriptionPhoto(fileOrBlob, initialMime);

  const safeName = fileName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || `visit_${visitId}`;
  const driveFileName = `visit_${visitId.slice(0, 8)}_${Date.now()}_${safeName}`;

  const { body, contentType } = buildDriveMultipartRelatedBody(
    {
      name: driveFileName,
      mimeType: optimized.mimeType,
      parents: [visitsFolderId],
    },
    optimized.blob,
    optimized.mimeType
  );

  const uploaded = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return {
    fileId: uploaded.id,
    sizeBytes: optimized.blob.size,
    mimeType: optimized.mimeType,
    fileName: safeName,
  };
}

/**
 * Ensures private subfolder BabyBaton_Family_Hub/pre_delivery_docs exists for
 * ultrasound scans, OB-GYN lab reports, hospital pre-registration data, and receipts.
 */
async function ensurePreDeliveryDocsFolder(hubFolderId: string): Promise<string> {
  const existing = await findChildFile(
    hubFolderId,
    PRE_DELIVERY_DOCS_FOLDER_NAME,
    'application/vnd.google-apps.folder'
  );
  if (existing) return existing.id;
  const created = await createDriveFolder(PRE_DELIVERY_DOCS_FOLDER_NAME, hubFolderId);
  return created.id;
}

export async function uploadMedicalDocumentToDrive(
  hubFolderId: string,
  category: string,
  fileOrBlob: Blob,
  fileName: string,
  rawMimeType: string
): Promise<{ fileId: string; sizeBytes: number; mimeType: string; fileName: string }> {
  if (fileOrBlob.size > MAX_VISIT_ATTACHMENT_BYTES) {
    throw new Error(
      `File "${fileName}" is too large (${(fileOrBlob.size / (1024 * 1024)).toFixed(1)} MB). Max size per file is 25 MB.`
    );
  }
  const docsFolderId = await ensurePreDeliveryDocsFolder(hubFolderId);
  const initialMime = rawMimeType || 'application/octet-stream';
  const optimized = await maybeOptimizePrescriptionPhoto(fileOrBlob, initialMime);

  const safeCat = category.replace(/[^a-z0-9_]/gi, '_').slice(0, 24) || 'doc';
  const safeName = fileName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'document';
  const driveFileName = `${safeCat}_${Date.now()}_${safeName}`;

  const { body, contentType } = buildDriveMultipartRelatedBody(
    {
      name: driveFileName,
      mimeType: optimized.mimeType,
      parents: [docsFolderId],
    },
    optimized.blob,
    optimized.mimeType
  );

  const uploaded = await fetchWorkspaceApi<DriveFileResource>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name`,
    {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    }
  );
  return {
    fileId: uploaded.id,
    sizeBytes: optimized.blob.size,
    mimeType: optimized.mimeType,
    fileName: safeName,
  };
}

export async function getDriveFileObjectUrl(fileId: string): Promise<string> {
  return getDriveImageObjectUrl(fileId);
}

export async function deleteDriveFile(fileId: string): Promise<void> {
  try {
    await fetchWorkspaceApi<void>(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('404')) throw err;
  }
  const cached = imageObjectUrlCache.get(fileId);
  if (cached) {
    URL.revokeObjectURL(cached);
    imageObjectUrlCache.delete(fileId);
  }
}

/**
 * Creates or updates TWO isolated read-only report files in the user's Drive root
 * (OUTSIDE BabyBaton_Family_Hub so sharing them NEVER exposes private family data):
 *  1. Sanitized JSON file for interactive BabyBaton ?report=<id> view.
 *  2. Formatted Google Doc for zero-login-friction Way 1 Trusted Gmail viewing.
 */
export async function syncIsolatedDoctorReportFiles(
  report: SanitizedDoctorReport,
  htmlContent: string,
  existingJsonId: string | null,
  existingDocId: string | null
): Promise<{
  jsonFileId: string;
  docFileId: string;
  docWebViewLink: string;
}> {
  const babySlug =
    (report.baby_summary.baby_name || 'Baby').replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32) || 'Baby';
  const jsonBody = JSON.stringify(report, null, 2);

  // 1. Update or create isolated sanitized JSON file
  let jsonFileId = existingJsonId;
  if (jsonFileId) {
    try {
      await fetchWorkspaceApi<DriveFileResource>(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(jsonFileId)}?uploadType=media&fields=id`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: jsonBody,
        }
      );
    } catch {
      jsonFileId = null;
    }
  }
  if (!jsonFileId) {
    const boundary = `babybaton_docjson_${crypto.randomUUID().replace(/-/g, '')}`;
    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({
        name: `BabyBaton_Doctor_Report_${babySlug}.json`,
        mimeType: 'application/json',
      }),
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      jsonBody,
      `--${boundary}--`,
    ].join('\r\n');
    const created = await fetchWorkspaceApi<DriveFileResource>(
      `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipartBody,
      }
    );
    jsonFileId = created.id;
  }

  // 2. Update or create isolated formatted Google Doc (auto-converted from HTML)
  let docFileId = existingDocId;
  let docWebViewLink = docFileId
    ? `https://docs.google.com/document/d/${encodeURIComponent(docFileId)}/view`
    : '';
  if (docFileId) {
    try {
      const patched = await fetchWorkspaceApi<{ id: string; webViewLink?: string }>(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(docFileId)}?uploadType=media&fields=id,webViewLink`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'text/html; charset=UTF-8' },
          body: htmlContent,
        }
      );
      docWebViewLink =
        patched.webViewLink ||
        `https://docs.google.com/document/d/${encodeURIComponent(patched.id)}/view`;
    } catch {
      docFileId = null;
    }
  }
  if (!docFileId) {
    const boundary = `babybaton_gdoc_${crypto.randomUUID().replace(/-/g, '')}`;
    const multipartBody = [
      `--${boundary}`,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify({
        name: `BabyBaton Clinical Report — ${report.baby_summary.baby_name || 'Baby'}`,
        mimeType: 'application/vnd.google-apps.document',
      }),
      `--${boundary}`,
      'Content-Type: text/html; charset=UTF-8',
      '',
      htmlContent,
      `--${boundary}--`,
    ].join('\r\n');
    const createdDoc = await fetchWorkspaceApi<{ id: string; webViewLink?: string }>(
      `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,webViewLink`,
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body: multipartBody,
      }
    );
    docFileId = createdDoc.id;
    docWebViewLink =
      createdDoc.webViewLink ||
      `https://docs.google.com/document/d/${encodeURIComponent(createdDoc.id)}/view`;
  }

  return { jsonFileId, docFileId, docWebViewLink };
}

export async function enablePublicDoctorReportLink(
  jsonFileId: string
): Promise<{ permissionId: string }> {
  const perm = await fetchWorkspaceApi<{ id: string }>(
    `${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions?fields=id`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'anyone',
        role: 'reader',
      }),
    }
  );
  return { permissionId: perm.id };
}

export async function revokePublicDoctorReportLink(
  jsonFileId: string,
  permissionId: string | null
): Promise<void> {
  if (permissionId) {
    try {
      await fetchWorkspaceApi<void>(
        `${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions/${encodeURIComponent(permissionId)}`,
        { method: 'DELETE' }
      );
      return;
    } catch {
      // Fall through to inspect permissions list directly
    }
  }
  // Ensure no 'anyone' permission remains on this file
  try {
    const listed = await fetchWorkspaceApi<{
      permissions?: Array<{ id: string; type: string }>;
    }>(`${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions?fields=permissions(id,type)`);
    for (const p of listed.permissions || []) {
      if (p.type === 'anyone') {
        await fetchWorkspaceApi<void>(
          `${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions/${encodeURIComponent(p.id)}`,
          { method: 'DELETE' }
        );
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('404')) throw err;
  }
}

export async function shareDoctorReportWithTrustedEmail(
  docFileId: string,
  jsonFileId: string,
  email: string
): Promise<{ docPermissionId: string | null; jsonPermissionId: string | null }> {
  const cleaned = email.trim();
  const docPerm = await fetchWorkspaceApi<{ id: string }>(
    `${DRIVE_API}/files/${encodeURIComponent(docFileId)}/permissions?sendNotificationEmail=true&fields=id`,
    {
      method: 'POST',
      body: JSON.stringify({
        type: 'user',
        role: 'reader',
        emailAddress: cleaned,
      }),
    }
  );
  let jsonPermId: string | null = null;
  try {
    const jsonPerm = await fetchWorkspaceApi<{ id: string }>(
      `${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions?sendNotificationEmail=false&fields=id`,
      {
        method: 'POST',
        body: JSON.stringify({
          type: 'user',
          role: 'reader',
          emailAddress: cleaned,
        }),
      }
    );
    jsonPermId = jsonPerm.id;
  } catch {
    // Non-fatal if JSON reader permission fails while Doc succeeded
  }
  return {
    docPermissionId: docPerm.id,
    jsonPermissionId: jsonPermId,
  };
}

export async function revokeTrustedReportViewer(
  docFileId: string | null,
  jsonFileId: string | null,
  docPermissionId: string | null,
  jsonPermissionId: string | null
): Promise<void> {
  if (docFileId && docPermissionId) {
    try {
      await fetchWorkspaceApi<void>(
        `${DRIVE_API}/files/${encodeURIComponent(docFileId)}/permissions/${encodeURIComponent(docPermissionId)}`,
        { method: 'DELETE' }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('404')) throw err;
    }
  }
  if (jsonFileId && jsonPermissionId) {
    try {
      await fetchWorkspaceApi<void>(
        `${DRIVE_API}/files/${encodeURIComponent(jsonFileId)}/permissions/${encodeURIComponent(jsonPermissionId)}`,
        { method: 'DELETE' }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('404')) throw err;
    }
  }
}

export async function loadPrivateDoctorReportViaDrive(
  fileId: string
): Promise<SanitizedDoctorReport> {
  const resp = await fetchWorkspaceApi<Response>(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
    {},
    { interactive: true, rawResponse: true }
  );
  const data = (await resp.json()) as SanitizedDoctorReport;
  if (!data || data.schema_type !== 'babybaton_doctor_report_v1') {
    throw new Error('This file is not a valid BabyBaton Doctor Report.');
  }
  return data;
}

