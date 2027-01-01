import React, { useMemo, useState } from 'react';
import { calculateRaBillDeductions, formatINR } from '../lib/format';
import { cardClass, Field, inputClass } from '../components/Field';

const MATRIX_ROWS = [
  {
    area: 'Measurement Format',
    gov: 'Strict CPWD / State SOR Measurement Book (MB) format with carry-forwards & AE verification',
    pvt: 'Milestone-based or custom BOQ abstract format signed by project consultant / QS',
  },
  {
    area: 'Statutory Deductions',
    gov: 'GST-TDS (2%), BOCW Labour Cess (1%), IT-TDS (1–2%), Royalty charges, Security Deposit (SD)',
    pvt: 'IT-TDS (1–2%), Retention Money, Contra-charges (electricity, water, site damage)',
  },
  {
    area: 'Price Escalation',
    gov: 'Formula-based using RBI WPI indices for cement, steel, bitumen, fuel (POL), and labor',
    pvt: 'Mostly fixed-rate lump sum or negotiated variation / extra-item orders',
  },
  {
    area: 'Security & Guarantees',
    gov: 'EMD / Bid Security, Performance BG (PBG), Additional Performance Security (APS)',
    pvt: 'Mobilization Advance BG, Retention BG, and Corporate Guarantees',
  },
  {
    area: 'Billing & Audit Trail',
    gov: 'Multi-tier departmental scrutiny (JE → AE → EE → Audit) + Form 16A / GST-TDS credit',
    pvt: 'Tax invoice + snag clearance + CFO sign-off with flexible credit periods',
  },
];

export function GovPrivateMatrixView() {
  const [gross, setGross] = useState(10000000);
  const [gstPct, setGstPct] = useState(18);
  const [escPct, setEscPct] = useState(3.2);
  const [retPct, setRetPct] = useState(5);
  const [royalty, setRoyalty] = useState(85000);
  const [contra, setContra] = useState(65000);

  const govBill = useMemo(
    () =>
      calculateRaBillDeductions({
        grossAmount: gross,
        sector: 'GOV',
        gstPercent: gstPct,
        itTdsPercent: 2,
        retentionPercent: retPct,
        escalationPercent: escPct,
        royaltyAmount: royalty,
        mobAdvanceRecovery: 0,
        contraCharges: 0,
      }),
    [gross, gstPct, escPct, retPct, royalty]
  );

  const pvtBill = useMemo(
    () =>
      calculateRaBillDeductions({
        grossAmount: gross,
        sector: 'PRIVATE',
        gstPercent: gstPct,
        itTdsPercent: 2,
        retentionPercent: retPct,
        escalationPercent: 0,
        royaltyAmount: 0,
        mobAdvanceRecovery: 0,
        contraCharges: contra,
      }),
    [gross, gstPct, retPct, contra]
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Government vs. Private ERP Logic Matrix
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          How Singo Engineering ERP automatically switches statutory rules, measurement formats, escalation, and guarantees by contract sector
        </p>
      </div>

      <div className={`${cardClass} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500 dark:text-slate-400">
                <th className="px-5 py-3 font-medium w-48">Feature Area</th>
                <th className="px-5 py-3 font-medium">Government Projects (PWD, NHAI, JJM)</th>
                <th className="px-5 py-3 font-medium">Private Projects (Builders, Corporates, EPC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {MATRIX_ROWS.map((r) => (
                <tr key={r.area} className="align-top">
                  <td className="px-5 py-3.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {r.area}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                    {r.gov}
                  </td>
                  <td className="px-5 py-3.5 text-slate-600 dark:text-slate-300 leading-relaxed">
                    {r.pvt}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className={`${cardClass} p-5 space-y-5`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Side-by-Side RA Bill Net Cash Comparison
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compare identical gross bill amounts processed under Government vs. Private contract deduction rules
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          <Field label="Gross Bill (₹)" className="col-span-2">
            <input type="number" min={0} value={gross} onChange={(e) => setGross(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="GST %">
            <input type="number" min={0} value={gstPct} onChange={(e) => setGstPct(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Retention %">
            <input type="number" step="0.5" min={0} value={retPct} onChange={(e) => setRetPct(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Gov RBI Esc %">
            <input type="number" step="0.1" value={escPct} onChange={(e) => setEscPct(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Gov Royalty (₹)">
            <input type="number" min={0} value={royalty} onChange={(e) => setRoyalty(Number(e.target.value))} className={inputClass} />
          </Field>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          <div className="space-y-2 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Government Contract (PWD / NHAI / JJM)
            </div>
            <div className="space-y-1.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between"><span className="font-sans text-slate-500">Gross + RBI Escalation</span><span>{formatINR(govBill.subTotal)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">GST ({gstPct}%)</span><span>+{formatINR(govBill.gstAmount)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">GST-TDS (2%)</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(govBill.gstTds)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">BOCW Labour Cess (1%)</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(govBill.labourCess)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">IT-TDS (2%) + Royalty</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(govBill.itTds + govBill.royalty)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Security Deposit / Retention</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(govBill.retention)}</span></div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm font-semibold">
                <span className="font-sans">Net Receivable</span>
                <span className="text-emerald-700 dark:text-emerald-400">{formatINR(govBill.netPayable)}</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 border border-slate-200 dark:border-slate-800 rounded-lg p-4">
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Private Contract (Corporate / EPC)
              </div>
              <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                Contra ₹
                <input
                  type="number"
                  min={0}
                  value={contra}
                  onChange={(e) => setContra(Number(e.target.value))}
                  className="w-20 px-1.5 py-0.5 text-xs font-mono border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950"
                />
              </label>
            </div>
            <div className="space-y-1.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between"><span className="font-sans text-slate-500">Fixed Gross Amount</span><span>{formatINR(pvtBill.subTotal)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">GST ({gstPct}%)</span><span>+{formatINR(pvtBill.gstAmount)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">GST-TDS</span><span className="text-slate-400">₹0 (N/A)</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Labour Cess</span><span className="text-slate-400">₹0 (N/A)</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">IT-TDS (2%) + Contra</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(pvtBill.itTds + pvtBill.contraCharges)}</span></div>
              <div className="flex justify-between"><span className="font-sans text-slate-500">Retention Money</span><span className="text-amber-700 dark:text-amber-400">−{formatINR(pvtBill.retention)}</span></div>
              <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-sm font-semibold">
                <span className="font-sans">Net Receivable</span>
                <span className="text-emerald-700 dark:text-emerald-400">{formatINR(pvtBill.netPayable)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
