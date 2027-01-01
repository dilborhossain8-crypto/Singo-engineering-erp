import React, { useMemo, useState } from 'react';
import { AlertCircle, Download, Paperclip, Plus, Receipt, Trash2 } from 'lucide-react';
import {
  ErpDataState,
  OperationalModule,
  OperationalRecord,
  OpStatus,
  PaymentMode,
  ProjectRecord,
  SectorFilter,
} from '../lib/types';
import { deleteRecord, saveOperation } from '../lib/erpService';
import { formatFileSize, getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { formatINR, slugId, statusTextClass, todayIso } from '../lib/format';
import { Column, DataTable } from './DataTable';
import { Modal } from './Modal';
import { btnPrimaryClass, btnSecondaryClass, Field, inputClass } from './Field';

interface ModuleWorkbenchProps {
  module: OperationalModule;
  heading: string;
  description: string;
  subTypes: string[];
  data: ErpDataState;
  uid: string;
  makerName?: string;
  canHoApprove?: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  exportName: string;
  partyLabel?: string;
  amountLabel?: string;
  unitPlaceholder?: string;
  defaultSubType?: string;
  extraColumns?: Column<OperationalRecord>[];
  topContent?: React.ReactNode;
  headerActions?: React.ReactNode;
}

const PAYMENT_MODES: PaymentMode[] = [
  'NEFT/RTGS',
  'UPI',
  'Cheque',
  'Bank Transfer',
  'Card',
  'Cash',
];

function isPaymentEntry(module: OperationalModule, subType: string): boolean {
  const s = subType.toLowerCase();
  if (/payment|payout|disbursement|advance|khoraki|cheque|settlement|remittance/.test(s)) {
    return true;
  }
  if (module === 'billing' && /receipt|payment|release/.test(s)) return true;
  return false;
}

function isExpenseEntry(module: OperationalModule, subType: string, amount: number): boolean {
  const s = subType.toLowerCase();
  if (
    /expense|cost|fuel|diesel|maint|repair|petty|purchase|rent|hire|debit|overhead|bill|voucher/.test(
      s
    )
  ) {
    return true;
  }
  if (module === 'finance' && amount > 0) return true;
  return false;
}

export function ModuleWorkbench({
  module,
  heading,
  description,
  subTypes,
  data,
  uid,
  makerName = 'ERP User',
  canHoApprove = false,
  sectorFilter,
  onRefresh,
  exportName,
  partyLabel = 'Party / Vendor / Authority',
  amountLabel = 'Amount (₹)',
  unitPlaceholder = 'MT / Cum / Nos / Hour',
  defaultSubType,
  extraColumns = [],
  topContent,
  headerActions,
}: ModuleWorkbenchProps) {
  const [subFilter, setSubFilter] = useState<string>('ALL');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    subType: defaultSubType || subTypes[0],
    refNo: '',
    projectCode: data.projects[0]?.projectCode || '',
    sector: 'BOTH' as 'GOV' | 'PRIVATE' | 'BOTH',
    title: '',
    partyName: '',
    date: todayIso(),
    amount: 0,
    quantity: 0,
    unit: '',
    status: 'Pending' as OpStatus,
    notes: '',
    paymentMode: 'NEFT/RTGS' as PaymentMode,
    paymentRefNo: '',
    paymentReceiptUrl: '',
  });

  const requiresPaymentRefAndReceipt = useMemo(
    () => isPaymentEntry(module, form.subType),
    [module, form.subType]
  );

  const requiresReceipt = useMemo(
    () =>
      requiresPaymentRefAndReceipt ||
      isExpenseEntry(module, form.subType, Number(form.amount || 0)),
    [requiresPaymentRefAndReceipt, module, form.subType, form.amount]
  );

  const rows = useMemo(
    () =>
      data.operations.filter((o) => {
        if (o.module !== module) return false;
        if (subFilter !== 'ALL' && o.subType !== subFilter) return false;
        if (sectorFilter !== 'ALL' && o.sector && o.sector !== 'BOTH' && o.sector !== sectorFilter) {
          return false;
        }
        return true;
      }),
    [data.operations, module, subFilter, sectorFilter]
  );

  const handleDownloadReceipt = async (r: OperationalRecord) => {
    if (r.paymentReceiptLocalKey) {
      const stored = await getLocalDocFile(r.paymentReceiptLocalKey);
      if (stored) {
        const url = URL.createObjectURL(stored.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = stored.name || r.paymentReceiptName || `receipt-${r.refNo}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
    }
    if (r.paymentReceiptUrl) {
      const a = document.createElement('a');
      a.href = r.paymentReceiptUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedRef = form.paymentRefNo.trim();
    const trimmedUrl = form.paymentReceiptUrl.trim();
    const hasReceipt = Boolean(receiptFile || trimmedUrl);

    if (requiresPaymentRefAndReceipt && !trimmedRef) {
      setFormError(
        'Payment Reference No. (UTR / NEFT / Cheque / UPI Ref) is mandatory for all payment entries.'
      );
      return;
    }

    if (requiresReceipt && !hasReceipt) {
      setFormError(
        'Payment Receipt is mandatory for all expense and payment entries. Upload a receipt file or paste a receipt link.'
      );
      return;
    }

    if (receiptFile && receiptFile.size > 15 * 1024 * 1024) {
      setFormError('Payment receipt file must be 15 MB or smaller.');
      return;
    }

    setBusy(true);
    try {
      let paymentReceiptLocalKey: string | undefined;
      let paymentReceiptName: string | undefined;
      let paymentReceiptMimeType: string | undefined;

      if (receiptFile) {
        paymentReceiptLocalKey = slugId('rcpt');
        await saveLocalDocFile(paymentReceiptLocalKey, receiptFile);
        paymentReceiptName = receiptFile.name;
        paymentReceiptMimeType = receiptFile.type || 'application/octet-stream';
      }

      await saveOperation(
        uid,
        {
          module,
          subType: form.subType,
          refNo: form.refNo,
          projectCode: form.projectCode,
          sector: form.sector,
          title: form.title,
          partyName: form.partyName,
          date: form.date,
          amount: form.amount,
          quantity: form.quantity,
          unit: form.unit,
          status: 'Pending',
          notes: form.notes,
          paymentMode: trimmedRef || hasReceipt ? form.paymentMode : undefined,
          paymentRefNo: trimmedRef || undefined,
          paymentReceiptName,
          paymentReceiptUrl: trimmedUrl || undefined,
          paymentReceiptLocalKey,
          paymentReceiptMimeType,
        },
        undefined,
        makerName
      );
      setOpen(false);
      setReceiptFile(null);
      setFormError(null);
      setForm({
        ...form,
        refNo: '',
        title: '',
        partyName: '',
        amount: 0,
        quantity: 0,
        notes: '',
        paymentRefNo: '',
        paymentReceiptUrl: '',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<OperationalRecord>[] = [
    {
      key: 'ref',
      label: 'Ref / Type',
      sortValue: (r) => r.refNo,
      csvValue: (r) => `${r.refNo} (${r.subType})`,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100">
            {r.refNo}
          </div>
          <div className="text-[11px] text-slate-500">{r.subType}</div>
        </div>
      ),
    },
    {
      key: 'title',
      label: 'Description',
      sortValue: (r) => r.title,
      csvValue: (r) => r.title,
      render: (r) => (
        <div className="max-w-md">
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.title}</div>
          <div className="text-xs text-slate-500 truncate">
            {[r.projectCode, r.partyName, r.notes].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      sortValue: (r) => r.date || '',
      csvValue: (r) => r.date,
      render: (r) => <span className="font-mono text-xs whitespace-nowrap">{r.date || '—'}</span>,
    },
    {
      key: 'qty',
      label: 'Qty',
      align: 'right',
      sortValue: (r) => r.quantity || 0,
      csvValue: (r) => (r.quantity ? `${r.quantity} ${r.unit || ''}` : ''),
      render: (r) =>
        r.quantity !== undefined && r.quantity !== 0 ? (
          <span className="font-mono text-xs whitespace-nowrap">
            {r.quantity} {r.unit || ''}
          </span>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'amount',
      label: 'Value',
      align: 'right',
      sortValue: (r) => r.amount || 0,
      csvValue: (r) => r.amount,
      render: (r) =>
        r.amount !== undefined && r.amount !== 0 ? (
          <span className="font-mono text-xs whitespace-nowrap">{formatINR(r.amount)}</span>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'receipt',
      label: 'Receipt / Pay Ref',
      sortValue: (r) => r.paymentRefNo || r.paymentReceiptName || '',
      csvValue: (r) =>
        [r.paymentMode, r.paymentRefNo, r.paymentReceiptName || r.paymentReceiptUrl]
          .filter(Boolean)
          .join(' | '),
      render: (r) => {
        const hasReceipt = Boolean(r.paymentReceiptLocalKey || r.paymentReceiptUrl);
        if (!r.paymentRefNo && !hasReceipt) {
          return <span className="text-xs text-slate-400">—</span>;
        }
        return (
          <div className="space-y-0.5 text-[11px]">
            {r.paymentRefNo && (
              <div className="font-mono text-slate-800 dark:text-slate-200 whitespace-nowrap">
                {r.paymentMode ? `${r.paymentMode}: ` : ''}
                {r.paymentRefNo}
              </div>
            )}
            {hasReceipt && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDownloadReceipt(r);
                }}
                className="inline-flex items-center gap-1 text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline font-medium cursor-pointer"
              >
                <Download className="w-3 h-3" />
                {r.paymentReceiptName ? r.paymentReceiptName.slice(0, 18) : 'View Receipt'}
              </button>
            )}
          </div>
        );
      },
    },
    ...extraColumns,
    {
      key: 'status',
      label: 'HO Approval',
      sortValue: (r) => r.status,
      csvValue: (r) => r.status,
      render: (r) =>
        r.id && canHoApprove ? (
          <select
            aria-label={`Change status for ${r.refNo}`}
            value={r.status}
            onChange={async (e) => {
              await saveOperation(
                uid,
                {
                  module: r.module,
                  subType: r.subType,
                  refNo: r.refNo,
                  projectCode: r.projectCode,
                  sector: r.sector,
                  title: r.title,
                  partyName: r.partyName,
                  date: r.date,
                  amount: r.amount,
                  quantity: r.quantity,
                  unit: r.unit,
                  status: e.target.value as OpStatus,
                  notes: r.notes,
                  metrics: r.metrics,
                  paymentMode: r.paymentMode,
                  paymentRefNo: r.paymentRefNo,
                  paymentReceiptName: r.paymentReceiptName,
                  paymentReceiptUrl: r.paymentReceiptUrl,
                  paymentReceiptLocalKey: r.paymentReceiptLocalKey,
                  paymentReceiptMimeType: r.paymentReceiptMimeType,
                },
                r.id
              );
              await onRefresh();
            }}
            className={`text-xs font-medium bg-transparent border-0 p-0 focus:outline-none cursor-pointer ${statusTextClass(
              r.status
            )}`}
          >
            {(['Draft', 'Pending', 'Verified', 'Approved', 'Rejected', 'Completed', 'Flagged'] as OpStatus[]).map(
              (s) => (
                <option key={s} value={s} className="text-slate-900 bg-white">
                  {s === 'Pending' ? 'Pending HO' : s}
                </option>
              )
            )}
          </select>
        ) : (
          <span className={`text-xs font-medium ${statusTextClass(r.status)}`}>
            {r.status === 'Pending' ? 'Pending HO' : r.status}
          </span>
        ),
    },
    {
      key: 'del',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete record"
            onClick={async () => {
              await deleteRecord('operations', r.id!);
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {heading}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {headerActions}
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setReceiptFile(null);
              setOpen(true);
            }}
            className={btnPrimaryClass}
          >
            <Plus className="w-4 h-4" />
            Add record
          </button>
        </div>
      </div>

      {topContent}

      <DataTable
        rows={rows}
        columns={columns}
        loading={data.loading}
        searchPlaceholder="Search ref no., description, project, party, payment ref…"
        searchText={(r) =>
          `${r.refNo} ${r.subType} ${r.title} ${r.projectCode || ''} ${r.partyName || ''} ${r.notes || ''} ${r.paymentRefNo || ''}`
        }
        exportName={exportName}
        emptyTitle="No records in this module yet"
        emptyDescription="Click 'Add record' to create an entry persisted directly to Firestore."
        toolbarExtra={
          subTypes.length > 1 ? (
            <select
              value={subFilter}
              onChange={(e) => setSubFilter(e.target.value)}
              aria-label="Filter by type"
              className="px-2.5 py-1.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <option value="ALL">All Types</option>
              {subTypes.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          ) : undefined
        }
      />

      <Modal open={open} onClose={() => setOpen(false)} title={`New ${heading} Entry`} wide>
        <form onSubmit={submit} className="grid sm:grid-cols-2 gap-4">
          <Field label="Record Type" required>
            <select
              value={form.subType}
              onChange={(e) => {
                setFormError(null);
                setForm({ ...form, subType: e.target.value });
              }}
              className={inputClass}
            >
              {subTypes.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Voucher / Document Ref No." required>
            <input
              required
              value={form.refNo}
              onChange={(e) => setForm({ ...form, refNo: e.target.value })}
              placeholder="REF/2027/001"
              className={inputClass}
            />
          </Field>
          <Field label="Title / Description" required className="sm:col-span-2">
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Project Code">
            <input
              list="erp-project-codes"
              value={form.projectCode}
              onChange={(e) => setForm({ ...form, projectCode: e.target.value })}
              placeholder="PRJ-PWD-01"
              className={inputClass}
            />
            <datalist id="erp-project-codes">
              {data.projects.map((p: ProjectRecord) => (
                <option key={p.projectCode} value={p.projectCode}>
                  {p.name}
                </option>
              ))}
            </datalist>
          </Field>
          <Field label="Sector">
            <select
              value={form.sector}
              onChange={(e) => setForm({ ...form, sector: e.target.value as 'GOV' | 'PRIVATE' | 'BOTH' })}
              className={inputClass}
            >
              <option value="BOTH">Both / Shared</option>
              <option value="GOV">Government</option>
              <option value="PRIVATE">Private</option>
            </select>
          </Field>
          <Field label={partyLabel}>
            <input
              value={form.partyName}
              onChange={(e) => setForm({ ...form, partyName: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Date">
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Quantity">
            <input
              type="number"
              step="0.01"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <Field label="Unit">
            <input
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              placeholder={unitPlaceholder}
              className={inputClass}
            />
          </Field>
          <Field label={amountLabel}>
            <input
              type="number"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <Field label="Head Office Approval">
            <div className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-amber-700 dark:text-amber-400 font-medium">
              Pending HO Approval (auto-routed on save)
            </div>
          </Field>

          {/* Payment Receipt & Payment Reference Compliance Block */}
          <div className="sm:col-span-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Receipt className="w-4 h-4 text-[var(--accent)]" />
                <span>
                  {requiresPaymentRefAndReceipt
                    ? 'Payment Compliance — Receipt & Reference No. Required'
                    : requiresReceipt
                    ? 'Expense Compliance — Payment Receipt Required'
                    : 'Payment Receipt & Reference (Optional for non-monetary logs)'}
                </span>
              </div>
              {(requiresReceipt || requiresPaymentRefAndReceipt) && (
                <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  Mandatory
                </span>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Payment Mode">
                <select
                  value={form.paymentMode}
                  onChange={(e) => setForm({ ...form, paymentMode: e.target.value as PaymentMode })}
                  className={inputClass}
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label="Payment Ref No. (UTR / NEFT / Cheque / UPI)"
                required={requiresPaymentRefAndReceipt}
              >
                <input
                  required={requiresPaymentRefAndReceipt}
                  value={form.paymentRefNo}
                  onChange={(e) => {
                    setFormError(null);
                    setForm({ ...form, paymentRefNo: e.target.value });
                  }}
                  placeholder="e.g., UTR260418992341 / CHQ-44109"
                  className={inputClass}
                />
              </Field>
              <Field
                label="Upload Payment Receipt (PDF / Image)"
                required={requiresReceipt && !form.paymentReceiptUrl.trim()}
              >
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => {
                    setFormError(null);
                    setReceiptFile(e.target.files?.[0] || null);
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
                />
                {receiptFile && (
                  <p className="mt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <Paperclip className="w-3 h-3" />
                    {receiptFile.name} ({formatFileSize(receiptFile.size)})
                  </p>
                )}
              </Field>
              <Field label="Or Payment Receipt Link (URL)" hint="Optional if file uploaded">
                <input
                  type="url"
                  value={form.paymentReceiptUrl}
                  onChange={(e) => {
                    setFormError(null);
                    setForm({ ...form, paymentReceiptUrl: e.target.value });
                  }}
                  placeholder="https://drive.google.com/…"
                  className={inputClass}
                />
              </Field>
            </div>
          </div>

          <Field label="Notes / Compliance Remarks" className="sm:col-span-2">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputClass}
            />
          </Field>

          {formError && (
            <div className="sm:col-span-2 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Submitting…' : 'Save & submit to HO'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

