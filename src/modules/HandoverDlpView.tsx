import React, { useMemo } from 'react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { cardClass } from '../components/Field';
import { daysUntil, formatINR, statusTextClass } from '../lib/format';

interface HandoverDlpViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
}

export function HandoverDlpView({ data, uid, makerName, canHoApprove, sectorFilter, onRefresh }: HandoverDlpViewProps) {
  const dlpProjects = useMemo(
    () =>
      data.projects.filter(
        (p) =>
          (p.status === 'DLP' || p.status === 'Handed Over' || p.progressPercent >= 90) &&
          (sectorFilter === 'ALL' || p.sector === sectorFilter)
      ),
    [data.projects, sectorFilter]
  );

  const milestones = useMemo(
    () => data.operations.filter((o) => o.module === 'dlp'),
    [data.operations]
  );

  const panel = (
    <div className={`${cardClass} p-5 space-y-4`}>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Retention Money &amp; Performance BG Release Tracker
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Tracks 6-month / 1-year / 3-year Defect Liability Period (DLP) eligibility and completion certificate archive
        </p>
      </div>
      {dlpProjects.length === 0 && milestones.length === 0 ? (
        <p className="text-xs text-slate-500 py-4">
          No projects currently in DLP or handover stage.
        </p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {dlpProjects.map((p) => {
            const retentionAmt = ((p.contractValue || 0) * (p.retentionPercent ?? 5)) / 100;
            return (
              <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {p.name}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    {p.projectCode} · {p.client} · DLP: {p.dlpMonths ?? 12} months
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-semibold tabular-nums">
                    {formatINR(retentionAmt)}
                  </div>
                  <div className={`text-xs font-medium ${statusTextClass(p.status)}`}>
                    Retention ({p.retentionPercent ?? 5}%) · {p.status}
                  </div>
                </div>
              </div>
            );
          })}
          {milestones.map((m) => {
            const d = daysUntil(m.date);
            return (
              <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {m.title}
                  </div>
                  <div className="text-xs text-slate-500 font-mono">
                    {m.refNo} · Target: {m.date || '—'}
                    {d !== null ? ` (${d < 0 ? 'Overdue' : `${d} days left`})` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-mono font-semibold tabular-nums">
                    {formatINR(m.amount || 0)}
                  </div>
                  <div className={`text-xs font-medium ${statusTextClass(m.status)}`}>
                    {m.status}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <ModuleWorkbench
      module="dlp"
      heading="Handover, Completion Certificates & DLP Closure"
      description="Archive completion certificates, as-built drawings, NOCs, and automated 6m / 1y / 3y DLP release milestones"
      subTypes={['Completion Certificate', 'As-Built Drawing', 'Final Snag NOC', 'DLP Milestone', 'Retention / BG Release']}
      data={data}
      uid={uid}
      makerName={makerName}
      canHoApprove={canHoApprove}
      sectorFilter={sectorFilter}
      onRefresh={onRefresh}
      exportName="singo-handover-dlp"
      partyLabel="Issuing Authority / Client"
      topContent={panel}
    />
  );
}
