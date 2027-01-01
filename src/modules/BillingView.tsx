import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Lock,
  Printer,
  ReceiptIndianRupee,
  Trash2,
  X,
} from 'lucide-react';
import {
  ErpDataState,
  SectorFilter,
  WoRaBillLineItem,
  WoRaBillRecord,
} from '../lib/types';
import {
  deleteWoRaBill,
  importEmbBatch,
  saveWoRaBill,
  updateWoRaBillHoStatus,
} from '../lib/erpService';
import {
  downloadSampleEmbPdf,
  ParsedEmbRow,
  parseEmbFile,
} from '../lib/embPdfParser';
import { printWoAbstractPdf } from '../lib/woAbstractPdf';
import {
  calculateRaBillDeductions,
  formatINR,
  formatNumber,
  statusTextClass,
  todayIso,
} from '../lib/format';
import { printHtmlToPdf } from '../lib/pdfExport';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import {
  btnPrimaryClass,
  btnSecondaryClass,
  cardClass,
  Field,
  inputClass,
} from '../components/Field';

interface BillingViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
  onCreateGstFromRaBill?: (raBill: WoRaBillRecord) => void;
  onNavigateToContracts?: () => void;
}

function escapeHtml(val: string): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function printWoRaBillAbstract(bill: WoRaBillRecord): void {
  const rowsHtml = (bill.items || [])
    .map(
      (it) => `
      <tr>
        <td style="font-family:monospace;white-space:nowrap;">${escapeHtml(it.itemNo)}</td>
        <td>${escapeHtml(it.description)}</td>
        <td style="text-align:center;">${escapeHtml(it.unit)}</td>
        <td style="text-align:right;font-family:monospace;">${it.boqQty.toLocaleString('en-IN')}</td>
        <td style="text-align:right;font-family:monospace;">${formatINR(it.boqRate)}</td>
        <td style="text-align:right;font-family:monospace;">${it.prevQty.toLocaleString('en-IN')}</td>
        <td style="text-align:right;font-family:monospace;font-weight:600;">${it.currentQty.toLocaleString('en-IN')}</td>
        <td style="text-align:right;font-family:monospace;">${it.cumQty.toLocaleString('en-IN')}</td>
        <td style="text-align:right;font-family:monospace;font-weight:600;">${formatINR(it.currentAmount)}</td>
        <td style="text-align:right;font-family:monospace;">${formatINR(it.cumAmount)}</td>
      </tr>`
    )
    .join('');

  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;color:#0f172a;padding:18px;font-size:11px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;">
        <div>
          <div style="font-size:16px;font-weight:700;letter-spacing:0.3px;">SINGO ENGINEERING INDIA PVT. LTD.</div>
          <div style="font-size:11px;color:#475569;margin-top:2px;">RUNNING ACCOUNT (RA) BILL ABSTRACT — LOCKED TO WORK ORDER BOQ (REV ${bill.boqRevisionNo})</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:13px;font-weight:700;font-family:monospace;">${escapeHtml(bill.raBillNo)}</div>
          <div style="font-size:10px;color:#475569;">Bill Date: ${escapeHtml(bill.billDate)} · HO Status: ${escapeHtml(bill.hoStatus)}</div>
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;margin-bottom:14px;font-size:10.5px;">
        <tr>
          <td style="padding:5px 8px;border:1px solid #cbd5e1;width:50%;">
            <strong>Project / WO:</strong> ${escapeHtml(bill.projectCode)} — ${escapeHtml(bill.projectName)}<br/>
            <strong>WO / LoA Ref:</strong> ${escapeHtml(bill.workOrderRef || '—')} · <strong>Sector:</strong> ${bill.sector}
          </td>
          <td style="padding:5px 8px;border:1px solid #cbd5e1;width:50%;">
            <strong>Client:</strong> ${escapeHtml(bill.clientName)}<br/>
            <strong>e-MB Ref:</strong> ${escapeHtml(bill.mbRefNo || '—')} · <strong>Period:</strong> ${escapeHtml(bill.periodFrom || '—')} to ${escapeHtml(bill.periodTo || '—')}
          </td>
        </tr>
      </table>

      <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:16px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">Code</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:left;">BOQ Description</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:center;">Unit</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">WO Qty</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">WO Rate</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">Prev Qty</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">This Bill Qty</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">Cum Qty</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">This Bill Amt</th>
            <th style="border:1px solid #cbd5e1;padding:6px;text-align:right;">Cum Amt</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background:#f8fafc;font-weight:700;">
            <td colspan="8" style="border:1px solid #cbd5e1;padding:6px;text-align:right;">Total Measured Work Value</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;font-family:monospace;">${formatINR(bill.currentGrossAmount)}</td>
            <td style="border:1px solid #cbd5e1;padding:6px;text-align:right;font-family:monospace;">${formatINR(bill.cumulativeGrossAmount)}</td>
          </tr>
        </tfoot>
      </table>

      <div style="display:flex;justify-content:flex-end;">
        <table style="width:360px;border-collapse:collapse;font-size:10.5px;">
          <tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Previous Billed Gross</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">${formatINR(bill.previousGrossAmount)}</td></tr>
          <tr><td style="border:1px solid #cbd5e1;padding:5px 8px;font-weight:600;">This Bill Gross (BOQ Verified)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;font-weight:600;">${formatINR(bill.currentGrossAmount)}</td></tr>
          ${bill.escalationAmount ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Price Escalation (${bill.escalationPercent || 0}%)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">${formatINR(bill.escalationAmount)}</td></tr>` : ''}
          <tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Add: GST @ ${bill.gstPercent}%</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">${formatINR(bill.gstAmount)}</td></tr>
          ${bill.gstTds ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: GST-TDS (2%)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.gstTds)}</td></tr>` : ''}
          ${bill.labourCess ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: Labour Cess (1%)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.labourCess)}</td></tr>` : ''}
          <tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: IT-TDS (${bill.itTdsPercent}%)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.itTds)}</td></tr>
          <tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: Retention / SD (${bill.retentionPercent}%)</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.retention)}</td></tr>
          ${bill.royaltyAmount ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: Royalty</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.royaltyAmount)}</td></tr>` : ''}
          ${bill.mobAdvanceRecovery ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: Mobilization Advance Recovery</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.mobAdvanceRecovery)}</td></tr>` : ''}
          ${bill.contraCharges ? `<tr><td style="border:1px solid #cbd5e1;padding:5px 8px;">Less: Contra / Back Charges</td><td style="border:1px solid #cbd5e1;padding:5px 8px;text-align:right;font-family:monospace;">-${formatINR(bill.contraCharges)}</td></tr>` : ''}
          <tr style="background:#f1f5f9;font-weight:700;font-size:12px;">
            <td style="border:1px solid #0f172a;padding:7px 8px;">Net Payable Amount</td>
            <td style="border:1px solid #0f172a;padding:7px 8px;text-align:right;font-family:monospace;">${formatINR(bill.netPayable)}</td>
          </tr>
        </table>
      </div>

      <div style="margin-top:28px;display:flex;justify-content:space-between;font-size:10px;color:#475569;">
        <div>Prepared By: ${escapeHtml(bill.createdByName)}</div>
        <div>Verified By: Billing / Project Manager</div>
        <div>HO Approval: ${escapeHtml(bill.hoStatus)}</div>
      </div>
    </div>
  `;

  printHtmlToPdf(html, `RA-Bill-${bill.raBillNo}`);
}

export function BillingView({
  data,
  uid,
  makerName,
  canHoApprove,
  sectorFilter,
  onRefresh,
  onToast,
  onCreateGstFromRaBill,
  onNavigateToContracts,
}: BillingViewProps) {
  // Filtered Work Orders
  const projects = useMemo(
    () => data.projects.filter((p) => sectorFilter === 'ALL' || p.sector === sectorFilter),
    [data.projects, sectorFilter]
  );

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const withBoq = data.projects.find((p) =>
      data.woBoqItems.some((b) => b.projectId === p.id && b.status !== 'Omitted')
    );
    return withBoq?.id || data.projects[0]?.id || '';
  });

  // Ensure selectedProjectId stays valid when projects load
  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      const withBoq = projects.find((p) =>
        data.woBoqItems.some((b) => b.projectId === p.id && b.status !== 'Omitted')
      );
      setSelectedProjectId(withBoq?.id || projects[0]?.id || '');
    }
  }, [projects, data.woBoqItems, selectedProjectId]);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  // Active (non-Omitted) BOQ items locked strictly to selected Work Order
  const activeWoBoq = useMemo(() => {
    if (!selectedProject?.id) return [];
    return data.woBoqItems
      .filter((it) => it.projectId === selectedProject.id && it.status !== 'Omitted')
      .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) || a.itemNo.localeCompare(b.itemNo));
  }, [data.woBoqItems, selectedProject?.id]);

  // Prior non-rejected RA Bills for selected Work Order
  const priorProjectBills = useMemo(() => {
    if (!selectedProject?.id) return [];
    return data.woRaBills.filter(
      (b) => b.projectId === selectedProject.id && b.hoStatus !== 'Rejected'
    );
  }, [data.woRaBills, selectedProject?.id]);

  const prevQtyByBoqId = useMemo(() => {
    const map = new Map<string, number>();
    priorProjectBills.forEach((b) => {
      (b.items || []).forEach((line) => {
        map.set(line.boqItemId, (map.get(line.boqItemId) || 0) + (Number(line.currentQty) || 0));
      });
    });
    return map;
  }, [priorProjectBills]);

  const previousGrossAmount = useMemo(
    () =>
      Math.round(
        priorProjectBills.reduce((s, b) => s + (Number(b.currentGrossAmount) || 0), 0) * 100
      ) / 100,
    [priorProjectBills]
  );

  // Per-BOQ-item editable "This Bill Qty"
  const [qtyInputs, setQtyInputs] = useState<Record<string, number>>({});
  const [raBillNo, setRaBillNo] = useState('RA-01');
  const [billDate, setBillDate] = useState(todayIso());
  const [mbRefNo, setMbRefNo] = useState('');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState(todayIso());
  const [notes, setNotes] = useState('');

  // Statutory Deduction Parameters (synced to selected WO's sector & retention)
  const [gstPct, setGstPct] = useState(18);
  const [itTdsPct, setItTdsPct] = useState(2);
  const [retPct, setRetPct] = useState(5);
  const [escPct, setEscPct] = useState(0);
  const [royalty, setRoyalty] = useState(0);
  const [mobAdv, setMobAdv] = useState(0);
  const [contra, setContra] = useState(0);
  const [savingRa, setSavingRa] = useState(false);

  // e-MB & BBS Measurement Helper (can apply straight into a locked BOQ row)
  const [showEmbCalc, setShowEmbCalc] = useState(false);
  const [targetBoqId, setTargetBoqId] = useState('');
  const [nos, setNos] = useState(2);
  const [length, setLength] = useState(12.5);
  const [breadth, setBreadth] = useState(0.45);
  const [height, setHeight] = useState(4.2);
  const [deduction, setDeduction] = useState(0.9);
  const [barDia, setBarDia] = useState(16);
  const [barLen, setBarLen] = useState(240);

  // e-MB PDF Auto-Fetch Workbench Modal
  const [embPdfModalOpen, setEmbPdfModalOpen] = useState(false);
  const [parsingEmbPdf, setParsingEmbPdf] = useState(false);
  const [savingEmbBatch, setSavingEmbBatch] = useState(false);
  const [embFileName, setEmbFileName] = useState('');
  const [embDetectedFormat, setEmbDetectedFormat] = useState('');
  const [embDetectedRef, setEmbDetectedRef] = useState('');
  const [embDetectedDate, setEmbDetectedDate] = useState(todayIso());
  const [embWarnings, setEmbWarnings] = useState<string[]>([]);
  const [embRows, setEmbRows] = useState<ParsedEmbRow[]>([]);
  const [embApplyMode, setEmbApplyMode] = useState<'replace' | 'add'>('replace');
  const embFileInputRef = useRef<HTMLInputElement>(null);

  // Reset form defaults when selected WO changes
  useEffect(() => {
    if (!selectedProject) return;
    setQtyInputs({});
    const nextNum = priorProjectBills.length + 1;
    setRaBillNo(`${selectedProject.projectCode}/RA-${String(nextNum).padStart(2, '0')}`);
    setRetPct(selectedProject.retentionPercent ?? 5);
    setEscPct(selectedProject.sector === 'GOV' ? 0 : 0);
    setRoyalty(0);
    setMobAdv(0);
    setContra(0);
    setMbRefNo(`MB-${selectedProject.projectCode}-${String(nextNum).padStart(2, '0')}`);
    setTargetBoqId(activeWoBoq[0]?.id || '');
  }, [selectedProject?.id, priorProjectBills.length]);

  const mbVol = useMemo(
    () => Math.max(0, Math.round((nos * length * breadth * height - deduction) * 1000) / 1000),
    [nos, length, breadth, height, deduction]
  );
  const steelMt = useMemo(
    () => Math.round((((barDia * barDia) / 162) * barLen) / 1000 * 1000) / 1000,
    [barDia, barLen]
  );

  // Build live BOQ-locked RA Bill lines
  const computedLines: Array<WoRaBillLineItem & { overrun: boolean }> = useMemo(() => {
    return activeWoBoq.map((boq) => {
      const id = boq.id || boq.itemNo;
      const prevQty = Math.round((prevQtyByBoqId.get(id) || 0) * 1000) / 1000;
      const currentQty = Math.max(0, Number(qtyInputs[id]) || 0);
      const cumQty = Math.round((prevQty + currentQty) * 1000) / 1000;
      const balanceQty = Math.round((boq.revisedQty - cumQty) * 1000) / 1000;
      const prevAmount = Math.round(prevQty * boq.revisedRate * 100) / 100;
      const currentAmount = Math.round(currentQty * boq.revisedRate * 100) / 100;
      const cumAmount = Math.round(cumQty * boq.revisedRate * 100) / 100;
      return {
        boqItemId: id,
        itemNo: boq.itemNo,
        description: boq.description,
        hsnSac: boq.hsnSac || '9954',
        unit: boq.unit,
        boqQty: boq.revisedQty,
        boqRate: boq.revisedRate,
        prevQty,
        currentQty,
        cumQty,
        balanceQty,
        prevAmount,
        currentAmount,
        cumAmount,
        overrun: cumQty > boq.revisedQty + 0.0001,
      };
    });
  }, [activeWoBoq, prevQtyByBoqId, qtyInputs]);

  const currentGrossAmount = useMemo(
    () =>
      Math.round(computedLines.reduce((s, l) => s + l.currentAmount, 0) * 100) / 100,
    [computedLines]
  );
  const cumulativeGrossAmount = Math.round((previousGrossAmount + currentGrossAmount) * 100) / 100;
  const overrunItems = useMemo(() => computedLines.filter((l) => l.overrun), [computedLines]);

  const billDeductions = useMemo(
    () =>
      calculateRaBillDeductions({
        grossAmount: currentGrossAmount,
        sector: selectedProject?.sector || 'GOV',
        gstPercent: gstPct,
        itTdsPercent: itTdsPct,
        retentionPercent: retPct,
        escalationPercent: selectedProject?.sector === 'GOV' ? escPct : 0,
        royaltyAmount: selectedProject?.sector === 'GOV' ? royalty : 0,
        mobAdvanceRecovery: mobAdv,
        contraCharges: selectedProject?.sector === 'PRIVATE' ? contra : 0,
      }),
    [currentGrossAmount, selectedProject?.sector, gstPct, itTdsPct, retPct, escPct, royalty, mobAdv, contra]
  );

  const handleApplyMeasuredQty = (qty: number, label: string) => {
    const id = targetBoqId || activeWoBoq[0]?.id;
    if (!id) {
      onToast?.('Select a Work Order with BOQ items first.', 'warning');
      return;
    }
    setQtyInputs((prev) => ({
      ...prev,
      [id]: Math.round(((Number(prev[id]) || 0) + qty) * 1000) / 1000,
    }));
    const item = activeWoBoq.find((b) => b.id === id);
    onToast?.(`Added ${qty} (${label}) to BOQ Item ${item?.itemNo || ''}.`, 'info');
  };

  const handleUploadEmbPdf = async (file: File | null) => {
    if (!file) return;
    setParsingEmbPdf(true);
    setEmbWarnings([]);
    try {
      const result = await parseEmbFile(file, activeWoBoq);
      setEmbFileName(result.fileName);
      setEmbDetectedFormat(result.detectedFormat);
      setEmbWarnings(result.warnings);
      setEmbRows(result.rows);
      if (result.detectedMbRef) {
        setEmbDetectedRef(result.detectedMbRef);
      } else if (!embDetectedRef) {
        setEmbDetectedRef(mbRefNo || `MB-${selectedProject?.projectCode || 'SITE'}-01`);
      }
      if (result.detectedBillDate) {
        setEmbDetectedDate(result.detectedBillDate);
      }
      if (result.rows.length === 0) {
        onToast?.(
          result.warnings[0] || 'No e-MB measurement rows detected in file.',
          'warning'
        );
      } else {
        const matchedCount = result.rows.filter((r) => Boolean(r.matchedBoqItemId)).length;
        onToast?.(
          `Auto-fetched ${result.rows.length} e-MB rows from ${result.fileName} (${matchedCount} matched to WO BOQ).`,
          'success'
        );
      }
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to parse e-MB PDF.', 'error');
    } finally {
      setParsingEmbPdf(false);
      if (embFileInputRef.current) embFileInputRef.current.value = '';
    }
  };

  const updateEmbRow = (localKey: string, patch: Partial<ParsedEmbRow>) => {
    setEmbRows((prev) => prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r)));
  };

  const handleApplyEmbToRaBill = () => {
    const selectedMatched = embRows.filter((r) => r.selected && r.matchedBoqItemId && r.qty > 0);
    if (selectedMatched.length === 0) {
      onToast?.(
        'Select at least one e-MB row matched to a WO BOQ item to populate the RA Bill grid.',
        'warning'
      );
      return;
    }

    const aggregated = new Map<string, number>();
    selectedMatched.forEach((row) => {
      const id = row.matchedBoqItemId!;
      aggregated.set(id, Math.round(((aggregated.get(id) || 0) + Number(row.qty)) * 1000) / 1000);
    });

    setQtyInputs((prev) => {
      const next = { ...prev };
      aggregated.forEach((qty, boqId) => {
        next[boqId] =
          embApplyMode === 'add'
            ? Math.round(((Number(next[boqId]) || 0) + qty) * 1000) / 1000
            : qty;
      });
      return next;
    });

    if (embDetectedRef.trim()) {
      setMbRefNo(embDetectedRef.trim());
    }
    setEmbPdfModalOpen(false);
    onToast?.(
      `Applied ${selectedMatched.length} e-MB measurements across ${aggregated.size} WO BOQ item${aggregated.size === 1 ? '' : 's'} (${embApplyMode === 'add' ? 'added' : 'replaced'}).`,
      'success'
    );
  };

  const handleSaveEmbToRegister = async () => {
    const checked = embRows.filter((r) => r.selected && r.qty > 0);
    if (checked.length === 0) {
      onToast?.('Select at least one e-MB row with Qty > 0 to save.', 'warning');
      return;
    }
    setSavingEmbBatch(true);
    try {
      const projectCode = selectedProject?.projectCode || 'GENERAL';
      const sector = selectedProject?.sector || 'GOV';
      const baseRef = embDetectedRef.trim() || mbRefNo || `MB-${projectCode}`;
      const count = await importEmbBatch(
        uid,
        makerName,
        checked.map((r, idx) => ({
          projectCode,
          sector,
          refNo: r.mbPage ? `${baseRef}/${r.mbPage}` : `${baseRef}-${String(idx + 1).padStart(2, '0')}`,
          date: embDetectedDate || billDate || todayIso(),
          title: `${r.matchedBoqItemNo || r.itemNo} — ${r.description}`,
          quantity: Number(r.qty) || 0,
          unit: r.unit || 'Cum',
          partyName: selectedProject?.client || makerName,
          boqItemNo: r.matchedBoqItemNo || r.itemNo,
          mbPage: r.mbPage,
          nos: r.nos,
          length: r.length,
          breadth: r.breadth,
          height: r.height,
          deduction: r.deduction,
          notes: `Auto-fetched from ${embFileName || 'e-MB PDF'}${
            r.nos > 0 ? ` (${r.nos}×${r.length}×${r.breadth}×${r.height}${r.deduction ? ` − ${r.deduction}` : ''})` : ''
          }`,
        }))
      );
      await onRefresh();
      setEmbPdfModalOpen(false);
      onToast?.(
        `Saved ${count} auto-fetched e-MB entr${count === 1 ? 'y' : 'ies'} to the e-MB Register & HO Approval queue.`,
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to save e-MB entries.', 'error');
    } finally {
      setSavingEmbBatch(false);
    }
  };

  const handleSubmitWoRaBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject?.id) {
      onToast?.('Select a registered Work Order first.', 'warning');
      return;
    }
    if (activeWoBoq.length === 0) {
      onToast?.('This Work Order has no BOQ. Register the WO BOQ in Contracts first.', 'warning');
      return;
    }
    if (overrunItems.length > 0) {
      onToast?.(
        `BOQ overrun on ${overrunItems.map((i) => i.itemNo).join(', ')}. Raise a Revised BOQ in Contracts before billing excess quantity.`,
        'error'
      );
      return;
    }
    const billedLines = computedLines
      .filter((l) => l.currentQty > 0)
      .map(({ overrun: _o, ...rest }) => rest);

    if (billedLines.length === 0 || currentGrossAmount <= 0) {
      onToast?.('Enter "This Bill Qty" for at least one WO BOQ item.', 'warning');
      return;
    }

    setSavingRa(true);
    try {
      await saveWoRaBill(uid, makerName, {
        raBillNo: raBillNo.trim(),
        billDate,
        projectId: selectedProject.id,
        projectCode: selectedProject.projectCode,
        projectName: selectedProject.name,
        workOrderRef: selectedProject.loaRef || selectedProject.projectCode,
        clientName: selectedProject.client,
        sector: selectedProject.sector,
        boqRevisionNo: selectedProject.boqRevisionNo ?? 0,
        mbRefNo: mbRefNo.trim() || undefined,
        periodFrom: periodFrom || undefined,
        periodTo: periodTo || undefined,
        items: billedLines,
        previousGrossAmount,
        currentGrossAmount,
        cumulativeGrossAmount,
        escalationPercent: selectedProject.sector === 'GOV' ? escPct : 0,
        escalationAmount: Math.round(billDeductions.escalationAmount * 100) / 100,
        subTotal: Math.round(billDeductions.subTotal * 100) / 100,
        gstPercent: gstPct,
        gstAmount: Math.round(billDeductions.gstAmount * 100) / 100,
        gstTds: Math.round(billDeductions.gstTds * 100) / 100,
        labourCess: Math.round(billDeductions.labourCess * 100) / 100,
        itTdsPercent: itTdsPct,
        itTds: Math.round(billDeductions.itTds * 100) / 100,
        retentionPercent: retPct,
        retention: Math.round(billDeductions.retention * 100) / 100,
        royaltyAmount: selectedProject.sector === 'GOV' ? royalty : 0,
        mobAdvanceRecovery: mobAdv,
        contraCharges: selectedProject.sector === 'PRIVATE' ? contra : 0,
        totalDeductions: Math.round(billDeductions.totalDeductions * 100) / 100,
        netPayable: Math.round(billDeductions.netPayable * 100) / 100,
        hoStatus: 'Pending',
        createdByName: makerName,
        notes: notes.trim() || undefined,
      });

      setQtyInputs({});
      setNotes('');
      await onRefresh();
      onToast?.(
        `WO BOQ RA Bill ${raBillNo} submitted (${formatINR(billDeductions.netPayable)} net) and queued for HO Approval.`,
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to save WO RA Bill.', 'error');
    } finally {
      setSavingRa(false);
    }
  };

  // Filtered WO RA Bills Register
  const filteredRaBills = useMemo(
    () =>
      data.woRaBills
        .filter((b) => sectorFilter === 'ALL' || b.sector === sectorFilter)
        .sort((a, b) => (b.billDate || '').localeCompare(a.billDate || '')),
    [data.woRaBills, sectorFilter]
  );

  const raColumns: Column<WoRaBillRecord>[] = [
    {
      key: 'raBillNo',
      label: 'RA Bill / Date',
      sortValue: (r) => r.raBillNo,
      csvValue: (r) => `${r.raBillNo} (${r.billDate})`,
      render: (r) => (
        <div>
          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{r.raBillNo}</div>
          <div className="text-[11px] text-slate-500">
            {r.billDate} · {r.items?.length || 0} BOQ lines
            {r.mbRefNo ? ` · MB: ${r.mbRefNo}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'project',
      label: 'Work Order & BOQ Rev',
      sortValue: (r) => r.projectCode,
      csvValue: (r) => `${r.projectCode} - ${r.projectName}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.projectCode} · {r.clientName}</div>
          <div className="text-[11px] text-slate-500 font-mono">
            WO: {r.workOrderRef || '—'} · BOQ Rev {r.boqRevisionNo} · {r.sector}
          </div>
        </div>
      ),
    },
    {
      key: 'gross',
      label: 'This / Cum Gross',
      align: 'right',
      sortValue: (r) => r.currentGrossAmount,
      csvValue: (r) => r.currentGrossAmount,
      render: (r) => (
        <div className="font-mono tabular-nums text-right">
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {formatINR(r.currentGrossAmount)}
          </div>
          <div className="text-[11px] text-slate-500">Cum: {formatINR(r.cumulativeGrossAmount, true)}</div>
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
        <div className="font-mono tabular-nums text-right">
          <div className="font-semibold text-emerald-700 dark:text-emerald-400">
            {formatINR(r.netPayable)}
          </div>
          <div className="text-[11px] text-slate-500">Ded: −{formatINR(r.totalDeductions, true)}</div>
        </div>
      ),
    },
    {
      key: 'ho',
      label: 'HO Approval',
      csvValue: (r) => r.hoStatus,
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <span className={`text-xs font-medium ${statusTextClass(r.hoStatus)}`}>
            {r.hoStatus === 'Pending' ? 'Pending HO' : r.hoStatus}
          </span>
          {canHoApprove && r.hoStatus === 'Pending' && r.id && (
            <>
              <button
                type="button"
                title="Approve RA Bill"
                onClick={async () => {
                  await updateWoRaBillHoStatus(r.id!, 'Approved');
                  await onRefresh();
                  onToast?.(`RA Bill ${r.raBillNo} approved by HO.`, 'success');
                }}
                className="p-1 rounded-md text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Reject RA Bill"
                onClick={async () => {
                  await updateWoRaBillHoStatus(r.id!, 'Rejected');
                  await onRefresh();
                  onToast?.(`RA Bill ${r.raBillNo} returned for revision.`, 'warning');
                }}
                className="p-1 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      ),
    },
    {
      key: 'gst',
      label: 'GST Invoice',
      csvValue: (r) => r.gstBillNo || 'Not Billed',
      render: (r) =>
        r.gstBillNo ? (
          <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400">
            {r.gstBillNo}
          </span>
        ) : onCreateGstFromRaBill ? (
          <button
            type="button"
            onClick={() => onCreateGstFromRaBill(r)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-indigo-700 dark:text-indigo-400 hover:border-indigo-400 cursor-pointer whitespace-nowrap"
          >
            <ReceiptIndianRupee className="w-3 h-3" />
            Create GST Bill
          </button>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            title="Print BOQ-wise RA Bill Abstract PDF"
            onClick={() => printWoRaBillAbstract(r)}
            className="p-1.5 text-slate-500 hover:text-indigo-600 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
          {r.id && r.hoStatus !== 'Approved' && (
            <button
              type="button"
              title="Delete RA Bill"
              onClick={async () => {
                await deleteWoRaBill(r.id!);
                await onRefresh();
                onToast?.(`RA Bill ${r.raBillNo} deleted.`, 'info');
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

  const woRaBillingSection = (
    <div className="space-y-6">
      {/* Primary Workbench: WO BOQ-Locked RA Bill Entry */}
      <form onSubmit={handleSubmitWoRaBill} className={`${cardClass} p-5 space-y-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                WO BOQ-Locked Client RA Bill Entry
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Line items, units, quantities, and approved rates are locked strictly to the selected Work Order&apos;s active BOQ (or latest Revised BOQ).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEmbDetectedRef(mbRefNo || `MB-${selectedProject?.projectCode || 'SITE'}-01`);
                setEmbDetectedDate(billDate || todayIso());
                setEmbPdfModalOpen(true);
              }}
              className={btnPrimaryClass}
            >
              <FileUp className="w-3.5 h-3.5" />
              Auto-Fetch e-MB (PDF)
            </button>
            {selectedProject && activeWoBoq.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  printWoAbstractPdf({
                    project: selectedProject,
                    boqItems: data.woBoqItems,
                    raBills: data.woRaBills,
                    revisions: data.woBoqRevisions,
                  })
                }
                className={btnSecondaryClass}
              >
                <FileText className="w-3.5 h-3.5" />
                WO Abstract PDF
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowEmbCalc((v) => !v)}
              className={btnSecondaryClass}
            >
              <Calculator className="w-3.5 h-3.5" />
              {showEmbCalc ? 'Hide e-MB / BBS Helper' : 'e-MB & BBS Helper'}
            </button>
          </div>
        </div>

        {/* WO Selector & RA Bill Header */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          <Field label="Select Registered Work Order / Contract" required className="md:col-span-5">
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className={inputClass}
              required
            >
              {projects.length === 0 && <option value="">No Work Orders registered</option>}
              {projects.map((p) => {
                const count = data.woBoqItems.filter(
                  (b) => b.projectId === p.id && b.status !== 'Omitted'
                ).length;
                return (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.name} ({count > 0 ? `BOQ Rev ${p.boqRevisionNo ?? 0} · ${count} items` : 'No BOQ'})
                  </option>
                );
              })}
            </select>
          </Field>
          <Field label="RA Bill No." required className="md:col-span-2">
            <input
              required
              value={raBillNo}
              onChange={(e) => setRaBillNo(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </Field>
          <Field label="Bill Date" required className="md:col-span-2">
            <input
              type="date"
              required
              value={billDate}
              onChange={(e) => setBillDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="e-MB Ref No." className="md:col-span-3">
            <input
              value={mbRefNo}
              onChange={(e) => setMbRefNo(e.target.value)}
              placeholder="MB-2027-01"
              className={`${inputClass} font-mono`}
            />
          </Field>
        </div>

        {/* Clean Unboxed WO Metadata Strip */}
        {selectedProject && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 px-3.5 py-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
            <div className="font-mono">
              Client: <strong className="font-sans text-slate-900 dark:text-slate-100">{selectedProject.client}</strong>
              {' · '}WO/LoA: {selectedProject.loaRef || '—'}
              {' · '}Sector: {selectedProject.sector}
              {' · '}Active BOQ: <strong>Rev {selectedProject.boqRevisionNo ?? 0}</strong> ({activeWoBoq.length} items)
            </div>
            <div className="text-[11px]">
              {selectedProject.dprFileName ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  DPR Attached: {selectedProject.dprFileName}
                </span>
              ) : (
                <span className="text-amber-600 dark:text-amber-400 font-medium">
                  DPR pending in Contracts
                </span>
              )}
            </div>
          </div>
        )}

        {/* Collapsible e-MB & BBS Measurement Helper */}
        {showEmbCalc && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                CPWD e-MB Calculator (Nos × L × B × H − Deductions)
              </div>
              <div className="grid grid-cols-5 gap-2">
                <Field label="Nos">
                  <input type="number" step="1" value={nos} onChange={(e) => setNos(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
                <Field label="L (m)">
                  <input type="number" step="0.01" value={length} onChange={(e) => setLength(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
                <Field label="B (m)">
                  <input type="number" step="0.01" value={breadth} onChange={(e) => setBreadth(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
                <Field label="H (m)">
                  <input type="number" step="0.01" value={height} onChange={(e) => setHeight(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
                <Field label="Deduct">
                  <input type="number" step="0.01" value={deduction} onChange={(e) => setDeduction(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs font-mono tabular-nums">
                  Net Measured: <strong>{formatNumber(mbVol, 3)} Cum</strong>
                </span>
                <div className="flex items-center gap-2">
                  <select
                    value={targetBoqId}
                    onChange={(e) => setTargetBoqId(e.target.value)}
                    className={`${inputClass} !py-1 !text-xs w-44`}
                  >
                    {activeWoBoq.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.itemNo} ({b.unit})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleApplyMeasuredQty(mbVol, 'e-MB Cum')}
                    className={`${btnSecondaryClass} !py-1 !text-xs`}
                  >
                    + Apply to BOQ Qty
                  </button>
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-4">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                BBS Reinforcement Steel (d²/162 × L)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Bar Dia (mm)">
                  <input type="number" value={barDia} onChange={(e) => setBarDia(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
                <Field label="Total Length (m)">
                  <input type="number" value={barLen} onChange={(e) => setBarLen(Number(e.target.value))} className={`${inputClass} !py-1`} />
                </Field>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs font-mono tabular-nums">
                  Weight: <strong>{formatNumber(steelMt, 3)} MT</strong>
                </span>
                <button
                  type="button"
                  onClick={() => handleApplyMeasuredQty(steelMt, 'BBS MT')}
                  className={`${btnSecondaryClass} !py-1 !text-xs`}
                >
                  + Apply MT to BOQ
                </button>
              </div>
            </div>
          </div>
        )}

        {/* BOQ-Locked Measurement Grid */}
        {activeWoBoq.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
            <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400 mb-2" />
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No WO BOQ Schedule Found for {selectedProject?.projectCode || 'Selected Contract'}
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              RA Bill line items must strictly match the Work Order BOQ. Upload or enter the WO BOQ in Contracts first.
            </p>
            {onNavigateToContracts && (
              <button
                type="button"
                onClick={onNavigateToContracts}
                className={`${btnPrimaryClass} mt-4`}
              >
                Open Contracts &amp; Register WO BOQ
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : (
          <>
            {overrunItems.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    BOQ quantity overrun detected on{' '}
                    <strong>{overrunItems.map((i) => i.itemNo).join(', ')}</strong>. Cumulative qty cannot exceed active WO BOQ qty — raise a{' '}
                    <strong>Revised BOQ</strong> in Contracts to bill extra quantities.
                  </span>
                </div>
                {onNavigateToContracts && (
                  <button
                    type="button"
                    onClick={onNavigateToContracts}
                    className="font-semibold underline cursor-pointer whitespace-nowrap"
                  >
                    Go to Revised BOQ →
                  </button>
                )}
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2.5">Code</th>
                    <th className="px-2.5 py-2.5 min-w-[200px]">Locked WO BOQ Item</th>
                    <th className="px-2.5 py-2.5">Unit</th>
                    <th className="px-2.5 py-2.5 text-right">WO Qty</th>
                    <th className="px-2.5 py-2.5 text-right">WO Rate (₹)</th>
                    <th className="px-2.5 py-2.5 text-right">Prev Qty</th>
                    <th className="px-2.5 py-2.5 text-right w-28">This Bill Qty</th>
                    <th className="px-2.5 py-2.5 text-right">Cum Qty</th>
                    <th className="px-2.5 py-2.5 text-right">Balance</th>
                    <th className="px-2.5 py-2.5 text-right">This Bill Amt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {computedLines.map((line) => (
                    <tr
                      key={line.boqItemId}
                      className={
                        line.overrun
                          ? 'bg-rose-50/70 dark:bg-rose-950/25'
                          : line.currentQty > 0
                          ? 'bg-indigo-50/30 dark:bg-indigo-950/15'
                          : ''
                      }
                    >
                      <td className="px-2.5 py-2 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {line.itemNo}
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="text-slate-800 dark:text-slate-200">{line.description}</div>
                        {line.overrun && (
                          <div className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                            Exceeds WO BOQ by {formatNumber(line.cumQty - line.boqQty, 3)} {line.unit}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {line.unit}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {line.boqQty.toLocaleString('en-IN')}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatINR(line.boqRate)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-500">
                        {line.prevQty.toLocaleString('en-IN')}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          step="any"
                          min={0}
                          value={qtyInputs[line.boqItemId] ?? ''}
                          placeholder="0"
                          onChange={(e) =>
                            setQtyInputs((prev) => ({
                              ...prev,
                              [line.boqItemId]: Number(e.target.value) || 0,
                            }))
                          }
                          className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs ${
                            line.overrun ? '!border-rose-500 !ring-rose-500' : ''
                          }`}
                        />
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {line.cumQty.toLocaleString('en-IN')}
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right font-mono tabular-nums ${
                          line.balanceQty < 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {line.balanceQty.toLocaleString('en-IN')}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(line.currentAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-800 font-semibold">
                  <tr>
                    <td colSpan={9} className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-300">
                      This Bill Gross Amount (BOQ Verified)
                    </td>
                    <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-indigo-700 dark:text-indigo-400">
                      {formatINR(currentGrossAmount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Statutory Gov vs Private Deductions + Period Metadata */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 pt-1">
              <Field label="Period From">
                <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} className={inputClass} />
              </Field>
              <Field label="Period To">
                <input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} className={inputClass} />
              </Field>
              <Field label="GST %">
                <input type="number" min={0} max={28} value={gstPct} onChange={(e) => setGstPct(Number(e.target.value))} className={`${inputClass} font-mono`} />
              </Field>
              <Field label="IT-TDS %">
                <input type="number" step="0.5" min={0} max={30} value={itTdsPct} onChange={(e) => setItTdsPct(Number(e.target.value))} className={`${inputClass} font-mono`} />
              </Field>
              <Field label="Retention %">
                <input type="number" step="0.5" min={0} max={50} value={retPct} onChange={(e) => setRetPct(Number(e.target.value))} className={`${inputClass} font-mono`} />
              </Field>
              {selectedProject?.sector === 'GOV' ? (
                <>
                  <Field label="Escalation %">
                    <input type="number" step="0.1" value={escPct} onChange={(e) => setEscPct(Number(e.target.value))} className={`${inputClass} font-mono`} />
                  </Field>
                  <Field label="Royalty (₹)">
                    <input type="number" min={0} value={royalty} onChange={(e) => setRoyalty(Number(e.target.value))} className={`${inputClass} font-mono`} />
                  </Field>
                </>
              ) : (
                <Field label="Contra Charges (₹)" className="col-span-2">
                  <input type="number" min={0} value={contra} onChange={(e) => setContra(Number(e.target.value))} className={`${inputClass} font-mono`} />
                </Field>
              )}
              <Field label="Mob. Adv. Rec. (₹)">
                <input type="number" min={0} value={mobAdv} onChange={(e) => setMobAdv(Number(e.target.value))} className={`${inputClass} font-mono`} />
              </Field>
            </div>

            {/* Financial Summary Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 text-xs font-mono tabular-nums">
              <div className="p-3">
                <div className="font-sans text-slate-500">Previous Billed</div>
                <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
                  {formatINR(previousGrossAmount)}
                </div>
              </div>
              <div className="p-3">
                <div className="font-sans text-slate-500">This Bill + Esc.</div>
                <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {formatINR(billDeductions.subTotal)}
                </div>
              </div>
              <div className="p-3">
                <div className="font-sans text-slate-500">GST ({gstPct}%)</div>
                <div className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                  {formatINR(billDeductions.gstAmount)}
                </div>
              </div>
              <div className="p-3">
                <div className="font-sans text-slate-500">Total Deductions</div>
                <div className="mt-0.5 font-semibold text-amber-700 dark:text-amber-400">
                  −{formatINR(billDeductions.totalDeductions)}
                </div>
              </div>
              <div className="p-3">
                <div className="font-sans text-slate-500">Net Payable</div>
                <div className="mt-0.5 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {formatINR(billDeductions.netPayable)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="text-[11px] text-slate-500 font-mono">
                {selectedProject?.sector === 'GOV'
                  ? `GST-TDS 2%: ${formatINR(billDeductions.gstTds)} · Labour Cess 1%: ${formatINR(billDeductions.labourCess)} · IT-TDS: ${formatINR(billDeductions.itTds)} · Ret: ${formatINR(billDeductions.retention)}`
                  : `IT-TDS: ${formatINR(billDeductions.itTds)} · Retention: ${formatINR(billDeductions.retention)} · Contra: ${formatINR(billDeductions.contraCharges)}`}
              </div>
              <div className="flex items-center gap-2">
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional billing notes…"
                  className={`${inputClass} !w-52 !py-1.5 text-xs`}
                />
                <button
                  type="submit"
                  disabled={savingRa || overrunItems.length > 0 || currentGrossAmount <= 0}
                  className={btnPrimaryClass}
                >
                  {savingRa ? 'Submitting RA Bill…' : 'Submit WO BOQ RA Bill'}
                </button>
              </div>
            </div>
          </>
        )}
      </form>

      {/* WO BOQ RA Bills Register */}
      <div className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            WO BOQ-Verified RA Bills Register
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Print A4 BOQ-wise Previous/Current/Cumulative Abstracts, approve at Head Office, or forward directly to Accountant GST Invoicing.
          </p>
        </div>
        <DataTable
          rows={filteredRaBills}
          columns={raColumns}
          loading={data.loading}
          searchPlaceholder="Search RA bill no, WO code, client, e-MB ref…"
          searchText={(r) =>
            `${r.raBillNo} ${r.projectCode} ${r.projectName} ${r.clientName} ${r.workOrderRef || ''} ${r.mbRefNo || ''}`
          }
          exportName="singo-wo-boq-ra-bills"
          emptyTitle="No WO BOQ RA Bills submitted yet"
          emptyDescription="Select a Work Order above and enter measured quantities against locked WO BOQ line items to generate your first RA Bill."
        />
      </div>

      {/* e-MB PDF Auto-Fetch Workbench Modal */}
      <Modal
        open={embPdfModalOpen}
        onClose={() => setEmbPdfModalOpen(false)}
        title={`Auto-Fetch e-MB Entry from PDF${selectedProject ? ` — ${selectedProject.projectCode}` : ''}`}
        subtitle="Upload a digital CPWD/PWD e-MB PDF (or Excel/CSV) to extract measurement quantities, auto-match to locked WO BOQ items, apply directly to this RA Bill, or save to the e-MB Register."
        extraWide
      >
        <div className="space-y-4">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Upload e-MB PDF Measurement Sheet
                </div>
                <div className="text-[11px] text-slate-500">
                  Supports digital .pdf measurement books (Nos × L × B × H − Deduct or Net Qty tables) as well as .xlsx / .csv exports.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={embFileInputRef}
                  type="file"
                  accept=".pdf,.xlsx,.xls,.csv,.tsv"
                  className="hidden"
                  onChange={(e) => handleUploadEmbPdf(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  disabled={parsingEmbPdf}
                  onClick={() => embFileInputRef.current?.click()}
                  className={btnPrimaryClass}
                >
                  <FileUp className="w-3.5 h-3.5" />
                  {parsingEmbPdf ? 'Extracting PDF…' : 'Upload e-MB PDF'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadSampleEmbPdf(selectedProject?.projectCode || 'SEIPL-WO-01', activeWoBoq)
                  }
                  className={btnSecondaryClass}
                >
                  <Download className="w-3.5 h-3.5" />
                  Sample e-MB PDF
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 pt-1">
              <Field label="e-MB Reference No.">
                <input
                  value={embDetectedRef}
                  onChange={(e) => setEmbDetectedRef(e.target.value)}
                  placeholder="MB-PRJ-01"
                  className={`${inputClass} font-mono text-xs`}
                />
              </Field>
              <Field label="Measurement Date">
                <input
                  type="date"
                  value={embDetectedDate}
                  onChange={(e) => setEmbDetectedDate(e.target.value)}
                  className={`${inputClass} text-xs`}
                />
              </Field>
              <Field label="RA Bill Grid Apply Mode">
                <select
                  value={embApplyMode}
                  onChange={(e) => setEmbApplyMode(e.target.value as 'replace' | 'add')}
                  className={`${inputClass} text-xs`}
                >
                  <option value="replace">Replace "This Bill Qty" in RA Grid</option>
                  <option value="add">Add onto existing "This Bill Qty"</option>
                </select>
              </Field>
            </div>

            {embFileName && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
                <span>
                  Source: <strong className="text-slate-900 dark:text-slate-100">{embFileName}</strong> ·{' '}
                  {embDetectedFormat}
                </span>
                <span className="font-mono tabular-nums">
                  {embRows.length} rows extracted ·{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {embRows.filter((r) => Boolean(r.matchedBoqItemId)).length} matched to WO BOQ
                  </strong>
                </span>
              </div>
            )}

            {embWarnings.length > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg px-3 py-2">
                {embWarnings.join(' ')}
              </div>
            )}
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-2.5 py-2 w-8">
                    <input
                      type="checkbox"
                      checked={embRows.length > 0 && embRows.every((r) => r.selected)}
                      onChange={(e) =>
                        setEmbRows((prev) => prev.map((r) => ({ ...r, selected: e.target.checked })))
                      }
                      className="rounded border-slate-300 text-indigo-600"
                    />
                  </th>
                  <th className="px-2.5 py-2">PDF Code / Pg</th>
                  <th className="px-2.5 py-2 min-w-[180px]">Extracted Description</th>
                  <th className="px-2.5 py-2 whitespace-nowrap">Dimensions (N×L×B×H)</th>
                  <th className="px-2.5 py-2 text-right w-28">Measured Qty</th>
                  <th className="px-2.5 py-2 w-16">Unit</th>
                  <th className="px-2.5 py-2 min-w-[210px]">Matched WO BOQ Item</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {embRows.map((row) => (
                  <tr key={row.localKey} className={!row.selected ? 'opacity-50' : ''}>
                    <td className="px-2.5 py-2">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateEmbRow(row.localKey, { selected: e.target.checked })}
                        className="rounded border-slate-300 text-indigo-600"
                      />
                    </td>
                    <td className="px-2.5 py-2 font-mono whitespace-nowrap">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.itemNo}</div>
                      {row.mbPage && <div className="text-[10px] text-slate-500">{row.mbPage}</div>}
                    </td>
                    <td className="px-2.5 py-2 text-slate-800 dark:text-slate-200">
                      {row.description}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {row.nos > 0 || row.length > 0
                        ? `${row.nos || 1} × ${row.length || 1} × ${row.breadth || 1} × ${row.height || 1}${
                            row.deduction ? ` − ${row.deduction}` : ''
                          }`
                        : 'Direct Qty'}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={row.qty}
                        onChange={(e) =>
                          updateEmbRow(row.localKey, { qty: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs`}
                      />
                    </td>
                    <td className="px-2.5 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {row.unit}
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        value={row.matchedBoqItemId || ''}
                        onChange={(e) => {
                          const found = activeWoBoq.find((b) => b.id === e.target.value);
                          updateEmbRow(row.localKey, {
                            matchedBoqItemId: found?.id,
                            matchedBoqItemNo: found?.itemNo,
                            matchConfidence: found ? 'exact' : 'unmatched',
                          });
                        }}
                        className={`${inputClass} !py-1 !px-2 text-xs`}
                      >
                        <option value="">Unassigned (e-MB Log only)</option>
                        {activeWoBoq.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.itemNo} — {b.description.slice(0, 42)} ({b.unit})
                          </option>
                        ))}
                      </select>
                      <div className="text-[10px] mt-0.5">
                        {row.matchedBoqItemId ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                            {row.matchConfidence === 'fuzzy' ? 'Fuzzy BOQ match' : 'Matched to WO BOQ'}
                          </span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-400">
                            Assign WO BOQ item to push into RA Bill
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {embRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Click &ldquo;Upload e-MB PDF&rdquo; to auto-fetch measurement rows, or download the &ldquo;Sample e-MB PDF&rdquo; matching this Work Order&apos;s BOQ to test immediately.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Selected: {embRows.filter((r) => r.selected).length} / {embRows.length} rows ·{' '}
              BOQ Matched: {embRows.filter((r) => r.selected && Boolean(r.matchedBoqItemId)).length}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setEmbPdfModalOpen(false)}
                className={btnSecondaryClass}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingEmbBatch || embRows.filter((r) => r.selected).length === 0}
                onClick={handleSaveEmbToRegister}
                className={btnSecondaryClass}
              >
                {savingEmbBatch ? 'Saving e-MB…' : 'Save to e-MB Register (HO Approval)'}
              </button>
              <button
                type="button"
                disabled={
                  embRows.filter((r) => r.selected && Boolean(r.matchedBoqItemId)).length === 0
                }
                onClick={handleApplyEmbToRaBill}
                className={btnPrimaryClass}
              >
                Apply Matched Qty to RA Bill Grid
              </button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );

  return (
    <ModuleWorkbench
      module="billing"
      heading="General e-MB Logs & Subcontractor Billing Register"
      description="Supplementary site measurement logs, escalation drafts, and subcontractor billing records"
      subTypes={['e-MB Entry', 'Client RA Bill', 'Escalation Bill', 'Subcontractor RA Bill', 'Tax Invoice']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-billing-emb"
      partyLabel="Client / Subcontractor"
      unitPlaceholder="Cum / MT / Bill"
      topContent={woRaBillingSection}
    />
  );
}
