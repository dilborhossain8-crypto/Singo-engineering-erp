import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  FileBadge2,
  FilePenLine,
  FileSliders,
  FileText,
  Mail,
  Printer,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ErpDataState,
  HoStatus,
  LetterDocumentKind,
  LetterRecord,
  OperationalModule,
  RouteId,
  SectorFilter,
  UserProfile,
} from '../lib/types';
import { decideLetterHoApproval, deleteRecord } from '../lib/erpService';
import { computeExpiryAlert, deriveFinancialYear } from '../lib/docFileStore';
import { formatINR, statusTextClass } from '../lib/format';
import { buildLetterEmailHtml } from '../lib/gmailService';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { LetterheadPreview } from '../components/LetterheadPreview';
import { EmailComposeDraft, EmailComposeModal } from '../components/EmailComposeModal';
import { btnPrimaryClass, btnSecondaryClass, cardClass } from '../components/Field';

interface RecordsRegisterViewProps {
  data: ErpDataState;
  profile: UserProfile;
  userEmail?: string;
  isSuperAdmin: boolean;
  canApproveLetters: boolean;
  sectorFilter: SectorFilter;
  onNavigate: (route: RouteId) => void;
  onOpenLetter: (letterId: string) => void;
  onCreateNewLetter: () => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type RegisterTab = 'letters' | 'all-records';

type UnifiedCategory =
  | 'ALL'
  | 'Letters'
  | 'Documents Store'
  | 'Projects'
  | 'Tenders'
  | 'Vendors & Billing'
  | 'Site Operations'
  | 'Approvals & Masters';

interface UnifiedRecord {
  id: string;
  sourceId?: string;
  letterId?: string;
  category: Exclude<UnifiedCategory, 'ALL'>;
  moduleLabel: string;
  subType: string;
  refNo: string;
  title: string;
  party: string;
  projectCode: string;
  sector: string;
  date: string;
  amount?: number;
  status: string;
  route: RouteId;
  details: { label: string; value: string }[];
}

function opModuleToRoute(m: OperationalModule): RouteId {
  switch (m) {
    case 'contract':
      return 'contracts';
    case 'planning':
      return 'planning';
    case 'procurement':
      return 'procurement';
    case 'inventory':
      return 'inventory';
    case 'fleet':
      return 'fleet';
    case 'payroll':
      return 'payroll';
    case 'billing':
      return 'billing';
    case 'qaqc':
      return 'qaqc';
    case 'finance':
      return 'finance';
    case 'dlp':
      return 'dlp';
    default:
      return 'dashboard';
  }
}

function opModuleLabel(m: OperationalModule): string {
  switch (m) {
    case 'contract':
      return 'Contracts & WOs';
    case 'planning':
      return 'Planning & DPR';
    case 'procurement':
      return 'Procurement & WB';
    case 'inventory':
      return 'Store & Inventory';
    case 'fleet':
      return 'Plant & Fleet';
    case 'payroll':
      return 'Labor & Payroll';
    case 'billing':
      return 'e-MB & RA Billing';
    case 'qaqc':
      return 'QA/QC & Safety';
    case 'finance':
      return 'Finance & Costing';
    case 'dlp':
      return 'Handover & DLP';
    default:
      return 'Operations';
  }
}

function readLocalAsset(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function RecordsRegisterView({
  data,
  profile,
  userEmail,
  isSuperAdmin,
  canApproveLetters,
  sectorFilter,
  onNavigate,
  onOpenLetter,
  onCreateNewLetter,
  onRefresh,
  onToast,
}: RecordsRegisterViewProps) {
  const [activeTab, setActiveTab] = useState<RegisterTab>('letters');
  const [emailDraft, setEmailDraft] = useState<EmailComposeDraft | null>(null);

  // Letters Register filters
  const [kindFilter, setKindFilter] = useState<'ALL' | LetterDocumentKind>('ALL');
  const [hoFilter, setHoFilter] = useState<'ALL' | HoStatus>('ALL');
  const [letterFyFilter, setLetterFyFilter] = useState<string>('ALL');
  const [letterProjectFilter, setLetterProjectFilter] = useState<string>('ALL');

  // All Records filters
  const [categoryFilter, setCategoryFilter] = useState<UnifiedCategory>('ALL');
  const [statusGroupFilter, setStatusGroupFilter] = useState<'ALL' | 'APPROVED' | 'PENDING' | 'FLAGGED'>('ALL');
  const [recordProjectFilter, setRecordProjectFilter] = useState<string>('ALL');

  // Preview & Inspector modals
  const [previewLetter, setPreviewLetter] = useState<LetterRecord | null>(null);
  const [inspectedRecord, setInspectedRecord] = useState<UnifiedRecord | null>(null);
  const [hoActionBusy, setHoActionBusy] = useState(false);

  const openEmailForLetter = (l: LetterRecord) => {
    setEmailDraft({
      to: '',
      subject: `${l.refNo} — ${l.customTitle || l.subject}`,
      note: '',
      contextLabel: `${l.documentKind || 'Official Letter'} (${l.refNo})`,
      previewSummary: `${l.customTitle || l.subject} · To: ${l.recipientOrg || 'Concerned Authority'}`,
      buildHtml: (personalNote) => buildLetterEmailHtml(l, personalNote),
    });
  };

  const projectCodes = useMemo(() => {
    const set = new Set<string>();
    data.projects.forEach((p) => p.projectCode && set.add(p.projectCode));
    data.letters.forEach((l) => l.projectCode && set.add(l.projectCode));
    data.operations.forEach((o) => o.projectCode && set.add(o.projectCode));
    data.vendorWorkOrders.forEach((w) => w.projectCode && set.add(w.projectCode));
    data.vendorBills.forEach((b) => b.projectCode && set.add(b.projectCode));
    return Array.from(set).sort();
  }, [data.projects, data.letters, data.operations, data.vendorWorkOrders, data.vendorBills]);

  // --- Letters Register Stats & Filtering ---
  const letterStats = useMemo(() => {
    const total = data.letters.length;
    const approved = data.letters.filter((l) => l.hoStatus === 'Approved').length;
    const pending = data.letters.filter((l) => l.hoStatus === 'Pending').length;
    const boardAndCustom = data.letters.filter(
      (l) => l.documentKind === 'Board Resolution' || l.documentKind === 'Custom Document'
    ).length;
    return { total, approved, pending, boardAndCustom };
  }, [data.letters]);

  const letterFinancialYears = useMemo(() => {
    const set = new Set<string>();
    data.letters.forEach((l) => {
      const fy = l.financialYear || deriveFinancialYear(l.letterDate);
      if (fy) set.add(fy);
    });
    return Array.from(set).sort().reverse();
  }, [data.letters]);

  const filteredLetters = useMemo(() => {
    return data.letters.filter((l) => {
      const kind = l.documentKind || 'Official Letter';
      const fy = l.financialYear || deriveFinancialYear(l.letterDate);
      if (kindFilter !== 'ALL' && kind !== kindFilter) return false;
      if (hoFilter !== 'ALL' && l.hoStatus !== hoFilter) return false;
      if (letterFyFilter !== 'ALL' && fy !== letterFyFilter) return false;
      if (letterProjectFilter !== 'ALL' && (l.projectCode || '') !== letterProjectFilter) return false;
      return true;
    });
  }, [data.letters, kindFilter, hoFilter, letterFyFilter, letterProjectFilter]);

  const handleHoDecision = async (letter: LetterRecord, decision: 'Approved' | 'Rejected') => {
    if (!letter.id || !canApproveLetters) return;
    setHoActionBusy(true);
    try {
      await decideLetterHoApproval(letter.id, decision);
      setPreviewLetter((prev) =>
        prev && prev.id === letter.id
          ? { ...prev, hoStatus: decision, hoApprovedBy: undefined }
          : prev
      );
      await onRefresh();
      onToast?.(
        decision === 'Approved'
          ? `Letter ${letter.refNo} approved by Head Office.`
          : `Letter ${letter.refNo} returned for revision.`,
        decision === 'Approved' ? 'success' : 'warning'
      );
    } finally {
      setHoActionBusy(false);
    }
  };

  // --- Unified All ERP Records Aggregation ---
  const allUnifiedRecords = useMemo<UnifiedRecord[]>(() => {
    const list: UnifiedRecord[] = [];

    data.letters.forEach((l, i) => {
      const fy = l.financialYear || deriveFinancialYear(l.letterDate);
      list.push({
        id: `letter-${l.id || i}`,
        sourceId: l.id,
        letterId: l.id,
        category: 'Letters',
        moduleLabel: 'Letters & Letterhead',
        subType: l.documentKind || 'Official Letter',
        refNo: l.refNo,
        title: l.customTitle || l.subject,
        party: l.recipientOrg || l.recipientName || 'Official Record',
        projectCode: l.projectCode || '—',
        sector: 'BOTH',
        date: l.letterDate || '',
        status:
          l.hoStatus === 'Approved'
            ? 'Head Office Approved'
            : l.hoStatus === 'Pending'
            ? 'Pending HO / Dilbor'
            : l.hoStatus,
        route: 'letters',
        details: [
          { label: 'Reference No.', value: l.refNo },
          { label: 'Financial Year', value: fy },
          { label: 'Document Type', value: l.documentKind || 'Official Letter' },
          { label: 'Category', value: l.category },
          { label: 'Date', value: l.letterDate },
          { label: 'Recipient', value: [l.recipientName, l.recipientOrg].filter(Boolean).join(' · ') || '—' },
          { label: 'Project Code', value: l.projectCode || '—' },
          ...(l.workOrderRef ? [{ label: 'Work Order Ref', value: l.workOrderRef }] : []),
          ...(l.createdByName ? [{ label: 'Drafted By', value: l.createdByName }] : []),
          {
            label: 'Primary Signatory',
            value: `${l.signatoryName} (${l.signatoryDesignation})${
              l.signatureStyle === 'esigned' ? ` · E-Signed (${l.esignedDate || l.letterDate})` : ''
            }`,
          },
          ...(l.jointSignEnabled && l.jointSignatoryName
            ? [
                {
                  label: 'Joint Signatory',
                  value: `${l.jointSignatoryName} (${l.jointSignatoryDesignation || ''})${
                    l.jointSignatureStyle === 'esigned'
                      ? ` · E-Signed (${l.jointEsignedDate || l.letterDate})`
                      : ''
                  }`,
                },
              ]
            : []),
          { label: 'Company Seal', value: l.sealApplied ? (l.sealStyle === 'uploaded' ? 'Super Admin Custom Seal' : 'Official Singo Seal') : 'None' },
          { label: 'Verification QR Code', value: l.qrEnabled ? 'Enabled' : 'Disabled' },
          {
            label: 'Approval Status',
            value:
              l.hoStatus === 'Approved'
                ? 'Head Office Approved'
                : l.hoStatus === 'Pending'
                ? 'Pending Head Office / Dilbor Hossain Approval'
                : l.hoStatus,
          },
        ],
      });
    });

    data.documents.forEach((doc, i) => {
      const alert = computeExpiryAlert(doc.expiryDate, doc.alertDaysBefore);
      const effectiveStatus =
        doc.status === 'Archived'
          ? 'Archived'
          : alert.level === 'expired'
          ? 'Expired'
          : alert.level === 'critical' || alert.level === 'soon' || alert.level === 'watch'
          ? alert.label
          : doc.status;
      const authority = doc.enlistmentDepartment || doc.issuingAuthority;
      list.push({
        id: `doc-${doc.id || i}`,
        sourceId: doc.id,
        category: 'Documents Store',
        moduleLabel: 'Documents Store',
        subType: doc.vaultType === 'Enlistment' ? 'Enlistment' : doc.vaultType === 'Work Order' ? 'Work Order Doc' : 'FY Document',
        refNo: doc.docNo || doc.workOrderRef || doc.financialYear || 'DOC',
        title: doc.title,
        party: authority || doc.category || doc.financialYear || 'Documents Store',
        projectCode: doc.projectCode || '—',
        sector: 'BOTH',
        date: doc.expiryDate || doc.issueDate || '',
        status: effectiveStatus,
        route: 'documents',
        details: [
          { label: 'Vault Category', value: doc.vaultType },
          { label: 'Sub-Category', value: doc.category },
          { label: 'Financial Year', value: doc.financialYear || '—' },
          { label: 'Document / Reg No.', value: doc.docNo || '—' },
          { label: 'Work Order / Project', value: [doc.workOrderRef, doc.projectCode].filter(Boolean).join(' · ') || '—' },
          { label: 'Department / Authority', value: authority || '—' },
          ...(doc.enlistmentClass ? [{ label: 'Enlistment Class', value: doc.enlistmentClass }] : []),
          { label: 'Issue / Expiry Date', value: `${doc.issueDate || '—'} / ${doc.expiryDate || 'No Expiry'}` },
          { label: 'Expiry Watch', value: alert.label },
          { label: 'Attached File', value: doc.fileName || (doc.fileUrl ? 'External Link' : 'Metadata Record') },
        ],
      });
    });

    data.projects.forEach((p, i) => {
      list.push({
        id: `prj-${p.id || i}`,
        sourceId: p.id,
        category: 'Projects',
        moduleLabel: 'Contracts & WOs',
        subType: p.sector === 'GOV' ? `Gov · ${p.departmentType || 'SOR'}` : 'Private EPC',
        refNo: p.projectCode,
        title: p.name,
        party: p.client,
        projectCode: p.projectCode,
        sector: p.sector,
        date: p.startDate || '',
        amount: p.contractValue,
        status: p.status,
        route: 'contracts',
        details: [
          { label: 'Project Code', value: p.projectCode },
          { label: 'Client / Authority', value: p.client },
          { label: 'Sector', value: p.sector === 'GOV' ? `Government (${p.departmentType || 'EPC'})` : 'Private' },
          { label: 'Contract Value', value: formatINR(p.contractValue) },
          { label: 'Budget / Committed / Actual', value: `${formatINR(p.budgetCost, true)} / ${formatINR(p.committedCost, true)} / ${formatINR(p.actualCost, true)}` },
          { label: 'Physical Progress', value: `${p.progressPercent}%` },
          { label: 'Timeline', value: `${p.startDate || '—'} to ${p.endDate || '—'}` },
          { label: 'LoA Ref', value: p.loaRef || '—' },
          { label: 'Status', value: p.status },
        ],
      });
    });

    data.tenders.forEach((t, i) => {
      list.push({
        id: `tnd-${t.id || i}`,
        sourceId: t.id,
        category: 'Tenders',
        moduleLabel: 'Tendering & BG',
        subType: t.portal,
        refNo: t.tenderNo,
        title: t.title,
        party: t.authority || t.portal,
        projectCode: '—',
        sector: t.sector,
        date: t.dueDate || '',
        amount: t.estimatedValue,
        status: t.status,
        route: 'tenders',
        details: [
          { label: 'Tender No.', value: t.tenderNo },
          { label: 'Portal & Sector', value: `${t.portal} · ${t.sector}` },
          { label: 'Authority', value: t.authority || '—' },
          { label: 'Estimated Value', value: formatINR(t.estimatedValue) },
          { label: 'EMD Amount', value: formatINR(t.emdAmount) },
          { label: 'BG Type & Expiry', value: `${t.bgType || 'None'}${t.bgExpiry ? ` · Exp ${t.bgExpiry}` : ''}` },
          { label: 'Due Date', value: t.dueDate || '—' },
          { label: 'Bid Status', value: t.status },
        ],
      });
    });

    data.vendors.forEach((v, i) => {
      list.push({
        id: `vnd-${v.id || i}`,
        sourceId: v.id,
        category: 'Vendors & Billing',
        moduleLabel: 'Vendors & Subcontractors',
        subType: v.category,
        refNo: v.vendorCode,
        title: v.name,
        party: v.contactPerson || v.email || v.category,
        projectCode: '—',
        sector: 'BOTH',
        date: '',
        status: v.onboardingStage,
        route: 'vendors',
        details: [
          { label: 'Vendor Code', value: v.vendorCode },
          { label: 'Category', value: v.category },
          { label: 'GSTIN / PAN', value: `${v.gstin || '—'} / ${v.pan || '—'}` },
          { label: 'MSME Status', value: v.msmeStatus || 'Not Registered' },
          { label: 'Bank Details', value: [v.bankName, v.ifscCode].filter(Boolean).join(' · ') || '—' },
          { label: 'Onboarding Stage', value: v.onboardingStage },
          { label: 'Rating', value: v.ratingScore ? `${v.ratingScore.toFixed(1)} / 5` : 'Unrated' },
        ],
      });
    });

    data.vendorWorkOrders.forEach((wo, i) => {
      list.push({
        id: `vwo-${wo.id || i}`,
        sourceId: wo.id,
        category: 'Vendors & Billing',
        moduleLabel: 'Vendors & Subcontractors',
        subType: wo.orderType,
        refNo: wo.woNo,
        title: wo.scopeSummary,
        party: wo.vendorName,
        projectCode: wo.projectCode || '—',
        sector: 'BOTH',
        date: '',
        amount: wo.totalValue,
        status: wo.status,
        route: 'vendors',
        details: [
          { label: 'Order No.', value: `${wo.woNo} (Rev ${wo.revisionNo})` },
          { label: 'Order Type', value: wo.orderType },
          { label: 'Vendor', value: wo.vendorName },
          { label: 'Project Code', value: wo.projectCode },
          { label: 'Total Value', value: formatINR(wo.totalValue) },
          { label: 'Retention / TDS', value: `${wo.retentionPercent ?? 0}% / ${wo.tdsPercent ?? 0}%` },
          { label: 'Status', value: wo.status },
        ],
      });
    });

    data.vendorBills.forEach((b, i) => {
      list.push({
        id: `vbill-${b.id || i}`,
        sourceId: b.id,
        category: 'Vendors & Billing',
        moduleLabel: 'Vendors & Subcontractors',
        subType: b.billType,
        refNo: b.billNo,
        title: `${b.billType} · ${b.woNo}`,
        party: b.vendorName,
        projectCode: b.projectCode || '—',
        sector: 'BOTH',
        date: b.billDate || '',
        amount: b.netPayable,
        status: b.paymentStatus,
        route: 'vendors',
        details: [
          { label: 'Bill No.', value: b.billNo },
          { label: 'Work Order', value: b.woNo },
          { label: 'Vendor', value: b.vendorName },
          { label: 'Bill Date', value: b.billDate },
          { label: 'Current Gross', value: formatINR(b.currentGrossAmount) },
          { label: 'Total Deductions', value: formatINR(b.totalDeductions) },
          { label: 'Net Payable', value: formatINR(b.netPayable) },
          { label: 'Payment Status', value: b.paymentStatus },
        ],
      });
    });

    data.vendorDocuments.forEach((doc, i) => {
      list.push({
        id: `vdoc-${doc.id || i}`,
        sourceId: doc.id,
        category: 'Vendors & Billing',
        moduleLabel: 'Vendor Compliance Vault',
        subType: doc.docType,
        refNo: doc.documentNo,
        title: `${doc.docType} — ${doc.vendorName}`,
        party: doc.vendorName,
        projectCode: '—',
        sector: 'BOTH',
        date: doc.expiryDate || doc.issueDate || '',
        amount: doc.amount,
        status: doc.status,
        route: 'vendors',
        details: [
          { label: 'Document No.', value: doc.documentNo },
          { label: 'Document Type', value: doc.docType },
          { label: 'Vendor', value: doc.vendorName },
          { label: 'Issuer', value: doc.issuer || '—' },
          { label: 'Issue / Expiry', value: `${doc.issueDate || '—'} / ${doc.expiryDate || '—'}` },
          { label: 'Status', value: doc.status },
        ],
      });
    });

    data.vendorEvaluations.forEach((ev, i) => {
      list.push({
        id: `vev-${ev.id || i}`,
        sourceId: ev.id,
        category: 'Vendors & Billing',
        moduleLabel: 'Vendor Performance',
        subType: 'KPI Evaluation',
        refNo: ev.refNo || `EVAL-${i + 1}`,
        title: `${ev.vendorName} — Score ${ev.weightedTotal.toFixed(1)}/5`,
        party: ev.evaluatorName,
        projectCode: ev.projectCode || '—',
        sector: 'BOTH',
        date: ev.evalDate || '',
        status: ev.weightedTotal >= 3.5 ? 'Verified' : 'Flagged',
        route: 'vendors',
        details: [
          { label: 'Vendor', value: ev.vendorName },
          { label: 'Evaluation Date', value: ev.evalDate },
          { label: 'Weighted Score', value: `${ev.weightedTotal.toFixed(2)} / 5.00` },
          { label: 'Breakdown (D/Q/S/P)', value: `${ev.deliveryScore} / ${ev.qualityScore} / ${ev.safetyScore} / ${ev.pricingScore}` },
          { label: 'Evaluator', value: ev.evaluatorName },
          { label: 'Remarks', value: ev.remarks || '—' },
        ],
      });
    });

    data.operations.forEach((o, i) => {
      list.push({
        id: `op-${o.id || i}`,
        sourceId: o.id,
        category: 'Site Operations',
        moduleLabel: opModuleLabel(o.module),
        subType: o.subType,
        refNo: o.refNo,
        title: o.title,
        party: o.partyName || opModuleLabel(o.module),
        projectCode: o.projectCode || '—',
        sector: o.sector || 'BOTH',
        date: o.date || '',
        amount: o.amount,
        status: o.status === 'Pending' ? 'Pending HO' : o.status,
        route: opModuleToRoute(o.module),
        details: [
          { label: 'Reference No.', value: o.refNo },
          { label: 'Module', value: `${opModuleLabel(o.module)} · ${o.subType}` },
          { label: 'Project Code', value: o.projectCode || '—' },
          { label: 'Party / Vendor', value: o.partyName || '—' },
          { label: 'Date', value: o.date || '—' },
          { label: 'Quantity', value: o.quantity ? `${o.quantity} ${o.unit || ''}` : '—' },
          { label: 'Amount', value: o.amount ? formatINR(o.amount) : '—' },
          { label: 'Status', value: o.status },
          { label: 'Notes', value: o.notes || '—' },
        ],
      });
    });

    data.approvals.forEach((a, i) => {
      list.push({
        id: `apr-${a.id || i}`,
        sourceId: a.id,
        category: 'Approvals & Masters',
        moduleLabel: 'HO Approvals Queue',
        subType: a.docType,
        refNo: a.refNo,
        title: a.title,
        party: `Maker: ${a.makerName}`,
        projectCode: a.projectCode || '—',
        sector: 'BOTH',
        date: '',
        amount: a.amount,
        status: a.stage,
        route: 'admin',
        details: [
          { label: 'Document Type', value: a.docType },
          { label: 'Ref No.', value: a.refNo },
          { label: 'Maker', value: a.makerName },
          { label: 'Required Role', value: a.requiredRole },
          { label: 'Amount', value: formatINR(a.amount) },
          { label: 'Stage', value: a.stage },
          { label: 'Checker Notes', value: a.checkerNotes || '—' },
        ],
      });
    });

    data.companies.forEach((c, i) => {
      list.push({
        id: `cmp-${c.id || i}`,
        sourceId: c.id,
        category: 'Approvals & Masters',
        moduleLabel: 'Company & JV Master',
        subType: c.entityType,
        refNo: c.code,
        title: c.name,
        party: c.leadPartner || c.gstin || c.entityType,
        projectCode: '—',
        sector: 'BOTH',
        date: '',
        status: c.status,
        route: 'admin',
        details: [
          { label: 'Entity Code', value: c.code },
          { label: 'Entity Type', value: c.entityType },
          { label: 'GSTIN / PAN', value: `${c.gstin || '—'} / ${c.pan || '—'}` },
          { label: 'JV Share', value: c.sharePercent ? `${c.sharePercent}%` : '—' },
          { label: 'Status', value: c.status },
        ],
      });
    });

    data.masterItems.forEach((m, i) => {
      list.push({
        id: `mst-${m.id || i}`,
        sourceId: m.id,
        category: 'Approvals & Masters',
        moduleLabel: 'Master Libraries',
        subType: m.category,
        refNo: m.code,
        title: m.name,
        party: m.hsnOrRef || m.unit,
        projectCode: '—',
        sector: m.sector || 'BOTH',
        date: '',
        amount: m.standardRate,
        status: 'Active',
        route: 'admin',
        details: [
          { label: 'Item Code', value: m.code },
          { label: 'Category', value: m.category },
          { label: 'HSN / SOR Ref', value: m.hsnOrRef || '—' },
          { label: 'Unit', value: m.unit },
          { label: 'Standard Rate', value: formatINR(m.standardRate) },
          { label: 'GST Rate', value: m.gstRate ? `${m.gstRate}%` : '—' },
        ],
      });
    });

    return list;
  }, [data]);

  const categoryCounts = useMemo(() => {
    const counts: Record<UnifiedCategory, number> = {
      ALL: allUnifiedRecords.length,
      Letters: 0,
      'Documents Store': 0,
      Projects: 0,
      Tenders: 0,
      'Vendors & Billing': 0,
      'Site Operations': 0,
      'Approvals & Masters': 0,
    };
    allUnifiedRecords.forEach((r) => {
      counts[r.category] += 1;
    });
    return counts;
  }, [allUnifiedRecords]);

  const filteredUnifiedRecords = useMemo(() => {
    return allUnifiedRecords.filter((r) => {
      if (sectorFilter !== 'ALL' && r.sector !== 'BOTH' && r.sector !== sectorFilter) return false;
      if (categoryFilter !== 'ALL' && r.category !== categoryFilter) return false;
      if (recordProjectFilter !== 'ALL' && r.projectCode !== recordProjectFilter) return false;
      if (statusGroupFilter !== 'ALL') {
        const s = r.status.toLowerCase();
        const isApproved = ['approved', 'active', 'completed', 'won', 'verified', 'paid', 'valid', 'approved (ap)'].some(
          (k) => s.includes(k)
        );
        const isFlagged = ['rejected', 'flagged', 'lost', 'expired', 'blacklisted', 'suspended'].some((k) =>
          s.includes(k)
        );
        if (statusGroupFilter === 'APPROVED' && !isApproved) return false;
        if (statusGroupFilter === 'FLAGGED' && !isFlagged) return false;
        if (statusGroupFilter === 'PENDING' && (isApproved || isFlagged)) return false;
      }
      return true;
    });
  }, [allUnifiedRecords, sectorFilter, categoryFilter, recordProjectFilter, statusGroupFilter]);

  // --- Columns for Letters Register Table ---
  const letterColumns: Column<LetterRecord>[] = [
    {
      key: 'ref',
      label: 'Ref No. & FY',
      sortValue: (l) => `${l.letterDate}-${l.refNo}`,
      csvValue: (l) => `${l.refNo} (${l.letterDate} · ${l.financialYear || deriveFinancialYear(l.letterDate)})`,
      render: (l) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {l.refNo}
          </div>
          <div className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
            {l.letterDate} · {l.financialYear || deriveFinancialYear(l.letterDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'kind',
      label: 'Type & Category',
      sortValue: (l) => l.documentKind || 'Official Letter',
      csvValue: (l) => `${l.documentKind || 'Official Letter'} · ${l.category}`,
      render: (l) => {
        const kind = l.documentKind || 'Official Letter';
        return (
          <div className="max-w-[200px]">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-900 dark:text-slate-100">
              {kind === 'Board Resolution' ? (
                <FileBadge2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              ) : kind === 'Custom Document' ? (
                <FileSliders className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              )}
              <span className="truncate">{kind}</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">{l.category}</div>
          </div>
        );
      },
    },
    {
      key: 'subject',
      label: 'Subject & Recipient',
      sortValue: (l) => l.customTitle || l.subject,
      csvValue: (l) => `${l.customTitle || l.subject} — ${l.recipientOrg}`,
      render: (l) => (
        <div className="max-w-sm">
          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
            {l.customTitle || l.subject}
          </div>
          <div className="text-xs text-slate-500 truncate">
            {[l.recipientName, l.recipientOrg].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'project',
      label: 'Project / WO',
      sortValue: (l) => l.projectCode || l.workOrderRef || '',
      csvValue: (l) => [l.projectCode, l.workOrderRef].filter(Boolean).join(' · '),
      render: (l) => (
        <div>
          <div className="font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {l.projectCode || '—'}
          </div>
          {l.workOrderRef && (
            <div className="font-mono text-[10px] text-slate-500 truncate max-w-[140px]">
              {l.workOrderRef}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'signatory',
      label: 'Signatory & Seal',
      sortValue: (l) => l.signatoryName,
      csvValue: (l) =>
        `${l.signatoryName}${l.jointSignEnabled && l.jointSignatoryName ? ` + ${l.jointSignatoryName}` : ''}`,
      render: (l) => (
        <div className="max-w-[180px]">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
            {l.signatoryName}
          </div>
          <div className="text-[11px] text-slate-500 truncate">
            {[
              l.signatureStyle === 'esigned' ? 'E-Signed' : null,
              l.jointSignEnabled && l.jointSignatoryName ? `Joint: ${l.jointSignatoryName}` : null,
              l.sealApplied ? (l.sealStyle === 'uploaded' ? 'Admin Seal' : 'Singo Seal') : 'No Seal',
              l.qrEnabled ? 'QR' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
      ),
    },
    {
      key: 'hoStatus',
      label: 'Approval Status',
      sortValue: (l) => l.hoStatus,
      csvValue: (l) =>
        l.hoStatus === 'Approved'
          ? 'Head Office Approved'
          : l.hoStatus === 'Pending'
          ? 'Pending HO / Dilbor'
          : l.hoStatus,
      render: (l) => (
        <div className={`text-xs font-semibold whitespace-nowrap ${statusTextClass(l.hoStatus)}`}>
          {l.hoStatus === 'Approved'
            ? 'Head Office Approved'
            : l.hoStatus === 'Pending'
            ? 'Pending HO / Dilbor'
            : l.hoStatus}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (l) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Preview A4 Letterhead"
            onClick={() => setPreviewLetter(l)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Email letter from your Gmail"
            onClick={() => openEmailForLetter(l)}
            className="p-1.5 rounded-lg text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] transition-colors cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
          </button>
          {l.id && (
            <button
              type="button"
              title="Open in Letterhead Composer"
              onClick={() => onOpenLetter(l.id!)}
              className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] transition-colors cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
          {l.id && (l.hoStatus !== 'Approved' || isSuperAdmin) && (
            <button
              type="button"
              title={
                l.hoStatus === 'Approved'
                  ? 'Delete archived letter (Super Admin only)'
                  : 'Delete draft letter'
              }
              onClick={async () => {
                await deleteRecord('letters', l.id!);
                await onRefresh();
                onToast?.(`Removed letter ${l.refNo} from archive.`, 'info');
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  // --- Columns for Unified All Records Table ---
  const unifiedColumns: Column<UnifiedRecord>[] = [
    {
      key: 'ref',
      label: 'Ref / Code',
      sortValue: (r) => r.refNo,
      csvValue: (r) => r.refNo,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {r.refNo}
          </div>
          <div className="text-[11px] text-slate-500">{r.subType}</div>
        </div>
      ),
    },
    {
      key: 'module',
      label: 'Module',
      sortValue: (r) => r.moduleLabel,
      csvValue: (r) => `${r.category} / ${r.moduleLabel}`,
      render: (r) => (
        <div>
          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {r.moduleLabel}
          </div>
          <div className="text-[11px] text-slate-500">{r.category}</div>
        </div>
      ),
    },
    {
      key: 'title',
      label: 'Record Title & Party',
      sortValue: (r) => r.title,
      csvValue: (r) => `${r.title} (${r.party})`,
      render: (r) => (
        <div className="max-w-sm">
          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{r.title}</div>
          <div className="text-xs text-slate-500 truncate">{r.party}</div>
        </div>
      ),
    },
    {
      key: 'project',
      label: 'Project',
      sortValue: (r) => r.projectCode,
      csvValue: (r) => r.projectCode,
      render: (r) => (
        <span className="font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
          {r.projectCode}
        </span>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      sortValue: (r) => r.date,
      csvValue: (r) => r.date,
      render: (r) => (
        <span className="font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
          {r.date || '—'}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Value',
      align: 'right',
      sortValue: (r) => r.amount || 0,
      csvValue: (r) => r.amount ?? '',
      render: (r) =>
        r.amount !== undefined && r.amount !== 0 ? (
          <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {formatINR(r.amount, true)}
          </span>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (r) => r.status,
      csvValue: (r) => r.status,
      render: (r) => (
        <span className={`text-xs font-semibold whitespace-nowrap ${statusTextClass(r.status)}`}>
          {r.status}
        </span>
      ),
    },
    {
      key: 'open',
      label: '',
      align: 'right',
      render: (r) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Inspect record details"
            onClick={() => setInspectedRecord(r)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={`Go to ${r.moduleLabel}`}
            onClick={() => (r.letterId ? onOpenLetter(r.letterId) : onNavigate(r.route))}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] transition-colors cursor-pointer"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  // Resolve Super-Admin-configured signatory seal & signature assets for the modal preview
  const previewAssets = useMemo(() => {
    if (!previewLetter) return null;
    const keySuffix = previewLetter.id || 'draft';
    const primaryUid = previewLetter.signatoryUserId || previewLetter.ownerId;
    const primarySigProfile = data.userSignatories.find(
      (s) => s.userId === primaryUid || s.id === primaryUid
    );
    const jointSigProfile = previewLetter.jointSignatoryUserId
      ? data.userSignatories.find(
          (s) =>
            s.userId === previewLetter.jointSignatoryUserId ||
            s.id === previewLetter.jointSignatoryUserId
        )
      : undefined;

    return {
      drawnSig: readLocalAsset(`singo-sig-${keySuffix}`),
      uploadedSig:
        primarySigProfile?.signatureDataUrl || readLocalAsset(`singo-sig-upload-${keySuffix}`),
      jointDrawnSig: readLocalAsset(`singo-sig-joint-${keySuffix}`),
      jointUploadedSig:
        jointSigProfile?.signatureDataUrl ||
        readLocalAsset(`singo-sig-joint-upload-${keySuffix}`),
      uploadedSeal: primarySigProfile?.sealDataUrl || readLocalAsset(`singo-seal-${keySuffix}`),
    };
  }, [previewLetter, data.userSignatories]);

  return (
    <div className="space-y-6">
      {/* Top Architectural Header & Segmented Register Switch */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Letters Register &amp; All ERP Records
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Central dispatch register for Singo official letters, board resolutions, custom
            documents, and every live record across Modules A–N.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Register view switcher"
            className="flex items-center gap-1 p-1 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'letters'}
              onClick={() => setActiveTab('letters')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                activeTab === 'letters'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <FilePenLine className="w-3.5 h-3.5" />
              Letters Register ({data.letters.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all-records'}
              onClick={() => setActiveTab('all-records')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap ${
                activeTab === 'all-records'
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              All Records ({allUnifiedRecords.length})
            </button>
          </div>

          <button type="button" onClick={onCreateNewLetter} className={btnPrimaryClass}>
            <FilePenLine className="w-4 h-4" />
            New Letter / Doc
          </button>
        </div>
      </div>

      {/* TAB 1: LETTERS & BOARD RESOLUTIONS REGISTER */}
      {activeTab === 'letters' && (
        <div key="tab-letters" className="erp-panel-reveal space-y-5">
          <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className={`${cardClass} erp-stagger-1 p-4`}>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Dispatched / Saved
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                {letterStats.total}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">All letterhead documents</div>
            </div>

            <div className={`${cardClass} erp-stagger-2 p-4`}>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                HO Approved &amp; Printable
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {letterStats.approved}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Signed &amp; locked for PDF</div>
            </div>

            <div className={`${cardClass} erp-stagger-3 p-4`}>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Pending HO Approval
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {letterStats.pending}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">Awaiting Director review</div>
            </div>

            <div className={`${cardClass} erp-stagger-4 p-4`}>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Board Res. &amp; Custom Docs
              </div>
              <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50">
                {letterStats.boardAndCustom}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">CTC resolutions &amp; certificates</div>
            </div>
          </div>

          <div className="no-print">
            <DataTable
              rows={filteredLetters}
              columns={letterColumns}
              loading={data.loading}
              searchPlaceholder="Search ref no., FY, subject, WO, recipient, signatory, project…"
              searchText={(l) =>
                `${l.refNo} ${l.financialYear || deriveFinancialYear(l.letterDate)} ${l.workOrderRef || ''} ${
                  l.documentKind || ''
                } ${l.category} ${l.customTitle || ''} ${l.subject} ${l.recipientName || ''} ${
                  l.recipientOrg
                } ${l.signatoryName} ${l.jointSignatoryName || ''} ${l.projectCode || ''}`
              }
              exportName="singo-letters-register"
              emptyTitle="No documents match your filter"
              emptyDescription="Create an official Singo letterhead letter, Board Resolution, or custom document to populate this permanent archive."
              emptyAction={
                <button type="button" onClick={onCreateNewLetter} className={btnPrimaryClass}>
                  <FilePenLine className="w-4 h-4" />
                  Draft first letterhead document
                </button>
              }
              onRowClick={(l) => setPreviewLetter(l)}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by financial year"
                    value={letterFyFilter}
                    onChange={(e) => setLetterFyFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <option value="ALL">All FYs</option>
                    {letterFinancialYears.map((fy) => (
                      <option key={fy} value={fy}>
                        {fy}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by document format"
                    value={kindFilter}
                    onChange={(e) => setKindFilter(e.target.value as 'ALL' | LetterDocumentKind)}
                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <option value="ALL">All Formats</option>
                    <option value="Official Letter">Official Letters</option>
                    <option value="Board Resolution">Board Resolutions</option>
                    <option value="Custom Document">Custom Documents</option>
                  </select>

                  <select
                    aria-label="Filter by approval status"
                    value={hoFilter}
                    onChange={(e) => setHoFilter(e.target.value as 'ALL' | HoStatus)}
                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="Pending">Pending HO / Dilbor</option>
                    <option value="Approved">Head Office Approved</option>
                    <option value="Rejected">Rejected</option>
                  </select>

                  {projectCodes.length > 0 && (
                    <select
                      aria-label="Filter by project"
                      value={letterProjectFilter}
                      onChange={(e) => setLetterProjectFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <option value="ALL">All Projects</option>
                      {projectCodes.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              }
            />
          </div>
        </div>
      )}

      {/* TAB 2: ALL ERP RECORDS MASTER LEDGER */}
      {activeTab === 'all-records' && (
        <div key="tab-all-records" className="erp-panel-reveal space-y-5">
          {/* Interactive Category Filter Strip */}
          <div className="no-print flex flex-wrap items-center gap-1.5 p-1.5 bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl">
            {(
              [
                'ALL',
                'Letters',
                'Documents Store',
                'Projects',
                'Tenders',
                'Vendors & Billing',
                'Site Operations',
                'Approvals & Masters',
              ] as UnifiedCategory[]
            ).map((cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-[var(--app-surface-muted)] hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{cat === 'ALL' ? 'All ERP Records' : cat}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'opacity-85' : 'text-slate-400'
                    }`}
                  >
                    {categoryCounts[cat]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="no-print">
            <DataTable
              rows={filteredUnifiedRecords}
              columns={unifiedColumns}
              loading={data.loading}
              searchPlaceholder="Search across all ERP modules by ref, title, party, project, status…"
              searchText={(r) =>
                `${r.refNo} ${r.category} ${r.moduleLabel} ${r.subType} ${r.title} ${r.party} ${r.projectCode} ${r.status} ${r.date}`
              }
              exportName="singo-all-erp-records"
              emptyTitle="No ERP records match these filters"
              emptyDescription="Adjust your module, status, or project filters, or add entries in any Singo ERP module."
              onRowClick={(r) => setInspectedRecord(r)}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter by status group"
                    value={statusGroupFilter}
                    onChange={(e) =>
                      setStatusGroupFilter(
                        e.target.value as 'ALL' | 'APPROVED' | 'PENDING' | 'FLAGGED'
                      )
                    }
                    className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="APPROVED">Approved / Active / Paid</option>
                    <option value="PENDING">Pending / Draft / In Progress</option>
                    <option value="FLAGGED">Flagged / Rejected / Expired</option>
                  </select>

                  {projectCodes.length > 0 && (
                    <select
                      aria-label="Filter by project"
                      value={recordProjectFilter}
                      onChange={(e) => setRecordProjectFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      <option value="ALL">All Projects</option>
                      {projectCodes.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              }
            />
          </div>
        </div>
      )}

      {/* A4 Letterhead Quick Preview, HO Approval & Print Modal */}
      <Modal
        open={Boolean(previewLetter)}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter ? `${previewLetter.refNo} · ${previewLetter.customTitle || previewLetter.subject}` : ''}
        subtitle={
          previewLetter
            ? `${previewLetter.documentKind || 'Official Letter'} · ${previewLetter.letterDate} · ${
                previewLetter.financialYear || deriveFinancialYear(previewLetter.letterDate)
              }`
            : undefined
        }
        extraWide
      >
        {previewLetter && previewAssets && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--app-border)]">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Status:{' '}
                <span className={`font-semibold ${statusTextClass(previewLetter.hoStatus)}`}>
                  {previewLetter.hoStatus === 'Approved'
                    ? 'Head Office Approved'
                    : previewLetter.hoStatus === 'Pending'
                    ? 'Pending Head Office / Dilbor Hossain Approval'
                    : previewLetter.hoStatus}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canApproveLetters && previewLetter.hoStatus !== 'Approved' && (
                  <button
                    type="button"
                    disabled={hoActionBusy}
                    onClick={() => handleHoDecision(previewLetter, 'Approved')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve Letter
                  </button>
                )}
                {canApproveLetters && previewLetter.hoStatus === 'Pending' && (
                  <button
                    type="button"
                    disabled={hoActionBusy}
                    onClick={() => handleHoDecision(previewLetter, 'Rejected')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEmailForLetter(previewLetter)}
                  className={btnSecondaryClass}
                >
                  <Mail className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Email Letter
                </button>
                {previewLetter.id && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = previewLetter.id!;
                      setPreviewLetter(null);
                      onOpenLetter(targetId);
                    }}
                    className={btnSecondaryClass}
                  >
                    <FilePenLine className="w-3.5 h-3.5" />
                    Open in Composer
                  </button>
                )}
                <button
                  type="button"
                  disabled={previewLetter.hoStatus !== 'Approved'}
                  onClick={() => window.print()}
                  title={
                    previewLetter.hoStatus === 'Approved'
                      ? 'Print or save A4 PDF'
                      : 'Head Office / Dilbor Hossain approval required before final print'
                  }
                  className={btnPrimaryClass}
                >
                  <Printer className="w-3.5 h-3.5" />
                  {previewLetter.hoStatus === 'Approved'
                    ? 'Print / Save PDF'
                    : 'HO Approval Required'}
                </button>
              </div>
            </div>

            <LetterheadPreview
              letter={previewLetter}
              drawnSignatureDataUrl={previewAssets.drawnSig}
              uploadedSignatureDataUrl={previewAssets.uploadedSig}
              jointDrawnSignatureDataUrl={previewAssets.jointDrawnSig}
              jointUploadedSignatureDataUrl={previewAssets.jointUploadedSig}
              uploadedSealDataUrl={previewAssets.uploadedSeal}
              isLockedApproved={previewLetter.hoStatus === 'Approved'}
            />
          </div>
        )}
      </Modal>

      {/* Unified Record Inspector Modal */}
      <Modal
        open={Boolean(inspectedRecord)}
        onClose={() => setInspectedRecord(null)}
        title={inspectedRecord?.title || 'Record Details'}
        subtitle={
          inspectedRecord
            ? `${inspectedRecord.moduleLabel} · ${inspectedRecord.refNo} · ${inspectedRecord.status}`
            : undefined
        }
        wide
      >
        {inspectedRecord && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {inspectedRecord.details.map((item) => (
                <div
                  key={item.label}
                  className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]"
                >
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {item.label}
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                    {item.value || '—'}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--app-border)]">
              <button
                type="button"
                onClick={() => setInspectedRecord(null)}
                className={btnSecondaryClass}
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = inspectedRecord;
                  setInspectedRecord(null);
                  if (target.letterId) {
                    onOpenLetter(target.letterId);
                  } else {
                    onNavigate(target.route);
                  }
                }}
                className={btnPrimaryClass}
              >
                Open in {inspectedRecord.moduleLabel}
                <ArrowUpRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </Modal>

      <EmailComposeModal
        open={Boolean(emailDraft)}
        onClose={() => setEmailDraft(null)}
        userEmail={userEmail || profile.email}
        draft={emailDraft}
        onToast={onToast}
      />
    </div>
  );
}
