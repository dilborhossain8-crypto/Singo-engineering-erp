import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  Download,
  FileDown,
  GitBranch,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ProjectRecord } from '../lib/types';
import { exportToCsv, todayIso } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import { confirmErpAction, normKey, showDuplicateBlockedDialog } from '../lib/actionGuard';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from './Field';
import { Modal } from './Modal';

export type ProjectScheduleType =
  | 'RCC Building (G+4)'
  | 'Road Widening (4-Lane NH)'
  | 'Water Supply / JJM'
  | 'Minor Bridge / Box Culvert';

export interface GanttTaskInput {
  id: string;
  name: string;
  durationDays: number;
  dependencies: string[]; // IDs of predecessor tasks
  percentCompleted: number; // 0-100
  manualStartOffset?: number; // Optional override if no dependencies
}

interface ComputedGanttTask extends GanttTaskInput {
  startOffset: number; // days from project start
  endOffset: number; // startOffset + durationDays
  startDate: string;
  endDate: string;
  lateStart: number;
  lateFinish: number;
  floatDays: number;
  isCritical: boolean;
  // Chart stacked values (in days or weeks depending on scale)
  chartOffset: number;
  chartCompleted: number;
  chartRemainingCritical: number;
  chartRemainingNormal: number;
  label: string;
}

const MS_PER_DAY = 86_400_000;

function parseDateUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function addDaysIso(startIso: string, days: number): string {
  const dt = parseDateUtc(startIso);
  dt.setUTCDate(dt.getUTCDate() + Math.round(days));
  return dt.toISOString().slice(0, 10);
}

function diffDays(fromIso: string, toIso: string): number {
  return Math.round((parseDateUtc(toIso).getTime() - parseDateUtc(fromIso).getTime()) / MS_PER_DAY);
}

function shortDate(iso: string): string {
  const dt = parseDateUtc(iso);
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

function defaultStartForToday(): string {
  return addDaysIso(todayIso(), -45);
}

const SCHEDULE_PRESETS: Record<ProjectScheduleType, GanttTaskInput[]> = {
  'RCC Building (G+4)': [
    { id: 'T1', name: 'Site Survey, Clearing & Layout', durationDays: 10, dependencies: [], percentCompleted: 100 },
    { id: 'T2', name: 'Excavation & Anti-Termite PCC', durationDays: 14, dependencies: ['T1'], percentCompleted: 100 },
    { id: 'T3', name: 'RCC Footing, Pedestal & Plinth Beam', durationDays: 22, dependencies: ['T2'], percentCompleted: 90 },
    { id: 'T4', name: 'Ground & 1st Floor RCC Columns & Slab', durationDays: 28, dependencies: ['T3'], percentCompleted: 40 },
    { id: 'T5', name: '2nd–4th Floor Superstructure RCC', durationDays: 38, dependencies: ['T4'], percentCompleted: 0 },
    { id: 'T6', name: 'AAC Block Masonry & Internal Plaster', durationDays: 24, dependencies: ['T4'], percentCompleted: 10 },
    { id: 'T7', name: 'MEP Concealed Conduits & Plumbing', durationDays: 20, dependencies: ['T6'], percentCompleted: 0 },
    { id: 'T8', name: 'Flooring, Doors, Windows & Painting', durationDays: 26, dependencies: ['T5', 'T7'], percentCompleted: 0 },
    { id: 'T9', name: 'External Development & Final Handover', durationDays: 14, dependencies: ['T8'], percentCompleted: 0 },
  ],
  'Road Widening (4-Lane NH)': [
    { id: 'T1', name: 'RoW Survey, Utility Shifting & Tree Clearing', durationDays: 15, dependencies: [], percentCompleted: 100 },
    { id: 'T2', name: 'Earthwork Excavation & Embankment Fill', durationDays: 25, dependencies: ['T1'], percentCompleted: 100 },
    { id: 'T3', name: 'Subgrade Preparation & CBR Testing', durationDays: 18, dependencies: ['T2'], percentCompleted: 75 },
    { id: 'T4', name: 'Cross-Drainage Culverts & Retaining Walls', durationDays: 30, dependencies: ['T1'], percentCompleted: 65 },
    { id: 'T5', name: 'GSB & Wet Mix Macadam (WMM) Laying', durationDays: 24, dependencies: ['T3', 'T4'], percentCompleted: 20 },
    { id: 'T6', name: 'Dense Bituminous Macadam (DBM) Layer', durationDays: 18, dependencies: ['T5'], percentCompleted: 0 },
    { id: 'T7', name: 'Bituminous Concrete (BC) Wearing Coat', durationDays: 14, dependencies: ['T6'], percentCompleted: 0 },
    { id: 'T8', name: 'Crash Barriers, Road Signage & Thermoplastic', durationDays: 12, dependencies: ['T7'], percentCompleted: 0 },
  ],
  'Water Supply / JJM': [
    { id: 'T1', name: 'Hydrogeological Survey & Intake Approval', durationDays: 12, dependencies: [], percentCompleted: 100 },
    { id: 'T2', name: 'OHT Staging & Foundation RCC Works', durationDays: 28, dependencies: ['T1'], percentCompleted: 85 },
    { id: 'T3', name: 'DI / HDPE Pipe Trenching & Laying', durationDays: 34, dependencies: ['T1'], percentCompleted: 60 },
    { id: 'T4', name: 'OHT Container Wall, Dome & Staging Finish', durationDays: 24, dependencies: ['T2'], percentCompleted: 25 },
    { id: 'T5', name: 'Pump House & Electro-Mechanical Setup', durationDays: 20, dependencies: ['T2'], percentCompleted: 30 },
    { id: 'T6', name: 'FHTC Household Tap Connections & Valves', durationDays: 22, dependencies: ['T3', 'T5'], percentCompleted: 0 },
    { id: 'T7', name: 'Hydro-Testing, Chlorination & Commissioning', durationDays: 12, dependencies: ['T4', 'T6'], percentCompleted: 0 },
  ],
  'Minor Bridge / Box Culvert': [
    { id: 'T1', name: 'Geotechnical Boring & Diversion Road', durationDays: 12, dependencies: [], percentCompleted: 100 },
    { id: 'T2', name: 'Bored Cast-in-Situ Pile Foundation', durationDays: 26, dependencies: ['T1'], percentCompleted: 100 },
    { id: 'T3', name: 'Pile Cap, Abutment & Pier Shaft RCC', durationDays: 24, dependencies: ['T2'], percentCompleted: 60 },
    { id: 'T4', name: 'PSC Girder Casting Yard & Stressing', durationDays: 22, dependencies: ['T2'], percentCompleted: 70 },
    { id: 'T5', name: 'Girder Launching, Diaphragm & Deck Slab', durationDays: 20, dependencies: ['T3', 'T4'], percentCompleted: 0 },
    { id: 'T6', name: 'Approach Embankment & RE Wall Panels', durationDays: 24, dependencies: ['T3'], percentCompleted: 15 },
    { id: 'T7', name: 'Crash Barriers, Expansion Joints & Load Test', durationDays: 14, dependencies: ['T5', 'T6'], percentCompleted: 0 },
  ],
};

function computeCpmSchedule(
  tasks: GanttTaskInput[],
  projectStartIso: string,
  unitScale: 'days' | 'weeks'
): { computed: ComputedGanttTask[]; totalDays: number; projectEndIso: string } {
  const byId = new Map<string, GanttTaskInput>();
  tasks.forEach((t) => byId.set(t.id, t));

  // Forward pass (Early Start / Early Finish) with cycle guard
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  const visiting = new Set<string>();

  const computeForward = (id: string): number => {
    if (ef.has(id)) return ef.get(id)!;
    const task = byId.get(id);
    if (!task || visiting.has(id)) return 0;
    visiting.add(id);

    let start = Math.max(0, task.manualStartOffset || 0);
    for (const depId of task.dependencies) {
      if (byId.has(depId)) {
        const depFinish = computeForward(depId);
        if (depFinish > start) start = depFinish;
      }
    }
    const dur = Math.max(1, Math.round(task.durationDays));
    es.set(id, start);
    ef.set(id, start + dur);
    visiting.delete(id);
    return start + dur;
  };

  tasks.forEach((t) => computeForward(t.id));

  const totalDays = Math.max(
    1,
    ...tasks.map((t) => ef.get(t.id) || t.durationDays || 1)
  );

  // Build reverse dependency map (successors)
  const successors = new Map<string, string[]>();
  tasks.forEach((t) => {
    t.dependencies.forEach((depId) => {
      if (byId.has(depId)) {
        const list = successors.get(depId) || [];
        list.push(t.id);
        successors.set(depId, list);
      }
    });
  });

  // Backward pass (Late Finish / Late Start)
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  const visitingBack = new Set<string>();

  const computeBackward = (id: string): number => {
    if (ls.has(id)) return ls.get(id)!;
    const task = byId.get(id);
    if (!task || visitingBack.has(id)) return totalDays;
    visitingBack.add(id);

    const succs = successors.get(id) || [];
    let finish = totalDays;
    if (succs.length > 0) {
      finish = Math.min(...succs.map((sId) => computeBackward(sId)));
    }
    const dur = Math.max(1, Math.round(task.durationDays));
    lf.set(id, finish);
    ls.set(id, finish - dur);
    visitingBack.delete(id);
    return finish - dur;
  };

  tasks.forEach((t) => computeBackward(t.id));

  const divisor = unitScale === 'weeks' ? 7 : 1;

  const computed: ComputedGanttTask[] = tasks.map((t) => {
    const startOffset = es.get(t.id) ?? 0;
    const dur = Math.max(1, Math.round(t.durationDays));
    const endOffset = startOffset + dur;
    const lateStart = ls.get(t.id) ?? startOffset;
    const lateFinish = lf.get(t.id) ?? endOffset;
    const floatDays = Math.max(0, lateStart - startOffset);
    const isCritical = floatDays === 0;
    const pct = Math.min(100, Math.max(0, Math.round(t.percentCompleted)));
    const completedDays = Number(((dur * pct) / 100).toFixed(2));
    const remainingDays = Number(Math.max(0, dur - completedDays).toFixed(2));

    return {
      ...t,
      durationDays: dur,
      percentCompleted: pct,
      startOffset,
      endOffset,
      startDate: addDaysIso(projectStartIso, startOffset),
      endDate: addDaysIso(projectStartIso, endOffset),
      lateStart,
      lateFinish,
      floatDays,
      isCritical,
      chartOffset: Number((startOffset / divisor).toFixed(2)),
      chartCompleted: Number((completedDays / divisor).toFixed(2)),
      chartRemainingCritical: isCritical ? Number((remainingDays / divisor).toFixed(2)) : 0,
      chartRemainingNormal: !isCritical ? Number((remainingDays / divisor).toFixed(2)) : 0,
      label: `${t.id} · ${t.name.length > 26 ? `${t.name.slice(0, 25)}…` : t.name}`,
    };
  });

  return {
    computed,
    totalDays,
    projectEndIso: addDaysIso(projectStartIso, totalDays),
  };
}

interface ProjectGanttChartProps {
  projects?: ProjectRecord[];
}

export function ProjectGanttChart({ projects = [] }: ProjectGanttChartProps) {
  const [projectType, setProjectType] = useState<ProjectScheduleType>('RCC Building (G+4)');
  const [linkedProjectCode, setLinkedProjectCode] = useState<string>('');
  const [projectStartDate, setProjectStartDate] = useState<string>(defaultStartForToday);
  const [targetEndDate, setTargetEndDate] = useState<string>(() => addDaysIso(defaultStartForToday(), 155));
  const [unitScale, setUnitScale] = useState<'days' | 'weeks'>('days');
  const [tasks, setTasks] = useState<GanttTaskInput[]>(() => SCHEDULE_PRESETS['RCC Building (G+4)']);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [newTask, setNewTask] = useState({
    name: '',
    durationDays: 14,
    dependenciesText: '',
    percentCompleted: 0,
    manualStartOffset: 0,
  });

  const handleSelectProjectType = (type: ProjectScheduleType) => {
    setProjectType(type);
    const preset = SCHEDULE_PRESETS[type];
    setTasks(preset);
    const calc = computeCpmSchedule(preset, projectStartDate, unitScale);
    setTargetEndDate(calc.projectEndIso);
  };

  const handleLinkErpProject = (code: string) => {
    setLinkedProjectCode(code);
    const found = projects.find((p) => p.projectCode === code);
    if (!found) return;
    if (found.startDate) setProjectStartDate(found.startDate);
    if (found.endDate) setTargetEndDate(found.endDate);
  };

  const { computed, totalDays, projectEndIso } = useMemo(
    () => computeCpmSchedule(tasks, projectStartDate, unitScale),
    [tasks, projectStartDate, unitScale]
  );

  const today = todayIso();
  const divisor = unitScale === 'weeks' ? 7 : 1;
  const todayOffsetDays = diffDays(projectStartDate, today);
  const todayOffsetChart = Number((todayOffsetDays / divisor).toFixed(2));
  const targetSpanDays = Math.max(totalDays, diffDays(projectStartDate, targetEndDate));
  const maxAxisVal = Math.max(
    Math.ceil(targetSpanDays / divisor) + (unitScale === 'weeks' ? 1 : 5),
    todayOffsetChart > 0 && todayOffsetChart < (targetSpanDays / divisor) * 1.5
      ? Math.ceil(todayOffsetChart) + 2
      : 10
  );

  const summary = useMemo(() => {
    const criticalCount = computed.filter((t) => t.isCritical).length;
    const completedCount = computed.filter((t) => t.percentCompleted >= 100).length;
    const weightedPct =
      computed.reduce((sum, t) => sum + t.durationDays * t.percentCompleted, 0) /
      Math.max(1, computed.reduce((sum, t) => sum + t.durationDays, 0));
    return {
      criticalCount,
      completedCount,
      overallPct: Math.round(weightedPct),
    };
  }, [computed]);

  const updateTaskField = (id: string, patch: Partial<GanttTaskInput>) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const updateTaskStartDate = (id: string, newStartIso: string) => {
    const offset = Math.max(0, diffDays(projectStartDate, newStartIso));
    updateTaskField(id, { manualStartOffset: offset });
  };

  const deleteTask = async (id: string) => {
    const target = tasks.find((t) => t.id === id);
    const confirmed = await confirmErpAction({
      title: 'Confirm Delete Schedule Activity',
      message: 'Remove this activity from the Gantt schedule? Downstream dependency links will be updated.',
      confirmLabel: 'Delete Activity',
      tone: 'danger',
      details: [
        { label: 'Activity ID', value: id },
        ...(target ? [{ label: 'Task Name', value: target.name }] : []),
      ],
    });
    if (!confirmed) return;
    setTasks((prev) =>
      prev
        .filter((t) => t.id !== id)
        .map((t) => ({
          ...t,
          dependencies: t.dependencies.filter((d) => d !== id),
        }))
    );
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newTask.name.trim();
    if (!trimmedName) return;

    const dup = tasks.find((t) => normKey(t.name) === normKey(trimmedName));
    if (dup) {
      await showDuplicateBlockedDialog({
        title: 'Duplicate Schedule Activity',
        message: 'An activity with this exact name already exists in the current project Gantt schedule.',
        fieldLabel: 'Task Name',
        duplicateValue: trimmedName,
        existingSummary: `${dup.id} (${dup.durationDays} days)`,
      });
      return;
    }

    const maxNum = tasks.reduce((max, t) => {
      const m = /^T(\d+)$/i.exec(t.id);
      return m ? Math.max(max, Number(m[1])) : max;
    }, tasks.length);
    const nextId = `T${maxNum + 1}`;
    const deps = newTask.dependenciesText
      .split(/[,;\s]+/)
      .map((s) => s.trim().toUpperCase())
      .filter((s) => s && tasks.some((t) => t.id === s));

    const confirmed = await confirmErpAction({
      title: 'Confirm Add Schedule Activity',
      message: 'Add this new activity bar to the project Gantt schedule?',
      confirmLabel: 'Add Activity',
      details: [
        { label: 'Activity ID', value: nextId },
        { label: 'Task Name', value: trimmedName },
        { label: 'Duration', value: `${Math.max(1, Math.round(newTask.durationDays))} days` },
        { label: 'Dependencies', value: deps.join(', ') || 'None' },
      ],
    });
    if (!confirmed) return;

    setTasks((prev) => [
      ...prev,
      {
        id: nextId,
        name: trimmedName,
        durationDays: Math.max(1, Math.round(newTask.durationDays)),
        dependencies: deps,
        percentCompleted: Math.min(100, Math.max(0, Math.round(newTask.percentCompleted))),
        manualStartOffset: deps.length === 0 ? Math.max(0, newTask.manualStartOffset) : undefined,
      },
    ]);
    setNewTask({ name: '', durationDays: 14, dependenciesText: '', percentCompleted: 0, manualStartOffset: 0 });
    setAddModalOpen(false);
  };

  const handleExportCsv = () => {
    exportToCsv(
      `singo-gantt-${projectType.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      computed.map((t) => ({
        ID: t.id,
        'Task Name': t.name,
        'Start Date': t.startDate,
        'End Date': t.endDate,
        'Duration (Days)': t.durationDays,
        'Duration (Weeks)': Number((t.durationDays / 7).toFixed(1)),
        Dependencies: t.dependencies.join(', ') || '—',
        '% Completed': `${t.percentCompleted}%`,
        'Float (Days)': t.floatDays,
        'Path Status': t.percentCompleted >= 100 ? 'Completed' : t.isCritical ? 'Critical Path' : 'Normal',
      }))
    );
  };

  const handleExportPdf = () => {
    exportTableToPdf({
      exportName: 'singo-project-gantt-schedule',
      title: `Project Gantt Schedule — ${projectType}${linkedProjectCode ? ` (${linkedProjectCode})` : ''}`,
      subtitle: `Schedule Window: ${projectStartDate} to ${projectEndIso} (${totalDays} Days) · Critical Path Tasks: ${summary.criticalCount} · Overall Completion: ${summary.overallPct}% · Status Date: ${today}`,
      columns: [
        { label: 'ID' },
        { label: 'Task Name' },
        { label: 'Start Date' },
        { label: 'End Date' },
        { label: 'Duration', align: 'right' },
        { label: 'Dependencies' },
        { label: '% Done', align: 'right' },
        { label: 'Path Status' },
      ],
      rows: computed.map((t) => [
        t.id,
        t.name,
        t.startDate,
        t.endDate,
        unitScale === 'weeks' ? `${(t.durationDays / 7).toFixed(1)} wk` : `${t.durationDays} d`,
        t.dependencies.join(', ') || '—',
        `${t.percentCompleted}%`,
        t.percentCompleted >= 100 ? 'Completed' : t.isCritical ? 'Critical Path' : `Float ${t.floatDays}d`,
      ]),
    });
  };

  const chartHeight = Math.max(320, computed.length * 42 + 64);

  return (
    <section className={`${cardClass} p-5 space-y-5`}>
      {/* Header + Action Controls */}
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[var(--accent)]" />
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Horizontal Stacked Bar Chart (Gantt Schedule &amp; Critical Path)
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            CPM-calculated construction schedule plotting activity duration on X-axis ·{' '}
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">Green = Completed</span> ·{' '}
            <span className="font-semibold text-rose-600 dark:text-rose-400">Red = Critical Path</span> ·{' '}
            <span className="font-semibold text-amber-600 dark:text-amber-400">Dashed Line = Today ({shortDate(today)})</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
            {(['days', 'weeks'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setUnitScale(mode)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer ${
                  unitScale === mode
                    ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <button type="button" onClick={() => setAddModalOpen(true)} className={btnPrimaryClass}>
            <Plus className="w-3.5 h-3.5" />
            Add Activity
          </button>
          <button
            type="button"
            onClick={() => handleSelectProjectType(projectType)}
            className={btnSecondaryClass}
            title="Reset to template schedule"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
          <button type="button" onClick={handleExportCsv} className={btnSecondaryClass}>
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button type="button" onClick={handleExportPdf} className={btnSecondaryClass}>
            <FileDown className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            PDF
          </button>
        </div>
      </div>

      {/* Config Strip: Project Type, ERP Project Link, Start/End Dates, KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60">
        <Field label="Project Type">
          <select
            value={projectType}
            onChange={(e) => handleSelectProjectType(e.target.value as ProjectScheduleType)}
            className={inputClass}
          >
            {(Object.keys(SCHEDULE_PRESETS) as ProjectScheduleType[]).map((pt) => (
              <option key={pt} value={pt}>
                {pt}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Link Active ERP Project">
          <select
            value={linkedProjectCode}
            onChange={(e) => handleLinkErpProject(e.target.value)}
            className={inputClass}
          >
            <option value="">Standalone Template</option>
            {projects.map((p) => (
              <option key={p.id || p.projectCode} value={p.projectCode}>
                {p.projectCode} — {p.name.slice(0, 22)}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Project Start Date">
          <input
            type="date"
            value={projectStartDate}
            onChange={(e) => setProjectStartDate(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label="Target End Date">
          <input
            type="date"
            value={targetEndDate}
            onChange={(e) => setTargetEndDate(e.target.value)}
            className={inputClass}
          />
        </Field>

        <div className="flex flex-col justify-center px-3 py-2 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)]">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            CPM Forecast Finish
          </div>
          <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
            {projectEndIso}
          </div>
          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
            {totalDays}d ({(totalDays / 7).toFixed(1)} wk) · {summary.overallPct}% done
          </div>
        </div>
      </div>

      {/* Color Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-3 rounded-xs bg-[#16a34a] inline-block" />
            Completed Work ({summary.completedCount}/{computed.length} done)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-3 rounded-xs bg-[#dc2626] inline-block" />
            Critical Path Remaining ({summary.criticalCount} critical tasks)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-3 h-3 rounded-xs bg-[#3b82f6] inline-block" />
            Non-Critical Remaining
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="w-4 border-t-2 border-dashed border-amber-500 inline-block" />
            Today Status Line ({shortDate(today)})
          </span>
        </div>
        <div className="text-[11px] font-mono text-slate-500 tabular-nums flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5" />
          Day {todayOffsetDays >= 0 ? todayOffsetDays : 0} of {totalDays}
        </div>
      </div>

      {/* Horizontal Stacked Bar Chart (Gantt Style) */}
      <div className="w-full rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] p-3" style={{ height: chartHeight }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={computed}
            layout="vertical"
            margin={{ top: 24, right: 24, left: 10, bottom: 8 }}
            barSize={20}
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148,163,184,0.22)" />
            <XAxis
              type="number"
              domain={[0, maxAxisVal]}
              tick={{ fontSize: 11, fill: '#64748b' }}
              tickFormatter={(val: number) =>
                unitScale === 'weeks'
                  ? `Wk ${Math.round(val)}`
                  : shortDate(addDaysIso(projectStartDate, Math.round(val)))
              }
            />
            <YAxis
              type="category"
              dataKey="label"
              width={210}
              tick={{ fontSize: 11, fill: '#475569' }}
              interval={0}
            />
            <Tooltip
              cursor={{ fill: 'rgba(148, 163, 184, 0.10)' }}
              content={({ active, payload }) => {
                if (!active || !payload || !payload.length) return null;
                const item = payload[0].payload as ComputedGanttTask;
                return (
                  <div className="rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-lg p-3 text-xs space-y-1.5 max-w-xs">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.id} · {item.name}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                      <span>Start: {item.startDate}</span>
                      <span>End: {item.endDate}</span>
                      <span>
                        Duration: {item.durationDays}d ({(item.durationDays / 7).toFixed(1)}w)
                      </span>
                      <span>Completed: {item.percentCompleted}%</span>
                      <span>Deps: {item.dependencies.join(', ') || 'None'}</span>
                      <span>Float: {item.floatDays}d</span>
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        item.percentCompleted >= 100
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.isCritical
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      {item.percentCompleted >= 100
                        ? 'Status: Completed'
                        : item.isCritical
                        ? 'Status: Critical Path Activity (Zero Float)'
                        : `Status: Non-Critical (${item.floatDays}d slack)`}
                    </div>
                  </div>
                );
              }}
            />

            {/* Transparent offset bar positions each activity at its Start Date */}
            <Bar dataKey="chartOffset" stackId="gantt" fill="transparent" isAnimationActive={false} />
            {/* Completed work in Green */}
            <Bar dataKey="chartCompleted" stackId="gantt" fill="#16a34a" radius={[3, 0, 0, 3]} />
            {/* Critical Path remaining duration in Red */}
            <Bar dataKey="chartRemainingCritical" stackId="gantt" fill="#dc2626" radius={[0, 3, 3, 0]} />
            {/* Non-Critical remaining duration in Blue */}
            <Bar dataKey="chartRemainingNormal" stackId="gantt" fill="#3b82f6" radius={[0, 3, 3, 0]} />

            {/* Today's Status Vertical Reference Line */}
            {todayOffsetChart >= 0 && todayOffsetChart <= maxAxisVal && (
              <ReferenceLine
                x={todayOffsetChart}
                stroke="#f59e0b"
                strokeWidth={2}
                strokeDasharray="4 4"
                label={{
                  value: `Today (${shortDate(today)})`,
                  position: 'top',
                  fill: '#d97706',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
            )}
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Editable Schedule Table with Task Name, Start Date, Duration, Dependencies, % Completed */}
      <div className="overflow-x-auto rounded-xl border border-[var(--app-border)]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-slate-500 dark:text-slate-400">
              <th className="px-3 py-2.5 font-semibold w-12">ID</th>
              <th className="px-3 py-2.5 font-semibold min-w-[210px]">Task Name</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Start Date</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">End Date</th>
              <th className="px-3 py-2.5 font-semibold text-right whitespace-nowrap">
                Duration ({unitScale === 'weeks' ? 'Wks' : 'Days'})
              </th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Dependencies</th>
              <th className="px-3 py-2.5 font-semibold min-w-[140px]">% Completed</th>
              <th className="px-3 py-2.5 font-semibold whitespace-nowrap">Path Status</th>
              <th className="px-3 py-2.5 font-semibold w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--app-border)]/70">
            {computed.map((task) => (
              <tr key={task.id} className="hover:bg-[var(--app-surface-muted)]/60 transition-colors">
                <td className="px-3 py-2 font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {task.id}
                </td>
                <td className="px-3 py-2">
                  <input
                    type="text"
                    value={task.name}
                    onChange={(e) => updateTaskField(task.id, { name: e.target.value })}
                    aria-label={`Task name for ${task.id}`}
                    className="w-full bg-transparent text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[var(--accent)] rounded px-1.5 py-0.5"
                  />
                </td>
                <td className="px-3 py-2 font-mono tabular-nums whitespace-nowrap">
                  {task.dependencies.length === 0 ? (
                    <input
                      type="date"
                      value={task.startDate}
                      onChange={(e) => updateTaskStartDate(task.id, e.target.value)}
                      aria-label={`Start date for ${task.id}`}
                      className="bg-transparent text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-1 focus:ring-[var(--accent)] rounded px-1"
                    />
                  ) : (
                    <span className="text-slate-600 dark:text-slate-400" title="Auto-computed from predecessor finish">
                      {task.startDate}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                  {task.endDate}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">
                  <div className="inline-flex items-center justify-end gap-1">
                    <input
                      type="number"
                      min={1}
                      max={730}
                      value={task.durationDays}
                      onChange={(e) =>
                        updateTaskField(task.id, { durationDays: Math.max(1, Number(e.target.value) || 1) })
                      }
                      aria-label={`Duration in days for ${task.id}`}
                      className="w-14 text-right px-1.5 py-0.5 rounded border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-mono"
                    />
                    <span className="text-[11px] text-slate-400">
                      {unitScale === 'weeks' ? `(${(task.durationDays / 7).toFixed(1)}w)` : 'd'}
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2 font-mono">
                  <input
                    type="text"
                    value={task.dependencies.join(', ')}
                    onChange={(e) => {
                      const parsed = e.target.value
                        .split(/[,;\s]+/)
                        .map((s) => s.trim().toUpperCase())
                        .filter((s) => s && s !== task.id);
                      updateTaskField(task.id, { dependencies: parsed });
                    }}
                    placeholder="None"
                    aria-label={`Dependencies for ${task.id}`}
                    className="w-24 px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--app-border)] focus:border-[var(--accent)] bg-transparent text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none"
                  />
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={task.percentCompleted}
                      onChange={(e) =>
                        updateTaskField(task.id, { percentCompleted: Number(e.target.value) })
                      }
                      aria-label={`Percent completed for ${task.id}`}
                      className="w-20 accent-emerald-600 cursor-pointer"
                    />
                    <span className="font-mono tabular-nums font-semibold w-9 text-right text-slate-800 dark:text-slate-200">
                      {task.percentCompleted}%
                    </span>
                  </div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap font-semibold">
                  {task.percentCompleted >= 100 ? (
                    <span className="text-emerald-700 dark:text-emerald-400">Completed</span>
                  ) : task.isCritical ? (
                    <span className="text-rose-600 dark:text-rose-400">Critical Path</span>
                  ) : (
                    <span className="text-blue-600 dark:text-blue-400 font-normal">
                      Normal (+{task.floatDays}d)
                    </span>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    aria-label={`Delete task ${task.id}`}
                    onClick={() => deleteTask(task.id)}
                    className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add Activity Modal */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Schedule Activity"
        subtitle="New activities automatically recalculate the Critical Path and update the Gantt chart."
      >
        <form onSubmit={handleAddTask} className="space-y-4">
          <Field label="Task / Activity Name" required>
            <input
              required
              value={newTask.name}
              onChange={(e) => setNewTask((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g., Waterproofing & Terrace Screed"
              className={inputClass}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (Days)" required>
              <input
                type="number"
                min={1}
                max={730}
                required
                value={newTask.durationDays}
                onChange={(e) =>
                  setNewTask((f) => ({ ...f, durationDays: Math.max(1, Number(e.target.value) || 1) }))
                }
                className={inputClass}
              />
            </Field>
            <Field label="% Completed">
              <input
                type="number"
                min={0}
                max={100}
                value={newTask.percentCompleted}
                onChange={(e) =>
                  setNewTask((f) => ({
                    ...f,
                    percentCompleted: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Dependencies (Task IDs)" hint="Comma-separated, e.g., T4, T5">
              <input
                value={newTask.dependenciesText}
                onChange={(e) => setNewTask((f) => ({ ...f, dependenciesText: e.target.value }))}
                placeholder="T5, T6"
                className={inputClass}
              />
            </Field>
            <Field label="Start Offset (Days)" hint="Used if no dependencies">
              <input
                type="number"
                min={0}
                value={newTask.manualStartOffset}
                onChange={(e) =>
                  setNewTask((f) => ({ ...f, manualStartOffset: Math.max(0, Number(e.target.value) || 0) }))
                }
                className={inputClass}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button type="button" onClick={() => setAddModalOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              Add to Gantt Chart
            </button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
