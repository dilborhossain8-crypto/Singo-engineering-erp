import React, { useMemo, useState } from 'react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { cardClass, Field, inputClass } from '../components/Field';
import { formatINR, formatNumber } from '../lib/format';

interface FleetViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function FleetView({ data, uid, makerName, canHoApprove, sectorFilter, onRefresh }: FleetViewProps) {
  const [runKm, setRunKm] = useState(420);
  const [dieselLtr, setDieselLtr] = useState(120);
  const [normMileage, setNormMileage] = useState(3.8);
  const [engineHours, setEngineHours] = useState(8.5);
  const [hourlyHire, setHourlyHire] = useState(2450);

  const calc = useMemo(() => {
    const actualMileage = dieselLtr > 0 ? runKm / dieselLtr : 0;
    const expectedFuel = normMileage > 0 ? runKm / normMileage : 0;
    const excessFuel = dieselLtr - expectedFuel;
    const internalCharge = engineHours * hourlyHire;
    return { actualMileage, expectedFuel, excessFuel, internalCharge };
  }, [runKm, dieselLtr, normMileage, engineHours, hourlyHire]);

  const panel = (
    <div className={`${cardClass} p-5 space-y-4`}>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Diesel Mileage Audit &amp; Internal Hire Cost Allocation
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Compare fuel issued against machine norms and compute hourly charge to site P&amp;L
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Field label="Run Distance (km)">
          <input type="number" min={0} value={runKm} onChange={(e) => setRunKm(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Diesel Issued (L)">
          <input type="number" min={0} value={dieselLtr} onChange={(e) => setDieselLtr(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Norm (km/L)">
          <input type="number" step="0.1" min={0} value={normMileage} onChange={(e) => setNormMileage(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Engine Hours">
          <input type="number" step="0.5" min={0} value={engineHours} onChange={(e) => setEngineHours(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Hire Rate (₹/Hr)">
          <input type="number" min={0} value={hourlyHire} onChange={(e) => setHourlyHire(Number(e.target.value))} className={inputClass} />
        </Field>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div>
          <div className="text-slate-500">Actual Mileage</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatNumber(calc.actualMileage)} km/L</div>
        </div>
        <div>
          <div className="text-slate-500">Norm Fuel Expected</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatNumber(calc.expectedFuel)} L</div>
        </div>
        <div>
          <div className="text-slate-500">Fuel Variance</div>
          <div className={`mt-1 text-base font-mono font-semibold tabular-nums ${calc.excessFuel > 2 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {calc.excessFuel >= 0 ? '+' : ''}{formatNumber(calc.excessFuel)} L
          </div>
        </div>
        <div>
          <div className="text-slate-500">Site P&amp;L Hire Charge</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(calc.internalCharge)}</div>
        </div>
      </div>
    </div>
  );

  return (
    <ModuleWorkbench
      module="fleet"
      heading="Plant, Machinery & Fleet Management (P&M)"
      description="Owned vs. hired equipment, RC/insurance/fitness expiry alerts, diesel logs, breakdowns, and cost allocation"
      subTypes={['Equipment Master', 'Diesel Log', 'Maintenance / Service', 'Breakdown Log', 'Internal Hire']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-fleet-pm"
      partyLabel="Owner / Operator / Workshop"
      unitPlaceholder="Hour / km / Litre"
      topContent={panel}
    />
  );
}
