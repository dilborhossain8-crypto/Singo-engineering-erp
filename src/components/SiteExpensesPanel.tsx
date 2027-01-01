import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileDown,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  ErpDataState,
  HoStatus,
  PaymentMode,
  SectorFilter,
  SiteExpenseCategory,
  SiteExpensePaymentStatus,
  SiteExpenseRecord,
} from '../lib/types';
import { SITE_EXPENSE_CATEGORIES } from '../lib/woPnlAnalytics';
import {
  deleteSiteExpense,
  saveSiteExpense,
  updateSiteExpenseHoStatus,
} from '../lib/erpService';
import { getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { exportToCsv, formatDate, formatINR, todayIso } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import { isActionCancelledError, isDuplicateEntryError } from '../lib/actionGuard';
import { NotificationTone } from './NotificationFooterDock';
import { Modal } from './Modal';
import {
  btnPrimaryClass,
  btnSecondaryClass,
  cardClass,
  Field,
  inputClass,
  selectClass,
  textareaClass,
} from './Field';

interface SiteExpensesPanelProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  isAdmin: boolean;
  sectorFilter: SectorFilter;
  initialProjectId?: string;
  openCreateForProjectId?: string | null;
  onConsumedOpenCreate?: () => void;
  onRefresh: () => Promise<void>;
  onToast?: (
    message: string,
    tone?: NotificationTone,
    options?: { title?: string; durationMs?: number }
  ) => void;
}

const PAYMENT_MODES: PaymentMode[] = [
  'Cash',
  'UPI',
  'NEFT/RTGS',
  'Bank Transfer',
  'Cheque',
  'Card',
];

const PAYMENT_STATUSES: SiteExpensePaymentStatus[] = ['Paid', 'Pending', 'Partially Paid'];

interface ExpenseFormState {
  voucherNo: string;
  expenseDate: string;
  projectId: string;
  category: SiteExpenseCategory;
  payeeName: string;
  description: string;
  billOrInvoiceNo: string;
  baseAmount: string;
  gstAmount: string;
  paymentStatus: SiteExpensePaymentStatus;
  paymentMode: PaymentMode;
  paymentRefNo: string;
  receiptFileName: string;
  receiptMimeType: string;
  receiptLocalKey: string;
  receiptUrl: string;
  notes: string;
}

function suggestVoucherNo(existing: SiteExpenseRecord[]): string {
  const ym = todayIso().slice(0, 7).replace('-', '');
  const prefix = `SE-${ym}-`;
  let maxSeq = 0;
  existing.forEach((e) => {
    if (e.voucherNo && e.voucherNo.toUpperCase().startsWith(prefix)) {
      const n = parseInt(e.voucherNo.slice(prefix.length), 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function SiteExpensesPanel({
  data,
  uid,
  makerName,
  canHoApprove,
  isAdmin,
  sectorFilter,
  initialProjectId = 'ALL',
  openCreateForProjectId,
  onConsumedOpenCreate,
  onRefresh,
  onToast,
}: SiteExpensesPanelProps) {
  const [woFilter, setWoFilter] = useState<string>(initialProjectId || 'ALL');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [payFilter, setPayFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const [previewDoc, setPreviewDoc] = useState<{
    name: string;
    url: string;
    mimeType: string;
  } | null>(null);

  const projects = useMemo(
    () => data.projects.filter((p) => sectorFilter === 'ALL' || p.sector === sectorFilter),
    [data.projects, sectorFilter]
  );

  const [form, setForm] = useState<ExpenseFormState>(() => ({
    voucherNo: suggestVoucherNo(data.siteExpenses),
    expenseDate: todayIso(),
    projectId: projects[0]?.id || '',
    category: 'Labor & Muster Roll',
    payeeName: '',
    description: '',
    billOrInvoiceNo: '',
    baseAmount: '',
    gstAmount: '0',
    paymentStatus: 'Paid',
    paymentMode: 'UPI',
    paymentRefNo: '',
    receiptFileName: '',
    receiptMimeType: '',
    receiptLocalKey: '',
    receiptUrl: '',
    notes: '',
  }));

  useEffect(() => {
    if (initialProjectId) {
      setWoFilter(initialProjectId);
    }
  }, [initialProjectId]);

  const openCreateModal = (preselectProjectId?: string) => {
    setEditingId(null);
    setReceiptFile(null);
    setFormError(null);
    setForm({
      voucherNo: suggestVoucherNo(data.siteExpenses),
      expenseDate: todayIso(),
      projectId:
        preselectProjectId ||
        (woFilter !== 'ALL' ? woFilter : projects[0]?.id || data.projects[0]?.id || ''),
      category: 'Labor & Muster Roll',
      payeeName: '',
      description: '',
      billOrInvoiceNo: '',
      baseAmount: '',
      gstAmount: '0',
      paymentStatus: 'Paid',
      paymentMode: 'UPI',
      paymentRefNo: '',
      receiptFileName: '',
      receiptMimeType: '',
      receiptLocalKey: '',
      receiptUrl: '',
      notes: '',
    });
    setModalOpen(true);
  };

  useEffect(() => {
    if (openCreateForProjectId) {
      openCreateModal(openCreateForProjectId);
      onConsumedOpenCreate?.();
    }
  }, [openCreateForProjectId]);

  const openEditModal = (rec: SiteExpenseRecord) => {
    setEditingId(rec.id || null);
    setReceiptFile(null);
    setFormError(null);
    setForm({
      voucherNo: rec.voucherNo,
      expenseDate: rec.expenseDate,
      projectId: rec.projectId,
      category: rec.category,
      payeeName: rec.payeeName,
      description: rec.description,
      billOrInvoiceNo: rec.billOrInvoiceNo || '',
      baseAmount: String(rec.baseAmount ?? 0),
      gstAmount: String(rec.gstAmount ?? 0),
      paymentStatus: rec.paymentStatus,
      paymentMode: rec.paymentMode || 'UPI',
      paymentRefNo: rec.paymentRefNo || '',
      receiptFileName: rec.receiptFileName || '',
      receiptMimeType: rec.receiptMimeType || '',
      receiptLocalKey: rec.receiptLocalKey || '',
      receiptUrl: rec.receiptUrl || '',
      notes: rec.notes || '',
    });
    setModalOpen(true);
  };

  const expenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...data.siteExpenses]
      .filter((e) => {
        if (sectorFilter !== 'ALL' && e.sector !== sectorFilter) return false;
        if (woFilter !== 'ALL' && e.projectId !== woFilter) return false;
        if (catFilter !== 'ALL' && e.category !== catFilter) return false;
        if (payFilter !== 'ALL' && e.paymentStatus !== payFilter) return false;
        if (!q) return true;
        return (
          e.voucherNo.toLowerCase().includes(q) ||
          e.projectCode.toLowerCase().includes(q) ||
          e.projectName.toLowerCase().includes(q) ||
          e.payeeName.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q) ||
          (e.paymentRefNo || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.expenseDate || '').localeCompare(a.expenseDate || ''));
  }, [data.siteExpenses, sectorFilter, woFilter, catFilter, payFilter, search]);

  const kpis = useMemo(() => {
    const valid = expenses.filter((e) => e.hoStatus !== 'Rejected');
    const total = valid.reduce((s, e) => s + Number(e.totalAmount || 0), 0);
    const paid = valid
      .filter((e) => e.paymentStatus === 'Paid')
      .reduce((s, e) => s + Number(e.totalAmount || 0), 0);
    const pendingPay = valid
      .filter((e) => e.paymentStatus !== 'Paid')
      .reduce((s, e) => s + Number(e.totalAmount || 0), 0);
    const pendingHo = expenses.filter((e) => e.hoStatus === 'Pending').length;
    const catTotals = new Map<string, number>();
    valid.forEach((e) => {
      catTotals.set(e.category, (catTotals.get(e.category) || 0) + Number(e.totalAmount || 0));
    });
    let topCat = '—';
    let topAmt = 0;
    catTotals.forEach((v, k) => {
      if (v > topAmt) {
        topAmt = v;
        topCat = k;
      }
    });
    return { total, paid, pendingPay, pendingHo, topCat, topAmt };
  }, [expenses]);

  const computedTotal = useMemo(() => {
    const base = Math.max(0, Number(form.baseAmount) || 0);
    const gst = Math.max(0, Number(form.gstAmount) || 0);
    return Number((base + gst).toFixed(2));
  }, [form.baseAmount, form.gstAmount]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const project = data.projects.find((p) => p.id === form.projectId);
    if (!project) {
      setFormError('Please select a valid Work Order / Project.');
      return;
    }
    if (!form.voucherNo.trim()) {
      setFormError('Voucher number is required.');
      return;
    }
    if (!form.payeeName.trim() || !form.description.trim()) {
      setFormError('Payee name and expense description are required.');
      return;
    }
    const baseAmt = Math.max(0, Number(form.baseAmount) || 0);
    const gstAmt = Math.max(0, Number(form.gstAmount) || 0);
    if (baseAmt + gstAmt <= 0) {
      setFormError('Expense amount must be greater than zero.');
      return;
    }

    setSaving(true);
    try {
      let receiptLocalKey = form.receiptLocalKey;
      let receiptFileName = form.receiptFileName;
      let receiptMimeType = form.receiptMimeType;

      if (receiptFile) {
        const key = `sexp_rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await saveLocalDocFile(key, receiptFile);
        receiptLocalKey = key;
        receiptFileName = receiptFile.name;
        receiptMimeType = receiptFile.type || 'application/octet-stream';
      }

      await saveSiteExpense(
        uid,
        makerName,
        {
          voucherNo: form.voucherNo.trim(),
          expenseDate: form.expenseDate || todayIso(),
          projectId: project.id!,
          projectCode: project.projectCode,
          projectName: project.name,
          workOrderRef: project.loaRef || project.projectCode,
          sector: project.sector,
          category: form.category,
          payeeName: form.payeeName.trim(),
          description: form.description.trim(),
          billOrInvoiceNo: form.billOrInvoiceNo.trim() || undefined,
          baseAmount: baseAmt,
          gstAmount: gstAmt,
          totalAmount: Number((baseAmt + gstAmt).toFixed(2)),
          paymentStatus: form.paymentStatus,
          paymentMode: form.paymentMode,
          paymentRefNo: form.paymentRefNo.trim() || undefined,
          receiptFileName: receiptFileName || undefined,
          receiptMimeType: receiptMimeType || undefined,
          receiptLocalKey: receiptLocalKey || undefined,
          receiptUrl: form.receiptUrl.trim() || undefined,
          createdByName: makerName,
          notes: form.notes.trim() || undefined,
        },
        editingId || undefined
      );

      setModalOpen(false);
      await onRefresh();
      onToast?.(
        `${form.voucherNo.trim()} (${project.projectCode}) saved and WO Profit & Loss updated.`,
        'success',
        { title: editingId ? 'Site Expense Updated' : 'Site Expense Recorded' }
      );
    } catch (err) {
      if (isActionCancelledError(err)) return;
      if (isDuplicateEntryError(err)) {
        setFormError(err.message);
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Failed to save site expense.');
    } finally {
      setSaving(false);
    }
  };

  const handleHoDecision = async (rec: SiteExpenseRecord, hoStatus: HoStatus) => {
    if (!rec.id) return;
    try {
      await updateSiteExpenseHoStatus(rec.id, hoStatus);
      await onRefresh();
      onToast?.(
        `${rec.voucherNo} (${rec.projectCode}) marked ${hoStatus}.`,
        hoStatus === 'Approved' ? 'success' : 'warning',
        { title: `Site Expense ${hoStatus}` }
      );
    } catch (err) {
      if (isActionCancelledError(err)) return;
      onToast?.(
        err instanceof Error ? err.message : 'Unable to update HO status.',
        'error',
        { title: 'Action Failed' }
      );
    }
  };

  const handleDelete = async (rec: SiteExpenseRecord) => {
    if (!rec.id) return;
    try {
      await deleteSiteExpense(rec.id);
      await onRefresh();
      onToast?.(
        `${rec.voucherNo} removed and WO Profit & Loss recalculated.`,
        'info',
        { title: 'Site Expense Deleted' }
      );
    } catch (err) {
      if (isActionCancelledError(err)) return;
      onToast?.(
        err instanceof Error ? err.message : 'Unable to delete site expense.',
        'error',
        { title: 'Delete Failed' }
      );
    }
  };

  const handlePreviewReceipt = async (rec: SiteExpenseRecord) => {
    if (rec.receiptLocalKey) {
      const stored = await getLocalDocFile(rec.receiptLocalKey);
      if (stored) {
        const url = URL.createObjectURL(stored.blob);
        setPreviewDoc({
          name: stored.name || rec.receiptFileName || 'Receipt',
          url,
          mimeType: stored.type || rec.receiptMimeType || 'application/pdf',
        });
        return;
      }
    }
    if (rec.receiptUrl) {
      setPreviewDoc({
        name: rec.receiptFileName || 'Receipt Link',
        url: rec.receiptUrl,
        mimeType: rec.receiptMimeType || 'application/pdf',
      });
      return;
    }
    onToast?.(
      'This file was uploaded on another device or has no attachment.',
      'warning',
      { title: 'Receipt Not Available Locally' }
    );
  };

  const handleExportCsv = () => {
    exportToCsv(
      'singo-wo-site-expenses',
      expenses.map((e) => ({
        'Voucher No': e.voucherNo,
        Date: e.expenseDate,
        'WO Code': e.projectCode,
        'Project Name': e.projectName,
        Category: e.category,
        Payee: e.payeeName,
        Description: e.description,
        'Bill/Memo No': e.billOrInvoiceNo || '',
        'Base Amount': e.baseAmount,
        'GST Amount': e.gstAmount,
        'Total Amount': e.totalAmount,
        'Payment Status': e.paymentStatus,
        'Payment Mode': e.paymentMode || '',
        'UTR / Ref No': e.paymentRefNo || '',
        'HO Status': e.hoStatus,
      }))
    );
  };

  const handleExportPdf = () => {
    exportTableToPdf({
      title: 'Work Order-Wise Site Expenses Register',
      subtitle: `${expenses.length} voucher(s) · Total: ${formatINR(kpis.total)}`,
      exportName: 'singo-wo-site-expenses',
      landscape: true,
      meta: [
        { label: 'Total Site Expenses', value: formatINR(kpis.total) },
        { label: 'Paid', value: formatINR(kpis.paid) },
        { label: 'Pending Payable', value: formatINR(kpis.pendingPay) },
        { label: 'Top Category', value: `${kpis.topCat} (${formatINR(kpis.topAmt, true)})` },
      ],
      columns: [
        { label: 'Voucher No' },
        { label: 'Date' },
        { label: 'WO Code' },
        { label: 'Category' },
        { label: 'Payee & Description' },
        { label: 'Payment' },
        { label: 'HO Status' },
        { label: 'Total (INR)', align: 'right' },
      ],
      rows: expenses.map((e) => [
        e.voucherNo,
        formatDate(e.expenseDate),
        e.projectCode,
        e.category,
        `${e.payeeName} — ${e.description}`,
        `${e.paymentStatus}${e.paymentMode ? ` (${e.paymentMode})` : ''}`,
        e.hoStatus,
        formatINR(e.totalAmount),
      ]),
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total WO Site Expenses
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(kpis.total, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {expenses.length} voucher{expenses.length === 1 ? '' : 's'} shown
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Paid from Site / HO
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(kpis.paid, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Settled expense vouchers</div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Pending / Unpaid Payable
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {formatINR(kpis.pendingPay, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {kpis.pendingHo} awaiting HO approval
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Top Cost Category
          </div>
          <div className="mt-1.5 text-base font-bold text-slate-900 dark:text-slate-100 truncate">
            {kpis.topCat}
          </div>
          <div className="mt-1 text-xs font-mono tabular-nums text-slate-500">
            {formatINR(kpis.topAmt, true)}
          </div>
        </div>
      </div>

      {/* Filters & Register */}
      <div className={`${cardClass} overflow-hidden`}>
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56 max-w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search voucher, payee, WO..."
                className={`${inputClass} pl-8 py-1.5 text-xs`}
              />
            </div>

            <select
              value={woFilter}
              onChange={(e) => setWoFilter(e.target.value)}
              className={`${selectClass} w-auto py-1.5 text-xs`}
            >
              <option value="ALL">All Work Orders ({projects.length})</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectCode} — {p.name}
                </option>
              ))}
            </select>

            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className={`${selectClass} w-auto py-1.5 text-xs`}
            >
              <option value="ALL">All Categories</option>
              {SITE_EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value)}
              className={`${selectClass} w-auto py-1.5 text-xs`}
            >
              <option value="ALL">All Payment Status</option>
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
            >
              <FileDown className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className={`${btnPrimaryClass} text-xs py-1.5 px-3`}
            >
              <Plus className="w-3.5 h-3.5" />
              Add WO Site Expense
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Voucher &amp; Date</th>
                <th className="py-3 px-3">Work Order</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3">Payee &amp; Particulars</th>
                <th className="py-3 px-3 text-right">Amount (₹)</th>
                <th className="py-3 px-3">Payment &amp; Ref</th>
                <th className="py-3 px-3">HO Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {expenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No site expense entries yet. Click &ldquo;Add WO Site Expense&rdquo; to log work-order-wise site spending.
                  </td>
                </tr>
              ) : (
                expenses.map((rec) => {
                  const canEdit = isAdmin || (rec.ownerId === uid && rec.hoStatus !== 'Approved');
                  return (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {rec.voucherNo}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formatDate(rec.expenseDate)}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {rec.projectCode}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {rec.projectName}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {rec.category}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {rec.payeeName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                          {rec.description}
                        </div>
                        {rec.billOrInvoiceNo && (
                          <div className="text-[10px] font-mono text-slate-400">
                            Bill: {rec.billOrInvoiceNo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(rec.totalAmount)}
                        </div>
                        {rec.gstAmount > 0 && (
                          <div className="text-[10px] text-slate-400">
                            Base {formatINR(rec.baseAmount)} + GST {formatINR(rec.gstAmount)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={`font-medium ${
                            rec.paymentStatus === 'Paid'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rec.paymentStatus === 'Partially Paid'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {rec.paymentStatus}
                          {rec.paymentMode ? ` · ${rec.paymentMode}` : ''}
                        </div>
                        {rec.paymentRefNo && (
                          <div className="text-[10px] font-mono text-slate-400">
                            Ref: {rec.paymentRefNo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            rec.hoStatus === 'Approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : rec.hoStatus === 'Rejected'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {rec.hoStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {(rec.receiptLocalKey || rec.receiptUrl) && (
                            <button
                              type="button"
                              onClick={() => handlePreviewReceipt(rec)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="View Receipt"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canHoApprove && rec.hoStatus === 'Pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleHoDecision(rec, 'Approved')}
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                                title="Approve at Head Office"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleHoDecision(rec, 'Rejected')}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Reject at Head Office"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(rec)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="Edit Expense"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(rec)}
                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Delete Expense"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit WO Site Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId ? 'Edit WO Site Expense' : 'Record Work Order Site Expense'}
        subtitle="Expenses linked to a Work Order immediately update the live WO Profit & Loss statement."
        wide
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          {data.projects.length === 0 ? (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
              No Work Orders exist yet. Please register at least one Work Order in Module C (Contracts &amp; WOs) before logging site expenses.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Work Order / Project" required>
                  <select
                    value={form.projectId}
                    onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value }))}
                    disabled={Boolean(editingId)}
                    className={selectClass}
                    required
                  >
                    <option value="">Select Work Order...</option>
                    {data.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectCode} — {p.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Voucher No." required hint="Unique per workspace">
                  <input
                    type="text"
                    value={form.voucherNo}
                    onChange={(e) => setForm((f) => ({ ...f, voucherNo: e.target.value }))}
                    className={inputClass}
                    placeholder="SE-202604-001"
                    required
                  />
                </Field>

                <Field label="Expense Date" required>
                  <input
                    type="date"
                    value={form.expenseDate}
                    onChange={(e) => setForm((f) => ({ ...f, expenseDate: e.target.value }))}
                    className={inputClass}
                    required
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Expense Category" required>
                  <select
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as SiteExpenseCategory }))
                    }
                    className={selectClass}
                    required
                  >
                    {SITE_EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Payee / Site Supervisor / Supplier" required>
                  <input
                    type="text"
                    value={form.payeeName}
                    onChange={(e) => setForm((f) => ({ ...f, payeeName: e.target.value }))}
                    className={inputClass}
                    placeholder="e.g. Ramesh Labour Gang / Assam Diesel"
                    required
                  />
                </Field>

                <Field label="Bill / Cash Memo No.">
                  <input
                    type="text"
                    value={form.billOrInvoiceNo}
                    onChange={(e) => setForm((f) => ({ ...f, billOrInvoiceNo: e.target.value }))}
                    className={inputClass}
                    placeholder="Optional supplier bill no."
                  />
                </Field>
              </div>

              <Field label="Particulars / Work Description" required>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className={inputClass}
                  placeholder="e.g. Weekly muster roll labor wages for Chainage 4+200 to 5+000"
                  required
                />
              </Field>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Base Amount (₹)" required>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.baseAmount}
                    onChange={(e) => setForm((f) => ({ ...f, baseAmount: e.target.value }))}
                    className={`${inputClass} font-mono tabular-nums`}
                    placeholder="0.00"
                    required
                  />
                </Field>

                <Field label="GST / Tax Amount (₹)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.gstAmount}
                    onChange={(e) => setForm((f) => ({ ...f, gstAmount: e.target.value }))}
                    className={`${inputClass} font-mono tabular-nums`}
                    placeholder="0.00"
                  />
                </Field>

                <Field label="Total Expense Amount (₹)">
                  <div className="h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatINR(computedTotal)}
                  </div>
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Payment Status" required>
                  <select
                    value={form.paymentStatus}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        paymentStatus: e.target.value as SiteExpensePaymentStatus,
                      }))
                    }
                    className={selectClass}
                  >
                    {PAYMENT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Payment Mode">
                  <select
                    value={form.paymentMode}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, paymentMode: e.target.value as PaymentMode }))
                    }
                    className={selectClass}
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="UTR / Cheque / Ref No." hint="Duplicate-checked">
                  <input
                    type="text"
                    value={form.paymentRefNo}
                    onChange={(e) => setForm((f) => ({ ...f, paymentRefNo: e.target.value }))}
                    className={inputClass}
                    placeholder="Optional UTR / transaction ID"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Attach Receipt / Bill (PDF or Image)">
                  <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-slate-400 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                    <span className="truncate flex items-center gap-2">
                      <Upload className="w-3.5 h-3.5 shrink-0" />
                      {receiptFile
                        ? receiptFile.name
                        : form.receiptFileName || 'Choose PDF / JPG / PNG receipt...'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setReceiptFile(file);
                      }}
                    />
                  </label>
                </Field>

                <Field label="Remarks / Site Notes">
                  <textarea
                    rows={1}
                    value={form.notes}
                    onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                    className={textareaClass}
                    placeholder="Chainage, site engineer verification notes..."
                  />
                </Field>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className={btnSecondaryClass}
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btnPrimaryClass}>
                  {saving
                    ? 'Saving...'
                    : editingId
                    ? 'Update Site Expense'
                    : 'Save WO Site Expense'}
                </button>
              </div>
            </>
          )}
        </form>
      </Modal>

      {/* In-App Receipt Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          if (previewDoc?.url.startsWith('blob:')) {
            URL.revokeObjectURL(previewDoc.url);
          }
          setPreviewDoc(null);
        }}
        title={previewDoc?.name || 'Receipt Preview'}
        wide
      >
        {previewDoc && (
          <div className="space-y-3">
            {previewDoc.mimeType.startsWith('image/') ? (
              <img
                src={previewDoc.url}
                alt={previewDoc.name}
                className="max-h-[68vh] mx-auto rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
              />
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.name}
                className="w-full h-[68vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
              />
            )}
            <div className="flex justify-end">
              <a
                href={previewDoc.url}
                download={previewDoc.name}
                className={btnSecondaryClass}
              >
                <Eye className="w-3.5 h-3.5" />
                Download File
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
