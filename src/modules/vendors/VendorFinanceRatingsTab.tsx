import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Star } from 'lucide-react';
import { ErpDataState, UserProfile } from '../../lib/types';
import {
  advanceVendorStage,
  saveVendorEvaluation,
  updateVendorBillFinance,
} from '../../lib/erpService';
import { formatINR, todayIso } from '../../lib/format';
import {
  AgingBucket,
  calculateVendorScore,
  getApAgingBucket,
} from '../../lib/vendorCalculations';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../../components/Field';

interface VendorFinanceRatingsTabProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  canApproveFinance: boolean;
  onRefresh: () => Promise<void>;
}

const BUCKETS: AgingBucket[] = ['0-30 Days', '31-60 Days', '61-90 Days', '90+ Days'];

export function VendorFinanceRatingsTab({
  data,
  uid,
  profile,
  canApproveFinance,
  onRefresh,
}: VendorFinanceRatingsTabProps) {
  const [busy, setBusy] = useState(false);

  // Performance Evaluation form
  const [evalVendorId, setEvalVendorId] = useState(data.vendors[0]?.id || '');
  const [evalProject, setEvalProject] = useState(data.projects[0]?.projectCode || 'PRJ-PWD-01');
  const [evalRefNo, setEvalRefNo] = useState('GRN/RA-EVAL-01');
  const [deliveryScore, setDeliveryScore] = useState(85);
  const [qualityScore, setQualityScore] = useState(88);
  const [safetyScore, setSafetyScore] = useState(82);
  const [pricingScore, setPricingScore] = useState(80);
  const [remarks, setRemarks] = useState('');

  const scorePreview = useMemo(
    () => calculateVendorScore({ deliveryScore, qualityScore, safetyScore, pricingScore }),
    [deliveryScore, qualityScore, safetyScore, pricingScore]
  );

  // AP Aging Summary (Approved / Partially Paid unpaid balances)
  const agingData = useMemo(() => {
    const map: Record<AgingBucket, number> = {
      '0-30 Days': 0,
      '31-60 Days': 0,
      '61-90 Days': 0,
      '90+ Days': 0,
    };
    data.vendorBills
      .filter((b) => b.paymentStatus === 'Approved (AP)' || b.paymentStatus === 'Partially Paid')
      .forEach((b) => {
        const outstanding = Math.max(0, (b.netPayable || 0) - (b.paidAmount || 0));
        const { bucket } = getApAgingBucket(b.billDate);
        map[bucket] += outstanding;
      });
    return BUCKETS.map((bucket) => ({
      bucket,
      OutstandingLakhs: Number((map[bucket] / 1e5).toFixed(2)),
      rawAmount: map[bucket],
    }));
  }, [data.vendorBills]);

  // Project-Wise Committed (WOs) vs Actual Certified (Bills)
  const projectCommitment = useMemo(() => {
    const map = new Map<string, { projectCode: string; committed: number; actualCertified: number; retentionHeld: number }>();
    data.vendorWorkOrders
      .filter((w) => w.status !== 'Rejected')
      .forEach((w) => {
        const cur = map.get(w.projectCode) || {
          projectCode: w.projectCode,
          committed: 0,
          actualCertified: 0,
          retentionHeld: 0,
        };
        cur.committed += w.totalValue || 0;
        map.set(w.projectCode, cur);
      });
    data.vendorBills
      .filter((b) => b.paymentStatus !== 'Rejected')
      .forEach((b) => {
        const cur = map.get(b.projectCode) || {
          projectCode: b.projectCode,
          committed: 0,
          actualCertified: 0,
          retentionHeld: 0,
        };
        cur.actualCertified += b.currentGrossAmount || 0;
        const ret = b.retentionAmount || 0;
        const heldHalfPc = b.retentionReleasePcStatus === 'Released' ? 0 : ret * 0.5;
        const heldHalfDlp = b.retentionReleaseDlpStatus === 'Released' ? 0 : ret * 0.5;
        cur.retentionHeld += heldHalfPc + heldHalfDlp;
        map.set(b.projectCode, cur);
      });
    return Array.from(map.values());
  }, [data.vendorWorkOrders, data.vendorBills]);

  // Retention Ledger Rows
  const retentionRows = useMemo(
    () => data.vendorBills.filter((b) => (b.retentionAmount || 0) > 0 && b.paymentStatus !== 'Rejected'),
    [data.vendorBills]
  );

  const handleReleaseRetention = async (billId: string, phase: 'pc' | 'dlp') => {
    setBusy(true);
    try {
      await updateVendorBillFinance(
        billId,
        phase === 'pc'
          ? { retentionReleasePcStatus: 'Released' }
          : { retentionReleaseDlpStatus: 'Released' }
      );
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const submitEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    const vendor = data.vendors.find((v) => v.id === (evalVendorId || data.vendors[0]?.id));
    if (!vendor?.id) return;
    setBusy(true);
    try {
      const existingForVendor = data.vendorEvaluations.filter((ev) => ev.vendorId === vendor.id);
      await saveVendorEvaluation(
        uid,
        {
          vendorId: vendor.id,
          vendorName: vendor.name,
          projectCode: evalProject,
          refNo: evalRefNo,
          evalDate: todayIso(),
          deliveryScore,
          qualityScore,
          safetyScore,
          pricingScore,
          weightedTotal: scorePreview.weightedTotal,
          evaluatorName: profile.displayName,
          remarks,
        },
        existingForVendor
      );
      setRemarks('');
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Accounts Payable Aging + Project Committed vs Actual */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className={`${cardClass} p-5 xl:col-span-6 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Accounts Payable (AP) Aging Dashboard (30 / 60 / 90+ Days)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unpaid vendor outstanding balance across approved RA Bills and 3-way matched invoices (₹ Lakhs)
            </p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agingData} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v: unknown) => `₹${Number(v).toFixed(2)} L`} />
                <Bar dataKey="OutstandingLakhs" fill="#e11d48" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
            {agingData.map((b) => (
              <div key={b.bucket}>
                <div className="font-sans text-[11px] text-slate-500">{b.bucket}</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(b.rawAmount, true)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className={`${cardClass} p-5 xl:col-span-6 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Project-Wise Committed WO vs. Certified Actual Cost
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live reconciliation of Subcontract WO/PO commitments, certified RA billing, and held retention per project
            </p>
          </div>
          {projectCommitment.length === 0 ? (
            <p className="text-xs text-slate-500 py-8">No vendor commitments logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-2 font-medium">Project</th>
                    <th className="py-2 px-2 font-medium text-right">Committed WO/PO</th>
                    <th className="py-2 px-2 font-medium text-right">Certified Gross</th>
                    <th className="py-2 pl-2 font-medium text-right">Retention Held</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                  {projectCommitment.map((row) => (
                    <tr key={row.projectCode}>
                      <td className="py-2.5 pr-2 font-semibold text-slate-900 dark:text-slate-100">{row.projectCode}</td>
                      <td className="py-2.5 px-2 text-right">{formatINR(row.committed, true)}</td>
                      <td className="py-2.5 px-2 text-right">{formatINR(row.actualCertified, true)}</td>
                      <td className="py-2.5 pl-2 text-right text-amber-700 dark:text-amber-400">
                        {formatINR(row.retentionHeld, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Retention Money Ledger & Release Schedule (50% PC / 50% DLP) */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Subcontractor Retention Money Ledger &amp; Release Calendar
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tracks held retention per RA Bill with staged 50% Practical Completion (PC) and 50% Post-DLP release triggers
          </p>
        </div>
        {retentionRows.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No retention money deductions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3 font-medium">Vendor / RA Bill</th>
                  <th className="py-2 px-3 font-medium text-right">Total Retention</th>
                  <th className="py-2 px-3 font-medium">50% Practical Completion</th>
                  <th className="py-2 pl-3 font-medium">50% Post-DLP Release</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {retentionRows.map((b) => {
                  const half = Math.round((b.retentionAmount || 0) / 2);
                  return (
                    <tr key={b.id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{b.vendorName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {b.billNo} · {b.woNo} · {b.projectCode}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">
                        {formatINR(b.retentionAmount || 0)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums">{formatINR(half)}</span>
                          {b.retentionReleasePcStatus === 'Released' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">Released</span>
                          ) : canApproveFinance && b.id ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReleaseRetention(b.id!, 'pc')}
                              className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Release PC 50%
                            </button>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">Held</span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 pl-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums">{formatINR(half)}</span>
                          {b.retentionReleaseDlpStatus === 'Released' ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">Released</span>
                          ) : canApproveFinance && b.id ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleReleaseRetention(b.id!, 'dlp')}
                              className="px-2 py-0.5 text-[11px] rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Release DLP 50%
                            </button>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">Held</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Vendor Performance & Rating Engine (0–100 Weighted Scorecard) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <form onSubmit={submitEvaluation} className={`${cardClass} p-5 xl:col-span-5 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Vendor Performance &amp; Rating Engine (0–100 Scale)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Weighted: Delivery 30% · Quality 30% · Safety 20% · Pricing 20%. Scores &lt; 60 automatically flag vendors during future RFQs.
            </p>
          </div>
          <Field label="Vendor / Subcontractor" required>
            <select
              required
              value={evalVendorId || data.vendors[0]?.id || ''}
              onChange={(e) => setEvalVendorId(e.target.value)}
              className={inputClass}
            >
              {data.vendors.length === 0 && <option value="">Onboard a vendor first…</option>}
              {data.vendors.map((v) => (
                <option key={v.id} value={v.id}>{v.vendorCode} · {v.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Project Code">
              <input value={evalProject} onChange={(e) => setEvalProject(e.target.value)} className={inputClass} />
            </Field>
            <Field label="GRN / RA Bill Ref">
              <input value={evalRefNo} onChange={(e) => setEvalRefNo(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Delivery / Schedule (30%)">
              <input type="number" min={0} max={100} value={deliveryScore} onChange={(e) => setDeliveryScore(Number(e.target.value))} className={inputClass} />
            </Field>
            <Field label="Quality & Rework (30%)">
              <input type="number" min={0} max={100} value={qualityScore} onChange={(e) => setQualityScore(Number(e.target.value))} className={inputClass} />
            </Field>
            <Field label="Safety & Compliance (20%)">
              <input type="number" min={0} max={100} value={safetyScore} onChange={(e) => setSafetyScore(Number(e.target.value))} className={inputClass} />
            </Field>
            <Field label="Pricing & Billing (20%)">
              <input type="number" min={0} max={100} value={pricingScore} onChange={(e) => setPricingScore(Number(e.target.value))} className={inputClass} />
            </Field>
          </div>
          <Field label="Site / QS Remarks">
            <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="On-time pour, zero NCRs, PPE verified…" className={inputClass} />
          </Field>
          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs">
              <span className="text-slate-500">Weighted Score: </span>
              <span
                className={`font-mono font-bold text-base tabular-nums ${
                  scorePreview.flagged
                    ? 'text-rose-600 dark:text-rose-400'
                    : scorePreview.weightedTotal >= 80
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {scorePreview.weightedTotal}/100
              </span>
              <span className="ml-2 text-slate-500">({scorePreview.tier})</span>
            </div>
            <button type="submit" disabled={busy || data.vendors.length === 0} className={btnPrimaryClass}>
              <Star className="w-3.5 h-3.5" />
              {busy ? 'Saving…' : 'Record rating'}
            </button>
          </div>
        </form>

        <div className={`${cardClass} p-5 xl:col-span-7 space-y-4`}>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Vendor Performance Scoreboard &amp; Low-Performer Flagging
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Recent post-GRN and post-RA Bill ratings with automatic blacklisting trigger for score &lt; 60
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.vendorEvaluations.length === 0 ? (
              <p className="text-xs text-slate-500 py-6">No evaluations logged yet.</p>
            ) : (
              data.vendorEvaluations.map((ev) => {
                const vendor = data.vendors.find((v) => v.id === ev.vendorId);
                const low = ev.weightedTotal < 60;
                return (
                  <div key={ev.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{ev.vendorName}</span>
                        {low && (
                          <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
                            <AlertTriangle className="w-3 h-3" />
                            Flagged
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {ev.evalDate} · {ev.projectCode || 'Site'} · {ev.refNo || 'Audit'} · Del {ev.deliveryScore} / Qual {ev.qualityScore} / Safe {ev.safetyScore} / Price {ev.pricingScore}
                      </div>
                      {ev.remarks && <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{ev.remarks}</div>}
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <div
                        className={`text-base font-mono font-bold tabular-nums ${
                          low
                            ? 'text-rose-600 dark:text-rose-400'
                            : ev.weightedTotal >= 80
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {ev.weightedTotal}/100
                      </div>
                      {low && vendor?.id && vendor.onboardingStage !== 'Blacklisted' && canApproveFinance && (
                        <button
                          type="button"
                          onClick={async () => {
                            await advanceVendorStage(vendor.id!, 'Blacklisted', `Auto-flagged: rating ${ev.weightedTotal}/100`);
                            await onRefresh();
                          }}
                          className={btnSecondaryClass}
                        >
                          Blacklist
                        </button>
                      )}
                      {vendor?.onboardingStage === 'Blacklisted' && (
                        <div className="text-[11px] text-rose-600 font-medium">Blacklisted</div>
                      )}
                      {!low && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          Qualified
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
