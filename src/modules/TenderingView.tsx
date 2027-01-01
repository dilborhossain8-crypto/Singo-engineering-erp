import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ErpDataState, Sector, SectorFilter, TenderRecord } from '../lib/types';
import { deleteRecord, saveTender } from '../lib/erpService';
import { daysUntil, formatINR, statusTextClass, todayIso } from '../lib/format';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';

interface TenderingViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function TenderingView({ data, uid, makerName, sectorFilter, onRefresh }: TenderingViewProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Interactive BOQ Rate Analysis Calculator
  const [baseRate, setBaseRate] = useState(6400);
  const [overheadPct, setOverheadPct] = useState(10);
  const [profitPct, setProfitPct] = useState(12);
  const [gstPct, setGstPct] = useState(18);
  const [qty, setQty] = useState(450);

  const [form, setForm] = useState({
    tenderNo: '',
    title: '',
    portal: 'CPPP' as TenderRecord['portal'],
    sector: 'GOV' as Sector,
    authority: '',
    dueDate: todayIso(),
    estimatedValue: 0,
    emdAmount: 0,
    bgType: 'Bid Security' as NonNullable<TenderRecord['bgType']>,
    bgExpiry: '',
    overheadPercent: 10,
    profitPercent: 12,
    jvPartner: '',
    jvSharePercent: 0,
    status: 'Tracking' as TenderRecord['status'],
    notes: '',
  });

  const rows = useMemo(
    () => data.tenders.filter((t) => sectorFilter === 'ALL' || t.sector === sectorFilter),
    [data.tenders, sectorFilter]
  );

  const boqCalc = useMemo(() => {
    const withOH = baseRate * (1 + overheadPct / 100);
    const quotedUnit = withOH * (1 + profitPct / 100);
    const totalExGst = quotedUnit * qty;
    const gst = (totalExGst * gstPct) / 100;
    return { withOH, quotedUnit, totalExGst, gst, totalIncGst: totalExGst + gst };
  }, [baseRate, overheadPct, profitPct, gstPct, qty]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveTender(uid, form, undefined, makerName);
      setOpen(false);
      setForm({ ...form, tenderNo: '', title: '', authority: '', notes: '' });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<TenderRecord>[] = [
    {
      key: 'tender',
      label: 'Tender / Authority',
      sortValue: (r) => r.tenderNo,
      csvValue: (r) => `${r.tenderNo} - ${r.title}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.title}</div>
          <div className="text-xs text-slate-500 font-mono">
            {r.tenderNo} · {r.portal} · {r.authority || '—'}
          </div>
        </div>
      ),
    },
    { key: 'sector', label: 'Sector', csvValue: (r) => r.sector, render: (r) => r.sector === 'GOV' ? 'Government' : 'Private' },
    { key: 'val', label: 'Est. Value', align: 'right', sortValue: (r) => r.estimatedValue, csvValue: (r) => r.estimatedValue, render: (r) => <span className="font-mono">{formatINR(r.estimatedValue, true)}</span> },
    {
      key: 'bg',
      label: 'EMD / BG Expiry',
      csvValue: (r) => `${r.emdAmount || 0} / ${r.bgType || 'None'} ${r.bgExpiry || ''}`,
      render: (r) => {
        const d = daysUntil(r.bgExpiry);
        return (
          <div className="text-xs">
            <div className="font-mono tabular-nums">{formatINR(r.emdAmount || 0, true)} · {r.bgType || 'None'}</div>
            <div className={d !== null && d <= 45 ? 'text-rose-600 dark:text-rose-400 font-medium' : 'text-slate-500'}>
              {r.bgExpiry ? `${r.bgExpiry}${d !== null ? ` (${d}d)` : ''}` : 'No expiry'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'jv',
      label: 'JV Split',
      csvValue: (r) => r.jvPartner ? `${r.jvPartner} (${r.jvSharePercent}%)` : 'Solo',
      render: (r) =>
        r.jvPartner ? (
          <span className="text-xs">{r.jvPartner} ({r.jvSharePercent}%)</span>
        ) : (
          <span className="text-xs text-slate-400">Solo (100%)</span>
        ),
    },
    { key: 'status', label: 'Bid Stage', sortValue: (r) => r.status, csvValue: (r) => r.status, render: (r) => <span className={`text-xs font-medium ${statusTextClass(r.status)}`}>{r.status}</span> },
    {
      key: 'hoStatus',
      label: 'HO Approval',
      sortValue: (r) => r.hoStatus || 'Pending',
      csvValue: (r) => r.hoStatus || 'Pending',
      render: (r) => {
        const s = r.hoStatus || 'Pending';
        return <span className={`text-xs font-medium ${statusTextClass(s)}`}>{s === 'Pending' ? 'Pending HO' : s}</span>;
      },
    },
    {
      key: 'act',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete tender"
            onClick={async () => {
              await deleteRecord('tenders', r.id!);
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
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Tenders, EMD / BG Register &amp; JV Bids
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track GeM, CPPP, State e-Procurement &amp; Private RFPs with Bank Guarantee release alerts
          </p>
        </div>
        <button type="button" onClick={() => setOpen(true)} className={btnPrimaryClass}>
          <Plus className="w-4 h-4" />
          Log tender
        </button>
      </div>

      <DataTable
        rows={rows}
        columns={columns}
        loading={data.loading}
        searchPlaceholder="Search tender no., authority, portal, JV…"
        searchText={(r) => `${r.tenderNo} ${r.title} ${r.portal} ${r.authority || ''} ${r.jvPartner || ''}`}
        exportName="singo-tenders-bg"
        emptyTitle="No tenders logged yet"
        emptyDescription="Add active GeM/CPPP tenders, Private RFPs, EMD deposits, and Performance BG expiry dates."
      />

      {/* Live BOQ & Rate Analysis Calculator */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            BOQ &amp; Rate Analysis Engine (CPWD / State SOR Margin Calculator)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Compute quoted unit rate and GST-inclusive bid value from base SOR/market rate, overheads, and profit margin
          </p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <Field label="Base Rate (₹)">
            <input type="number" min={0} value={baseRate} onChange={(e) => setBaseRate(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Quantity">
            <input type="number" min={0} value={qty} onChange={(e) => setQty(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Overhead %">
            <input type="number" min={0} value={overheadPct} onChange={(e) => setOverheadPct(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="Profit %">
            <input type="number" min={0} value={profitPct} onChange={(e) => setProfitPct(Number(e.target.value))} className={inputClass} />
          </Field>
          <Field label="GST %">
            <input type="number" min={0} value={gstPct} onChange={(e) => setGstPct(Number(e.target.value))} className={inputClass} />
          </Field>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <div className="text-slate-500">Rate incl. Overhead</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(boqCalc.withOH)}</div>
          </div>
          <div>
            <div className="text-slate-500">Quoted Unit Rate</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(boqCalc.quotedUnit)}</div>
          </div>
          <div>
            <div className="text-slate-500">Total (Ex-GST)</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(boqCalc.totalExGst)}</div>
          </div>
          <div>
            <div className="text-slate-500">Bid Value (Incl. GST)</div>
            <div className="mt-1 text-base font-mono font-semibold text-rose-600 dark:text-rose-400 tabular-nums">{formatINR(boqCalc.totalIncGst)}</div>
          </div>
        </div>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Log Tender & BG Details" wide>
        <form onSubmit={submit} className="grid sm:grid-cols-2 gap-4">
          <Field label="Tender No." required>
            <input required value={form.tenderNo} onChange={(e) => setForm({ ...form, tenderNo: e.target.value })} placeholder="NHAI/2027/PKG-09" className={inputClass} />
          </Field>
          <Field label="Portal" required>
            <select value={form.portal} onChange={(e) => setForm({ ...form, portal: e.target.value as TenderRecord['portal'], sector: e.target.value === 'Private RFP' ? 'PRIVATE' : 'GOV' })} className={inputClass}>
              <option>GeM</option>
              <option>CPPP</option>
              <option>State e-Proc</option>
              <option>Private RFP</option>
            </select>
          </Field>
          <Field label="Work Title" required className="sm:col-span-2">
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Authority / Client">
            <input value={form.authority} onChange={(e) => setForm({ ...form, authority: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Due Date">
            <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Estimated Value (₹)" required>
            <input type="number" min={0} required value={form.estimatedValue} onChange={(e) => setForm({ ...form, estimatedValue: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="EMD / FDR Amount (₹)">
            <input type="number" min={0} value={form.emdAmount} onChange={(e) => setForm({ ...form, emdAmount: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="BG Type">
            <select value={form.bgType} onChange={(e) => setForm({ ...form, bgType: e.target.value as NonNullable<TenderRecord['bgType']> })} className={inputClass}>
              <option>None</option>
              <option>Bid Security</option>
              <option>Performance BG</option>
              <option>APS</option>
              <option>Advance BG</option>
              <option>Retention BG</option>
            </select>
          </Field>
          <Field label="BG Expiry Date">
            <input type="date" value={form.bgExpiry} onChange={(e) => setForm({ ...form, bgExpiry: e.target.value })} className={inputClass} />
          </Field>
          <Field label="JV Partner Name">
            <input value={form.jvPartner} onChange={(e) => setForm({ ...form, jvPartner: e.target.value })} placeholder="Optional" className={inputClass} />
          </Field>
          <Field label="JV Partner Share %">
            <input type="number" min={0} max={99} value={form.jvSharePercent} onChange={(e) => setForm({ ...form, jvSharePercent: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as TenderRecord['status'] })} className={inputClass}>
              <option>Tracking</option>
              <option>Pre-Bid</option>
              <option>Submitted</option>
              <option>Won</option>
              <option>Lost</option>
            </select>
          </Field>
          <Field label="Sector">
            <select value={form.sector} onChange={(e) => setForm({ ...form, sector: e.target.value as Sector })} className={inputClass}>
              <option value="GOV">Government</option>
              <option value="PRIVATE">Private</option>
            </select>
          </Field>
          <Field label="Pre-Bid / Remarks" className="sm:col-span-2">
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>{busy ? 'Saving…' : 'Save tender'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
