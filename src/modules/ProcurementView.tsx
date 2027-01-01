import React, { useMemo, useState } from 'react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { cardClass, Field, inputClass } from '../components/Field';
import { formatINR, formatNumber } from '../lib/format';

interface ProcurementViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function ProcurementView({ data, uid, makerName, canHoApprove, sectorFilter, onRefresh }: ProcurementViewProps) {
  // Weighbridge net weight & short-supply leakage calculator
  const [grossMt, setGrossMt] = useState(42.12);
  const [tareMt, setTareMt] = useState(12.3);
  const [challanMt, setChallanMt] = useState(30.0);

  // Side-by-side RFQ Comparative Statement (CS)
  const [vendors, setVendors] = useState([
    { name: 'Jindal Panther Direct', baseRate: 57200, freight: 1100, gstPct: 18, creditDays: 30 },
    { name: 'Eastern Steel Traders', baseRate: 56900, freight: 1850, gstPct: 18, creditDays: 15 },
    { name: 'Tata Tiscon Regional', baseRate: 58400, freight: 900, gstPct: 18, creditDays: 45 },
  ]);

  const wbCalc = useMemo(() => {
    const net = Math.max(0, grossMt - tareMt);
    const variance = net - challanMt;
    const leakagePct = challanMt > 0 ? (variance / challanMt) * 100 : 0;
    return { net, variance, leakagePct };
  }, [grossMt, tareMt, challanMt]);

  const csRanked = useMemo(() => {
    const mapped = vendors.map((v) => {
      const sub = v.baseRate + v.freight;
      const landed = sub * (1 + v.gstPct / 100);
      return { ...v, landed };
    });
    const min = Math.min(...mapped.map((m) => m.landed));
    return mapped.map((m) => ({ ...m, isL1: m.landed === min }));
  }, [vendors]);

  const tools = (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      <div className={`${cardClass} p-5 space-y-4`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Weighbridge &amp; Gate Entry Calculator
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Auto-check gross minus tare weight against vendor challan to flag short-supply leakage
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Gross (MT)">
            <input type="number" step="0.01" value={grossMt} onChange={(e) => setGrossMt(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Tare (MT)">
            <input type="number" step="0.01" value={tareMt} onChange={(e) => setTareMt(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Challan (MT)">
            <input type="number" step="0.01" value={challanMt} onChange={(e) => setChallanMt(Number(e.target.value))} className={inputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <div className="text-slate-500">Net Received</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatNumber(wbCalc.net)} MT</div>
          </div>
          <div>
            <div className="text-slate-500">Variance</div>
            <div className={`mt-1 text-base font-mono font-semibold tabular-nums ${wbCalc.variance < -0.05 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {wbCalc.variance >= 0 ? '+' : ''}{formatNumber(wbCalc.variance)} MT
            </div>
          </div>
          <div>
            <div className="text-slate-500">Status</div>
            <div className={`mt-1 text-sm font-medium ${wbCalc.variance < -0.05 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
              {wbCalc.variance < -0.05 ? `Short (${formatNumber(wbCalc.leakagePct, 2)}%)` : 'Within tolerance'}
            </div>
          </div>
        </div>
      </div>

      <div className={`${cardClass} p-5 space-y-3`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            RFQ Comparative Statement (Landed Rate Matrix)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compare vendor base price, freight, and GST side-by-side to identify the L1 bidder
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-2 font-medium">Vendor</th>
                <th className="py-2 px-2 font-medium text-right">Base ₹</th>
                <th className="py-2 px-2 font-medium text-right">Freight ₹</th>
                <th className="py-2 pl-2 font-medium text-right">Landed (GST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {csRanked.map((v, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-2 font-medium text-slate-900 dark:text-slate-100">
                    {v.name}
                    {v.isL1 && <span className="ml-2 text-emerald-700 dark:text-emerald-400 font-semibold">L1</span>}
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      aria-label={`${v.name} base rate`}
                      value={v.baseRate}
                      onChange={(e) => {
                        const next = [...vendors];
                        next[idx] = { ...next[idx], baseRate: Number(e.target.value) };
                        setVendors(next);
                      }}
                      className="w-20 text-right font-mono tabular-nums px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="py-2 px-2 text-right">
                    <input
                      type="number"
                      aria-label={`${v.name} freight`}
                      value={v.freight}
                      onChange={(e) => {
                        const next = [...vendors];
                        next[idx] = { ...next[idx], freight: Number(e.target.value) };
                        setVendors(next);
                      }}
                      className="w-16 text-right font-mono tabular-nums px-1.5 py-0.5 border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="py-2 pl-2 text-right font-mono font-semibold tabular-nums">
                    {formatINR(v.landed)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  return (
    <ModuleWorkbench
      module="procurement"
      heading="Material Procurement, Indents, POs & Weighbridge Gate Entries"
      description="BOQ-checked site requisitions, vendor RFQs, centralized/site POs, and short-supply weight audits"
      subTypes={['Site Indent', 'RFQ / CS', 'Purchase Order', 'Rate Contract', 'Weighbridge Entry']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-procurement-wb"
      partyLabel="Vendor / Supplier"
      topContent={tools}
    />
  );
}
