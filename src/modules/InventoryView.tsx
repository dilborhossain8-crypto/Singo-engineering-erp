import React, { useMemo, useState } from 'react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { cardClass, Field, inputClass } from '../components/Field';
import { formatNumber } from '../lib/format';

interface InventoryViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function InventoryView({ data, uid, makerName, canHoApprove, sectorFilter, onRefresh }: InventoryViewProps) {
  const [material, setMaterial] = useState<'Cement' | 'Steel'>('Cement');
  const [theoretical, setTheoretical] = useState(2380);
  const [actual, setActual] = useState(2480);

  const normPct = material === 'Cement' ? 2.5 : 3.0;
  const recon = useMemo(() => {
    const diff = actual - theoretical;
    const pct = theoretical > 0 ? (diff / theoretical) * 100 : 0;
    const flagged = pct > normPct;
    return { diff, pct, flagged };
  }, [actual, theoretical, normPct]);

  const panel = (
    <div className={`${cardClass} p-5 space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Consumption Reconciliation (Theoretical BOQ vs. Actual Issued)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Allowable wastage norm: Cement 2.5% · Reinforcement Steel 3.0% — flags pilferage automatically
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['Cement', 'Steel'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMaterial(m);
                if (m === 'Cement') {
                  setTheoretical(2380);
                  setActual(2480);
                } else {
                  setTheoretical(48.5);
                  setActual(49.6);
                }
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                material === m
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-end">
        <Field label={`Theoretical (${material === 'Cement' ? 'Bags' : 'MT'})`}>
          <input type="number" step="0.1" value={theoretical} onChange={(e) => setTheoretical(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label={`Actual Issued (${material === 'Cement' ? 'Bags' : 'MT'})`}>
          <input type="number" step="0.1" value={actual} onChange={(e) => setActual(Number(e.target.value))} className={inputClass} />
        </Field>
        <div>
          <div className="text-xs text-slate-500">Wastage Variance</div>
          <div className={`mt-1.5 text-lg font-mono font-semibold tabular-nums ${recon.flagged ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {recon.pct >= 0 ? '+' : ''}{formatNumber(recon.pct, 2)}%
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Audit Status</div>
          <div className={`mt-1.5 text-sm font-medium ${recon.flagged ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {recon.flagged ? `Flagged (> ${normPct}% norm)` : `Within ${normPct}% norm`}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <ModuleWorkbench
      module="inventory"
      heading="Site Store, GRN, Stock Transfers & Scrap Accounting"
      description="Lab-certificate gated GRNs, multi-site godown ledger, inter-site transfer notes, and empty bag/steel off-cut disposal"
      subTypes={['GRN', 'Stock Transfer', 'Site Issue', 'Reconciliation', 'Scrap Disposal']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-inventory-grn"
      partyLabel="Godown / Site / Buyer"
      topContent={panel}
    />
  );
}
