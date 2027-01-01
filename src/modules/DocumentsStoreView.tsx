import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Award,
  Briefcase,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FolderArchive,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { Column, DataTable } from '../components/DataTable';
import {
  btnPrimaryClass,
  btnSecondaryClass,
  cardClass,
  Field,
  inputClass,
} from '../components/Field';
import { Modal } from '../components/Modal';
import { EmailComposeDraft, EmailComposeModal } from '../components/EmailComposeModal';
import {
  computeExpiryAlert,
  deleteLocalDocFile,
  deriveFinancialYear,
  FINANCIAL_YEAR_OPTIONS,
  formatFileSize,
  getLocalDocFile,
  saveLocalDocFile,
} from '../lib/docFileStore';
import {
  deleteRecord,
  loadSampleDocumentsData,
  renewEnlistmentDocument,
  saveDocumentRecord,
} from '../lib/erpService';
import { blobToBase64, buildDocumentEmailHtml, EmailAttachment } from '../lib/gmailService';
import { formatDate, formatINR, slugId, todayIso } from '../lib/format';
import { DocumentStatus, DocumentStoreRecord, DocumentVaultType, ErpDataState } from '../lib/types';

interface DocumentsStoreViewProps {
  uid: string;
  userName: string;
  userEmail: string;
  isAdmin: boolean;
  data: ErpDataState;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type VaultTab = 'all' | DocumentVaultType;
type AlertFilter = 'all' | 'alerts' | 'expired' | 'critical' | 'soon' | 'watch' | 'valid';

const CATEGORY_PRESETS: Record<DocumentVaultType, string[]> = {
  'Financial Year': [
    'Audited Balance Sheet & ITR',
    'GST Annual & Tax Clearance',
    'Bank Solvency Certificate',
    'Turnover & Net Worth Certificate',
    'EPF / ESIC Statutory Returns',
    'Board Minutes & ROC Filings',
    'Insurance Master Policy',
    'Other FY Record',
  ],
  'Work Order': [
    'Work Order / LoA & Agreement',
    'Subcontract WO & Drawing',
    'Approved BOQ & Rate Analysis',
    'Performance Bank Guarantee (PBG)',
    'Completion / Experience Certificate',
    'Measurement Book & RA Bill Backup',
    'Site Handover & Clearance',
    'Other WO Document',
  ],
  Enlistment: [
    'Contractor Enlistment',
    'Statutory Registration',
    'Empanelment Certificate',
    'Electrical / Specialized License',
    'ISO / Quality Certification',
    'Labour / CLRA License',
    'GeM / MSME Udyam Registration',
    'Other Enlistment',
  ],
};

const ENLISTMENT_DEPT_PRESETS = [
  'Assam PWD (Roads & Building)',
  'PHED Assam / Jal Jeevan Mission',
  'CPWD (Central Public Works Dept)',
  'NHIDCL / MoRTH Vendor Empanelment',
  'NHAI Highway Empanelment',
  'Northeast Frontier Railway (NFR)',
  'APDCL / Power Utilities',
  'Water Resources Dept (WRD)',
  'GeM / MSME Udyam',
];

function expiryBadgeClasses(level: ReturnType<typeof computeExpiryAlert>['level']): string {
  switch (level) {
    case 'expired':
      return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900/60';
    case 'critical':
      return 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60';
    case 'soon':
      return 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60';
    case 'watch':
      return 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-900/60';
    case 'valid':
      return 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60';
    default:
      return 'text-slate-600 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700';
  }
}

export function DocumentsStoreView({
  uid,
  userName,
  userEmail,
  isAdmin,
  data,
  onRefresh,
  onToast,
}: DocumentsStoreViewProps) {
  const [vaultTab, setVaultTab] = useState<VaultTab>('all');
  const [fyFilter, setFyFilter] = useState<string>('ALL');
  const [woFilter, setWoFilter] = useState<string>('ALL');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('all');
  const [emailDraft, setEmailDraft] = useState<EmailComposeDraft | null>(null);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentStoreRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<DocumentStoreRecord | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const [renewDoc, setRenewDoc] = useState<DocumentStoreRecord | null>(null);
  const [renewForm, setRenewForm] = useState({
    docNo: '',
    issueDate: todayIso(),
    expiryDate: '',
    notes: '',
    fileUrl: '',
  });
  const [renewFile, setRenewFile] = useState<File | null>(null);

  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState({
    vaultType: 'Financial Year' as DocumentVaultType,
    financialYear: deriveFinancialYear(todayIso()),
    workOrderRef: '',
    projectCode: '',
    enlistmentDepartment: '',
    enlistmentClass: '',
    tenderingLimit: '',
    category: CATEGORY_PRESETS['Financial Year'][0],
    docNo: '',
    title: '',
    issuingAuthority: '',
    issueDate: todayIso(),
    expiryDate: '',
    alertDaysBefore: '60',
    fileUrl: '',
    notes: '',
    status: 'Active' as DocumentStatus,
  });

  // Load local IndexedDB blob when previewing a document
  useEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewMime('');

    if (!previewDoc?.localFileKey) {
      setPreviewLoading(false);
      return;
    }

    setPreviewLoading(true);
    getLocalDocFile(previewDoc.localFileKey)
      .then((stored) => {
        if (!active) return;
        if (stored) {
          createdObjectUrl = URL.createObjectURL(stored.blob);
          setPreviewUrl(createdObjectUrl);
          setPreviewMime(stored.type || previewDoc.fileMimeType || '');
        }
      })
      .catch(() => {
        // Ignore preview load error; user can still see metadata or external link
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });

    return () => {
      active = false;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [previewDoc]);

  const workOrderOptions = useMemo(() => {
    const map = new Map<string, { ref: string; label: string; projectCode?: string }>();
    data.vendorWorkOrders.forEach((wo) => {
      if (wo.woNo) {
        map.set(wo.woNo, {
          ref: wo.woNo,
          label: `${wo.woNo} — ${wo.vendorName} (${wo.projectCode})`,
          projectCode: wo.projectCode,
        });
      }
    });
    data.projects.forEach((p) => {
      const ref = p.loaRef || p.projectCode;
      if (ref && !map.has(ref)) {
        map.set(ref, {
          ref,
          label: `${ref} — ${p.name} (${p.projectCode})`,
          projectCode: p.projectCode,
        });
      }
    });
    data.documents.forEach((d) => {
      if (d.workOrderRef && !map.has(d.workOrderRef)) {
        map.set(d.workOrderRef, {
          ref: d.workOrderRef,
          label: d.projectCode ? `${d.workOrderRef} (${d.projectCode})` : d.workOrderRef,
          projectCode: d.projectCode,
        });
      }
    });
    return Array.from(map.values());
  }, [data.vendorWorkOrders, data.projects, data.documents]);

  const fyOptions = useMemo(() => {
    const set = new Set<string>(FINANCIAL_YEAR_OPTIONS);
    data.documents.forEach((d) => {
      if (d.financialYear) set.add(d.financialYear);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [data.documents]);

  // Enlistments & compliance documents requiring expiry attention
  const expiryAlertDocs = useMemo(() => {
    return data.documents
      .filter((d) => d.status !== 'Archived' && Boolean(d.expiryDate))
      .map((d) => ({ doc: d, alert: computeExpiryAlert(d.expiryDate, d.alertDaysBefore) }))
      .filter(
        ({ alert }) =>
          alert.level === 'expired' ||
          alert.level === 'critical' ||
          alert.level === 'soon' ||
          alert.level === 'watch'
      )
      .sort((a, b) => (a.alert.daysLeft ?? 9999) - (b.alert.daysLeft ?? 9999));
  }, [data.documents]);

  const kpis = useMemo(() => {
    const total = data.documents.length;
    const fyCount = data.documents.filter((d) => d.vaultType === 'Financial Year').length;
    const woCount = data.documents.filter((d) => d.vaultType === 'Work Order').length;
    const enlCount = data.documents.filter((d) => d.vaultType === 'Enlistment').length;
    const expiredCount = expiryAlertDocs.filter((x) => x.alert.level === 'expired').length;
    const expiringCount = expiryAlertDocs.filter((x) => x.alert.level !== 'expired').length;
    const withFiles = data.documents.filter((d) => d.fileName || d.fileUrl).length;
    return { total, fyCount, woCount, enlCount, expiredCount, expiringCount, withFiles };
  }, [data.documents, expiryAlertDocs]);

  const filteredDocs = useMemo(() => {
    return data.documents
      .filter((d) => {
        if (vaultTab !== 'all' && d.vaultType !== vaultTab) return false;
        if (fyFilter !== 'ALL' && d.financialYear !== fyFilter) return false;
        if (woFilter !== 'ALL' && d.workOrderRef !== woFilter && d.projectCode !== woFilter) {
          return false;
        }
        if (alertFilter !== 'all') {
          const alert = computeExpiryAlert(d.expiryDate, d.alertDaysBefore);
          if (alertFilter === 'alerts') {
            if (!['expired', 'critical', 'soon', 'watch'].includes(alert.level)) return false;
          } else if (alertFilter !== alert.level) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        // Put expired / urgent enlistments first when viewing Enlistment tab
        if (vaultTab === 'Enlistment') {
          const aa = computeExpiryAlert(a.expiryDate, a.alertDaysBefore).daysLeft ?? 99999;
          const ba = computeExpiryAlert(b.expiryDate, b.alertDaysBefore).daysLeft ?? 99999;
          return aa - ba;
        }
        return (b.issueDate || '').localeCompare(a.issueDate || '');
      });
  }, [data.documents, vaultTab, fyFilter, woFilter, alertFilter]);

  const openUploadModal = (defaultVault?: DocumentVaultType) => {
    const vType = defaultVault || (vaultTab === 'all' ? 'Financial Year' : vaultTab);
    setEditingDoc(null);
    setSelectedFile(null);
    setForm({
      vaultType: vType,
      financialYear: fyFilter !== 'ALL' ? fyFilter : deriveFinancialYear(todayIso()),
      workOrderRef: woFilter !== 'ALL' ? woFilter : '',
      projectCode: '',
      enlistmentDepartment: '',
      enlistmentClass: '',
      tenderingLimit: '',
      category: CATEGORY_PRESETS[vType][0],
      docNo: '',
      title: '',
      issuingAuthority: '',
      issueDate: todayIso(),
      expiryDate: '',
      alertDaysBefore: '60',
      fileUrl: '',
      notes: '',
      status: 'Active',
    });
    setUploadOpen(true);
  };

  const openEditModal = (docRec: DocumentStoreRecord) => {
    setEditingDoc(docRec);
    setSelectedFile(null);
    setForm({
      vaultType: docRec.vaultType,
      financialYear: docRec.financialYear || deriveFinancialYear(docRec.issueDate),
      workOrderRef: docRec.workOrderRef || '',
      projectCode: docRec.projectCode || '',
      enlistmentDepartment: docRec.enlistmentDepartment || '',
      enlistmentClass: docRec.enlistmentClass || '',
      tenderingLimit: docRec.tenderingLimit ? String(docRec.tenderingLimit) : '',
      category: docRec.category,
      docNo: docRec.docNo,
      title: docRec.title,
      issuingAuthority: docRec.issuingAuthority || '',
      issueDate: docRec.issueDate || todayIso(),
      expiryDate: docRec.expiryDate || '',
      alertDaysBefore: String(docRec.alertDaysBefore ?? 60),
      fileUrl: docRec.fileUrl || '',
      notes: docRec.notes || '',
      status: docRec.status,
    });
    setUploadOpen(true);
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.docNo.trim() || !form.title.trim()) {
      onToast('Document Number and Title are required.', 'error');
      return;
    }
    if (form.vaultType === 'Enlistment' && !form.expiryDate) {
      onToast('Please set the Enlistment Expiry Date so expiry alerts can be tracked.', 'error');
      return;
    }
    if (form.vaultType === 'Work Order' && !form.workOrderRef.trim()) {
      onToast('Please select or enter a Work Order / LoA Reference.', 'error');
      return;
    }
    if (selectedFile && selectedFile.size > 25 * 1024 * 1024) {
      onToast('Uploaded file must be 25 MB or smaller.', 'error');
      return;
    }

    setSaving(true);
    try {
      let localFileKey = editingDoc?.localFileKey;
      let fileName = editingDoc?.fileName;
      let fileMimeType = editingDoc?.fileMimeType;
      let fileSizeBytes = editingDoc?.fileSizeBytes;

      if (selectedFile) {
        localFileKey = slugId('docfile');
        await saveLocalDocFile(localFileKey, selectedFile);
        fileName = selectedFile.name;
        fileMimeType = selectedFile.type || 'application/octet-stream';
        fileSizeBytes = selectedFile.size;
      }

      await saveDocumentRecord(
        uid,
        userName,
        {
          vaultType: form.vaultType,
          financialYear: form.financialYear,
          workOrderRef: form.vaultType === 'Work Order' ? form.workOrderRef.trim() : form.workOrderRef.trim() || undefined,
          projectCode: form.projectCode.trim() || undefined,
          enlistmentDepartment:
            form.vaultType === 'Enlistment' ? form.enlistmentDepartment.trim() : undefined,
          enlistmentClass:
            form.vaultType === 'Enlistment' ? form.enlistmentClass.trim() : undefined,
          tenderingLimit:
            form.vaultType === 'Enlistment' && form.tenderingLimit
              ? Number(form.tenderingLimit)
              : undefined,
          category: form.category.trim() || 'General Document',
          docNo: form.docNo.trim(),
          title: form.title.trim(),
          issuingAuthority: form.issuingAuthority.trim() || undefined,
          issueDate: form.issueDate || undefined,
          expiryDate: form.expiryDate || undefined,
          alertDaysBefore: Number(form.alertDaysBefore) || 60,
          fileName,
          fileMimeType,
          fileSizeBytes,
          fileUrl: form.fileUrl.trim() || undefined,
          localFileKey,
          notes: form.notes.trim() || undefined,
          status: form.status,
        },
        editingDoc?.id
      );

      setUploadOpen(false);
      setEditingDoc(null);
      setSelectedFile(null);
      await onRefresh();
      onToast(
        editingDoc
          ? `Updated document "${form.title.trim()}".`
          : `Saved "${form.title.trim()}" to ${form.vaultType} Vault.`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to save document.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRenewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewDoc?.id || !renewForm.expiryDate) {
      onToast('New expiry date is required.', 'error');
      return;
    }
    setSaving(true);
    try {
      let localFileKey: string | undefined;
      let fileName: string | undefined;
      let fileMimeType: string | undefined;
      let fileSizeBytes: number | undefined;
      if (renewFile) {
        localFileKey = slugId('docfile');
        await saveLocalDocFile(localFileKey, renewFile);
        fileName = renewFile.name;
        fileMimeType = renewFile.type || 'application/octet-stream';
        fileSizeBytes = renewFile.size;
      }

      await renewEnlistmentDocument(renewDoc.id, {
        docNo: renewForm.docNo.trim() || renewDoc.docNo,
        issueDate: renewForm.issueDate || todayIso(),
        expiryDate: renewForm.expiryDate,
        notes: renewForm.notes.trim() || renewDoc.notes,
        fileUrl: renewForm.fileUrl.trim() || undefined,
        fileName,
        fileMimeType,
        fileSizeBytes,
        localFileKey,
      });

      setRenewDoc(null);
      setRenewFile(null);
      await onRefresh();
      onToast(`Renewed "${renewDoc.title}" — valid until ${formatDate(renewForm.expiryDate)}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Renewal update failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadLocal = async (docRec: DocumentStoreRecord) => {
    if (docRec.localFileKey) {
      try {
        const stored = await getLocalDocFile(docRec.localFileKey);
        if (stored) {
          const url = URL.createObjectURL(stored.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = stored.name || docRec.fileName || `${docRec.docNo}.pdf`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          return;
        }
      } catch {
        // Fallback below
      }
    }
    if (docRec.fileUrl) {
      onToast('Use the external cloud link inside the document preview to open this file.');
      setPreviewDoc(docRec);
      return;
    }
    onToast('Original file binary was uploaded on another browser/device; metadata is archived.', 'error');
  };

  const handleOpenEmailForDoc = async (docRec: DocumentStoreRecord) => {
    let attachment: EmailAttachment | undefined;
    if (docRec.localFileKey) {
      try {
        const stored = await getLocalDocFile(docRec.localFileKey);
        if (stored && stored.blob.size <= 8 * 1024 * 1024) {
          const base64Content = await blobToBase64(stored.blob);
          attachment = {
            filename: stored.name || docRec.fileName || `${docRec.docNo}.pdf`,
            mimeType: stored.type || docRec.fileMimeType || 'application/octet-stream',
            base64Content,
          };
        } else if (stored && stored.blob.size > 8 * 1024 * 1024) {
          onToast(
            'Attachment exceeds 8 MB direct-email limit; document summary and cloud link will be sent instead.',
            'warning'
          );
        }
      } catch {
        // Send metadata without attachment if local blob unavailable
      }
    }

    setEmailDraft({
      to: '',
      subject: `Document Share: ${docRec.docNo} — ${docRec.title}`,
      note: `Please find attached / enclosed the details for ${docRec.title} (${docRec.docNo}).`,
      contextLabel: `${docRec.vaultType} Document (${docRec.docNo})`,
      previewSummary: `${docRec.title} · ${docRec.category}${docRec.financialYear ? ` · ${docRec.financialYear}` : ''}`,
      attachment,
      buildHtml: (personalNote) => buildDocumentEmailHtml(docRec, personalNote),
    });
  };

  const handleDeleteDoc = async (docRec: DocumentStoreRecord) => {
    if (!docRec.id) return;
    setSaving(true);
    try {
      await deleteRecord('documents', docRec.id);
      if (docRec.localFileKey) {
        await deleteLocalDocFile(docRec.localFileKey);
      }
      await onRefresh();
      onToast(`Removed document ${docRec.docNo}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedSampleVault = async () => {
    setSeeding(true);
    try {
      const count = await loadSampleDocumentsData(uid, userName);
      await onRefresh();
      onToast(`Loaded ${count} sample FY, Work Order, and Enlistment documents.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load sample documents.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const openRenewModal = (d: DocumentStoreRecord) => {
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 3);
    setRenewDoc(d);
    setRenewFile(null);
    setRenewForm({
      docNo: d.docNo,
      issueDate: todayIso(),
      expiryDate: nextYear.toISOString().slice(0, 10),
      notes: d.notes || '',
      fileUrl: d.fileUrl || '',
    });
  };

  const columns: Column<DocumentStoreRecord>[] = [
    {
      key: 'docNo',
      label: 'Doc Ref / Vault',
      sortValue: (r) => r.docNo,
      csvValue: (r) => r.docNo,
      render: (r) => (
        <div className="min-w-[140px]">
          <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.docNo}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {r.vaultType}
            {r.financialYear ? ` · ${r.financialYear}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'title',
      label: 'Document Title & Mapping',
      sortValue: (r) => r.title,
      csvValue: (r) => r.title,
      render: (r) => (
        <div className="max-w-md">
          <p className="font-medium text-slate-900 dark:text-slate-100 leading-snug">{r.title}</p>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            <span>{r.category}</span>
            {r.workOrderRef && (
              <span className="font-mono text-slate-700 dark:text-slate-300">
                WO: {r.workOrderRef}
              </span>
            )}
            {r.projectCode && <span className="font-mono">{r.projectCode}</span>}
            {r.enlistmentDepartment && (
              <span className="text-slate-700 dark:text-slate-300">{r.enlistmentDepartment}</span>
            )}
            {r.enlistmentClass && <span>· {r.enlistmentClass}</span>}
          </div>
        </div>
      ),
    },
    {
      key: 'authority',
      label: 'Issuing Authority / Limit',
      sortValue: (r) => r.issuingAuthority || '',
      csvValue: (r) => r.issuingAuthority || '',
      render: (r) => (
        <div className="text-xs">
          <p className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">
            {r.issuingAuthority || '—'}
          </p>
          {r.tenderingLimit ? (
            <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
              Limit: {formatINR(r.tenderingLimit, true)}
            </p>
          ) : r.issueDate ? (
            <p className="text-[11px] text-slate-400 mt-0.5">Issued {formatDate(r.issueDate)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'expiry',
      label: 'Expiry & Alert Status',
      sortValue: (r) => r.expiryDate || '9999-12-31',
      csvValue: (r) => r.expiryDate || 'No Expiry',
      render: (r) => {
        const alert = computeExpiryAlert(r.expiryDate, r.alertDaysBefore);
        return (
          <div className="space-y-1">
            {r.expiryDate ? (
              <p className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                {formatDate(r.expiryDate)}
              </p>
            ) : (
              <p className="text-xs text-slate-400">Permanent</p>
            )}
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border ${expiryBadgeClasses(
                alert.level
              )}`}
            >
              {(alert.level === 'expired' || alert.level === 'critical') && (
                <AlertTriangle className="w-3 h-3 shrink-0" />
              )}
              {alert.level === 'valid' && <CheckCircle2 className="w-3 h-3 shrink-0" />}
              {alert.label}
            </span>
          </div>
        );
      },
    },
    {
      key: 'file',
      label: 'Attachment',
      csvValue: (r) => r.fileName || r.fileUrl || 'Metadata Only',
      render: (r) => (
        <div className="text-xs">
          {r.fileName ? (
            <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <FileText className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
              <span className="truncate max-w-[140px]" title={r.fileName}>
                {r.fileName}
              </span>
            </div>
          ) : r.fileUrl ? (
            <span className="inline-flex items-center gap-1 text-[var(--accent-text)]">
              <ExternalLink className="w-3 h-3" /> Cloud Link
            </span>
          ) : (
            <span className="text-slate-400">Metadata only</span>
          )}
          {r.fileSizeBytes ? (
            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
              {formatFileSize(r.fileSizeBytes)}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => setPreviewDoc(r)}
            title="Preview & details"
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleOpenEmailForDoc(r)}
            title="Email document from your Gmail"
            className="p-1.5 rounded-lg text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
          </button>
          {(r.localFileKey || r.fileUrl) && (
            <button
              type="button"
              onClick={() => handleDownloadLocal(r)}
              title="Download attached file"
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          {r.vaultType === 'Enlistment' && (
            <button
              type="button"
              onClick={() => openRenewModal(r)}
              title="Renew Enlistment Expiry"
              className="px-2 py-1 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
            >
              Renew
            </button>
          )}
          <button
            type="button"
            onClick={() => openEditModal(r)}
            title="Edit document"
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {(isAdmin || r.ownerId === uid) && (
            <button
              type="button"
              onClick={() => handleDeleteDoc(r)}
              disabled={saving}
              title="Delete document"
              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Documents Store & Enlistment Vault
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Central repository for Financial Year records, Work Order &amp; LoA documentation, and
            Departmental Enlistments with expiry-date alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.documents.length === 0 && (
            <button
              type="button"
              onClick={handleSeedSampleVault}
              disabled={seeding}
              className={btnSecondaryClass}
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading Samples…' : 'Load Sample Vault'}
            </button>
          )}
          <button
            type="button"
            onClick={() => openUploadModal('Enlistment')}
            className={btnSecondaryClass}
          >
            <Award className="w-4 h-4" />
            Add Enlistment
          </button>
          <button
            type="button"
            onClick={() => openUploadModal()}
            className={btnPrimaryClass}
          >
            <Upload className="w-4 h-4" />
            Upload Document
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Stored Documents
            </span>
            <FolderArchive className="w-4 h-4 text-[var(--accent-text)]" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis.withFiles} with attached files / links
          </p>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Financial Year Vault
            </span>
            <Calendar className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.fyCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Audits, GST, ITR &amp; Solvency
          </p>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Work Order Documents
            </span>
            <Briefcase className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {kpis.woCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            LoA, Agreements, PBG &amp; BOQ
          </p>
        </div>

        <div
          className={`${cardClass} p-4 ${
            kpis.expiredCount > 0
              ? 'border-rose-300 dark:border-rose-900/70 bg-rose-50/40 dark:bg-rose-950/20'
              : kpis.expiringCount > 0
              ? 'border-amber-300 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20'
              : ''
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Enlistment Expiry Alerts
            </span>
            <AlertTriangle
              className={`w-4 h-4 ${
                kpis.expiredCount > 0
                  ? 'text-rose-600'
                  : kpis.expiringCount > 0
                  ? 'text-amber-600'
                  : 'text-emerald-600'
              }`}
            />
          </div>
          <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {expiryAlertDocs.length}
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
            {kpis.expiredCount} expired · {kpis.expiringCount} due within alert window ({kpis.enlCount}{' '}
            enlistments)
          </p>
        </div>
      </div>

      {/* Live Expiry Alert Watchlist Banner */}
      {expiryAlertDocs.length > 0 && (
        <section className={`${cardClass} p-4`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[var(--app-border)]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Enlistment &amp; Certificate Expiry Alerts ({expiryAlertDocs.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setVaultTab('Enlistment');
                setAlertFilter('alerts');
              }}
              className="text-xs font-medium text-[var(--accent-text)] hover:underline cursor-pointer self-start sm:self-auto"
            >
              Filter expiring enlistments
            </button>
          </div>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {expiryAlertDocs.slice(0, 6).map(({ doc: d, alert }) => (
              <div
                key={d.id}
                className="flex items-start justify-between gap-3 p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${expiryBadgeClasses(
                        alert.level
                      )}`}
                    >
                      {alert.label}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">{d.docNo}</span>
                  </div>
                  <p className="mt-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {d.enlistmentDepartment || d.title}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {d.enlistmentClass ? `${d.enlistmentClass} · ` : ''}
                    Expiry: {formatDate(d.expiryDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openRenewModal(d)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:bg-[var(--app-surface-muted)] shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Renew
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Vault Tabs & Contextual Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/80">
          {(
            [
              { id: 'all', label: 'All Documents', count: kpis.total },
              { id: 'Financial Year', label: 'Financial Year-Wise', count: kpis.fyCount },
              { id: 'Work Order', label: 'Work Order-Wise', count: kpis.woCount },
              { id: 'Enlistment', label: 'Enlistments & Expiry', count: kpis.enlCount },
            ] as const
          ).map((tab) => {
            const active = vaultTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setVaultTab(tab.id);
                  if (tab.id !== 'Enlistment') setAlertFilter('all');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}{' '}
                <span className="font-mono opacity-80 ml-1 tabular-nums">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fyFilter}
            onChange={(e) => setFyFilter(e.target.value)}
            aria-label="Filter by Financial Year"
            className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
          >
            <option value="ALL">All Financial Years</option>
            {fyOptions.map((fy) => (
              <option key={fy} value={fy}>
                {fy}
              </option>
            ))}
          </select>

          <select
            value={woFilter}
            onChange={(e) => setWoFilter(e.target.value)}
            aria-label="Filter by Work Order"
            className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] max-w-[240px]"
          >
            <option value="ALL">All Work Orders / Projects</option>
            {workOrderOptions.map((w) => (
              <option key={w.ref} value={w.ref}>
                {w.label}
              </option>
            ))}
          </select>

          <select
            value={alertFilter}
            onChange={(e) => setAlertFilter(e.target.value as AlertFilter)}
            aria-label="Filter by Expiry Alert"
            className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
          >
            <option value="all">All Expiry States</option>
            <option value="alerts">All Alerts (Expired + Due)</option>
            <option value="expired">Expired Only</option>
            <option value="critical">Critical (≤ 15 Days)</option>
            <option value="soon">Expiring Soon (≤ 30 Days)</option>
            <option value="watch">Watch Window (≤ 60 Days)</option>
            <option value="valid">Valid Only</option>
          </select>
        </div>
      </div>

      {/* Main Documents Data Table */}
      <DataTable
        rows={filteredDocs}
        columns={columns}
        loading={data.loading}
        exportName={`singo-documents-${vaultTab.toLowerCase().replace(/\s+/g, '-')}`}
        searchPlaceholder="Search by doc no, title, work order, department, FY…"
        searchText={(r) =>
          [
            r.docNo,
            r.title,
            r.vaultType,
            r.category,
            r.financialYear,
            r.workOrderRef,
            r.projectCode,
            r.enlistmentDepartment,
            r.enlistmentClass,
            r.issuingAuthority,
            r.fileName,
          ]
            .filter(Boolean)
            .join(' ')
        }
        onRowClick={(row) => setPreviewDoc(row)}
        emptyTitle="No documents match your filter"
        emptyDescription="Upload Financial Year filings, Work Order agreements, or Department Enlistments with expiry reminders."
        emptyAction={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => openUploadModal()} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              Upload First Document
            </button>
            {data.documents.length === 0 && (
              <button
                type="button"
                onClick={handleSeedSampleVault}
                disabled={seeding}
                className={btnSecondaryClass}
              >
                <Database className="w-4 h-4" />
                Load Sample Vault
              </button>
            )}
          </div>
        }
      />

      {/* Upload / Edit Document Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => {
          setUploadOpen(false);
          setEditingDoc(null);
          setSelectedFile(null);
        }}
        title={editingDoc ? `Edit Document · ${editingDoc.docNo}` : 'Upload Document to Store'}
        subtitle="Organize Financial Year filings, Work Order documents, and Enlistment certificates with expiry alerts."
        wide
      >
        <form onSubmit={handleSaveDoc} className="space-y-4">
          {/* Vault Selector */}
          <div className="grid grid-cols-3 gap-2">
            {(['Financial Year', 'Work Order', 'Enlistment'] as DocumentVaultType[]).map((vt) => {
              const active = form.vaultType === vt;
              return (
                <button
                  key={vt}
                  type="button"
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      vaultType: vt,
                      category: CATEGORY_PRESETS[vt][0],
                    }))
                  }
                  className={`px-3 py-2.5 text-xs font-semibold rounded-xl border text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                      : 'border-[var(--app-border)] bg-[var(--app-surface)] text-slate-600 dark:text-slate-300 hover:bg-[var(--app-surface-muted)]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {vt === 'Financial Year' && <Calendar className="w-4 h-4 shrink-0" />}
                    {vt === 'Work Order' && <Briefcase className="w-4 h-4 shrink-0" />}
                    {vt === 'Enlistment' && <Award className="w-4 h-4 shrink-0" />}
                    <span>{vt}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <Field label="Document Number / Ref" required>
              <input
                type="text"
                required
                value={form.docNo}
                onChange={(e) => setForm((f) => ({ ...f, docNo: e.target.value }))}
                placeholder={
                  form.vaultType === 'Enlistment'
                    ? 'e.g. PWD/CE/ENL/2026/1184'
                    : form.vaultType === 'Work Order'
                    ? 'e.g. WO-SUB-2026-014'
                    : 'e.g. SEIPL/FIN/FY26-27/AUD-01'
                }
                className={inputClass}
              />
            </Field>

            <Field label="Category" required>
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className={inputClass}
              >
                {CATEGORY_PRESETS[form.vaultType].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Document Title" required className="md:col-span-2">
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Descriptive title for quick retrieval"
                className={inputClass}
              />
            </Field>

            <Field label="Financial Year" required>
              <select
                value={form.financialYear}
                onChange={(e) => setForm((f) => ({ ...f, financialYear: e.target.value }))}
                className={inputClass}
              >
                {FINANCIAL_YEAR_OPTIONS.map((fy) => (
                  <option key={fy} value={fy}>
                    {fy}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Issuing Authority / Counterparty">
              <input
                type="text"
                value={form.issuingAuthority}
                onChange={(e) => setForm((f) => ({ ...f, issuingAuthority: e.target.value }))}
                placeholder="e.g. Chief Engineer PWD / Statutory Auditor"
                className={inputClass}
              />
            </Field>
          </div>

          {/* Contextual Work Order Fields */}
          {form.vaultType === 'Work Order' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50">
              <Field label="Work Order / LoA Reference" required hint="Select or type custom">
                <input
                  type="text"
                  list="wo-ref-presets"
                  required
                  value={form.workOrderRef}
                  onChange={(e) => {
                    const val = e.target.value;
                    const match = workOrderOptions.find((w) => w.ref === val);
                    setForm((f) => ({
                      ...f,
                      workOrderRef: val,
                      projectCode: match?.projectCode || f.projectCode,
                    }));
                  }}
                  placeholder="WO / LoA number"
                  className={inputClass}
                />
                <datalist id="wo-ref-presets">
                  {workOrderOptions.map((w) => (
                    <option key={w.ref} value={w.ref}>
                      {w.label}
                    </option>
                  ))}
                </datalist>
              </Field>

              <Field label="Linked Project Code">
                <select
                  value={form.projectCode}
                  onChange={(e) => setForm((f) => ({ ...f, projectCode: e.target.value }))}
                  className={inputClass}
                >
                  <option value="">— Optional Project —</option>
                  {data.projects.map((p) => (
                    <option key={p.id || p.projectCode} value={p.projectCode}>
                      {p.projectCode} — {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          {/* Contextual Enlistment Fields */}
          {form.vaultType === 'Enlistment' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50">
              <Field label="Enlistment Department" required>
                <input
                  type="text"
                  list="enlistment-dept-presets"
                  required
                  value={form.enlistmentDepartment}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, enlistmentDepartment: e.target.value }))
                  }
                  placeholder="e.g. Assam PWD, CPWD, PHED"
                  className={inputClass}
                />
                <datalist id="enlistment-dept-presets">
                  {ENLISTMENT_DEPT_PRESETS.map((dept) => (
                    <option key={dept} value={dept} />
                  ))}
                </datalist>
              </Field>

              <Field label="Class / Grade">
                <input
                  type="text"
                  value={form.enlistmentClass}
                  onChange={(e) => setForm((f) => ({ ...f, enlistmentClass: e.target.value }))}
                  placeholder="e.g. Class I(A) Civil"
                  className={inputClass}
                />
              </Field>

              <Field label="Tendering Limit (₹)" hint="Optional">
                <input
                  type="number"
                  min={0}
                  value={form.tenderingLimit}
                  onChange={(e) => setForm((f) => ({ ...f, tenderingLimit: e.target.value }))}
                  placeholder="e.g. 500000000"
                  className={inputClass}
                />
              </Field>
            </div>
          )}

          {/* Dates & Expiry Alert Window */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <Field label="Issue / Upload Date">
              <input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm((f) => ({ ...f, issueDate: e.target.value }))}
                className={inputClass}
              />
            </Field>

            <Field
              label="Expiry Date"
              required={form.vaultType === 'Enlistment'}
              hint={form.vaultType === 'Enlistment' ? 'Triggers alerts' : 'Optional'}
            >
              <input
                type="date"
                required={form.vaultType === 'Enlistment'}
                value={form.expiryDate}
                onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))}
                className={inputClass}
              />
            </Field>

            <Field label="Alert Lead Time (Days)" hint="Before expiry">
              <input
                type="number"
                min={7}
                max={365}
                value={form.alertDaysBefore}
                onChange={(e) => setForm((f) => ({ ...f, alertDaysBefore: e.target.value }))}
                className={inputClass}
              />
            </Field>
          </div>

          {/* File Upload + Optional External Link */}
          <div className="space-y-3 p-3.5 rounded-xl border border-dashed border-[var(--app-border)] bg-[var(--app-surface-muted)]/40">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Attach Document File (PDF, Image, Word, Excel — max 25 MB)
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Stored securely in browser vault for instant in-app preview &amp; download.
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] || null;
                  setSelectedFile(file);
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={btnSecondaryClass}
              >
                <Upload className="w-3.5 h-3.5" />
                {selectedFile ? 'Replace File' : 'Choose File'}
              </button>
            </div>
            {(selectedFile || editingDoc?.fileName) && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)] text-xs">
                <span className="flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 truncate">
                  <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  {selectedFile ? selectedFile.name : editingDoc?.fileName}
                </span>
                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                  {formatFileSize(selectedFile ? selectedFile.size : editingDoc?.fileSizeBytes)}
                </span>
              </div>
            )}
            <Field label="External Cloud / Drive URL" hint="Optional cross-device link">
              <input
                type="url"
                value={form.fileUrl}
                onChange={(e) => setForm((f) => ({ ...f, fileUrl: e.target.value }))}
                placeholder="https://drive.google.com/…"
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Notes / Renewal Remarks">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="Any filing remarks, renewal fee status, or linked tender details"
              className={inputClass}
            />
          </Field>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button
              type="button"
              onClick={() => {
                setUploadOpen(false);
                setEditingDoc(null);
              }}
              className={btnSecondaryClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              <Archive className="w-4 h-4" />
              {saving ? 'Saving…' : editingDoc ? 'Update Document' : 'Save to Documents Store'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Document Preview & Metadata Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={previewDoc ? `${previewDoc.docNo} — ${previewDoc.title}` : 'Document Preview'}
        subtitle={
          previewDoc
            ? `${previewDoc.vaultType} Vault · ${previewDoc.category}${
                previewDoc.financialYear ? ` · ${previewDoc.financialYear}` : ''
              }`
            : ''
        }
        extraWide
      >
        {previewDoc && (() => {
          const alert = computeExpiryAlert(previewDoc.expiryDate, previewDoc.alertDaysBefore);
          const isPdf =
            previewMime.includes('pdf') ||
            (previewDoc.fileName || '').toLowerCase().endsWith('.pdf');
          const isImage =
            previewMime.startsWith('image/') ||
            /\.(png|jpg|jpeg|webp|gif)$/i.test(previewDoc.fileName || '');

          return (
            <div className="space-y-4">
              {/* Metadata Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-xs">
                <div>
                  <p className="text-slate-500">Vault / FY</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {previewDoc.vaultType} · {previewDoc.financialYear || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Issuing Authority</p>
                  <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {previewDoc.issuingAuthority || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Issue / Expiry Date</p>
                  <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatDate(previewDoc.issueDate)} →{' '}
                    {previewDoc.expiryDate ? formatDate(previewDoc.expiryDate) : 'Permanent'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Expiry Alert Status</p>
                  <span
                    className={`mt-1 inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${expiryBadgeClasses(
                      alert.level
                    )}`}
                  >
                    {alert.label}
                  </span>
                </div>
                {previewDoc.workOrderRef && (
                  <div>
                    <p className="text-slate-500">Work Order Ref</p>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {previewDoc.workOrderRef}
                    </p>
                  </div>
                )}
                {previewDoc.enlistmentDepartment && (
                  <div className="col-span-2">
                    <p className="text-slate-500">Enlistment Department &amp; Class</p>
                    <p className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {previewDoc.enlistmentDepartment}
                      {previewDoc.enlistmentClass ? ` — ${previewDoc.enlistmentClass}` : ''}
                    </p>
                  </div>
                )}
                {previewDoc.tenderingLimit ? (
                  <div>
                    <p className="text-slate-500">Tendering Limit</p>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {formatINR(previewDoc.tenderingLimit)}
                    </p>
                  </div>
                ) : null}
                {previewDoc.notes && (
                  <div className="col-span-2 md:col-span-4">
                    <p className="text-slate-500">Notes</p>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5">{previewDoc.notes}</p>
                  </div>
                )}
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-500">
                  {previewDoc.fileName ? (
                    <span className="font-medium text-slate-700 dark:text-slate-200">
                      File: {previewDoc.fileName} ({formatFileSize(previewDoc.fileSizeBytes)})
                    </span>
                  ) : (
                    <span>No local binary attached</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenEmailForDoc(previewDoc)}
                    className={btnSecondaryClass}
                  >
                    <Mail className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Email Document
                  </button>
                  {previewDoc.vaultType === 'Enlistment' && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = previewDoc;
                        setPreviewDoc(null);
                        openRenewModal(target);
                      }}
                      className={btnSecondaryClass}
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Renew Expiry
                    </button>
                  )}
                  {previewDoc.fileUrl && (
                    <a
                      href={previewDoc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={btnSecondaryClass}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Cloud Link
                    </a>
                  )}
                  {previewUrl && (
                    <button
                      type="button"
                      onClick={() => handleDownloadLocal(previewDoc)}
                      className={btnPrimaryClass}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download File
                    </button>
                  )}
                </div>
              </div>

              {/* Inline File Viewer */}
              {previewLoading ? (
                <div className="h-64 rounded-xl border border-[var(--app-border)] flex items-center justify-center text-xs text-slate-500">
                  Loading attached document preview…
                </div>
              ) : previewUrl && isPdf ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.title}
                  className="w-full h-[540px] rounded-xl border border-[var(--app-border)] bg-white"
                />
              ) : previewUrl && isImage ? (
                <div className="p-4 rounded-xl border border-[var(--app-border)] bg-slate-50 dark:bg-slate-900 flex justify-center">
                  <img
                    src={previewUrl}
                    alt={previewDoc.title}
                    className="max-h-[500px] object-contain rounded-lg"
                  />
                </div>
              ) : previewUrl ? (
                <div className="p-8 rounded-xl border border-[var(--app-border)] text-center space-y-2">
                  <FileText className="w-8 h-8 mx-auto text-slate-400" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {previewDoc.fileName}
                  </p>
                  <p className="text-xs text-slate-500">
                    This file format opens via download. Click Download File above to save or open.
                  </p>
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-[var(--app-border)] text-center space-y-2">
                  <FileText className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {previewDoc.fileUrl
                      ? 'Document file is stored via external cloud link — click "Open Cloud Link" above.'
                      : 'Metadata record archived. Upload a PDF/image via Edit Document to preview inline.'}
                  </p>
                </div>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Renew Enlistment Expiry Modal */}
      <Modal
        open={Boolean(renewDoc)}
        onClose={() => {
          setRenewDoc(null);
          setRenewFile(null);
        }}
        title="Renew Enlistment Certificate"
        subtitle={
          renewDoc
            ? `${renewDoc.enlistmentDepartment || renewDoc.title} · Current Expiry: ${formatDate(
                renewDoc.expiryDate
              )}`
            : ''
        }
      >
        <form onSubmit={handleRenewSubmit} className="space-y-4">
          <Field label="Renewed Certificate / Registration No" required>
            <input
              type="text"
              required
              value={renewForm.docNo}
              onChange={(e) => setRenewForm((f) => ({ ...f, docNo: e.target.value }))}
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Renewal Issue Date" required>
              <input
                type="date"
                required
                value={renewForm.issueDate}
                onChange={(e) => setRenewForm((f) => ({ ...f, issueDate: e.target.value }))}
                className={inputClass}
              />
            </Field>
            <Field label="New Expiry Date" required>
              <input
                type="date"
                required
                value={renewForm.expiryDate}
                onChange={(e) => setRenewForm((f) => ({ ...f, expiryDate: e.target.value }))}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Upload Renewed Certificate (Optional)">
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => setRenewFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
            />
          </Field>
          <Field label="Cloud Link (Optional)">
            <input
              type="url"
              value={renewForm.fileUrl}
              onChange={(e) => setRenewForm((f) => ({ ...f, fileUrl: e.target.value }))}
              placeholder="https://…"
              className={inputClass}
            />
          </Field>
          <Field label="Renewal Remarks">
            <textarea
              rows={2}
              value={renewForm.notes}
              onChange={(e) => setRenewForm((f) => ({ ...f, notes: e.target.value }))}
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button type="button" onClick={() => setRenewDoc(null)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              <RefreshCw className="w-4 h-4" />
              {saving ? 'Updating…' : 'Save Renewed Validity'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Direct Email Modal */}
      <EmailComposeModal
        open={Boolean(emailDraft)}
        onClose={() => setEmailDraft(null)}
        userEmail={userEmail}
        draft={emailDraft}
        onToast={onToast}
      />
    </div>
  );
}
