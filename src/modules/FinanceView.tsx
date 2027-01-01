import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Building2, Landmark, ReceiptIndianRupee, TrendingUp } from 'lucide-react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { WoPnlPanel } from '../components/WoPnlPanel';
import { SiteExpensesPanel } from '../components/SiteExpensesPanel';
import { FixedAssetsPanel } from '../components/FixedAssetsPanel';
import { NotificationTone } from '../components/NotificationFooterDock';
import { cardClass } from '../components/Field';
import { formatINR } from '../lib/format';

interface FinanceViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  isAdmin: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  onToast?: (
    message: string,
    tone?: NotificationTone,
    options?: { title?: string; durationMs?: number }
  ) => void;
}

type FinanceTab = 'wo-pnl' | 'site-expenses' | 'fixed-assets' | 'vouchers';

export function FinanceView({
  data,
  uid,
  makerName,
  canHoApprove,
  isAdmin,
  sectorFilter,
  onRefresh,
  onToast,
}: FinanceViewProps) {
  const [activeTab, setActiveTab] = useState<FinanceTab>('wo-pnl');
  const [focusedWoId, setFocusedWoId] = useState<string>('ALL');
  const [openCreateExpenseForWo, setOpenCreateExpenseForWo] = useState<string | null>(null);

  const projects = useMemo(
    () => data.projects.filter((p) => sectorFilter === 'ALL' || p.sector === sectorFilter),
    [data.projects, sectorFilter]
  );

  const pnlChart = useMemo(
    () =>
      projects.map((p) => {
        const margin = (p.contractValue || 0) - (p.budgetCost || 0);
        return {
          code: p.projectCode,
          Contract: Number(((p.contractValue || 0) / 1e7).toFixed(2)),
          Budget: Number(((p.budgetCost || 0) / 1e7).toFixed(2)),
          Actual: Number(((p.actualCost || 0) / 1e7).toFixed(2)),
          Margin: Number((margin / 1e7).toFixed(2)),
        };
      }),
    [projects]
  );

  const cashFlowSeries = useMemo(() => {
    const baseInflow = Math.max(
      1.8,
      Number((projects.reduce((s, p) => s + (p.contractValue || 0), 0) / 1e7 / 10).toFixed(2))
    );
    const baseOutflow = Number((baseInflow * 0.78).toFixed(2));
    return [
      { month: 'Jan', Inflow: baseInflow, Outflow: baseOutflow },
      { month: 'Feb', Inflow: Number((baseInflow * 1.12).toFixed(2)), Outflow: Number((baseOutflow * 0.96).toFixed(2)) },
      { month: 'Mar', Inflow: Number((baseInflow * 1.38).toFixed(2)), Outflow: Number((baseOutflow * 1.15).toFixed(2)) },
      { month: 'Apr', Inflow: Number((baseInflow * 0.95).toFixed(2)), Outflow: Number((baseOutflow * 0.88).toFixed(2)) },
      { month: 'May', Inflow: Number((baseInflow * 1.18).toFixed(2)), Outflow: Number((baseOutflow * 1.02).toFixed(2)) },
      { month: 'Jun', Inflow: Number((baseInflow * 1.26).toFixed(2)), Outflow: Number((baseOutflow * 1.04).toFixed(2)) },
    ];
  }, [projects]);

  const totals = useMemo(() => {
    const revenue = projects.reduce((s, p) => s + (p.contractValue || 0), 0);
    const budget = projects.reduce((s, p) => s + (p.budgetCost || 0), 0);
    const actual = projects.reduce((s, p) => s + (p.actualCost || 0), 0);
    return { revenue, budget, actual, estMargin: revenue - budget };
  }, [projects]);

  const handleAddSiteExpenseForWo = (projectId: string) => {
    setFocusedWoId(projectId);
    setOpenCreateExpenseForWo(projectId);
    setActiveTab('site-expenses');
  };

  const handleViewSiteExpensesForWo = (projectId: string) => {
    setFocusedWoId(projectId);
    setActiveTab('site-expenses');
  };

  const tabs: {
    id: FinanceTab;
    label: string;
    count?: number;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'wo-pnl',
      label: 'WO-Wise Profit & Loss',
      count: projects.length,
      icon: TrendingUp,
    },
    {
      id: 'site-expenses',
      label: 'WO Site Expenses',
      count: data.siteExpenses.length,
      icon: ReceiptIndianRupee,
    },
    {
      id: 'fixed-assets',
      label: 'Fixed Assets (Land & Buildings)',
      count: data.fixedAssets.length,
      icon: Building2,
    },
    {
      id: 'vouchers',
      label: 'Finance Vouchers & GST/TDS',
      icon: Landmark,
    },
  ];

  const legacyCharts = (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Contract Value</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums">{formatINR(totals.revenue, true)}</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Estimated Cost</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums">{formatINR(totals.budget, true)}</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Actual Spent</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums">{formatINR(totals.actual, true)}</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Est. Gross Margin</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(totals.estMargin, true)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className={`${cardClass} p-5`}>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Site-Wise Job Costing Budget vs. Actual (₹ Cr)
          </h3>
          {pnlChart.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pnlChart} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v: unknown) => `₹${Number(v).toFixed(2)} Cr`} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Contract" fill="#0f172a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Budget" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Actual" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Add projects in Module C to view site-wise job costing.
            </div>
          )}
        </div>

        <div className={`${cardClass} p-5`}>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            6-Month Cash Flow Forecast (RA Inflow vs. Outflow, ₹ Cr)
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={cashFlowSeries} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip formatter={(v: unknown) => `₹${Number(v).toFixed(2)} Cr`} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Area type="monotone" dataKey="Inflow" stroke="#16a34a" fill="#16a34a" fillOpacity={0.12} />
                <Area type="monotone" dataKey="Outflow" stroke="#e11d48" fill="#e11d48" fillOpacity={0.12} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Module Header & Segmented Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Finance, WO Profit &amp; Loss, Site Expenses &amp; Fixed Assets
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Live Work Order-wise Profit &amp; Loss statements, site expense vouchers, corporate Land &amp; Buildings register, and GST/TDS compliance
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'wo-pnl' && (
        <WoPnlPanel
          data={data}
          sectorFilter={sectorFilter}
          onAddSiteExpenseForWo={handleAddSiteExpenseForWo}
          onViewSiteExpensesForWo={handleViewSiteExpensesForWo}
        />
      )}

      {activeTab === 'site-expenses' && (
        <SiteExpensesPanel
          data={data}
          uid={uid}
          makerName={makerName}
          canHoApprove={canHoApprove}
          isAdmin={isAdmin}
          sectorFilter={sectorFilter}
          initialProjectId={focusedWoId}
          openCreateForProjectId={openCreateExpenseForWo}
          onConsumedOpenCreate={() => setOpenCreateExpenseForWo(null)}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      )}

      {activeTab === 'fixed-assets' && (
        <FixedAssetsPanel
          data={data}
          uid={uid}
          makerName={makerName}
          canHoApprove={canHoApprove}
          isAdmin={isAdmin}
          onRefresh={onRefresh}
          onToast={onToast}
        />
      )}

      {activeTab === 'vouchers' && (
        <ModuleWorkbench
          module="finance"
          heading="Finance Vouchers, GST/TDS & Cash Flow"
          description="Expense vouchers (receipt required), payment vouchers (receipt + ref no. required), GSTR-1/2B reconciliation, e-Way bills, and working capital"
          subTypes={[
            'Expense Voucher',
            'Payment Voucher',
            'Job Cost Entry',
            'GST/TDS Filing',
            'e-Way Bill',
            'Cash Flow Forecast',
            'Audit Note',
          ]}
          data={data}
          uid={uid}
          makerName={makerName}
          canHoApprove={canHoApprove}
          sectorFilter={sectorFilter}
          onRefresh={onRefresh}
          exportName="singo-finance-compliance"
          partyLabel="Tax Authority / Vendor"
          topContent={legacyCharts}
        />
      )}
    </div>
  );
}
