import type {
  DoctorHubData,
  MedicalDocumentCategory,
  MedicalDocumentRecord,
} from '../types';

export interface DocumentBundle {
  bundleId: string;
  title: string;
  category: MedicalDocumentCategory;
  documentDate: string;
  providerOrHospital: string;
  docs: MedicalDocumentRecord[];
  totalBytes: number;
  analyzedCount: number;
  isMultiPage: boolean;
}

export interface CurrencyTotal {
  currency: 'INR' | 'USD' | 'EUR' | 'GBP' | 'OTHER';
  symbol: string;
  total: number;
  count: number;
}

export interface GestationalStatus {
  daysUntilDue: number;
  weeks: number;
  days: number;
  termLabel: string;
}

export interface ReadinessItem {
  key: string;
  label: string;
  done: boolean;
  detail: string;
  uploadCategory?: MedicalDocumentCategory;
  actionType?: 'upload' | 'blood_group' | 'contacts';
}

const PAGE_TITLE_RE = /^(.+?)\s*\(Page\s+(\d+)\s+of\s+(\d+)\)(?:\s*[—-]\s*(.+))?$/i;

export function extractPageInfo(doc: MedicalDocumentRecord): {
  baseTitle: string;
  pageNumber: number | null;
  pageCount: number | null;
} {
  if (doc.group_title) {
    return {
      baseTitle: doc.group_title.trim(),
      pageNumber: doc.page_number ?? null,
      pageCount: doc.page_count ?? null,
    };
  }
  const m = PAGE_TITLE_RE.exec((doc.title || '').trim());
  if (m) {
    return {
      baseTitle: m[1].trim(),
      pageNumber: Number(m[2]),
      pageCount: Number(m[3]),
    };
  }
  return {
    baseTitle: (doc.title || '').trim(),
    pageNumber: doc.page_number ?? null,
    pageCount: doc.page_count ?? null,
  };
}

/**
 * Groups multi-page document uploads (explicit group_id OR same report uploaded in a batch)
 * into collapsible Report Bundles while keeping single-page uploads as standalone items.
 */
export function groupMedicalDocuments(
  docs: MedicalDocumentRecord[],
  processedSet: Set<string>
): DocumentBundle[] {
  const buckets = new Map<string, MedicalDocumentRecord[]>();

  for (const doc of docs) {
    const pageInfo = extractPageInfo(doc);
    let key: string;

    if (doc.group_id) {
      key = `gid:${doc.group_id}`;
    } else if (pageInfo.pageCount && pageInfo.pageCount > 1) {
      key = `paged:${doc.category}|${doc.document_date}|${(doc.provider_or_hospital || '').trim().toLowerCase()}|${pageInfo.baseTitle.toLowerCase()}`;
    } else {
      // Group batch uploads of the same category/date/provider uploaded within the same 10-minute window
      const uploadedMs = new Date(doc.uploaded_at).getTime();
      const tenMinBucket = Number.isFinite(uploadedMs) ? Math.floor(uploadedMs / 600_000) : 0;
      key = `batch:${doc.category}|${doc.document_date}|${(doc.provider_or_hospital || '').trim().toLowerCase()}|${tenMinBucket}`;
    }

    const list = buckets.get(key) || [];
    list.push(doc);
    buckets.set(key, list);
  }

  const bundles: DocumentBundle[] = [];

  for (const [bundleKey, groupDocs] of buckets.entries()) {
    const sorted = [...groupDocs].sort((a, b) => {
      const pa = extractPageInfo(a).pageNumber;
      const pb = extractPageInfo(b).pageNumber;
      if (pa != null && pb != null && pa !== pb) return pa - pb;
      return new Date(a.uploaded_at).getTime() - new Date(b.uploaded_at).getTime();
    });

    const first = sorted[0];
    const firstInfo = extractPageInfo(first);
    const totalBytes = sorted.reduce((acc, d) => acc + (d.size_bytes || 0), 0);
    const analyzedCount = sorted.filter((d) => processedSet.has(d.drive_file_id)).length;
    const isMultiPage = sorted.length > 1;

    let title = first.title;
    if (isMultiPage) {
      if (first.group_title) {
        title = first.group_title;
      } else if (firstInfo.pageCount && firstInfo.pageCount > 1) {
        title = firstInfo.baseTitle;
      } else if (first.provider_or_hospital) {
        title = `${first.provider_or_hospital} (${sorted.length} files)`;
      }
    }

    bundles.push({
      bundleId: bundleKey,
      title,
      category: first.category,
      documentDate: first.document_date,
      providerOrHospital: first.provider_or_hospital,
      docs: sorted,
      totalBytes,
      analyzedCount,
      isMultiPage,
    });
  }

  return bundles.sort((a, b) => {
    const da = b.documentDate.localeCompare(a.documentDate);
    if (da !== 0) return da;
    const ta = Math.max(...a.docs.map((d) => new Date(d.uploaded_at).getTime() || 0));
    const tb = Math.max(...b.docs.map((d) => new Date(d.uploaded_at).getTime() || 0));
    return tb - ta;
  });
}

export function parseCurrencyAmount(
  raw: string | undefined,
  defaultCountry = ''
): { currency: CurrencyTotal['currency']; symbol: string; value: number } | null {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim();
  const numMatch = text.replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  if (!numMatch) return null;
  const value = Number(numMatch[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  const upper = text.toUpperCase();
  if (text.includes('₹') || upper.includes('INR') || /\bRS\.?\b/.test(upper)) {
    return { currency: 'INR', symbol: '₹', value };
  }
  if (text.includes('$') || upper.includes('USD')) {
    return { currency: 'USD', symbol: '$', value };
  }
  if (text.includes('€') || upper.includes('EUR')) {
    return { currency: 'EUR', symbol: '€', value };
  }
  if (text.includes('£') || upper.includes('GBP')) {
    return { currency: 'GBP', symbol: '£', value };
  }
  if (defaultCountry.toLowerCase().includes('india')) {
    return { currency: 'INR', symbol: '₹', value };
  }
  return { currency: 'OTHER', symbol: '', value };
}

export function formatCurrencyTotal(item: CurrencyTotal): string {
  if (item.currency === 'INR') {
    return `₹${Math.round(item.total).toLocaleString('en-IN')}`;
  }
  if (item.currency === 'USD') {
    return `$${item.total.toLocaleString('en-US', {
      minimumFractionDigits: item.total % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `${item.symbol}${item.total.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function computeReceiptTotals(
  docs: MedicalDocumentRecord[],
  defaultCountry = ''
): { totals: CurrencyTotal[]; billDocs: MedicalDocumentRecord[] } {
  const billDocs = docs.filter(
    (d) =>
      Boolean(d.amount_paid && d.amount_paid.trim()) ||
      d.category === 'receipt_bill' ||
      d.category === 'insurance_claim'
  );
  const map = new Map<CurrencyTotal['currency'], CurrencyTotal>();

  for (const doc of billDocs) {
    const parsed = parseCurrencyAmount(doc.amount_paid, defaultCountry);
    if (!parsed) continue;
    const existing = map.get(parsed.currency);
    if (existing) {
      existing.total += parsed.value;
      existing.count += 1;
    } else {
      map.set(parsed.currency, {
        currency: parsed.currency,
        symbol: parsed.symbol,
        total: parsed.value,
        count: 1,
      });
    }
  }

  return {
    totals: Array.from(map.values()),
    billDocs,
  };
}

export function buildReceiptsCsv(docs: MedicalDocumentRecord[]): string {
  const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const headers = ['Date', 'Title', 'Category', 'Provider / Hospital', 'Amount Paid', 'File Name', 'Notes'];
  const rows = docs.map((d) =>
    [
      d.document_date,
      d.title,
      d.category,
      d.provider_or_hospital,
      d.amount_paid || '',
      d.file_name,
      d.notes || '',
    ]
      .map(esc)
      .join(',')
  );
  return [headers.join(','), ...rows].join('\n');
}

export function computeGestationalStatus(
  dueDateStr: string,
  isBabyBorn: boolean
): GestationalStatus | null {
  if (isBabyBorn || !dueDateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDateStr.trim());
  if (!m) return null;
  const due = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  const gestationalDays = 280 - daysUntilDue;
  if (gestationalDays < 0 || gestationalDays > 308) return null;

  const weeks = Math.floor(gestationalDays / 7);
  const days = gestationalDays % 7;

  let termLabel = 'Pregnancy';
  if (weeks >= 41) termLabel = 'Late Term';
  else if (weeks >= 39) termLabel = 'Full Term';
  else if (weeks >= 37) termLabel = 'Early Term';
  else if (weeks >= 28) termLabel = '3rd Trimester';
  else if (weeks >= 14) termLabel = '2nd Trimester';
  else termLabel = '1st Trimester';

  return { daysUntilDue, weeks, days, termLabel };
}

export function interpretMaternalBloodGroup(bloodGroup?: string): {
  normalized: string;
  isRhPositive: boolean | null;
  badgeText: string;
} {
  const cleaned = (bloodGroup || '').trim().toUpperCase();
  if (!cleaned) {
    return { normalized: '', isRhPositive: null, badgeText: 'Not recorded' };
  }
  if (cleaned.endsWith('+') || cleaned.includes('POS')) {
    return {
      normalized: cleaned,
      isRhPositive: true,
      badgeText: 'RhD+ Mother · Anti-D not needed',
    };
  }
  if (cleaned.endsWith('-') || cleaned.includes('NEG')) {
    return {
      normalized: cleaned,
      isRhPositive: false,
      badgeText: 'RhD− Mother · Confirm Anti-D plan',
    };
  }
  return { normalized: cleaned, isRhPositive: null, badgeText: cleaned };
}

export function computePreDeliveryReadiness(doctorHub: DoctorHubData): ReadinessItem[] {
  const docs = doctorHub.documents || [];
  const hasCat = (cat: MedicalDocumentCategory) => docs.some((d) => d.category === cat);
  const hasBloodGroup = Boolean(doctorHub.mother_blood_group?.trim());
  const hasObgyn = Boolean(doctorHub.obgyn_name?.trim());

  return [
    {
      key: 'blood_group',
      label: 'Blood Group',
      done: hasBloodGroup,
      detail: hasBloodGroup
        ? `Mom ${doctorHub.mother_blood_group}${doctorHub.father_blood_group ? ` · Dad ${doctorHub.father_blood_group}` : ''}`
        : 'Add Mom & Dad blood groups',
      actionType: 'blood_group',
    },
    {
      key: 'ultrasound_scan',
      label: '3rd-Trimester Scan',
      done: hasCat('ultrasound_scan'),
      detail: hasCat('ultrasound_scan') ? 'Uploaded' : 'Upload 36–38w Growth/Doppler scan',
      uploadCategory: 'ultrasound_scan',
      actionType: 'upload',
    },
    {
      key: 'lab_report',
      label: 'Lab / Blood Reports',
      done: hasCat('lab_report'),
      detail: hasCat('lab_report') ? 'Uploaded' : 'Upload CBC, glucose, thyroid labs',
      uploadCategory: 'lab_report',
      actionType: 'upload',
    },
    {
      key: 'hospital_pre_reg',
      label: 'Hospital Pre-Reg',
      done: hasCat('hospital_pre_reg'),
      detail: hasCat('hospital_pre_reg') ? 'Uploaded' : 'Upload admission / pre-reg slip',
      uploadCategory: 'hospital_pre_reg',
      actionType: 'upload',
    },
    {
      key: 'prescription',
      label: 'Prescriptions',
      done: hasCat('prescription'),
      detail: hasCat('prescription') ? 'Uploaded' : 'Upload active prenatal meds',
      uploadCategory: 'prescription',
      actionType: 'upload',
    },
    {
      key: 'obgyn',
      label: 'OB-GYN Contact',
      done: hasObgyn,
      detail: hasObgyn ? doctorHub.obgyn_name : 'Save OB-GYN name & phone',
      actionType: 'contacts',
    },
  ];
}

export function extractDistanceNote(householdCareSetup?: string): string | null {
  if (!householdCareSetup) return null;
  const m = householdCareSetup.match(/(\d+(?:\s*[-–to]+\s*\d+)?\s*(?:km|kms|kilometers|mi|miles))/i);
  return m ? m[1] : null;
}
