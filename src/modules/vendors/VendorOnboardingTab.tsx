import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  FilePlus2,
  Pencil,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  ErpDataState,
  MsmeStatus,
  UserProfile,
  VendorCategory,
  VendorDocType,
  VendorDocument,
  VendorOnboardingStage,
  VendorRecord,
} from '../../lib/types';
import {
  advanceVendorStage,
  deleteRecord,
  saveVendor,
  saveVendorDocument,
} from '../../lib/erpService';
import { formatINR, statusTextClass, todayIso } from '../../lib/format';
import { getExpiryAlertMeta } from '../../lib/vendorCalculations';
import { Column, DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../../components/Field';

const CATEGORIES: VendorCategory[] = [
  'Material Supplier',
  'Equipment Rental',
  'Service Provider',
  'Labor / Work Subcontractor',
];

const MSME_OPTIONS: MsmeStatus[] = ['Not Registered', 'Micro', 'Small', 'Medium'];

const DOC_TYPES: VendorDocType[] = [
  'WC Policy',
  'CAR Policy',
  'Safety Certification',
  'NDA',
  'Trade License',
  'GST Certificate',
  'Cancelled Cheque',
  'Performance BG',
  'Advance BG',
  'Retention BG',
  'Statutory Compliance',
];

interface VendorOnboardingTabProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  canApproveProcurement: boolean;
  canApproveFinance: boolean;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export function VendorOnboardingTab({
  data,
  uid,
  profile,
  canApproveProcurement,
  canApproveFinance,
  isAdmin,
  onRefresh,
}: VendorOnboardingTabProps) {
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | VendorCategory>('ALL');
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [docModalOpen, setDocModalOpen] = useState(false);
  const [blacklistTarget, setBlacklistTarget] = useState<VendorRecord | null>(null);
  const [blacklistReason, setBlacklistReason] = useState('');
  const [busy, setBusy] = useState(false);

  const [vForm, setVForm] = useState({
    vendorCode: '',
    name: '',
    category: 'Material Supplier' as VendorCategory,
    gstin: '',
    pan: '',
    msmeStatus: 'Not Registered' as MsmeStatus,
    msmeRegNo: '',
    tradeLicenseNo: '',
    bankName: '',
    accountNo: '',
    ifscCode: '',
    cancelledChequeRef: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
  });

  const [dForm, setDForm] = useState({
    vendorId: '',
    docType: 'WC Policy' as VendorDocType,
    documentNo: '',
    issuer: '',
    amount: 0,
    issueDate: todayIso(),
    expiryDate: '',
    notes: '',
  });

  const filteredVendors = useMemo(
    () =>
      data.vendors.filter(
        (v) => categoryFilter === 'ALL' || v.category === categoryFilter
      ),
    [data.vendors, categoryFilter]
  );

  const expiringDocs = useMemo(
    () =>
      data.vendorDocuments
        .map((d) => ({ ...d, alert: getExpiryAlertMeta(d.expiryDate) }))
        .filter((d) => ['expired', '7d', '15d', '30d'].includes(d.alert.level) && d.status !== 'Released')
        .sort((a, b) => (a.alert.daysLeft ?? 999) - (b.alert.daysLeft ?? 999)),
    [data.vendorDocuments]
  );

  const openCreateVendor = () => {
    setEditingVendorId(null);
    setVForm({
      vendorCode: `VND-${String(data.vendors.length + 1).padStart(3, '0')}`,
      name: '',
      category: 'Material Supplier',
      gstin: '',
      pan: '',
      msmeStatus: 'Not Registered',
      msmeRegNo: '',
      tradeLicenseNo: '',
      bankName: '',
      accountNo: '',
      ifscCode: '',
      cancelledChequeRef: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
    });
    setVendorModalOpen(true);
  };

  const openEditVendor = (v: VendorRecord) => {
    setEditingVendorId(v.id || null);
    setVForm({
      vendorCode: v.vendorCode,
      name: v.name,
      category: v.category,
      gstin: v.gstin || '',
      pan: v.pan || '',
      msmeStatus: v.msmeStatus || 'Not Registered',
      msmeRegNo: v.msmeRegNo || '',
      tradeLicenseNo: v.tradeLicenseNo || '',
      bankName: v.bankName || '',
      accountNo: v.accountNo || '',
      ifscCode: v.ifscCode || '',
      cancelledChequeRef: v.cancelledChequeRef || '',
      contactPerson: v.contactPerson || '',
      phone: v.phone || '',
      email: v.email || '',
      address: v.address || '',
    });
    setVendorModalOpen(true);
  };

  const submitVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveVendor(
        uid,
        profile.displayName,
        {
          ...vForm,
          onboardingStage: 'Pending Procurement Review',
        },
        editingVendorId || undefined
      );
      setVendorModalOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleStageChange = async (vendor: VendorRecord, nextStage: VendorOnboardingStage) => {
    if (!vendor.id) return;
    setBusy(true);
    try {
      await advanceVendorStage(vendor.id, nextStage);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const confirmBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blacklistTarget?.id) return;
    setBusy(true);
    try {
      await advanceVendorStage(blacklistTarget.id, 'Blacklisted', blacklistReason);
      setBlacklistTarget(null);
      setBlacklistReason('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const submitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = data.vendors.find((v) => v.id === dForm.vendorId);
    if (!target) return;
    setBusy(true);
    try {
      const meta = getExpiryAlertMeta(dForm.expiryDate);
      const computedStatus: VendorDocument['status'] =
        meta.level === 'expired'
          ? 'Expired'
          : meta.level === '7d' || meta.level === '15d' || meta.level === '30d'
            ? 'Expiring Soon'
            : 'Valid';
      await saveVendorDocument(uid, {
        vendorId: target.id!,
        vendorName: target.name,
        docType: dForm.docType,
        documentNo: dForm.documentNo,
        issuer: dForm.issuer,
        amount: dForm.amount,
        issueDate: dForm.issueDate,
        expiryDate: dForm.expiryDate,
        status: computedStatus,
        notes: dForm.notes,
      });
      setDocModalOpen(false);
      setDForm({
        vendorId: data.vendors[0]?.id || '',
        docType: 'WC Policy',
        documentNo: '',
        issuer: '',
        amount: 0,
        issueDate: todayIso(),
        expiryDate: '',
        notes: '',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const vendorColumns: Column<VendorRecord>[] = [
    {
      key: 'vendor',
      label: 'Vendor / Subcontractor',
      sortValue: (r) => r.name,
      csvValue: (r) => `${r.vendorCode} - ${r.name}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {r.name}
            {r.flaggedForReview && r.onboardingStage !== 'Blacklisted' && (
              <span className="ml-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                Low-Score Flag
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 font-mono">
            {r.vendorCode} · {r.category} · {r.contactPerson || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'kyc',
      label: 'Tax & MSME KYC',
      csvValue: (r) => `GST:${r.gstin || ''} PAN:${r.pan || ''} MSME:${r.msmeStatus || ''}`,
      render: (r) => (
        <div className="text-xs font-mono">
          <div className="text-slate-700 dark:text-slate-300">GST: {r.gstin || 'Pending'}</div>
          <div className="text-slate-500">
            PAN: {r.pan || '—'} · MSME: {r.msmeStatus || 'Not Registered'}
          </div>
        </div>
      ),
    },
    {
      key: 'bank',
      label: 'Banking & Cheque',
      csvValue: (r) => `${r.bankName || ''} ${r.accountNo || ''} ${r.ifscCode || ''}`,
      render: (r) => (
        <div className="text-xs">
          <div className="text-slate-700 dark:text-slate-300 truncate max-w-[180px]">
            {r.bankName || 'Not provided'}
          </div>
          <div className="text-slate-500 font-mono">
            {r.accountNo ? `A/C …${r.accountNo.slice(-4)}` : '—'} · {r.ifscCode || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'rating',
      label: 'Score',
      align: 'right',
      sortValue: (r) => r.ratingScore ?? 0,
      csvValue: (r) => r.ratingScore ?? 0,
      render: (r) => {
        const score = r.ratingScore ?? 0;
        const cls =
          !r.ratingCount
            ? 'text-slate-400'
            : score >= 80
              ? 'text-emerald-700 dark:text-emerald-400'
              : score >= 60
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-rose-600 dark:text-rose-400';
        return (
          <span className={`font-mono text-xs font-semibold tabular-nums ${cls}`}>
            {r.ratingCount ? `${score}/100` : 'Unrated'}
          </span>
        );
      },
    },
    {
      key: 'stage',
      label: 'Onboarding Workflow',
      sortValue: (r) => r.onboardingStage,
      csvValue: (r) => r.onboardingStage,
      render: (r) => {
        const cls =
          r.onboardingStage === 'Approved'
            ? 'text-emerald-700 dark:text-emerald-400'
            : r.onboardingStage === 'Blacklisted'
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-amber-700 dark:text-amber-400';
        return <span className={`text-xs font-medium ${cls}`}>{r.onboardingStage}</span>;
      },
    },
    {
      key: 'actions',
      label: 'Workflow Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          {r.onboardingStage === 'Draft' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageChange(r, 'Pending Procurement Review')}
              className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Submit KYC
            </button>
          )}
          {r.onboardingStage === 'Pending Procurement Review' && canApproveProcurement && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageChange(r, 'Pending Finance Verification')}
              className="px-2 py-1 text-[11px] font-medium rounded border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer whitespace-nowrap"
            >
              Procurement OK → Finance
            </button>
          )}
          {r.onboardingStage === 'Pending Finance Verification' && canApproveFinance && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleStageChange(r, 'Approved')}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3 h-3" />
              Approve Vendor
            </button>
          )}
          {r.onboardingStage !== 'Blacklisted' && (canApproveProcurement || canApproveFinance) && (
            <button
              type="button"
              title="Blacklist vendor"
              onClick={() => {
                setBlacklistTarget(r);
                setBlacklistReason('');
              }}
              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Edit KYC"
            onClick={() => openEditVendor(r)}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {isAdmin && r.id && (
            <button
              type="button"
              title="Delete vendor"
              onClick={async () => {
                await deleteRecord('vendors', r.id!);
                await onRefresh();
              }}
              className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const docColumns: Column<VendorDocument>[] = [
    {
      key: 'vendor',
      label: 'Vendor & Document',
      sortValue: (r) => r.vendorName,
      csvValue: (r) => `${r.vendorName} - ${r.docType}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.docType}</div>
          <div className="text-xs text-slate-500">
            {r.vendorName} · <span className="font-mono">{r.documentNo}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'issuer',
      label: 'Issuer / Coverage',
      csvValue: (r) => `${r.issuer || ''} ${r.amount || 0}`,
      render: (r) => (
        <div className="text-xs">
          <div>{r.issuer || '—'}</div>
          {r.amount ? <div className="font-mono text-slate-500">{formatINR(r.amount)}</div> : null}
        </div>
      ),
    },
    {
      key: 'expiry',
      label: 'Expiry & 30/15/7d Alert',
      sortValue: (r) => r.expiryDate || '9999-12-31',
      csvValue: (r) => r.expiryDate || '',
      render: (r) => {
        const meta = getExpiryAlertMeta(r.expiryDate);
        const cls =
          meta.level === 'expired' || meta.level === '7d'
            ? 'text-rose-600 dark:text-rose-400 font-semibold'
            : meta.level === '15d' || meta.level === '30d'
              ? 'text-amber-700 dark:text-amber-400 font-medium'
              : 'text-emerald-700 dark:text-emerald-400';
        return (
          <div className="text-xs">
            <div className="font-mono">{r.expiryDate || 'Perpetual'}</div>
            <div className={cls}>{meta.label}</div>
          </div>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      csvValue: (r) => r.status,
      render: (r) => <span className={`text-xs font-medium ${statusTextClass(r.status)}`}>{r.status}</span>,
    },
    {
      key: 'del',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete document"
            onClick={async () => {
              await deleteRecord('vendorDocuments', r.id!);
              await onRefresh();
            }}
            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-8">
      {/* Automated Renewal Alert Strip (30/15/7 Days) */}
      {expiringDocs.length > 0 && (
        <div className={`${cardClass} p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-400">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Automated Compliance &amp; Bank Guarantee Renewal Alerts (30 / 15 / 7-Day Watch)
            </div>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {expiringDocs.length} action items
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
            {expiringDocs.slice(0, 6).map((d) => (
              <div
                key={d.id}
                className="flex items-start justify-between gap-2 py-2 border-b md:border-b-0 md:border-r last:border-0 border-slate-100 dark:border-slate-800 md:pr-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {d.docType} · {d.vendorName}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono truncate">
                    {d.documentNo} · Exp {d.expiryDate}
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono shrink-0 ${
                    d.alert.level === 'expired' || d.alert.level === '7d'
                      ? 'text-rose-600 dark:text-rose-400 font-semibold'
                      : 'text-amber-700 dark:text-amber-400 font-medium'
                  }`}
                >
                  {d.alert.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Vendor Master Directory */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Vendor &amp; Subcontractor Master (KYC &amp; Multi-Step Approval)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Draft → Pending Procurement Review → Pending Finance Verification → Approved / Blacklisted
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
              {(['ALL', ...CATEGORIES] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat === 'ALL' ? 'All Categories' : cat.replace(' / Work', '')}
                </button>
              ))}
            </div>
            <button type="button" onClick={openCreateVendor} className={btnPrimaryClass}>
              <UserPlus className="w-4 h-4" />
              Onboard vendor
            </button>
          </div>
        </div>

        <DataTable
          rows={filteredVendors}
          columns={vendorColumns}
          loading={data.loading}
          searchPlaceholder="Search vendor name, code, GSTIN, PAN, IFSC…"
          searchText={(r) => `${r.vendorCode} ${r.name} ${r.category} ${r.gstin || ''} ${r.pan || ''} ${r.ifscCode || ''}`}
          exportName="singo-vendor-master"
          emptyTitle="No vendors or subcontractors onboarded yet"
          emptyDescription="Register material suppliers, equipment rental vendors, service providers, and labor subcontractors with GST, PAN, MSME, and bank KYC."
        />
      </div>

      {/* Compliance Document & Bank Guarantee Vault */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Compliance Document Vault &amp; Bank Guarantee Register
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Track WC / CAR insurance policies, safety certifications, NDAs, trade licenses, and Performance / Advance BGs
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDForm((f) => ({ ...f, vendorId: data.vendors[0]?.id || '' }));
              setDocModalOpen(true);
            }}
            disabled={data.vendors.length === 0}
            className={btnSecondaryClass}
          >
            <FilePlus2 className="w-4 h-4" />
            Add compliance doc / BG
          </button>
        </div>

        <DataTable
          rows={data.vendorDocuments}
          columns={docColumns}
          loading={data.loading}
          searchPlaceholder="Search policy no., BG ref, vendor, issuer…"
          searchText={(r) => `${r.vendorName} ${r.docType} ${r.documentNo} ${r.issuer || ''}`}
          exportName="singo-vendor-compliance-vault"
          emptyTitle="No compliance documents or Bank Guarantees logged"
          emptyDescription="Upload WC/CAR insurance, safety certificates, NDAs, and Performance BGs to activate 30/15/7-day renewal tracking."
        />
      </div>

      {/* Vendor Onboarding / KYC Modal */}
      <Modal
        open={vendorModalOpen}
        onClose={() => setVendorModalOpen(false)}
        title={editingVendorId ? 'Update Vendor KYC & Bank Details' : 'Onboard New Vendor / Subcontractor'}
        wide
      >
        <form onSubmit={submitVendor} className="grid sm:grid-cols-2 gap-4">
          <Field label="Vendor Code" required>
            <input
              required
              disabled={Boolean(editingVendorId)}
              value={vForm.vendorCode}
              onChange={(e) => setVForm({ ...vForm, vendorCode: e.target.value })}
              placeholder="VND-MAT-004"
              className={inputClass}
            />
          </Field>
          <Field label="Category" required>
            <select
              value={vForm.category}
              onChange={(e) => setVForm({ ...vForm, category: e.target.value as VendorCategory })}
              className={inputClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Legal Entity Name" required className="sm:col-span-2">
            <input
              required
              value={vForm.name}
              onChange={(e) => setVForm({ ...vForm, name: e.target.value })}
              placeholder="Assam Infra & Civil Works Pvt Ltd"
              className={inputClass}
            />
          </Field>
          <Field label="GSTIN / VAT No.">
            <input value={vForm.gstin} onChange={(e) => setVForm({ ...vForm, gstin: e.target.value.toUpperCase() })} placeholder="18AABCS1429B1Z5" className={inputClass} />
          </Field>
          <Field label="PAN / Tax ID">
            <input value={vForm.pan} onChange={(e) => setVForm({ ...vForm, pan: e.target.value.toUpperCase() })} placeholder="AABCS1429B" className={inputClass} />
          </Field>
          <Field label="MSME Status">
            <select value={vForm.msmeStatus} onChange={(e) => setVForm({ ...vForm, msmeStatus: e.target.value as MsmeStatus })} className={inputClass}>
              {MSME_OPTIONS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </Field>
          <Field label="Udyam / MSME Reg. No.">
            <input value={vForm.msmeRegNo} onChange={(e) => setVForm({ ...vForm, msmeRegNo: e.target.value })} placeholder="UDYAM-AS-03-0041920" className={inputClass} />
          </Field>
          <Field label="Trade / CLRA License No.">
            <input value={vForm.tradeLicenseNo} onChange={(e) => setVForm({ ...vForm, tradeLicenseNo: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Cancelled Cheque Ref">
            <input value={vForm.cancelledChequeRef} onChange={(e) => setVForm({ ...vForm, cancelledChequeRef: e.target.value })} placeholder="CHQ-SBI-00192.pdf" className={inputClass} />
          </Field>
          <Field label="Bank Name & Branch">
            <input value={vForm.bankName} onChange={(e) => setVForm({ ...vForm, bankName: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Account Number">
            <input value={vForm.accountNo} onChange={(e) => setVForm({ ...vForm, accountNo: e.target.value })} className={inputClass} />
          </Field>
          <Field label="IFSC / SWIFT Code">
            <input value={vForm.ifscCode} onChange={(e) => setVForm({ ...vForm, ifscCode: e.target.value.toUpperCase() })} placeholder="SBIN0003030" className={inputClass} />
          </Field>
          <Field label="Primary Contact Person">
            <input value={vForm.contactPerson} onChange={(e) => setVForm({ ...vForm, contactPerson: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Phone">
            <input value={vForm.phone} onChange={(e) => setVForm({ ...vForm, phone: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Email">
            <input type="email" value={vForm.email} onChange={(e) => setVForm({ ...vForm, email: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Registered Address" className="sm:col-span-2">
            <input value={vForm.address} onChange={(e) => setVForm({ ...vForm, address: e.target.value })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              New vendors enter Procurement Review and queue Head Office approval.
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setVendorModalOpen(false)} className={btnSecondaryClass}>Cancel</button>
              <button type="submit" disabled={busy} className={btnPrimaryClass}>
                {busy ? 'Saving…' : editingVendorId ? 'Update KYC' : 'Submit for review'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Compliance Document / BG Modal */}
      <Modal open={docModalOpen} onClose={() => setDocModalOpen(false)} title="Log Compliance Document / Bank Guarantee">
        <form onSubmit={submitDoc} className="space-y-4">
          <Field label="Vendor / Subcontractor" required>
            <select required value={dForm.vendorId} onChange={(e) => setDForm({ ...dForm, vendorId: e.target.value })} className={inputClass}>
              <option value="">Select vendor…</option>
              {data.vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.vendorCode} · {v.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Document Type" required>
              <select value={dForm.docType} onChange={(e) => setDForm({ ...dForm, docType: e.target.value as VendorDocType })} className={inputClass}>
                {DOC_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Policy / BG / License No." required>
              <input required value={dForm.documentNo} onChange={(e) => setDForm({ ...dForm, documentNo: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Issuing Bank / Insurer / Authority">
              <input value={dForm.issuer} onChange={(e) => setDForm({ ...dForm, issuer: e.target.value })} className={inputClass} />
            </Field>
            <Field label="BG / Policy Value (₹)">
              <input type="number" min={0} value={dForm.amount} onChange={(e) => setDForm({ ...dForm, amount: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Issue Date">
              <input type="date" value={dForm.issueDate} onChange={(e) => setDForm({ ...dForm, issueDate: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Expiry Date (Renewal Alert)">
              <input type="date" value={dForm.expiryDate} onChange={(e) => setDForm({ ...dForm, expiryDate: e.target.value })} className={inputClass} />
            </Field>
          </div>
          <Field label="Remarks">
            <textarea rows={2} value={dForm.notes} onChange={(e) => setDForm({ ...dForm, notes: e.target.value })} className={inputClass} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDocModalOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>{busy ? 'Saving…' : 'Save document'}</button>
          </div>
        </form>
      </Modal>

      {/* Blacklist Confirmation Modal */}
      <Modal open={Boolean(blacklistTarget)} onClose={() => setBlacklistTarget(null)} title="Blacklist Vendor / Subcontractor">
        <form onSubmit={confirmBlacklist} className="space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Blacklisting <strong>{blacklistTarget?.name}</strong> blocks them from future RFQ awards and Work Order creation.
          </p>
          <Field label="Reason for Blacklisting" required>
            <textarea
              required
              rows={3}
              value={blacklistReason}
              onChange={(e) => setBlacklistReason(e.target.value)}
              placeholder="Repeated safety violations, fake MTC certificates, or abandoned site scope…"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBlacklistTarget(null)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Updating…' : 'Confirm blacklist'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
