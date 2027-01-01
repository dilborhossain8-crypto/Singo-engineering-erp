import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { ErpDataState, ProjectRecord, SectorFilter } from '../lib/types';
import { importDprBatch, ImportedDprRow } from '../lib/erpService';
import { exportToCsv, statusTextClass, todayIso } from '../lib/format';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { ProjectGanttChart } from '../components/ProjectGanttChart';
import { Modal } from '../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, inputClass } from '../components/Field';

interface PlanningViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

interface ParsedDprDraft extends ImportedDprRow {
  rawProject: string;
  matchedProjectName: string | null;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function matchProject(raw: string, projects: ProjectRecord[]): ProjectRecord | null {
  const needle = raw.trim().toLowerCase();
  if (!needle) return null;
  const exactCode = projects.find((p) => p.projectCode.toLowerCase() === needle);
  if (exactCode) return exactCode;
  const partialCode = projects.find(
    (p) => needle.includes(p.projectCode.toLowerCase()) || p.projectCode.toLowerCase().includes(needle)
  );
  if (partialCode) return partialCode;
  const byNameOrClient = projects.find(
    (p) =>
      p.name.toLowerCase().includes(needle) ||
      needle.includes(p.name.toLowerCase().slice(0, 12)) ||
      (p.location && p.location.toLowerCase().includes(needle)) ||
      p.client.toLowerCase().includes(needle)
  );
  return byNameOrClient || null;
}

function parseDprText(text: string, projects: ProjectRecord[]): ParsedDprDraft[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const firstCols = splitDelimitedLine(lines[0], delimiter).map((h) => h.toLowerCase());
  const hasHeader = firstCols.some((h) =>
    ['project', 'site', 'activity', 'description', 'work', 'qty', 'quantity', 'date'].some((k) =>
      h.includes(k)
    )
  );

  const findIdx = (keywords: string[], fallback: number) => {
    if (!hasHeader) return fallback;
    const idx = firstCols.findIndex((h) => keywords.some((k) => h.includes(k)));
    return idx >= 0 ? idx : fallback;
  };

  const idxProject = findIdx(['project', 'site', 'code', 'pkg'], 0);
  const idxDate = findIdx(['date', 'day'], 1);
  const idxRef = findIdx(['ref', 'dpr', 'slip'], -1);
  const idxActivity = findIdx(['activity', 'description', 'work', 'item', 'particular'], 2);
  const idxQty = findIdx(['qty', 'quantity', 'executed'], 3);
  const idxUnit = findIdx(['unit', 'uom'], 4);
  const idxEngineer = findIdx(['engineer', 'supervisor', 'party'], 5);
  const idxNotes = findIdx(['note', 'remark', 'weather', 'machinery'], 6);

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const today = todayIso();

  return dataLines
    .map((line, i): ParsedDprDraft | null => {
      const cols = splitDelimitedLine(line, delimiter);
      const rawProject = cols[idxProject] || '';
      const matched = matchProject(rawProject, projects);
      const activity = cols[idxActivity] || cols[2] || '';
      if (!activity && !rawProject) return null;

      const qtyVal = parseFloat((cols[idxQty] || '0').replace(/[^0-9.-]/g, ''));
      const dateStr = cols[idxDate] && /\d{4}-\d{2}-\d{2}/.test(cols[idxDate]) ? cols[idxDate] : today;
      const refNo =
        (idxRef >= 0 && cols[idxRef]) ||
        `DPR/${(matched?.projectCode || rawProject || 'SITE').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12)}/${today.replace(/-/g, '').slice(4)}-${i + 1}`;

      const draft: ParsedDprDraft = {
        rawProject,
        projectCode: matched?.projectCode || rawProject || projects[0]?.projectCode || 'UNASSIGNED',
        matchedProjectName: matched?.name || null,
        sector: matched?.sector || 'BOTH',
        refNo,
        date: dateStr,
        title: activity || `Daily progress entry #${i + 1}`,
        quantity: Number.isFinite(qtyVal) ? qtyVal : 0,
        unit: cols[idxUnit] || 'Unit',
        partyName: cols[idxEngineer] || '',
        notes: cols[idxNotes] || '',
      };
      return draft;
    })
    .filter((x): x is ParsedDprDraft => x !== null);
}

export function PlanningView({
  data,
  uid,
  makerName,
  canHoApprove,
  sectorFilter,
  onRefresh,
}: PlanningViewProps) {
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [importOpen, setImportOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedDprDraft[]>([]);
  const [importing, setImporting] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const milestones = useMemo(
    () =>
      data.operations.filter(
        (o) =>
          o.module === 'planning' &&
          o.subType === 'WBS Milestone' &&
          (selectedProject === 'ALL' || o.projectCode === selectedProject) &&
          (sectorFilter === 'ALL' || !o.sector || o.sector === 'BOTH' || o.sector === sectorFilter)
      ),
    [data.operations, sectorFilter, selectedProject]
  );

  // Auto-fetched project-wise DPR rollup
  const dprByProject = useMemo(() => {
    const dprs = data.operations.filter(
      (o) =>
        o.module === 'planning' &&
        o.subType === 'DPR Log' &&
        (sectorFilter === 'ALL' || !o.sector || o.sector === 'BOTH' || o.sector === sectorFilter)
    );
    const map = new Map<
      string,
      {
        projectCode: string;
        projectName: string;
        count: number;
        approved: number;
        pending: number;
        latestDate: string;
        unitsSummary: string;
      }
    >();

    for (const d of dprs) {
      const code = d.projectCode || 'UNASSIGNED';
      const prj = data.projects.find((p) => p.projectCode === code);
      const entry = map.get(code) || {
        projectCode: code,
        projectName: prj?.name || code,
        count: 0,
        approved: 0,
        pending: 0,
        latestDate: '',
        unitsSummary: '',
      };
      entry.count++;
      if (d.status === 'Approved' || d.status === 'Completed') entry.approved++;
      else entry.pending++;
      if ((d.date || '') > entry.latestDate) entry.latestDate = d.date || '';
      map.set(code, entry);
    }

    // Aggregate quantities per unit per project
    for (const [code, entry] of map.entries()) {
      const unitTotals = new Map<string, number>();
      dprs
        .filter((d) => (d.projectCode || 'UNASSIGNED') === code)
        .forEach((d) => {
          if (d.quantity) {
            const u = d.unit || 'Unit';
            unitTotals.set(u, (unitTotals.get(u) || 0) + d.quantity);
          }
        });
      entry.unitsSummary = Array.from(unitTotals.entries())
        .map(([u, q]) => `${Number(q.toFixed(2))} ${u}`)
        .join(' · ');
    }

    return Array.from(map.values());
  }, [data.operations, data.projects, sectorFilter]);

  const handleTextChange = (txt: string) => {
    setRawText(txt);
    setParsedRows(parseDprText(txt, data.projects));
    setImportSuccess(null);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      handleTextChange(text);
    };
    reader.readAsText(file);
  };

  const downloadTemplate = () => {
    const p1 = data.projects[0]?.projectCode || 'PRJ-PWD-01';
    const p2 = data.projects[1]?.projectCode || 'PRJ-JJM-02';
    exportToCsv('singo-dpr-import-template', [
      {
        ProjectCode: p1,
        Date: todayIso(),
        Activity: 'M25 RCC Box Culvert Deck Slab Pour Ch 5+400',
        Quantity: 64.5,
        Unit: 'Cum',
        SiteEngineer: 'A. Kalita',
        Remarks: 'Clear weather · 2 Transit Mixers, 1 Concrete Pump',
      },
      {
        ProjectCode: p2,
        Date: todayIso(),
        Activity: 'DI Pipe Laying 200mm Dia Trenching & Jointing',
        Quantity: 320,
        Unit: 'Rmt',
        SiteEngineer: 'R. Gogoi',
        Remarks: 'Hydro-test scheduled next week · 1 Excavator',
      },
    ]);
  };

  const handleImportCommit = async () => {
    if (parsedRows.length === 0) return;
    setImporting(true);
    try {
      const count = await importDprBatch(uid, makerName, parsedRows);
      setImportSuccess(`Imported ${count} DPR entries across projects and queued them for Head Office approval.`);
      setRawText('');
      setParsedRows([]);
      await onRefresh();
    } finally {
      setImporting(false);
    }
  };

  const previewGrouped = useMemo(() => {
    const groups = new Map<string, ParsedDprDraft[]>();
    parsedRows.forEach((r) => {
      const list = groups.get(r.projectCode) || [];
      list.push(r);
      groups.set(r.projectCode, list);
    });
    return Array.from(groups.entries());
  }, [parsedRows]);

  const filteredData = useMemo(() => {
    if (selectedProject === 'ALL') return data;
    return {
      ...data,
      operations: data.operations.filter(
        (o) => o.module !== 'planning' || o.projectCode === selectedProject
      ),
    };
  }, [data, selectedProject]);

  const topPanel = (
    <div className="space-y-5">
      {/* Interactive Gantt-Style Horizontal Stacked Bar Chart */}
      <ProjectGanttChart projects={data.projects} />

      {/* Project-Wise Auto-Fetched DPR Strip */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Project-Wise DPR Auto-Fetch Summary
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any project below to filter its WBS, Drawings &amp; DPR logs, or import a bulk DPR sheet to auto-map entries by project
            </p>
          </div>
          {selectedProject !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedProject('ALL')}
              className={btnSecondaryClass}
            >
              Show all projects
            </button>
          )}
        </div>

        {dprByProject.length === 0 ? (
          <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
            No DPR logs recorded yet. Click <span className="font-medium text-slate-700 dark:text-slate-300">Import DPR (CSV)</span> to upload a multi-site daily progress sheet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {dprByProject.map((item) => {
              const active = selectedProject === item.projectCode;
              return (
                <button
                  key={item.projectCode}
                  type="button"
                  onClick={() => setSelectedProject(active ? 'ALL' : item.projectCode)}
                  className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/30'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.projectCode}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {item.latestDate || '—'}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                    {item.projectName}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-slate-600 dark:text-slate-400">
                      {item.count} DPR · {item.approved} HO ok · {item.pending} pending
                    </span>
                  </div>
                  {item.unitsSummary && (
                    <div className="mt-1 text-[11px] text-slate-500 truncate font-mono">
                      Executed: {item.unitsSummary}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* WBS Bar Chart */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              WBS Bar Chart &amp; Critical Path (Baseline vs. Actual)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compares planned baseline completion against actual site execution reported via DPR
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 inline-block" />
              Baseline
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
              Actual
            </span>
          </div>
        </div>

        {milestones.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            Add a &quot;WBS Milestone&quot; below to visualize Gantt schedule progress.
          </p>
        ) : (
          <div className="space-y-4">
            {milestones.map((m) => {
              const planned = Number(m.metrics?.plannedPct ?? m.quantity ?? 0);
              const actual = Number(m.metrics?.actualPct ?? m.quantity ?? 0);
              const behind = actual < planned;
              return (
                <div key={m.id} className="space-y-1.5">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      <span className="font-mono text-slate-500 mr-2">{m.refNo}</span>
                      {m.title}
                    </div>
                    <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                      {actual}% actual / {planned}% plan · {m.projectCode || 'Site'}
                      {behind && <span className="text-rose-600 dark:text-rose-400 ml-2">Behind</span>}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                      <div
                        className="h-full bg-slate-300 dark:bg-slate-600 rounded"
                        style={{ width: `${Math.min(100, Math.max(0, planned))}%` }}
                      />
                    </div>
                    <div className="h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded overflow-hidden">
                      <div
                        className="h-full bg-rose-600 rounded"
                        style={{ width: `${Math.min(100, Math.max(0, actual))}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <ModuleWorkbench
        module="planning"
        heading="WBS Scheduling, Drawings (DMS) & Daily Progress Reports"
        description="Track baseline vs. actual milestones, GFC drawing revisions, RFI logs, and auto-imported project-wise site DPRs"
        subTypes={['DPR Log', 'WBS Milestone', 'Drawing / DMS', 'RFI Log']}
        data={filteredData}
        uid={uid}
        makerName={makerName}
        canHoApprove={canHoApprove}
        sectorFilter={sectorFilter}
        onRefresh={onRefresh}
        exportName="singo-planning-dpr"
        partyLabel="Consultant / Site Engineer"
        topContent={topPanel}
        headerActions={
          <button
            type="button"
            onClick={() => {
              setImportSuccess(null);
              setImportOpen(true);
            }}
            className={btnSecondaryClass}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Import DPR (CSV)
          </button>
        }
      />

      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import DPR Sheet (Auto-Fetch Project-Wise)"
        subtitle="Upload a CSV or paste rows from Excel/Google Sheets — rows are auto-matched to active projects and queued for Head Office approval"
        wide
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.tsv,.txt"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={btnSecondaryClass}
              >
                <Upload className="w-3.5 h-3.5" />
                Choose CSV / TSV file
              </button>
              <button type="button" onClick={downloadTemplate} className={btnSecondaryClass}>
                <Download className="w-3.5 h-3.5" />
                Sample template
              </button>
            </div>
            <span className="text-[11px] text-slate-500">
              Columns: ProjectCode, Date, Activity, Quantity, Unit, SiteEngineer, Remarks
            </span>
          </div>

          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder={`Paste CSV or Excel tab-separated rows here:\nPRJ-PWD-01, ${todayIso()}, M25 RCC Slab Pour Ch 5+400, 52.5, Cum, A. Kalita, Clear weather`}
            className={`${inputClass} font-mono text-xs`}
          />

          {importSuccess && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg px-3.5 py-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{importSuccess}</span>
            </div>
          )}

          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Auto-Matched Preview: {parsedRows.length} rows across {previewGrouped.length}{' '}
                  {previewGrouped.length === 1 ? 'project' : 'projects'}
                </span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  All rows route to Head Office for approval
                </span>
              </div>

              <div className="max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                {parsedRows.map((row, idx) => (
                  <div key={idx} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {row.title}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {row.date} · {row.quantity} {row.unit}
                        {row.partyName ? ` · ${row.partyName}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Assign project for row ${idx + 1}`}
                        value={row.projectCode}
                        onChange={(e) => {
                          const code = e.target.value;
                          const matched = data.projects.find((p) => p.projectCode === code);
                          setParsedRows((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    projectCode: code,
                                    matchedProjectName: matched?.name || null,
                                    sector: matched?.sector || 'BOTH',
                                  }
                                : item
                            )
                          );
                        }}
                        className="px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {!data.projects.some((p) => p.projectCode === row.projectCode) && (
                          <option value={row.projectCode}>{row.projectCode} (Unmatched)</option>
                        )}
                        {data.projects.map((p) => (
                          <option key={p.projectCode} value={p.projectCode}>
                            {p.projectCode} — {p.name.slice(0, 28)}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`text-[11px] font-medium ${statusTextClass(
                          row.matchedProjectName ? 'Approved' : 'Pending'
                        )}`}
                      >
                        {row.matchedProjectName ? 'Matched' : 'Review'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setImportOpen(false)} className={btnSecondaryClass}>
              Close
            </button>
            <button
              type="button"
              disabled={importing || parsedRows.length === 0}
              onClick={handleImportCommit}
              className={btnPrimaryClass}
            >
              {importing
                ? 'Importing & queuing for HO…'
                : `Import ${parsedRows.length} DPR ${parsedRows.length === 1 ? 'row' : 'rows'}`}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
