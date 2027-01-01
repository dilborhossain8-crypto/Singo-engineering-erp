import React, { useMemo, useState } from 'react';
import { AlertTriangle, Award, FileDiff, Plus, Trash2 } from 'lucide-react';
import {
  ErpDataState,
  UserProfile,
  VendorOrderType,
  VendorWorkOrder,
} from '../../lib/types';
import {
  amendVendorWorkOrder,
  deleteRecord,
  saveVendorWorkOrder,
} from '../../lib/erpService';
import { formatINR, statusTextClass } from '../../lib/format';
import { Column, DataTable } from '../../components/DataTable';
import { Modal } from '../../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../../components/Field';

interface VendorRfqWoTabProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
}

interface RfqQuoteRow {
  vendorId: string;
  baseAmount: number;
  freight: number;
  gstPct: number;
  deliveryDays: number;
}

export function VendorRfqWoTab({ data, uid, profile, isAdmin, onRefresh }: VendorRfqWoTabProps) {
  const [woOpen, setWoOpen] = useState(false);
  const [amendTarget, setAmendTarget] = useState<VendorWorkOrder | null>(null);
  const [amendDelta, setAmendDelta] = useState(0);
  const [amendReason, setAmendReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Interactive BOQ-Linked RFQ L1 / L2 / L3 Comparison Sheet
  const [rfqProject, setRfqProject] = useState(data.projects[0]?.projectCode || 'PRJ-PWD-01');
  const [rfqBoqRef, setRfqBoqRef] = useState('BOQ-5.1 · RCC M25 Substructure & Shuttering');
  const [rfqOrderType, setRfqOrderType] = useState<VendorOrderType>('Subcontract WO');
  const [quotes, setQuotes] = useState<RfqQuoteRow[]>([
    { vendorId: '', baseAmount: 4250000, freight: 85000, gstPct: 18, deliveryDays: 25 },
    { vendorId: '', baseAmount: 4410000, freight: 60000, gstPct: 18, deliveryDays: 20 },
    { vendorId: '', baseAmount: 4580000, freight: 45000, gstPct: 18, deliveryDays: 18 },
  ]);

  const [woForm, setWoForm] = useState({
    woNo: '',
    orderType: 'Subcontract WO' as VendorOrderType,
    vendorId: '',
    projectCode: data.projects[0]?.projectCode || 'PRJ-PWD-01',
    boqItemRef: '',
    scopeSummary: '',
    baseValue: 0,
    paymentTerms: '15 days from certified RA Bill; 10% mob. advance against BG',
    ldClause: '0.5% per week of delay, max 5% of WO value',
    retentionPercent: 5,
    mobAdvanceAmount: 0,
    tdsPercent: 2,
    milestoneSummary: 'M1 Mobilization (20%) · M2 Execution (60%) · M3 Handover (20%)',
    quoteRank: 'Direct' as NonNullable<VendorWorkOrder['quoteRank']>,
  });

  const eligibleVendors = useMemo(
    () => data.vendors.filter((v) => v.onboardingStage !== 'Blacklisted'),
    [data.vendors]
  );

  const rankedQuotes = useMemo(() => {
    const hydrated = quotes.map((q, idx) => {
      const fallbackVendor = eligibleVendors[idx % Math.max(1, eligibleVendors.length)];
      const vendor = data.vendors.find((v) => v.id === q.vendorId) || fallbackVendor;
      const sub = (Number(q.baseAmount) || 0) + (Number(q.freight) || 0);
      const landed = Math.round(sub * (1 + (Number(q.gstPct) || 0) / 100));
      return { ...q, idx, vendor, landed };
    });
    const sorted = [...hydrated].sort((a, b) => a.landed - b.landed);
    return hydrated.map((item) => {
      const rankIdx = sorted.findIndex((s) => s.idx === item.idx);
      const rank = (rankIdx === 0 ? 'L1' : rankIdx === 1 ? 'L2' : 'L3') as 'L1' | 'L2' | 'L3';
      return { ...item, rank };
    });
  }, [quotes, data.vendors, eligibleVendors]);

  const awardQuoteToWo = (row: (typeof rankedQuotes)[number]) => {
    if (!row.vendor?.id) return;
    setWoForm({
      woNo: `SEIPL/${rfqOrderType === 'Purchase Order' ? 'PO' : 'WO'}/2026-27/${String(data.vendorWorkOrders.length + 101).padStart(3, '0')}`,
      orderType: rfqOrderType,
      vendorId: row.vendor.id,
      projectCode: rfqProject,
      boqItemRef: rfqBoqRef,
      scopeSummary: `${rfqBoqRef} — Awarded ${row.rank} quote`,
      baseValue: row.baseAmount + row.freight,
      paymentTerms: rfqOrderType === 'Purchase Order' ? '30 days post GRN 3-way match' : '15 days from certified RA Bill',
      ldClause: '0.5% per week of delayed milestone, capped at 5%',
      retentionPercent: rfqOrderType === 'Purchase Order' ? 0 : 5,
      mobAdvanceAmount: rfqOrderType === 'Purchase Order' ? 0 : Math.round(row.baseAmount * 0.1),
      tdsPercent: rfqOrderType === 'Purchase Order' ? 0.1 : 2,
      milestoneSummary: `Lead time ${row.deliveryDays} days; BOQ milestone linked`,
      quoteRank: row.rank,
    });
    setWoOpen(true);
  };

  const submitWo = async (e: React.FormEvent) => {
    e.preventDefault();
    const vendor = data.vendors.find((v) => v.id === woForm.vendorId);
    if (!vendor?.id) return;
    setBusy(true);
    try {
      await saveVendorWorkOrder(uid, profile.displayName, {
        woNo: woForm.woNo,
        orderType: woForm.orderType,
        vendorId: vendor.id,
        vendorName: vendor.name,
        projectCode: woForm.projectCode,
        boqItemRef: woForm.boqItemRef,
        scopeSummary: woForm.scopeSummary,
        baseValue: woForm.baseValue,
        amendmentValue: 0,
        totalValue: woForm.baseValue,
        paymentTerms: woForm.paymentTerms,
        ldClause: woForm.ldClause,
        retentionPercent: woForm.retentionPercent,
        mobAdvanceAmount: woForm.mobAdvanceAmount,
        tdsPercent: woForm.tdsPercent,
        milestoneSummary: woForm.milestoneSummary,
        revisionNo: 0,
        quoteRank: woForm.quoteRank,
        status: 'Pending',
      });
      setWoOpen(false);
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const submitAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amendTarget) return;
    setBusy(true);
    try {
      await amendVendorWorkOrder(uid, profile.displayName, amendTarget, amendDelta, amendReason);
      setAmendTarget(null);
      setAmendDelta(0);
      setAmendReason('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<VendorWorkOrder>[] = [
    {
      key: 'wo',
      label: 'WO / PO & Scope',
      sortValue: (r) => r.woNo,
      csvValue: (r) => `${r.woNo} - ${r.scopeSummary}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {r.woNo}
            <span className="ml-2 text-[11px] font-mono text-slate-500">
              Rev {r.revisionNo} · {r.orderType}
            </span>
          </div>
          <div className="text-xs text-slate-500 truncate max-w-md">
            {r.vendorName} · {r.projectCode} · {r.boqItemRef || r.scopeSummary}
          </div>
        </div>
      ),
    },
    {
      key: 'value',
      label: 'Committed Value',
      align: 'right',
      sortValue: (r) => r.totalValue,
      csvValue: (r) => r.totalValue,
      render: (r) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            {formatINR(r.totalValue, true)}
          </div>
          {r.amendmentValue ? (
            <div className="text-[11px] text-amber-700 dark:text-amber-400">
              VO {r.amendmentValue >= 0 ? '+' : ''}{formatINR(r.amendmentValue, true)}
            </div>
          ) : (
            <div className="text-[11px] text-slate-400">Base {formatINR(r.baseValue, true)}</div>
          )}
        </div>
      ),
    },
    {
      key: 'terms',
      label: 'Retention / TDS / LD',
      csvValue: (r) => `Ret ${r.retentionPercent || 0}% TDS ${r.tdsPercent || 0}%`,
      render: (r) => (
        <div className="text-xs">
          <div className="font-mono tabular-nums">
            Ret {r.retentionPercent ?? 0}% · TDS {r.tdsPercent ?? 0}% · Rank {r.quoteRank || 'Direct'}
          </div>
          <div className="text-slate-500 truncate max-w-[200px]">{r.ldClause || 'Standard LD'}</div>
        </div>
      ),
    },
    {
      key: 'status',
      label: 'HO Status',
      sortValue: (r) => r.status,
      csvValue: (r) => r.status,
      render: (r) => <span className={`text-xs font-medium ${statusTextClass(r.status)}`}>{r.status}</span>,
    },
    {
      key: 'act',
      label: 'Amendments',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setAmendTarget(r);
              setAmendDelta(0);
              setAmendReason('');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <FileDiff className="w-3 h-3" />
            Amend / VO
          </button>
          {isAdmin && r.id && (
            <button
              type="button"
              aria-label="Delete work order"
              onClick={async () => {
                await deleteRecord('vendorWorkOrders', r.id!);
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
      {/* BOQ-Linked RFQ L1 / L2 / L3 Comparative Statement */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              BOQ-Linked RFQ &amp; Automated L1 / L2 / L3 Quote Comparison
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compare shortlisted vendor quotes on landed value (Base + Freight + GST), inspect performance warnings, and convert the winner into a Subcontract WO or PO
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="RFQ Project"
              value={rfqProject}
              onChange={(e) => setRfqProject(e.target.value)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {data.projects.length > 0 ? (
                data.projects.map((p) => (
                  <option key={p.id} value={p.projectCode}>{p.projectCode}</option>
                ))
              ) : (
                <option value="PRJ-PWD-01">PRJ-PWD-01</option>
              )}
            </select>
            <select
              aria-label="Order Type"
              value={rfqOrderType}
              onChange={(e) => setRfqOrderType(e.target.value as VendorOrderType)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="Subcontract WO">Subcontract WO</option>
              <option value="Purchase Order">Purchase Order</option>
            </select>
          </div>
        </div>

        <Field label="BOQ / WBS Line Item Reference">
          <input
            value={rfqBoqRef}
            onChange={(e) => setRfqBoqRef(e.target.value)}
            className={inputClass}
          />
        </Field>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-2 font-medium">Rank</th>
                <th className="py-2 px-2 font-medium">Shortlisted Vendor</th>
                <th className="py-2 px-2 font-medium text-right">Base Quote (₹)</th>
                <th className="py-2 px-2 font-medium text-right">Freight (₹)</th>
                <th className="py-2 px-2 font-medium text-right">GST %</th>
                <th className="py-2 px-2 font-medium text-right">Landed Total</th>
                <th className="py-2 pl-2 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rankedQuotes.map((row) => {
                const lowScore = row.vendor?.flaggedForReview || (row.vendor?.ratingCount && (row.vendor?.ratingScore ?? 100) < 60);
                return (
                  <tr key={row.idx}>
                    <td className="py-2.5 pr-2 font-mono font-semibold">
                      <span
                        className={
                          row.rank === 'L1'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : row.rank === 'L2'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500'
                        }
                      >
                        {row.rank}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      <select
                        aria-label={`Vendor row ${row.idx + 1}`}
                        value={row.vendor?.id || ''}
                        onChange={(e) => {
                          const next = [...quotes];
                          next[row.idx] = { ...next[row.idx], vendorId: e.target.value };
                          setQuotes(next);
                        }}
                        className="w-full max-w-[240px] px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                      >
                        {eligibleVendors.length === 0 && <option value="">Onboard a vendor first</option>}
                        {eligibleVendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.ratingCount ? `${v.ratingScore}/100` : 'New'})
                          </option>
                        ))}
                      </select>
                      {lowScore && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400">
                          <AlertTriangle className="w-3 h-3" />
                          Low performance score ({row.vendor?.ratingScore}/100) — review required
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={row.baseAmount}
                        onChange={(e) => {
                          const next = [...quotes];
                          next[row.idx] = { ...next[row.idx], baseAmount: Number(e.target.value) };
                          setQuotes(next);
                        }}
                        className="w-28 text-right font-mono tabular-nums px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={row.freight}
                        onChange={(e) => {
                          const next = [...quotes];
                          next[row.idx] = { ...next[row.idx], freight: Number(e.target.value) };
                          setQuotes(next);
                        }}
                        className="w-20 text-right font-mono tabular-nums px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </td>
                    <td className="py-2.5 px-2 text-right">
                      <input
                        type="number"
                        min={0}
                        value={row.gstPct}
                        onChange={(e) => {
                          const next = [...quotes];
                          next[row.idx] = { ...next[row.idx], gstPct: Number(e.target.value) };
                          setQuotes(next);
                        }}
                        className="w-14 text-right font-mono tabular-nums px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono font-semibold tabular-nums">
                      {formatINR(row.landed)}
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <button
                        type="button"
                        disabled={!row.vendor?.id}
                        onClick={() => awardQuoteToWo(row)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap disabled:opacity-40 ${
                          row.rank === 'L1'
                            ? 'bg-rose-600 text-white hover:bg-rose-700'
                            : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Award className="w-3 h-3" />
                        Award {row.rank}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Subcontract Work Orders & Purchase Orders Register */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Subcontract Work Orders (WO), Purchase Orders &amp; Variation History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every WO, PO, and Variation Order amendment preserves revision history and routes for Head Office approval
            </p>
          </div>
          <button
            type="button"
            disabled={eligibleVendors.length === 0}
            onClick={() => {
              setWoForm((f) => ({
                ...f,
                woNo: `SEIPL/WO/2026-27/${String(data.vendorWorkOrders.length + 101).padStart(3, '0')}`,
                vendorId: eligibleVendors[0]?.id || '',
              }));
              setWoOpen(true);
            }}
            className={btnPrimaryClass}
          >
            <Plus className="w-4 h-4" />
            Issue WO / PO
          </button>
        </div>

        <DataTable
          rows={data.vendorWorkOrders}
          columns={columns}
          loading={data.loading}
          searchPlaceholder="Search WO/PO number, vendor, project, BOQ item…"
          searchText={(r) => `${r.woNo} ${r.vendorName} ${r.projectCode} ${r.boqItemRef || ''} ${r.scopeSummary}`}
          exportName="singo-vendor-work-orders"
          emptyTitle="No Work Orders or Purchase Orders issued yet"
          emptyDescription="Award an L1 quote above or issue a direct Subcontract Work Order with retention %, milestones, and LD clauses."
        />
      </div>

      {/* Create Work Order / PO Modal */}
      <Modal open={woOpen} onClose={() => setWoOpen(false)} title="Issue Subcontract Work Order / Purchase Order" wide>
        <form onSubmit={submitWo} className="grid sm:grid-cols-2 gap-4">
          <Field label="WO / PO Number" required>
            <input required value={woForm.woNo} onChange={(e) => setWoForm({ ...woForm, woNo: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Order Type" required>
            <select value={woForm.orderType} onChange={(e) => setWoForm({ ...woForm, orderType: e.target.value as VendorOrderType })} className={inputClass}>
              <option value="Subcontract WO">Subcontract WO (Labor / Works)</option>
              <option value="Purchase Order">Purchase Order (Materials)</option>
            </select>
          </Field>
          <Field label="Approved Vendor / Subcontractor" required>
            <select required value={woForm.vendorId} onChange={(e) => setWoForm({ ...woForm, vendorId: e.target.value })} className={inputClass}>
              <option value="">Select vendor…</option>
              {eligibleVendors.map((v) => (
                <option key={v.id} value={v.id}>{v.vendorCode} · {v.name} ({v.onboardingStage})</option>
              ))}
            </select>
          </Field>
          <Field label="Project Code" required>
            <input required value={woForm.projectCode} onChange={(e) => setWoForm({ ...woForm, projectCode: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Linked BOQ / WBS Item" className="sm:col-span-2">
            <input value={woForm.boqItemRef} onChange={(e) => setWoForm({ ...woForm, boqItemRef: e.target.value })} placeholder="BOQ-4.2 · Box Culvert Concrete & Rebar" className={inputClass} />
          </Field>
          <Field label="Scope of Work / Supply" required className="sm:col-span-2">
            <input required value={woForm.scopeSummary} onChange={(e) => setWoForm({ ...woForm, scopeSummary: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Base Order Value (₹)" required>
            <input type="number" min={0} required value={woForm.baseValue} onChange={(e) => setWoForm({ ...woForm, baseValue: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Mobilization Advance (₹)">
            <input type="number" min={0} value={woForm.mobAdvanceAmount} onChange={(e) => setWoForm({ ...woForm, mobAdvanceAmount: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Retention Money %">
            <input type="number" step="0.5" min={0} max={50} value={woForm.retentionPercent} onChange={(e) => setWoForm({ ...woForm, retentionPercent: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="TDS / Withholding %">
            <input type="number" step="0.1" min={0} max={30} value={woForm.tdsPercent} onChange={(e) => setWoForm({ ...woForm, tdsPercent: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Payment Terms" className="sm:col-span-2">
            <input value={woForm.paymentTerms} onChange={(e) => setWoForm({ ...woForm, paymentTerms: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Penalty / LD Clause" className="sm:col-span-2">
            <input value={woForm.ldClause} onChange={(e) => setWoForm({ ...woForm, ldClause: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Milestone Schedule" className="sm:col-span-2">
            <input value={woForm.milestoneSummary} onChange={(e) => setWoForm({ ...woForm, milestoneSummary: e.target.value })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setWoOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Issuing…' : 'Submit WO / PO for HO approval'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Amendment / Variation Order (VO) Modal */}
      <Modal
        open={Boolean(amendTarget)}
        onClose={() => setAmendTarget(null)}
        title={`Variation Order / Amendment — ${amendTarget?.woNo || ''}`}
      >
        <form onSubmit={submitAmendment} className="space-y-4">
          <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <div>
              Current Revision: <span className="font-mono font-semibold">Rev {amendTarget?.revisionNo ?? 0}</span> · Current Total:{' '}
              <span className="font-mono font-semibold">{formatINR(amendTarget?.totalValue || 0)}</span>
            </div>
            {amendTarget?.amendmentNotes && (
              <div className="text-[11px] font-mono text-slate-500">
                History: {amendTarget.amendmentNotes}
              </div>
            )}
          </div>
          <Field label="Amendment / VO Delta Amount (₹, use negative for reduction)" required>
            <input
              type="number"
              required
              value={amendDelta}
              onChange={(e) => setAmendDelta(Number(e.target.value))}
              className={inputClass}
            />
          </Field>
          <Field label="Scope Change / Rate Revision Justification" required>
            <textarea
              required
              rows={3}
              value={amendReason}
              onChange={(e) => setAmendReason(e.target.value)}
              placeholder="Additional dewatering & wing wall excavation certified by PM…"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAmendTarget(null)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Recording…' : `Record Rev ${(amendTarget?.revisionNo ?? 0) + 1}`}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
