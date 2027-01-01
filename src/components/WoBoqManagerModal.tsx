import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  History,
  Layers,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  ProjectRecord,
  WoBoqItem,
  WoBoqItemStatus,
  WoBoqRevisionRecord,
  WoRaBillRecord,
} from '../lib/types';
import { saveWoBoqRevision, WoBoqInputRow } from '../lib/erpService';
import { downloadSampleBoqCsv, parseBoqFile } from '../lib/boqParser';
import { formatINR } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import {
  computeWoBoqExecutionSummary,
  printWoAbstractPdf,
  raBillKey,
} from '../lib/woAbstractPdf';
import { Modal } from './Modal';
import { btnPrimaryClass, btnSecondaryClass, Field, inputClass } from './Field';

interface WoBoqManagerModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectRecord | null;
  boqItems: WoBoqItem[];
  revisions: WoBoqRevisionRecord[];
  raBills: WoRaBillRecord[];
  uid: string;
  makerName: string;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type TabKey = 'active' | 'revise' | 'history';

interface EditableRevRow extends WoBoqInputRow {
  localKey: string;
  originalQty: number;
  originalRate: number;
  billedQty: number;
}

export function WoBoqManagerModal({
  open,
  onClose,
  project,
  boqItems,
  revisions,
  raBills,
  uid,
  makerName,
  onRefresh,
  onToast,
}: WoBoqManagerModalProps) {
  const [tab, setTab] = useState<TabKey>('active');
  const [saving, setSaving] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseNotes, setParseNotes] = useState<string[]>([]);
  const [sourceFileName, setSourceFileName] = useState('');
  const [revisionRef, setRevisionRef] = useState('');
  const [reason, setReason] = useState('');
  const [syncContractValue, setSyncContractValue] = useState(true);
  const [draftRows, setDraftRows] = useState<EditableRevRow[]>([]);
  const [showRaBillCols, setShowRaBillCols] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sortedBoq = useMemo(() => {
    if (!project?.id) return [];
    return boqItems
      .filter((i) => i.projectId === project.id)
      .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) || a.itemNo.localeCompare(b.itemNo));
  }, [boqItems, project?.id]);

  const projectRevisions = useMemo(() => {
    if (!project?.id) return [];
    return revisions
      .filter((r) => r.projectId === project.id)
      .sort((a, b) => b.revisionNo - a.revisionNo);
  }, [revisions, project?.id]);

  const executionSummary = useMemo(
    () => computeWoBoqExecutionSummary(sortedBoq, raBills, project?.id),
    [sortedBoq, raBills, project?.id]
  );

  const { sortedRaBills, rows: executionRows, totals: execTotals } = executionSummary;

  const billedQtyByBoqId = useMemo(() => {
    const map = new Map<string, number>();
    executionRows.forEach((row) => {
      if (row.item.id) map.set(row.item.id, row.totalBilledQty);
    });
    return map;
  }, [executionRows]);

  const originalTotal = execTotals.originalBoqTotal;
  const activeRevisedTotal = execTotals.activeBoqTotal;
  const cumulativeBilledValue = execTotals.totalBilledAmount;
  const totalBalanceAmount = execTotals.totalBalanceAmount;
  const variationDelta = execTotals.variationDelta;

  // Initialize revision editor when modal opens or project/items change
  useEffect(() => {
    if (!open || !project) return;
    const nextRevNo = sortedBoq.length > 0 ? (project.boqRevisionNo ?? 0) + 1 : 0;
    setTab(sortedBoq.length === 0 ? 'revise' : 'active');
    setRevisionRef(
      sortedBoq.length === 0
        ? `${project.projectCode}-BOQ-REV0`
        : `${project.projectCode}-RBOQ-REV${nextRevNo}`
    );
    setReason(
      sortedBoq.length === 0
        ? 'Initial Work Order BOQ registration'
        : 'Site quantity variation / approved extra items'
    );
    setSourceFileName('');
    setParseNotes([]);
    setSyncContractValue(true);
    setDraftRows(
      sortedBoq.map((it, idx) => ({
        localKey: it.id || `row-${idx}`,
        id: it.id,
        itemNo: it.itemNo,
        description: it.description,
        category: it.category || 'Civil Works',
        hsnSac: it.hsnSac || '9954',
        unit: it.unit,
        qty: it.revisedQty,
        rate: it.revisedRate,
        status: it.status,
        remarks: it.remarks || '',
        originalQty: it.originalQty,
        originalRate: it.originalRate,
        billedQty: it.id ? billedQtyByBoqId.get(it.id) || 0 : 0,
      }))
    );
  }, [open, project?.id, sortedBoq.length]);

  const draftTotal = useMemo(
    () =>
      draftRows
        .filter((r) => r.status !== 'Omitted')
        .reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0),
    [draftRows]
  );

  const handleUploadRevisedBoq = async (file: File | null) => {
    if (!file) return;
    setParsing(true);
    setParseNotes([]);
    try {
      const parsed = await parseBoqFile(file);
      setSourceFileName(parsed.fileName);
      setParseNotes(parsed.warnings);
      if (parsed.rows.length === 0) {
        onToast?.(
          parsed.warnings[0] || 'No BOQ rows detected in file. Use Excel (.xlsx) or CSV format.',
          'warning'
        );
        return;
      }

      // Auto-match uploaded rows against existing WO BOQ items by Item Code (case-insensitive)
      const existingByCode = new Map<string, WoBoqItem>();
      sortedBoq.forEach((it) => existingByCode.set(it.itemNo.trim().toLowerCase(), it));

      const matchedIds = new Set<string>();
      const merged: EditableRevRow[] = parsed.rows.map((row, idx) => {
        const match = existingByCode.get(row.itemNo.trim().toLowerCase());
        if (match?.id) matchedIds.add(match.id);
        return {
          localKey: match?.id || `imp-${Date.now()}-${idx}`,
          id: match?.id,
          itemNo: row.itemNo,
          description: row.description,
          category: row.category || match?.category || 'Civil Works',
          hsnSac: row.hsnSac || match?.hsnSac || '9954',
          unit: row.unit,
          qty: row.qty,
          rate: row.rate,
          status: match ? 'Revised' : sortedBoq.length === 0 ? 'Original' : 'Extra Item',
          remarks: match ? `Updated from ${parsed.fileName}` : `Added from ${parsed.fileName}`,
          originalQty: match ? match.originalQty : 0,
          originalRate: match ? match.originalRate : 0,
          billedQty: match?.id ? billedQtyByBoqId.get(match.id) || 0 : 0,
        };
      });

      // Retain any existing items that were not in the uploaded sheet so prior billing isn't orphaned
      sortedBoq.forEach((it) => {
        if (it.id && !matchedIds.has(it.id)) {
          merged.push({
            localKey: it.id,
            id: it.id,
            itemNo: it.itemNo,
            description: it.description,
            category: it.category || 'Civil Works',
            hsnSac: it.hsnSac || '9954',
            unit: it.unit,
            qty: it.revisedQty,
            rate: it.revisedRate,
            status: it.status,
            remarks: it.remarks || '',
            originalQty: it.originalQty,
            originalRate: it.originalRate,
            billedQty: billedQtyByBoqId.get(it.id) || 0,
          });
        }
      });

      setDraftRows(merged);
      onToast?.(
        `Auto-fetched ${parsed.rows.length} BOQ items from ${parsed.fileName} (${parsed.detectedFormat}). Review & save revision.`,
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to parse BOQ file.', 'error');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const addDraftRow = () => {
    const nextCode =
      sortedBoq.length === 0
        ? `BOQ-${String(draftRows.length + 1).padStart(2, '0')}`
        : `EI-${String(draftRows.length + 1).padStart(2, '0')}`;
    setDraftRows((prev) => [
      ...prev,
      {
        localKey: `new-${Date.now()}-${prev.length}`,
        itemNo: nextCode,
        description: '',
        category: sortedBoq.length === 0 ? 'Civil Works' : 'Extra Item',
        hsnSac: '9954',
        unit: 'Cum',
        qty: 0,
        rate: 0,
        status: sortedBoq.length === 0 ? 'Original' : 'Extra Item',
        remarks: '',
        originalQty: 0,
        originalRate: 0,
        billedQty: 0,
      },
    ]);
  };

  const updateDraftRow = (localKey: string, patch: Partial<EditableRevRow>) => {
    setDraftRows((prev) => prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r)));
  };

  const removeDraftRow = (localKey: string) => {
    setDraftRows((prev) => prev.filter((r) => r.localKey !== localKey));
  };

  const handleSaveRevision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    const nonEmpty = draftRows.filter((r) => r.description.trim().length > 0);
    if (nonEmpty.length === 0) {
      onToast?.('Add or auto-fetch at least one BOQ line item before saving.', 'warning');
      return;
    }
    // Prevent revising an item's qty below already-billed cumulative qty
    const underBilled = nonEmpty.find(
      (r) => r.status !== 'Omitted' && r.billedQty > 0 && Number(r.qty) < r.billedQty
    );
    if (underBilled) {
      onToast?.(
        `Item ${underBilled.itemNo} already has ${underBilled.billedQty} ${underBilled.unit} billed in RA Bills. Revised Qty cannot be lower.`,
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await saveWoBoqRevision(uid, makerName, project, sortedBoq, nonEmpty, {
        revisionRef: revisionRef.trim() || `${project.projectCode}-REV`,
        reason: reason.trim() || 'BOQ Variation / Revision',
        sourceFileName: sourceFileName || undefined,
        syncContractValue,
      });
      await onRefresh();
      onToast?.(
        res.revisionNo === 0
          ? `Original BOQ (Rev 0) registered for ${project.projectCode} (${formatINR(res.revisedValue)}).`
          : `Revised BOQ (Rev ${res.revisionNo}) saved for ${project.projectCode} — Active value ${formatINR(res.revisedValue)}.`,
        'success'
      );
      setTab('active');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to save BOQ revision.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const exportBoqPdf = () => {
    if (!project) return;
    exportTableToPdf({
      title: `Work Order BOQ Schedule — ${project.projectCode} (Rev ${project.boqRevisionNo ?? 0})`,
      subtitle: `${project.name} · Client: ${project.client} · LoA/WO: ${project.loaRef || '—'} · Active BOQ: ${formatINR(activeRevisedTotal)} · Balance: ${formatINR(totalBalanceAmount)}`,
      exportName: `singo-boq-${project.projectCode.toLowerCase()}-rev${project.boqRevisionNo ?? 0}`,
      landscape: true,
      columns: [
        { label: 'Item Code' },
        { label: 'Description of Work' },
        { label: 'Unit' },
        { label: 'Active Qty', align: 'right' },
        { label: 'Active Rate', align: 'right' },
        { label: 'Active Amount', align: 'right' },
        ...sortedRaBills.map((b) => ({ label: `${b.raBillNo} Qty`, align: 'right' as const })),
        { label: 'Billed Qty', align: 'right' },
        { label: 'Billed Amt', align: 'right' },
        { label: 'Balance Qty', align: 'right' },
        { label: 'Balance Amt', align: 'right' },
      ],
      rows: executionRows.map((row) => [
        row.item.itemNo,
        row.item.description,
        row.item.unit,
        row.item.revisedQty,
        formatINR(row.item.revisedRate),
        formatINR(row.item.revisedAmount),
        ...sortedRaBills.map((b) => row.perBill[raBillKey(b)]?.qty || 0),
        row.totalBilledQty,
        formatINR(row.totalBilledAmount),
        row.balanceQty,
        formatINR(row.balanceAmount),
      ]),
    });
  };

  const handlePrintWoAbstract = () => {
    if (!project) return;
    printWoAbstractPdf({
      project,
      boqItems: sortedBoq,
      raBills,
      revisions: projectRevisions,
    });
  };

  if (!project) return null;
  const nextRevNumber = sortedBoq.length > 0 ? (project.boqRevisionNo ?? 0) + 1 : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`WO BOQ & Revised BOQ — ${project.projectCode}`}
      subtitle={`${project.name} · Client: ${project.client} · LoA/WO: ${project.loaRef || '—'}`}
      extraWide
    >
      <div className="space-y-5">
        {/* Top KPI Strip (single-elevation hairline dividers, tabular-nums) */}
        <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-900/50">
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">Original BOQ</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatINR(originalTotal)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {sortedBoq.length} total line items
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Active BOQ (Rev {project.boqRevisionNo ?? 0})
            </div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
              {formatINR(activeRevisedTotal)}
            </div>
            <div
              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                variationDelta > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : variationDelta < 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500'
              }`}
            >
              {variationDelta === 0
                ? 'No variation yet'
                : `${variationDelta > 0 ? '+' : ''}${formatINR(variationDelta)} vs Original`}
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Billed ({sortedRaBills.length} RA Bill{sortedRaBills.length === 1 ? '' : 's'})
            </div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatINR(cumulativeBilledValue)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
              Qty Sum: {execTotals.totalBilledQty.toLocaleString('en-IN')} ·{' '}
              {execTotals.overallProgressPercent.toFixed(1)}% done
            </div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Total Balance Qty &amp; Amount
            </div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
              {formatINR(totalBalanceAmount)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 truncate">
              Bal Qty Sum: {execTotals.totalBalanceQty.toLocaleString('en-IN')} ·{' '}
              {(100 - execTotals.overallProgressPercent).toFixed(1)}% left
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'active'
                  ? 'bg-slate-900 text-white dark:bg-indigo-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Active BOQ ({sortedBoq.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('revise')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'revise'
                  ? 'bg-slate-900 text-white dark:bg-indigo-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {sortedBoq.length === 0 ? 'Add / Upload Initial BOQ' : `Create Revised BOQ (Rev ${nextRevNumber})`}
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                tab === 'history'
                  ? 'bg-slate-900 text-white dark:bg-indigo-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Revision History ({projectRevisions.length})
            </button>
          </div>
          {tab === 'active' && sortedBoq.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {sortedRaBills.length > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none mr-1">
                  <input
                    type="checkbox"
                    checked={showRaBillCols}
                    onChange={(e) => setShowRaBillCols(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  RA Bill No.-wise ({sortedRaBills.length})
                </label>
              )}
              <button type="button" onClick={handlePrintWoAbstract} className={btnPrimaryClass}>
                <FileText className="w-3.5 h-3.5" />
                WO Abstract PDF
              </button>
              <button type="button" onClick={exportBoqPdf} className={btnSecondaryClass}>
                <Download className="w-3.5 h-3.5" />
                BOQ Sheet PDF
              </button>
            </div>
          )}
        </div>

        {/* Tab 1: Active BOQ Sheet */}
        {tab === 'active' && (
          <div className="space-y-3">
            {sortedBoq.length === 0 ? (
              <div className="p-8 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400 mb-2" />
                <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No BOQ schedule registered for {project.projectCode} yet
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Upload a BOQ Excel/CSV/PDF file or enter BOQ items manually so Billing Engineers can generate BOQ-locked RA Bills.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('revise')}
                  className={`${btnPrimaryClass} mt-4`}
                >
                  <FileUp className="w-4 h-4" />
                  Upload / Enter BOQ Now
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {sortedRaBills.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-xs">
                    <div className="text-slate-600 dark:text-slate-300">
                      RA Bill No.-wise Execution:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-100">
                        {sortedRaBills
                          .map((b) => `${b.raBillNo} (${formatINR(execTotals.perBillTotals[raBillKey(b)] || 0, true)})`)
                          .join(' · ')}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-indigo-700 dark:text-indigo-400 font-semibold">
                      Total Balance: {formatINR(totalBalanceAmount)}
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3 py-2.5">Code</th>
                        <th className="px-3 py-2.5 min-w-[200px]">BOQ Description &amp; HSN</th>
                        <th className="px-3 py-2.5">Unit</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Active Qty</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Rate (₹)</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Active Amt</th>
                        {showRaBillCols &&
                          sortedRaBills.map((bill) => (
                            <th
                              key={raBillKey(bill)}
                              className="px-3 py-2.5 text-right whitespace-nowrap bg-slate-100/70 dark:bg-slate-800/50"
                            >
                              <div className="font-mono text-slate-800 dark:text-slate-200">
                                {bill.raBillNo}
                              </div>
                              <div className="text-[10px] font-normal normal-case text-slate-500">
                                Qty / Amt
                              </div>
                            </th>
                          ))}
                        <th className="px-3 py-2.5 text-right whitespace-nowrap bg-emerald-50/50 dark:bg-emerald-950/20">
                          <div>Total Billed</div>
                          <div className="text-[10px] font-normal normal-case text-emerald-700 dark:text-emerald-400">
                            Qty / Amt
                          </div>
                        </th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap bg-indigo-50/50 dark:bg-indigo-950/20">
                          <div>Total Balance</div>
                          <div className="text-[10px] font-normal normal-case text-indigo-700 dark:text-indigo-400">
                            Qty / Amt
                          </div>
                        </th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {executionRows.map((row) => {
                        const it = row.item;
                        const isOmitted = it.status === 'Omitted';
                        return (
                          <tr
                            key={it.id || it.itemNo}
                            className={
                              isOmitted
                                ? 'opacity-55 line-through bg-slate-50/50 dark:bg-slate-900/30'
                                : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                            }
                          >
                            <td className="px-3 py-2.5 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {it.itemNo}
                            </td>
                            <td className="px-3 py-2.5 min-w-[200px]">
                              <div className="text-slate-800 dark:text-slate-200">{it.description}</div>
                              <div className="text-[11px] text-slate-500 font-mono">
                                HSN: {it.hsnSac || '9954'} · Orig Qty: {it.originalQty.toLocaleString('en-IN')}
                                {it.remarks ? ` · ${it.remarks}` : ''}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                              {it.unit}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {it.revisedQty.toLocaleString('en-IN')}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              {formatINR(it.revisedRate)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatINR(it.revisedAmount)}
                            </td>
                            {showRaBillCols &&
                              sortedRaBills.map((bill) => {
                                const cell = row.perBill[raBillKey(bill)] || { qty: 0, amount: 0 };
                                return (
                                  <td
                                    key={raBillKey(bill)}
                                    className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-slate-50/40 dark:bg-slate-900/20"
                                  >
                                    {cell.qty > 0 ? (
                                      <>
                                        <div className="font-medium text-slate-900 dark:text-slate-100">
                                          {cell.qty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                                        </div>
                                        <div className="text-[10.5px] text-slate-500">
                                          {formatINR(cell.amount)}
                                        </div>
                                      </>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                );
                              })}
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-emerald-50/30 dark:bg-emerald-950/10">
                              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {row.totalBilledQty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                              </div>
                              <div className="text-[10.5px] text-emerald-800/80 dark:text-emerald-300/80">
                                {formatINR(row.totalBilledAmount)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap bg-indigo-50/30 dark:bg-indigo-950/10">
                              <div className="font-semibold text-indigo-700 dark:text-indigo-400">
                                {row.balanceQty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}
                              </div>
                              <div className="text-[10.5px] font-medium text-slate-800 dark:text-slate-200">
                                {formatINR(row.balanceAmount)}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span
                                className={`text-[11px] font-medium ${
                                  it.status === 'Extra Item'
                                    ? 'text-indigo-600 dark:text-indigo-400'
                                    : it.status === 'Revised'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : it.status === 'Omitted'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {it.status}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-800 font-semibold">
                      <tr>
                        <td colSpan={5} className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                          Grand Total (Rev {project.boqRevisionNo ?? 0})
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(activeRevisedTotal)}
                        </td>
                        {showRaBillCols &&
                          sortedRaBills.map((bill) => (
                            <td
                              key={raBillKey(bill)}
                              className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap"
                            >
                              {formatINR(execTotals.perBillTotals[raBillKey(bill)] || 0)}
                            </td>
                          ))}
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatINR(cumulativeBilledValue)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400 whitespace-nowrap">
                          {formatINR(totalBalanceAmount)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 2: Create Revised BOQ */}
        {tab === 'revise' && (
          <form onSubmit={handleSaveRevision} className="space-y-4">
            <div className="grid sm:grid-cols-3 gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
              <Field label="Revision / Variation Ref No." required>
                <input
                  required
                  value={revisionRef}
                  onChange={(e) => setRevisionRef(e.target.value)}
                  placeholder="VO/2027/REV-1"
                  className={inputClass}
                />
              </Field>
              <Field label="Reason / Approval Notes" required className="sm:col-span-2">
                <input
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Client-approved quantity increase in RCC M-25 & extra drainage item"
                  className={inputClass}
                />
              </Field>
              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncContractValue}
                    onChange={(e) => setSyncContractValue(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Update Contract Value to Revised BOQ Total ({formatINR(draftTotal)})
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv,.tsv,.pdf"
                    className="hidden"
                    onChange={(e) => handleUploadRevisedBoq(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={parsing}
                    className={btnSecondaryClass}
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    {parsing ? 'Parsing…' : 'Upload Revised BOQ (Excel/CSV/PDF)'}
                  </button>
                  <button type="button" onClick={downloadSampleBoqCsv} className={btnSecondaryClass}>
                    <Download className="w-3.5 h-3.5" />
                    Sample CSV
                  </button>
                  <button type="button" onClick={addDraftRow} className={btnSecondaryClass}>
                    <Plus className="w-3.5 h-3.5" />
                    Add Extra Item
                  </button>
                </div>
              </div>
              {parseNotes.length > 0 && (
                <div className="sm:col-span-3 text-xs text-amber-700 dark:text-amber-400">
                  {parseNotes.join(' ')}
                </div>
              )}
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2 w-24">Item Code</th>
                    <th className="px-2.5 py-2 min-w-[210px]">Description</th>
                    <th className="px-2.5 py-2 w-20">HSN</th>
                    <th className="px-2.5 py-2 w-20">Unit</th>
                    <th className="px-2.5 py-2 w-24 text-right">Rev Qty</th>
                    <th className="px-2.5 py-2 w-28 text-right">Rev Rate (₹)</th>
                    <th className="px-2.5 py-2 w-28 text-right">Rev Amount</th>
                    <th className="px-2.5 py-2 w-28">Status</th>
                    <th className="px-2 py-2 w-9" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {draftRows.map((row) => {
                    const lineAmt =
                      row.status === 'Omitted' ? 0 : (Number(row.qty) || 0) * (Number(row.rate) || 0);
                    return (
                      <tr key={row.localKey}>
                        <td className="p-2">
                          <input
                            value={row.itemNo}
                            onChange={(e) => updateDraftRow(row.localKey, { itemNo: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 font-mono text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={row.description}
                            onChange={(e) =>
                              updateDraftRow(row.localKey, { description: e.target.value })
                            }
                            placeholder="BOQ item description"
                            className={`${inputClass} !py-1 !px-2 text-xs`}
                            required
                          />
                          {row.billedQty > 0 && (
                            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-0.5 font-mono">
                              Already billed: {row.billedQty} {row.unit} (Orig: {row.originalQty})
                            </div>
                          )}
                        </td>
                        <td className="p-2">
                          <input
                            value={row.hsnSac || ''}
                            onChange={(e) => updateDraftRow(row.localKey, { hsnSac: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 font-mono text-xs`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={row.unit}
                            onChange={(e) => updateDraftRow(row.localKey, { unit: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="any"
                            min={row.billedQty || 0}
                            value={row.qty}
                            disabled={row.status === 'Omitted'}
                            onChange={(e) =>
                              updateDraftRow(row.localKey, { qty: Number(e.target.value) })
                            }
                            className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={row.rate}
                            disabled={row.status === 'Omitted'}
                            onChange={(e) =>
                              updateDraftRow(row.localKey, { rate: Number(e.target.value) })
                            }
                            className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs`}
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(lineAmt)}
                        </td>
                        <td className="p-2">
                          <select
                            value={row.status || 'Original'}
                            onChange={(e) =>
                              updateDraftRow(row.localKey, {
                                status: e.target.value as WoBoqItemStatus,
                              })
                            }
                            disabled={row.billedQty > 0 && row.status !== 'Omitted'}
                            className={`${inputClass} !py-1 !px-1.5 text-xs`}
                          >
                            <option value="Original">Original</option>
                            <option value="Revised">Revised</option>
                            <option value="Extra Item">Extra Item</option>
                            {row.billedQty === 0 && <option value="Omitted">Omitted</option>}
                          </select>
                        </td>
                        <td className="p-2 text-right">
                          {!row.id && (
                            <button
                              type="button"
                              aria-label="Remove row"
                              onClick={() => removeDraftRow(row.localKey)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {draftRows.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-6 text-center text-slate-500">
                        Upload a BOQ spreadsheet or click &ldquo;Add Extra Item&rdquo; to build the BOQ schedule.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                Revised Total: <strong className="text-slate-900 dark:text-slate-100">{formatINR(draftTotal)}</strong>
                {activeRevisedTotal > 0 && (
                  <span className="ml-2 text-slate-500">
                    (Delta vs current: {draftTotal - activeRevisedTotal >= 0 ? '+' : ''}
                    {formatINR(draftTotal - activeRevisedTotal)})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setTab('active')} className={btnSecondaryClass}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={btnPrimaryClass}>
                  {saving
                    ? 'Saving BOQ…'
                    : sortedBoq.length === 0
                    ? 'Save Initial BOQ (Rev 0)'
                    : `Save Revised BOQ (Rev ${nextRevNumber})`}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Tab 3: Revision History */}
        {tab === 'history' && (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Rev</th>
                  <th className="px-3 py-2.5">Ref &amp; Date</th>
                  <th className="px-3 py-2.5">Reason / Source File</th>
                  <th className="px-3 py-2.5 text-right">Previous Value</th>
                  <th className="px-3 py-2.5 text-right">Revised Value</th>
                  <th className="px-3 py-2.5 text-right">Variation Delta</th>
                  <th className="px-3 py-2.5">Updated By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {projectRevisions.map((rev) => (
                  <tr key={rev.id || `${rev.revisionNo}-${rev.revisionRef}`}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-indigo-700 dark:text-indigo-400">
                      Rev {rev.revisionNo}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-mono text-slate-900 dark:text-slate-100">{rev.revisionRef}</div>
                      <div className="text-[11px] text-slate-500">{rev.revisionDate}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-slate-800 dark:text-slate-200">{rev.reason}</div>
                      <div className="text-[11px] text-slate-500">
                        {rev.itemCount} active items
                        {rev.sourceFileName ? ` · Imported: ${rev.sourceFileName}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500">
                      {formatINR(rev.previousValue)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {formatINR(rev.revisedValue)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium ${
                        rev.deltaValue > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : rev.deltaValue < 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {rev.deltaValue >= 0 ? '+' : ''}
                      {formatINR(rev.deltaValue)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{rev.createdByName}</td>
                  </tr>
                ))}
                {projectRevisions.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No BOQ revisions recorded for this Work Order yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
