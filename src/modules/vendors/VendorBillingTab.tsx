import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Paperclip, Receipt, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import {
  ErpDataState,
  PaymentMode,
  UserProfile,
  VendorBillType,
  VendorRaBill,
} from '../../lib/types';
import {
  deleteRecord,
  saveVendorRaBill,
  updateVendorBillFinance,
} from '../../lib/erpService';
import { formatFileSize, getLocalDocFile, saveLocalDocFile } from '../../lib/docFileStore';
import { formatINR, slugId, statusTextClass, todayIso } from '../../lib/format';
import {
  calculateSubcontractorRaBill,
  evaluateThreeWayMatch,
} from '../../lib/vendorCalculations';
import { Column, DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../../components/Field';

interface VendorBillingTabProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  canApproveFinance: boolean;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export function VendorBillingTab({
  data,
  uid,
  profile,
  canApproveFinance,
  isAdmin,
  onRefresh,
}: VendorBillingTabProps) {
  const [billType, setBillType] = useState<VendorBillType>('Subcontractor RA Bill');
  const [selectedWoId, setSelectedWoId] = useState<string>(data.vendorWorkOrders[0]?.id || '');
  const [billNo, setBillNo] = useState(`RA-${String(data.vendorBills.length + 1).padStart(2, '0')}/26-27`);
  const [billDate, setBillDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [mbRefNo, setMbRefNo] = useState('JMB-2026-042');
  const [grnRefNo, setGrnRefNo] = useState('GRN-2026-218');
  const [poQty, setPoQty] = useState(120);
  const [grnQty, setGrnQty] = useState(118.5);
  const [invoiceQty, setInvoiceQty] = useState(118.5);

  // Subcontractor RA Bill math inputs (pre-populated with realistic sample numbers)
  const [cumulativeCertified, setCumulativeCertified] = useState(14500000);
  const [previousBilled, setPreviousBilled] = useState(9500000);
  const [gstPercent, setGstPercent] = useState(18);
  const [retentionPercent, setRetentionPercent] = useState(5);
  const [mobAdvanceRecovery, setMobAdvanceRecovery] = useState(500000);
  const [tdsPercent, setTdsPercent] = useState(2);
  const [freeIssuePenalty, setFreeIssuePenalty] = useState(45000);
  const [safetyHoldback, setSafetyHoldback] = useState(25000);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  // Mandatory Payment Receipt & Reference No. modal for marking vendor bills Paid
  const [payingBill, setPayingBill] = useState<VendorRaBill | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payDate, setPayDate] = useState(todayIso());
  const [payMode, setPayMode] = useState<PaymentMode>('NEFT/RTGS');
  const [payRefNo, setPayRefNo] = useState('');
  const [payReceiptUrl, setPayReceiptUrl] = useState('');
  const [payReceiptFile, setPayReceiptFile] = useState<File | null>(null);
  const [payError, setPayError] = useState<string | null>(null);

  const openPaymentModal = (bill: VendorRaBill) => {
    setPayingBill(bill);
    setPayAmount(Math.max(0, (bill.netPayable || 0) - (bill.paidAmount || 0)));
    setPayDate(todayIso());
    setPayMode('NEFT/RTGS');
    setPayRefNo(bill.paymentRefNo || '');
    setPayReceiptUrl(bill.paymentReceiptUrl || '');
    setPayReceiptFile(null);
    setPayError(null);
  };

  const handleConfirmVendorPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingBill?.id) return;
    setPayError(null);

    if (!payRefNo.trim()) {
      setPayError('Payment Reference No. (UTR / NEFT / Cheque / UPI) is mandatory.');
      return;
    }
    if (!payReceiptFile && !payReceiptUrl.trim()) {
      setPayError('Payment Receipt upload or receipt link is mandatory for every payment.');
      return;
    }
    if (payReceiptFile && payReceiptFile.size > 15 * 1024 * 1024) {
      setPayError('Payment receipt file must be 15 MB or smaller.');
      return;
    }

    setBusy(true);
    try {
      let paymentReceiptLocalKey = payingBill.paymentReceiptLocalKey;
      let paymentReceiptName = payingBill.paymentReceiptName;

      if (payReceiptFile) {
        paymentReceiptLocalKey = slugId('vrcpt');
        await saveLocalDocFile(paymentReceiptLocalKey, payReceiptFile);
        paymentReceiptName = payReceiptFile.name;
      }

      const totalPaid = (payingBill.paidAmount || 0) + Number(payAmount || 0);
      const nextStatus = totalPaid >= (payingBill.netPayable || 0) ? 'Paid' : 'Partially Paid';

      await updateVendorBillFinance(payingBill.id, {
        paymentStatus: nextStatus,
        paidAmount: totalPaid,
        paidDate: payDate,
        paymentMode: payMode,
        paymentRefNo: payRefNo.trim(),
        paymentReceiptName,
        paymentReceiptUrl: payReceiptUrl.trim() || undefined,
        paymentReceiptLocalKey,
      });
      setPayingBill(null);
      setPayReceiptFile(null);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBillReceipt = async (b: VendorRaBill) => {
    if (b.paymentReceiptLocalKey) {
      const stored = await getLocalDocFile(b.paymentReceiptLocalKey);
      if (stored) {
        const url = URL.createObjectURL(stored.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = stored.name || b.paymentReceiptName || `payment-receipt-${b.billNo}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
    }
    if (b.paymentReceiptUrl) {
      const a = document.createElement('a');
      a.href = b.paymentReceiptUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const selectedWo = useMemo(
    () => data.vendorWorkOrders.find((w) => w.id === selectedWoId) || data.vendorWorkOrders[0],
    [data.vendorWorkOrders, selectedWoId]
  );

  // Auto-populate previous billed cumulative total when switching WO
  const handleSelectWo = (woId: string) => {
    setSelectedWoId(woId);
    const wo = data.vendorWorkOrders.find((w) => w.id === woId);
    if (!wo) return;
    setBillType(wo.orderType === 'Purchase Order' ? 'Material 3-Way Invoice' : 'Subcontractor RA Bill');
    setRetentionPercent(wo.retentionPercent ?? (wo.orderType === 'Purchase Order' ? 0 : 5));
    setTdsPercent(wo.tdsPercent ?? (wo.orderType === 'Purchase Order' ? 0.1 : 2));
    const priorBills = data.vendorBills.filter(
      (b) => b.woId === wo.id && b.paymentStatus !== 'Rejected'
    );
    const priorTotal = priorBills.reduce((s, b) => s + (b.currentGrossAmount || 0), 0);
    setPreviousBilled(priorTotal);
    setCumulativeCertified(priorTotal + Math.round((wo.totalValue || 1000000) * 0.25));
  };

  const breakdown = useMemo(
    () =>
      calculateSubcontractorRaBill({
        cumulativeCertifiedAmount: cumulativeCertified,
        previousBilledAmount: previousBilled,
        gstPercent,
        retentionPercent,
        mobAdvanceRecovery,
        tdsPercent,
        freeIssuePenalty,
        safetyHoldback,
      }),
    [
      cumulativeCertified,
      previousBilled,
      gstPercent,
      retentionPercent,
      mobAdvanceRecovery,
      tdsPercent,
      freeIssuePenalty,
      safetyHoldback,
    ]
  );

  const threeWay = useMemo(
    () => evaluateThreeWayMatch(poQty, grnQty, invoiceQty),
    [poQty, grnQty, invoiceQty]
  );

  const canSubmit =
    Boolean(selectedWo?.id) &&
    breakdown.currentGrossAmount > 0 &&
    (billType === 'Subcontractor RA Bill' || threeWay.matched);

  const submitBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWo?.id || !canSubmit) return;
    setBusy(true);
    try {
      await saveVendorRaBill(uid, profile.displayName, {
        billType,
        billNo,
        woId: selectedWo.id,
        woNo: selectedWo.woNo,
        vendorId: selectedWo.vendorId,
        vendorName: selectedWo.vendorName,
        projectCode: selectedWo.projectCode,
        billDate,
        dueDate,
        mbRefNo: billType === 'Subcontractor RA Bill' ? mbRefNo : undefined,
        grnRefNo: billType === 'Material 3-Way Invoice' ? grnRefNo : undefined,
        poQty: billType === 'Material 3-Way Invoice' ? poQty : undefined,
        grnQty: billType === 'Material 3-Way Invoice' ? grnQty : undefined,
        invoiceQty: billType === 'Material 3-Way Invoice' ? invoiceQty : undefined,
        threeWayMatched: billType === 'Subcontractor RA Bill' ? true : threeWay.matched,
        cumulativeCertifiedAmount: cumulativeCertified,
        previousBilledAmount: previousBilled,
        currentGrossAmount: breakdown.currentGrossAmount,
        gstPercent,
        gstAmount: breakdown.gstAmount,
        retentionPercent,
        retentionAmount: breakdown.retentionAmount,
        mobAdvanceRecovery: breakdown.mobAdvanceRecovery,
        tdsPercent,
        tdsAmount: breakdown.tdsAmount,
        freeIssuePenalty: breakdown.freeIssuePenalty,
        safetyHoldback: breakdown.safetyHoldback,
        totalDeductions: breakdown.totalDeductions,
        netPayable: breakdown.netPayable,
        notes,
      });
      setBillNo(`RA-${String(data.vendorBills.length + 2).padStart(2, '0')}/26-27`);
      setNotes('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<VendorRaBill>[] = [
    {
      key: 'bill',
      label: 'Bill / Invoice & Ref',
      sortValue: (r) => r.billNo,
      csvValue: (r) => `${r.billNo} (${r.woNo})`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {r.billNo}
            <span className="ml-2 text-[11px] font-mono text-slate-500">{r.billType}</span>
          </div>
          <div className="text-xs text-slate-500 font-mono">
            {r.vendorName} · {r.woNo} · {r.mbRefNo || r.grnRefNo || r.projectCode}
          </div>
        </div>
      ),
    },
    {
      key: 'gross',
      label: 'Current Gross',
      align: 'right',
      sortValue: (r) => r.currentGrossAmount,
      csvValue: (r) => r.currentGrossAmount,
      render: (r) => <span className="font-mono text-xs tabular-nums">{formatINR(r.currentGrossAmount)}</span>,
    },
    {
      key: 'ded',
      label: 'Deductions (Ret/TDS/Adv)',
      align: 'right',
      sortValue: (r) => r.totalDeductions || 0,
      csvValue: (r) => r.totalDeductions || 0,
      render: (r) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <div className="text-amber-700 dark:text-amber-400">−{formatINR(r.totalDeductions || 0)}</div>
          <div className="text-[11px] text-slate-500">
            Ret {formatINR(r.retentionAmount || 0, true)} · TDS {formatINR(r.tdsAmount || 0, true)}
          </div>
        </div>
      ),
    },
    {
      key: 'net',
      label: 'Net Payable',
      align: 'right',
      sortValue: (r) => r.netPayable,
      csvValue: (r) => r.netPayable,
      render: (r) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <div className="font-semibold text-emerald-700 dark:text-emerald-400">{formatINR(r.netPayable)}</div>
          {r.paidAmount ? (
            <div className="text-[11px] text-slate-500">Paid {formatINR(r.paidAmount, true)}</div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'match',
      label: '3-Way / MB',
      csvValue: (r) => (r.threeWayMatched ? 'Verified' : 'Hold'),
      render: (r) => (
        <span
          className={`text-xs font-medium ${
            r.threeWayMatched ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {r.billType === 'Material 3-Way Invoice'
            ? r.threeWayMatched
              ? '3-Way Passed'
              : 'Mismatch Hold'
            : 'MB Certified'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'AP Status / Payment Ref',
      sortValue: (r) => r.paymentStatus,
      csvValue: (r) =>
        `${r.paymentStatus}${r.paymentRefNo ? ` · ${r.paymentMode || ''} ${r.paymentRefNo}` : ''}`,
      render: (r) => (
        <div className="space-y-0.5">
          <div className={`text-xs font-medium ${statusTextClass(r.paymentStatus)}`}>
            {r.paymentStatus}
          </div>
          {r.paymentRefNo && (
            <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
              {r.paymentMode ? `${r.paymentMode}: ` : ''}
              {r.paymentRefNo}
            </div>
          )}
          {(r.paymentReceiptLocalKey || r.paymentReceiptUrl) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDownloadBillReceipt(r);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:underline cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Receipt
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'act',
      label: 'Finance',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          {canApproveFinance && r.paymentStatus === 'Pending Approval' && r.id && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await updateVendorBillFinance(r.id!, { paymentStatus: 'Approved (AP)' });
                  await onRefresh();
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3 h-3" />
              Post AP
            </button>
          )}
          {canApproveFinance && (r.paymentStatus === 'Approved (AP)' || r.paymentStatus === 'Partially Paid') && r.id && (
            <button
              type="button"
              disabled={busy}
              onClick={() => openPaymentModal(r)}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Receipt className="w-3 h-3" />
              Record Payment
            </button>
          )}
          {isAdmin && r.id && (
            <button
              type="button"
              aria-label="Delete bill"
              onClick={async () => {
                await deleteRecord('vendorBills', r.id!);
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

  return (
    <div className="space-y-8">
      {/* Live Subcontractor RA Bill & 3-Way Match Workbench */}
      <form onSubmit={submitBill} className={`${cardClass} p-5 space-y-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Joint Measurement Book (MB), Subcontractor RA Bill &amp; GRN 3-Way Matching Engine
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Auto-computes Current Gross (Cumulative − Previous), Retention Money, Mobilization Advance Recovery, TDS, Free-Issue Wastage Penalties, and Safety Holdbacks
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['Subcontractor RA Bill', 'Material 3-Way Invoice'] as VendorBillType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setBillType(t)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  billType === t
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Field label="Linked Work Order / PO" required className="sm:col-span-2">
            <select
              required
              value={selectedWo?.id || ''}
              onChange={(e) => handleSelectWo(e.target.value)}
              className={inputClass}
            >
              {data.vendorWorkOrders.length === 0 && <option value="">Issue a WO or PO first…</option>}
              {data.vendorWorkOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.woNo} · {w.vendorName} ({w.projectCode})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bill / Invoice No." required>
            <input required value={billNo} onChange={(e) => setBillNo(e.target.value)} className={inputClass} />
          </Field>
          <Field label={billType === 'Subcontractor RA Bill' ? 'Joint MB Ref No.' : 'Site GRN Ref No.'}>
            {billType === 'Subcontractor RA Bill' ? (
              <input value={mbRefNo} onChange={(e) => setMbRefNo(e.target.value)} className={inputClass} />
            ) : (
              <input value={grnRefNo} onChange={(e) => setGrnRefNo(e.target.value)} className={inputClass} />
            )}
          </Field>
        </div>

        {/* Material 3-Way Match Gate */}
        {billType === 'Material 3-Way Invoice' && (
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Mandatory 3-Way Match Gate (PO → GRN → Vendor Invoice)
              </div>
              <div
                className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                  threeWay.matched ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {threeWay.matched ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                {threeWay.reason}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="PO Ordered Qty">
                <input type="number" step="0.1" value={poQty} onChange={(e) => setPoQty(Number(e.target.value))} className={inputClass} />
              </Field>
              <Field label="Site GRN Received Qty">
                <input type="number" step="0.1" value={grnQty} onChange={(e) => setGrnQty(Number(e.target.value))} className={inputClass} />
              </Field>
              <Field label="Vendor Invoice Qty">
                <input type="number" step="0.1" value={invoiceQty} onChange={(e) => setInvoiceQty(Number(e.target.value))} className={inputClass} />
              </Field>
            </div>
          </div>
        )}

        {/* RA Bill Numeric Inputs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Cumulative Certified (₹)">
            <input type="number" min={0} value={cumulativeCertified} onChange={(e) => setCumulativeCertified(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Previous Billed (₹)">
            <input type="number" min={0} value={previousBilled} onChange={(e) => setPreviousBilled(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="GST %">
            <input type="number" step="0.5" min={0} value={gstPercent} onChange={(e) => setGstPercent(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Retention % (5–10%)">
            <input type="number" step="0.5" min={0} max={50} value={retentionPercent} onChange={(e) => setRetentionPercent(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Mob. Advance Recovery (₹)">
            <input type="number" min={0} value={mobAdvanceRecovery} onChange={(e) => setMobAdvanceRecovery(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="TDS / Withholding %">
            <input type="number" step="0.1" min={0} max={30} value={tdsPercent} onChange={(e) => setTdsPercent(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Free-Issue Wastage Penalty (₹)">
            <input type="number" min={0} value={freeIssuePenalty} onChange={(e) => setFreeIssuePenalty(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Safety / Quality Holdback (₹)">
            <input type="number" min={0} value={safetyHoldback} onChange={(e) => setSafetyHoldback(Number(e.target.value))} className={inputClass} />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Bill Date">
            <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label="AP Due Date">
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inputClass} />
          </Field>
          <Field label="QS Certification / Reconciliation Notes">
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Free-issue cement/steel recon & MB sign-off…" className={inputClass} />
          </Field>
        </div>

        {/* Live Calculation Summary Strip */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 md:grid-cols-5 gap-4 text-xs font-mono tabular-nums">
          <div>
            <div className="font-sans text-slate-500">Current Gross</div>
            <div className="mt-1 text-base font-semibold">{formatINR(breakdown.currentGrossAmount)}</div>
          </div>
          <div>
            <div className="font-sans text-slate-500">GST ({gstPercent}%)</div>
            <div className="mt-1 text-base font-semibold">+{formatINR(breakdown.gstAmount)}</div>
          </div>
          <div>
            <div className="font-sans text-slate-500">Retention ({retentionPercent}%)</div>
            <div className="mt-1 text-base font-semibold text-amber-700 dark:text-amber-400">
              −{formatINR(breakdown.retentionAmount)}
            </div>
          </div>
          <div>
            <div className="font-sans text-slate-500">Total Deductions</div>
            <div className="mt-1 text-base font-semibold text-rose-600 dark:text-rose-400">
              −{formatINR(breakdown.totalDeductions)}
            </div>
          </div>
          <div>
            <div className="font-sans text-slate-500">Net Payable to AP</div>
            <div className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-400">
              {formatINR(breakdown.netPayable)}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
          <span>
            TDS ({tdsPercent}%): {formatINR(breakdown.tdsAmount)} · Mob Recovery: {formatINR(breakdown.mobAdvanceRecovery)} · Free-Issue Penalty: {formatINR(breakdown.freeIssuePenalty)} · Safety Holdback: {formatINR(breakdown.safetyHoldback)}
          </span>
          <button type="submit" disabled={busy || !canSubmit} className={btnPrimaryClass}>
            {busy ? 'Submitting…' : 'Submit RA Bill / Invoice for HO Approval'}
          </button>
        </div>
      </form>

      {/* Register of Subcontractor RA Bills & 3-Way Invoices */}
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Subcontractor RA Bills &amp; 3-Way Matched Material Invoices
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Certified bills route into Head Office approval and Accounts Payable (AP) ledger with retention holdbacks tracked automatically
          </p>
        </div>

        <DataTable
          rows={data.vendorBills}
          columns={columns}
          loading={data.loading}
          searchPlaceholder="Search bill no., WO/PO no., vendor, project, MB/GRN…"
          searchText={(r) => `${r.billNo} ${r.woNo} ${r.vendorName} ${r.projectCode} ${r.mbRefNo || ''} ${r.grnRefNo || ''}`}
          exportName="singo-vendor-ra-bills"
          emptyTitle="No Subcontractor RA Bills or Material Invoices yet"
          emptyDescription="Select an active Work Order or Purchase Order above to generate a certified RA Bill or 3-Way Matched Invoice."
        />
      </div>

      {/* Record Vendor Payment Modal (Mandatory Receipt + Ref No.) */}
      <Modal
        open={Boolean(payingBill)}
        onClose={() => setPayingBill(null)}
        title={payingBill ? `Record Payment — ${payingBill.billNo}` : 'Record Vendor Payment'}
        subtitle={
          payingBill
            ? `${payingBill.vendorName} · Net Payable: ${formatINR(payingBill.netPayable)} · Payment Receipt & Reference No. are mandatory`
            : undefined
        }
      >
        <form onSubmit={handleConfirmVendorPayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Disbursement Amount (₹)" required>
              <input
                type="number"
                min={1}
                step="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className={inputClass}
              />
            </Field>
            <Field label="Payment Date" required>
              <input
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Payment Mode" required>
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as PaymentMode)}
                className={inputClass}
              >
                {(['NEFT/RTGS', 'UPI', 'Cheque', 'Bank Transfer', 'Card', 'Cash'] as PaymentMode[]).map(
                  (m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  )
                )}
              </select>
            </Field>
            <Field label="Payment Ref No. (UTR / Cheque / UPI)" required>
              <input
                required
                value={payRefNo}
                onChange={(e) => {
                  setPayError(null);
                  setPayRefNo(e.target.value);
                }}
                placeholder="e.g., UTR260418992341"
                className={inputClass}
              />
            </Field>
          </div>
          <Field
            label="Upload Payment Receipt (PDF / Image)"
            required={!payReceiptUrl.trim()}
          >
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                setPayError(null);
                setPayReceiptFile(e.target.files?.[0] || null);
              }}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
            />
            {payReceiptFile && (
              <p className="mt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <Paperclip className="w-3 h-3" />
                {payReceiptFile.name} ({formatFileSize(payReceiptFile.size)})
              </p>
            )}
          </Field>
          <Field label="Or Payment Receipt Link (URL)" hint="Optional if file uploaded">
            <input
              type="url"
              value={payReceiptUrl}
              onChange={(e) => {
                setPayError(null);
                setPayReceiptUrl(e.target.value);
              }}
              placeholder="https://…"
              className={inputClass}
            />
          </Field>

          {payError && (
            <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{payError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button type="button" onClick={() => setPayingBill(null)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              <Receipt className="w-4 h-4" />
              {busy ? 'Recording…' : 'Confirm Payment with Receipt'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
