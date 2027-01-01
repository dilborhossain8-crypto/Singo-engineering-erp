import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  FileUp,
  Layers,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { ErpDataState, ProjectRecord, Sector, SectorFilter } from '../lib/types';
import {
  deleteRecord,
  saveProjectWithBoq,
  updateProjectDpr,
  WoBoqInputRow,
} from '../lib/erpService';
import { downloadSampleBoqCsv, parseBoqFile } from '../lib/boqParser';
import { getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { formatINR, slugId, statusTextClass, todayIso } from '../lib/format';
import { computeWoBoqExecutionSummary, printWoAbstractPdf } from '../lib/woAbstractPdf';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { WoBoqManagerModal } from '../components/WoBoqManagerModal';
import { btnPrimaryClass, btnSecondaryClass, Field, inputClass } from '../components/Field';

interface ContractsViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface DraftBoqRow extends WoBoqInputRow {
  localKey: string;
}

export function ContractsView({
  data,
  uid,
  makerName,
  canHoApprove,
  sectorFilter,
  onRefresh,
  onToast,
}: ContractsViewProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [parsingBoq, setParsingBoq] = useState(false);
  const [boqWarnings, setBoqWarnings] = useState<string[]>([]);
  const [boqSourceFile, setBoqSourceFile] = useState('');
  const [dprFile, setDprFile] = useState<File | null>(null);
  const [dprFileUrl, setDprFileUrl] = useState('');
  const [formError, setFormError] = useState('');

  // BOQ Manager Modal
  const [boqModalProjectId, setBoqModalProjectId] = useState<string | null>(null);

  // Legacy Contract DPR Upload Modal
  const [dprUploadProject, setDprUploadProject] = useState<ProjectRecord | null>(null);
  const [legacyDprFile, setLegacyDprFile] = useState<File | null>(null);
  const [legacyDprUrl, setLegacyDprUrl] = useState('');
  const [uploadingDpr, setUploadingDpr] = useState(false);

  const boqFileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    projectCode: '',
    name: '',
    client: '',
    sector: 'GOV' as Sector,
    departmentType: 'PWD',
    companyCode: data.companies[0]?.code || 'SEIPL-HQ',
    contractValue: 0,
    budgetCost: 0,
    committedCost: 0,
    actualCost: 0,
    progressPercent: 0,
    startDate: todayIso(),
    endDate: '',
    loaRef: '',
    ldClause: '0.5% per week, max 10%',
    escalationRule: 'RBI WPI formula (Cement, Steel, POL, Labor)',
    dlpMonths: 12,
    retentionPercent: 5,
    status: 'Active' as ProjectRecord['status'],
    location: '',
  });

  const [boqRows, setBoqRows] = useState<DraftBoqRow[]>([]);

  const projects = useMemo(
    () => data.projects.filter((p) => sectorFilter === 'ALL' || p.sector === sectorFilter),
    [data.projects, sectorFilter]
  );

  const boqStatsByProject = useMemo(() => {
    const map = new Map<
      string,
      { count: number; total: number; raCount: number; balanceAmount: number }
    >();
    data.projects.forEach((p) => {
      if (!p.id) return;
      const summary = computeWoBoqExecutionSummary(data.woBoqItems, data.woRaBills, p.id);
      map.set(p.id, {
        count: summary.rows.filter((r) => r.item.status !== 'Omitted').length,
        total: summary.totals.activeBoqTotal,
        raCount: summary.sortedRaBills.length,
        balanceAmount: summary.totals.totalBalanceAmount,
      });
    });
    return map;
  }, [data.projects, data.woBoqItems, data.woRaBills]);

  const activeBoqModalProject = useMemo(
    () => data.projects.find((p) => p.id === boqModalProjectId) || null,
    [data.projects, boqModalProjectId]
  );

  const draftBoqTotal = useMemo(
    () => boqRows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.rate) || 0), 0),
    [boqRows]
  );

  const resetCreateModal = () => {
    setForm({
      projectCode: '',
      name: '',
      client: '',
      sector: 'GOV',
      departmentType: 'PWD',
      companyCode: data.companies[0]?.code || 'SEIPL-HQ',
      contractValue: 0,
      budgetCost: 0,
      committedCost: 0,
      actualCost: 0,
      progressPercent: 0,
      startDate: todayIso(),
      endDate: '',
      loaRef: '',
      ldClause: '0.5% per week, max 10%',
      escalationRule: 'RBI WPI formula (Cement, Steel, POL, Labor)',
      dlpMonths: 12,
      retentionPercent: 5,
      status: 'Active',
      location: '',
    });
    setBoqRows([]);
    setBoqWarnings([]);
    setBoqSourceFile('');
    setDprFile(null);
    setDprFileUrl('');
    setFormError('');
  };

  const handleBoqFileUpload = async (file: File | null) => {
    if (!file) return;
    setParsingBoq(true);
    setBoqWarnings([]);
    setFormError('');
    try {
      const parsed = await parseBoqFile(file);
      setBoqSourceFile(parsed.fileName);
      setBoqWarnings(parsed.warnings);
      if (parsed.rows.length === 0) {
        onToast?.(
          parsed.warnings[0] || 'No BOQ rows detected. Upload Excel (.xlsx/.xls) or CSV format.',
          'warning'
        );
        return;
      }
      const nextRows: DraftBoqRow[] = parsed.rows.map((r, idx) => ({
        localKey: `auto-${Date.now()}-${idx}`,
        itemNo: r.itemNo,
        description: r.description,
        category: r.category,
        hsnSac: r.hsnSac,
        unit: r.unit,
        qty: r.qty,
        rate: r.rate,
      }));
      setBoqRows(nextRows);
      // Auto-populate Contract Value if it is still 0
      if (form.contractValue === 0 && parsed.totalAmount > 0) {
        setForm((prev) => ({ ...prev, contractValue: parsed.totalAmount }));
      }
      onToast?.(
        `Auto-fetched ${parsed.rows.length} BOQ line items (${formatINR(parsed.totalAmount)}) from ${parsed.fileName}.`,
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to parse BOQ file.', 'error');
    } finally {
      setParsingBoq(false);
      if (boqFileRef.current) boqFileRef.current.value = '';
    }
  };

  const addEmptyBoqRow = () => {
    setBoqRows((prev) => [
      ...prev,
      {
        localKey: `man-${Date.now()}-${prev.length}`,
        itemNo: `BOQ-${String(prev.length + 1).padStart(2, '0')}`,
        description: '',
        category: 'Civil Works',
        hsnSac: '9954',
        unit: 'Cum',
        qty: 0,
        rate: 0,
      },
    ]);
  };

  const updateBoqRow = (localKey: string, patch: Partial<DraftBoqRow>) => {
    setBoqRows((prev) => prev.map((r) => (r.localKey === localKey ? { ...r, ...patch } : r)));
  };

  const removeBoqRow = (localKey: string) => {
    setBoqRows((prev) => prev.filter((r) => r.localKey !== localKey));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    // Mandatory DPR Validation
    if (!dprFile && !dprFileUrl.trim()) {
      const msg =
        'DPR (Detailed Project Report) upload is mandatory to register a Work Order / Client Contract.';
      setFormError(msg);
      onToast?.(msg, 'warning');
      return;
    }

    // Mandatory BOQ Validation so future RA Bills strictly follow WO BOQ
    const validBoq = boqRows.filter((r) => r.description.trim().length > 0 && Number(r.qty) > 0);
    if (validBoq.length === 0) {
      const msg =
        'Auto-fetch or enter at least one BOQ line item (with Qty > 0) so future RA Bills lock to this WO BOQ.';
      setFormError(msg);
      onToast?.(msg, 'warning');
      return;
    }

    setBusy(true);
    try {
      let dprLocalFileKey: string | undefined;
      let dprFileName = dprFile?.name || '';
      let dprFileMimeType = dprFile?.type || undefined;

      if (dprFile) {
        dprLocalFileKey = slugId('dpr');
        await saveLocalDocFile(dprLocalFileKey, dprFile);
      } else if (dprFileUrl.trim()) {
        dprFileName = dprFileUrl.trim().split('/').pop() || 'DPR-Document-Link';
      }

      const finalContractValue =
        Number(form.contractValue) > 0 ? Number(form.contractValue) : Math.round(draftBoqTotal * 100) / 100;

      await saveProjectWithBoq(
        uid,
        makerName,
        {
          ...form,
          contractValue: finalContractValue,
          dprFileName,
          dprFileMimeType,
          dprLocalFileKey,
          dprFileUrl: dprFileUrl.trim() || undefined,
          dprUploadedAt: todayIso(),
        },
        validBoq,
        boqSourceFile || undefined
      );

      setOpen(false);
      resetCreateModal();
      await onRefresh();
      onToast?.(
        `Work Order ${form.projectCode} registered with DPR & ${validBoq.length} BOQ items.`,
        'success'
      );
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to save Work Order.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadDpr = async (project: ProjectRecord) => {
    try {
      if (project.dprLocalFileKey) {
        const stored = await getLocalDocFile(project.dprLocalFileKey);
        if (stored?.blob) {
          const url = URL.createObjectURL(stored.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = project.dprFileName || stored.name || `${project.projectCode}-DPR`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
          return;
        }
      }
      if (project.dprFileUrl) {
        const a = document.createElement('a');
        a.href = project.dprFileUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        return;
      }
      onToast?.(
        'This DPR file was uploaded in another browser session. Re-upload DPR to attach locally.',
        'warning'
      );
    } catch {
      onToast?.('Could not read DPR file from local vault.', 'error');
    }
  };

  const handleLegacyDprSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dprUploadProject?.id) return;
    if (!legacyDprFile && !legacyDprUrl.trim()) {
      onToast?.('Select a DPR file or paste a DPR document URL.', 'warning');
      return;
    }
    setUploadingDpr(true);
    try {
      let localKey: string | undefined;
      let fileName = legacyDprFile?.name || '';
      if (legacyDprFile) {
        localKey = slugId('dpr');
        await saveLocalDocFile(localKey, legacyDprFile);
      } else {
        fileName = legacyDprUrl.trim().split('/').pop() || 'DPR-Document';
      }
      await updateProjectDpr(dprUploadProject.id, {
        dprFileName: fileName,
        dprFileMimeType: legacyDprFile?.type || undefined,
        dprLocalFileKey: localKey,
        dprFileUrl: legacyDprUrl.trim() || undefined,
        dprUploadedAt: todayIso(),
      });
      setDprUploadProject(null);
      setLegacyDprFile(null);
      setLegacyDprUrl('');
      await onRefresh();
      onToast?.(`DPR attached to ${dprUploadProject.projectCode}.`, 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to upload DPR.', 'error');
    } finally {
      setUploadingDpr(false);
    }
  };

  const columns: Column<ProjectRecord>[] = [
    {
      key: 'name',
      label: 'Client Contract / WO / LoA',
      sortValue: (r) => r.projectCode,
      csvValue: (r) => `${r.projectCode} - ${r.name}`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.name}</div>
          <div className="text-xs text-slate-500 font-mono">
            {r.projectCode} · {r.client} · WO/LoA: {r.loaRef || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'sector',
      label: 'Type',
      csvValue: (r) => r.sector,
      render: (r) => (
        <span className="text-xs text-slate-700 dark:text-slate-300">
          {r.sector === 'GOV' ? `Gov (${r.departmentType || 'SOR'})` : 'Private EPC'}
        </span>
      ),
    },
    {
      key: 'val',
      label: 'Contract Value',
      align: 'right',
      sortValue: (r) => r.contractValue,
      csvValue: (r) => r.contractValue,
      render: (r) => (
        <div className="text-right font-mono tabular-nums">
          <div className="font-medium text-slate-900 dark:text-slate-100">
            {formatINR(r.contractValue, true)}
          </div>
          {r.revisedBoqValue !== undefined &&
            r.originalBoqValue !== undefined &&
            Math.abs(r.revisedBoqValue - r.originalBoqValue) > 1 && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400">
                Rev BOQ: {formatINR(r.revisedBoqValue, true)}
              </div>
            )}
        </div>
      ),
    },
    {
      key: 'dpr',
      label: 'DPR Document',
      csvValue: (r) => r.dprFileName || 'Pending DPR',
      render: (r) =>
        r.dprFileName ? (
          <button
            type="button"
            onClick={() => handleDownloadDpr(r)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer max-w-[160px]"
            title={`Download DPR: ${r.dprFileName}`}
          >
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{r.dprFileName}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDprUploadProject(r);
              setLegacyDprFile(null);
              setLegacyDprUrl('');
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload DPR
          </button>
        ),
    },
    {
      key: 'boq',
      label: 'WO BOQ, Balance & Abstract',
      csvValue: (r) => {
        const stats = r.id ? boqStatsByProject.get(r.id) : undefined;
        return stats
          ? `Rev ${r.boqRevisionNo ?? 0} (${stats.count} items · Bal ${formatINR(stats.balanceAmount)})`
          : 'No BOQ';
      },
      render: (r) => {
        const stats = r.id ? boqStatsByProject.get(r.id) : undefined;
        const count = stats?.count ?? r.boqItemCount ?? 0;
        const rev = r.boqRevisionNo ?? 0;
        return (
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-xs">
              <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                {count > 0 ? `Rev ${rev} · ${count} items` : 'BOQ pending'}
              </div>
              {stats && stats.total > 0 && (
                <div className="text-[11px] font-mono tabular-nums text-slate-500">
                  Bal: {formatINR(stats.balanceAmount, true)}
                  {stats.raCount > 0 ? ` · ${stats.raCount} RA` : ''}
                </div>
              )}
            </div>
            {r.id && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setBoqModalProjectId(r.id!)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-indigo-700 dark:text-indigo-400 hover:border-indigo-400 cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-3 h-3" />
                  {count > 0 ? 'BOQ / Balance' : 'Add BOQ'}
                </button>
                {count > 0 && (
                  <button
                    type="button"
                    title="Generate Work Order Abstract PDF"
                    onClick={() =>
                      printWoAbstractPdf({
                        project: r,
                        boqItems: data.woBoqItems,
                        raBills: data.woRaBills,
                        revisions: data.woBoqRevisions,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3 h-3" />
                    WO Abstract PDF
                  </button>
                )}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'hoStatus',
      label: 'HO Approval',
      sortValue: (r) => r.hoStatus || 'Pending',
      csvValue: (r) => r.hoStatus || 'Pending',
      render: (r) => {
        const s = r.hoStatus || 'Pending';
        return (
          <span className={`text-xs font-medium ${statusTextClass(s)}`}>
            {s === 'Pending' ? 'Pending HO' : s}
          </span>
        );
      },
    },
    {
      key: 'del',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete project"
            onClick={async () => {
              await deleteRecord('projects', r.id!);
              await onRefresh();
              onToast?.(`Contract ${r.projectCode} removed.`, 'info');
            }}
            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ),
    },
  ];

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Work Order &amp; Client Contract Master (Mandatory DPR · BOQ · Revised BOQ)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every Work Order requires DPR upload and BOQ registration (auto-fetched or entered) so future RA Bills lock strictly to WO BOQ rates &amp; quantities.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetCreateModal();
              setOpen(true);
            }}
            className={btnPrimaryClass}
          >
            <Plus className="w-4 h-4" />
            Register WO / Contract
          </button>
        </div>

        <DataTable
          rows={projects}
          columns={columns}
          loading={data.loading}
          searchPlaceholder="Search project code, client, WO/LoA ref, DPR…"
          searchText={(r) =>
            `${r.projectCode} ${r.name} ${r.client} ${r.loaRef || ''} ${r.location || ''} ${r.dprFileName || ''}`
          }
          exportName="singo-client-contracts"
          emptyTitle="No Work Orders or client contracts registered yet"
          emptyDescription="Register your first Government or Private Work Order with its mandatory DPR and BOQ schedule."
        />
      </div>

      <ModuleWorkbench
        module="contract"
        heading="Subcontractors, Petty Contractors & Variation Orders"
        description="Manage rate-contracts, KYC/GST compliance, labor vs. with-material scopes, and non-BOQ extra items"
        subTypes={[
          'Subcontractor',
          'Petty Contractor',
          'Variation Order',
          'Extra Item',
          'Supplementary Agreement',
        ]}
        data={data}
        uid={uid}
        makerName={makerName}
        canHoApprove={canHoApprove}
        sectorFilter={sectorFilter}
        onRefresh={onRefresh}
        exportName="singo-subcontractors-variations"
        partyLabel="Subcontractor / Client"
      />

      {/* Register WO / Contract Modal with Mandatory DPR + BOQ Auto-Fetch */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Register Work Order / Client Contract"
        subtitle="Attach mandatory DPR document and auto-fetch or enter the WO BOQ schedule for future RA Billing."
        extraWide
      >
        <form onSubmit={submit} className="space-y-6">
          {formError && (
            <div className="flex items-start gap-2 p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section 1: Contract / WO Particulars */}
          <div className="grid sm:grid-cols-3 gap-3.5">
            <Field label="Project / WO Code" required>
              <input
                required
                value={form.projectCode}
                onChange={(e) => setForm({ ...form, projectCode: e.target.value })}
                placeholder="PRJ-NHAI-05"
                className={inputClass}
              />
            </Field>
            <Field label="WO / LoA Reference" required>
              <input
                required
                value={form.loaRef}
                onChange={(e) => setForm({ ...form, loaRef: e.target.value })}
                placeholder="WO/PWD/2027/019"
                className={inputClass}
              />
            </Field>
            <Field label="Sector">
              <select
                value={form.sector}
                onChange={(e) =>
                  setForm({
                    ...form,
                    sector: e.target.value as Sector,
                    escalationRule:
                      e.target.value === 'GOV'
                        ? 'RBI WPI formula (Cement, Steel, POL, Labor)'
                        : 'Fixed-rate contract; negotiated variation orders',
                  })
                }
                className={inputClass}
              >
                <option value="GOV">Government (PWD/NHAI/JJM)</option>
                <option value="PRIVATE">Private (Corporate/EPC)</option>
              </select>
            </Field>
            <Field label="Work Order / Project Name" required className="sm:col-span-2">
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., 4-Lane Highway Widening & RCC Box Culvert Works"
                className={inputClass}
              />
            </Field>
            <Field label="Client / Authority Name" required>
              <input
                required
                value={form.client}
                onChange={(e) => setForm({ ...form, client: e.target.value })}
                placeholder="NHAI / State PWD / Private Client"
                className={inputClass}
              />
            </Field>
            <Field label="Contract Value (₹)" required>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={form.contractValue}
                onChange={(e) => setForm({ ...form, contractValue: Number(e.target.value) })}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field label="Retention %">
              <input
                type="number"
                min={0}
                max={50}
                step="any"
                value={form.retentionPercent}
                onChange={(e) => setForm({ ...form, retentionPercent: Number(e.target.value) })}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field label="DLP (Months)">
              <input
                type="number"
                min={0}
                value={form.dlpMonths}
                onChange={(e) => setForm({ ...form, dlpMonths: Number(e.target.value) })}
                className={`${inputClass} font-mono`}
              />
            </Field>
            <Field label="Start Date">
              <input
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Completion Date">
              <input
                type="date"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Site Location">
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="District / State"
                className={inputClass}
              />
            </Field>
          </div>

          {/* Section 2: Mandatory DPR Upload */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Detailed Project Report (DPR) Upload <span className="text-rose-600">*</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Mandatory attachment — upload DPR PDF / Excel / Word file or provide an external repository link.
                  </div>
                </div>
              </div>
              {dprFile && (
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  Attached: {dprFile.name}
                </span>
              )}
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setDprFile(f);
                    if (f) setFormError('');
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:text-xs file:font-medium file:bg-white dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200 hover:file:bg-slate-50 cursor-pointer"
                />
              </div>
              <div>
                <input
                  type="url"
                  value={dprFileUrl}
                  onChange={(e) => {
                    setDprFileUrl(e.target.value);
                    if (e.target.value.trim()) setFormError('');
                  }}
                  placeholder="Or paste DPR SharePoint / Drive URL (optional if file chosen)"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* Section 3: WO BOQ Auto-Fetch & Inline Entry */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Work Order BOQ Schedule (Auto-Fetch or Manual Entry){' '}
                    <span className="text-rose-600">*</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Future RA Bill entries will lock strictly to these WO BOQ item codes, units, quantities, and rates.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={boqFileRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,.pdf"
                  className="hidden"
                  onChange={(e) => handleBoqFileUpload(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => boqFileRef.current?.click()}
                  disabled={parsingBoq}
                  className={btnSecondaryClass}
                >
                  <FileUp className="w-3.5 h-3.5" />
                  {parsingBoq ? 'Auto-Fetching…' : 'Auto-Fetch BOQ (Excel/CSV/PDF)'}
                </button>
                <button type="button" onClick={downloadSampleBoqCsv} className={btnSecondaryClass}>
                  <Download className="w-3.5 h-3.5" />
                  Sample BOQ CSV
                </button>
                <button type="button" onClick={addEmptyBoqRow} className={btnSecondaryClass}>
                  <Plus className="w-3.5 h-3.5" />
                  Add BOQ Row
                </button>
              </div>
            </div>

            {boqWarnings.length > 0 && (
              <div className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-lg px-3 py-2">
                {boqWarnings.join(' ')}
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-2.5 py-2 w-24">Item Code</th>
                    <th className="px-2.5 py-2 min-w-[220px]">Description of Work</th>
                    <th className="px-2.5 py-2 w-20">HSN/SAC</th>
                    <th className="px-2.5 py-2 w-20">Unit</th>
                    <th className="px-2.5 py-2 w-24 text-right">BOQ Qty</th>
                    <th className="px-2.5 py-2 w-28 text-right">BOQ Rate (₹)</th>
                    <th className="px-2.5 py-2 w-28 text-right">Amount (₹)</th>
                    <th className="px-2 py-2 w-9" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {boqRows.map((row) => {
                    const amt = (Number(row.qty) || 0) * (Number(row.rate) || 0);
                    return (
                      <tr key={row.localKey}>
                        <td className="p-2">
                          <input
                            value={row.itemNo}
                            onChange={(e) => updateBoqRow(row.localKey, { itemNo: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 font-mono text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={row.description}
                            onChange={(e) =>
                              updateBoqRow(row.localKey, { description: e.target.value })
                            }
                            placeholder="e.g., RCC M-25 in substructure piers"
                            className={`${inputClass} !py-1 !px-2 text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={row.hsnSac || '9954'}
                            onChange={(e) => updateBoqRow(row.localKey, { hsnSac: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 font-mono text-xs`}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            value={row.unit}
                            onChange={(e) => updateBoqRow(row.localKey, { unit: e.target.value })}
                            className={`${inputClass} !py-1 !px-2 text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={row.qty}
                            onChange={(e) =>
                              updateBoqRow(row.localKey, { qty: Number(e.target.value) })
                            }
                            className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={row.rate}
                            onChange={(e) =>
                              updateBoqRow(row.localKey, { rate: Number(e.target.value) })
                            }
                            className={`${inputClass} !py-1 !px-2 text-right font-mono text-xs`}
                            required
                          />
                        </td>
                        <td className="p-2 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatINR(amt)}
                        </td>
                        <td className="p-2 text-right">
                          <button
                            type="button"
                            aria-label="Remove BOQ row"
                            onClick={() => removeBoqRow(row.localKey)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {boqRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                        Upload an Excel/CSV/PDF BOQ file to auto-fetch all line items, or click &ldquo;Add BOQ Row&rdquo; for manual entry.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {boqRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-1">
                <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  BOQ Schedule Total ({boqRows.length} items):{' '}
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatINR(draftBoqTotal)}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      contractValue: Math.round(draftBoqTotal * 100) / 100,
                    }))
                  }
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Sync BOQ Total → Contract Value
                </button>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Registering WO & BOQ…' : 'Register WO with DPR & BOQ'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Legacy Contract DPR Upload Modal */}
      <Modal
        open={Boolean(dprUploadProject)}
        onClose={() => setDprUploadProject(null)}
        title={`Upload Mandatory DPR — ${dprUploadProject?.projectCode || ''}`}
        subtitle={dprUploadProject?.name}
      >
        <form onSubmit={handleLegacyDprSave} className="space-y-4">
          <Field label="Select DPR File (PDF / Excel / Word)" required>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
              onChange={(e) => setLegacyDprFile(e.target.files?.[0] || null)}
              className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:text-xs file:font-medium file:bg-white dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200 cursor-pointer"
            />
          </Field>
          <Field label="Or DPR Document URL">
            <input
              type="url"
              value={legacyDprUrl}
              onChange={(e) => setLegacyDprUrl(e.target.value)}
              placeholder="https://…"
              className={inputClass}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDprUploadProject(null)}
              className={btnSecondaryClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={uploadingDpr} className={btnPrimaryClass}>
              {uploadingDpr ? 'Uploading…' : 'Attach DPR'}
            </button>
          </div>
        </form>
      </Modal>

      {/* WO BOQ & Revised BOQ Manager Modal */}
      <WoBoqManagerModal
        open={Boolean(activeBoqModalProject)}
        onClose={() => setBoqModalProjectId(null)}
        project={activeBoqModalProject}
        boqItems={data.woBoqItems}
        revisions={data.woBoqRevisions}
        raBills={data.woRaBills}
        uid={uid}
        makerName={makerName}
        onRefresh={onRefresh}
        onToast={onToast}
      />
    </div>
  );
}
