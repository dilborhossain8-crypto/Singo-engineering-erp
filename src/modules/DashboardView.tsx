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
import {
  Archive,
  ArrowRight,
  Database,
  FilePenLine,
  FolderArchive,
  GitBranch,
  Landmark,
  ReceiptText,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { ActiveUserPresence, ErpDataState, RouteId, SectorFilter } from '../lib/types';
import { daysUntil, formatINR, statusTextClass } from '../lib/format';
import { computeExpiryAlert } from '../lib/docFileStore';
import {
  computeCcInterest,
  computeCcRenewalAlert,
  computeTermLoanEmiAlert,
} from '../lib/loanCalculations';
import { computeFixedAssetValuation, computeWoPnl } from '../lib/woPnlAnalytics';
import { btnPrimaryClass, btnSecondaryClass, cardClass } from '../components/Field';

interface DashboardViewProps {
  data: ErpDataState;
  activeNonAdminUsers: ActiveUserPresence[];
  sectorFilter: SectorFilter;
  onNavigate: (route: RouteId) => void;
  onOpenLetter: (letterId: string) => void;
  onLoadSampleData: () => Promise<void>;
  seeding: boolean;
}

type ChartView = 'costing' | 'cashflow' | 'debt';
type RailTab = 'approvals' | 'letters' | 'staff';

export function DashboardView({
  data,
  activeNonAdminUsers,
  sectorFilter,
  onNavigate,
  onOpenLetter,
  onLoadSampleData,
  seeding,
}: DashboardViewProps) {
  const [chartView, setChartView] = useState<ChartView>('costing');
  const [railTab, setRailTab] = useState<RailTab>('approvals');

  const projects = useMemo(
    () => data.projects.filter((p) => sectorFilter === 'ALL' || p.sector === sectorFilter),
    [data.projects, sectorFilter]
  );

  const tenders = useMemo(
    () => data.tenders.filter((t) => sectorFilter === 'ALL' || t.sector === sectorFilter),
    [data.tenders, sectorFilter]
  );

  const ops = useMemo(
    () =>
      data.operations.filter(
        (o) => sectorFilter === 'ALL' || !o.sector || o.sector === 'BOTH' || o.sector === sectorFilter
      ),
    [data.operations, sectorFilter]
  );

  const isEmpty =
    data.companies.length === 0 &&
    data.projects.length === 0 &&
    data.tenders.length === 0 &&
    data.operations.length === 0;

  const totalRecordCount =
    data.companies.length +
    data.masterItems.length +
    data.tenders.length +
    data.projects.length +
    data.operations.length +
    data.approvals.length +
    data.letters.length +
    data.documents.length +
    data.vendors.length +
    data.vendorDocuments.length +
    data.vendorWorkOrders.length +
    data.vendorBills.length +
    data.vendorEvaluations.length +
    data.salesEntries.length +
    data.gstBills.length +
    data.bankAccounts.length +
    data.bankTransactions.length +
    data.termLoans.length +
    data.ccLoans.length +
    data.siteExpenses.length +
    data.fixedAssets.length;

  const woPnl = useMemo(() => computeWoPnl(data, sectorFilter), [data, sectorFilter]);

  const assetTotals = useMemo(() => {
    const active = data.fixedAssets.filter((a) => a.ownershipStatus !== 'Disposed');
    const marketValue = active.reduce(
      (sum, a) => sum + computeFixedAssetValuation(a).currentMarketValue,
      0
    );
    const landBuildings = active.filter((a) =>
      ['Land', 'Building', 'Land & Building'].includes(a.assetCategory)
    );
    const landBuildingsValue = landBuildings.reduce(
      (sum, a) => sum + computeFixedAssetValuation(a).currentMarketValue,
      0
    );
    return {
      count: active.length,
      marketValue,
      landBuildingsCount: landBuildings.length,
      landBuildingsValue,
    };
  }, [data.fixedAssets]);

  const totals = useMemo(() => {
    const orderBook = projects.reduce((s, p) => s + (p.contractValue || 0), 0);
    const budget = projects.reduce((s, p) => s + (p.budgetCost || 0), 0);
    const actual = projects.reduce((s, p) => s + (p.actualCost || 0), 0);
    const committed = projects.reduce((s, p) => s + (p.committedCost || 0), 0);
    const tenderVal = tenders
      .filter((t) => !['Lost', 'Archived'].includes(t.status))
      .reduce((s, t) => s + (t.estimatedValue || 0), 0);
    const emdLocked = tenders.reduce((s, t) => s + (t.emdAmount || 0), 0);
    const pendingApr = data.approvals.filter(
      (a) => a.stage === 'Maker' || a.stage === 'Checker'
    ).length;
    const govVal = projects
      .filter((p) => p.sector === 'GOV')
      .reduce((s, p) => s + (p.contractValue || 0), 0);
    const pvtVal = projects
      .filter((p) => p.sector === 'PRIVATE')
      .reduce((s, p) => s + (p.contractValue || 0), 0);
    const approvedLetters = data.letters.filter((l) => l.hoStatus === 'Approved').length;

    // Treasury & Debt KPIs
    const activeBankAccounts = data.bankAccounts.filter((b) => b.status !== 'Closed');
    const bankLiquidity = activeBankAccounts.reduce((s, b) => s + (b.currentBalance || 0), 0);
    const bankCredits = data.bankTransactions.reduce((s, t) => s + (t.credit || 0), 0);
    const bankDebits = data.bankTransactions.reduce((s, t) => s + (t.debit || 0), 0);

    const activeTermLoans = data.termLoans.filter((l) => l.status === 'Active' || l.status === 'Overdue');
    const termLoanOutstanding = activeTermLoans.reduce((s, l) => s + (l.principalOutstanding || 0), 0);
    const monthlyEmi = activeTermLoans.reduce((s, l) => s + (l.emiAmount || 0), 0);

    const activeCc = data.ccLoans.filter((c) => c.status !== 'Closed');
    const ccEffectiveLimit = activeCc.reduce(
      (s, c) => s + Math.min(c.sanctionedLimit || 0, c.drawingPower || c.sanctionedLimit || 0),
      0
    );
    const ccUtilized = activeCc.reduce((s, c) => s + (c.utilizedAmount || 0), 0);
    const ccAvailable = Math.max(0, ccEffectiveLimit - ccUtilized);
    const ccMonthlyInterest = activeCc.reduce((s, c) => {
      const calc = computeCcInterest({
        sanctionedLimit: c.sanctionedLimit,
        drawingPower: c.drawingPower,
        utilizedAmount: c.utilizedAmount,
        interestRatePa: c.interestRatePa,
        penalInterestRatePa: c.penalInterestRatePa,
        days: 30,
        compoundingBasis: c.compoundingBasis,
      });
      return s + calc.monthlyProjectedInterest;
    }, 0);

    const gstBilledTotal = data.gstBills.reduce((s, g) => s + (g.grandTotal || 0), 0);
    const salesTotal = data.salesEntries.reduce((s, e) => s + (e.grandTotal || 0), 0);

    return {
      orderBook,
      budget,
      actual,
      committed,
      tenderVal,
      emdLocked,
      pendingApr,
      govVal,
      pvtVal,
      approvedLetters,
      activeBankAccountsCount: activeBankAccounts.length,
      bankLiquidity,
      bankCredits,
      bankDebits,
      termLoanOutstanding,
      monthlyEmi,
      activeTermLoansCount: activeTermLoans.length,
      ccEffectiveLimit,
      ccUtilized,
      ccAvailable,
      ccMonthlyInterest,
      activeCcCount: activeCc.length,
      gstBilledTotal,
      salesTotal,
    };
  }, [
    projects,
    tenders,
    data.approvals,
    data.letters,
    data.bankAccounts,
    data.bankTransactions,
    data.termLoans,
    data.ccLoans,
    data.gstBills,
    data.salesEntries,
  ]);

  // Chart 1: Site-Wise Job Costing
  const costingChartData = useMemo(
    () =>
      projects.slice(0, 6).map((p) => ({
        code: p.projectCode,
        Budget: Number(((p.budgetCost || 0) / 1e7).toFixed(2)),
        Committed: Number(((p.committedCost || 0) / 1e7).toFixed(2)),
        Actual: Number(((p.actualCost || 0) / 1e7).toFixed(2)),
      })),
    [projects]
  );

  // Chart 2: Bank Statement Cashflow by Date/Month (₹ Lakhs)
  const cashflowChartData = useMemo(() => {
    const map = new Map<string, { label: string; Inflow: number; Outflow: number }>();
    [...data.bankTransactions]
      .sort((a, b) => a.txnDate.localeCompare(b.txnDate))
      .forEach((t) => {
        const key = t.txnDate.slice(0, 10);
        const cur = map.get(key) || { label: key.slice(5), Inflow: 0, Outflow: 0 };
        cur.Inflow += (t.credit || 0) / 1e5;
        cur.Outflow += (t.debit || 0) / 1e5;
        map.set(key, cur);
      });
    return Array.from(map.values())
      .slice(-10)
      .map((r) => ({
        ...r,
        Inflow: Number(r.Inflow.toFixed(2)),
        Outflow: Number(r.Outflow.toFixed(2)),
      }));
  }, [data.bankTransactions]);

  // Chart 3: Loan & CC Facility Exposure (₹ Lakhs)
  const debtChartData = useMemo(() => {
    const rows: { name: string; Utilized: number; LimitOrSanctioned: number }[] = [];
    data.ccLoans.slice(0, 4).forEach((c) => {
      rows.push({
        name: `CC: ${c.bankName.slice(0, 12)}`,
        Utilized: Number(((c.utilizedAmount || 0) / 1e5).toFixed(2)),
        LimitOrSanctioned: Number(((c.drawingPower || c.sanctionedLimit || 0) / 1e5).toFixed(2)),
      });
    });
    data.termLoans.slice(0, 4).forEach((l) => {
      rows.push({
        name: `TL: ${l.lenderName.slice(0, 12)}`,
        Utilized: Number(((l.principalOutstanding || 0) / 1e5).toFixed(2)),
        LimitOrSanctioned: Number(((l.sanctionedAmount || 0) / 1e5).toFixed(2)),
      });
    });
    return rows;
  }, [data.ccLoans, data.termLoans]);

  const docExpiryAlerts = useMemo(() => {
    return data.documents
      .filter((d) => d.status !== 'Archived' && d.expiryDate)
      .map((d) => ({ doc: d, alert: computeExpiryAlert(d.expiryDate, d.alertDaysBefore) }))
      .filter(
        ({ alert }) =>
          alert.level === 'expired' ||
          alert.level === 'critical' ||
          alert.level === 'soon' ||
          alert.level === 'watch'
      )
      .sort((a, b) => (a.alert.daysLeft ?? 9999) - (b.alert.daysLeft ?? 9999));
  }, [data.documents]);

  const alerts = useMemo(() => {
    const list: { title: string; meta: string; route: RouteId; severity: 'warn' | 'crit' }[] = [];

    // 1. CC Renewal Alerts
    data.ccLoans
      .filter((c) => c.status !== 'Closed')
      .forEach((c) => {
        const alert = computeCcRenewalAlert(c);
        if (alert.level === 'expired' || alert.level === 'critical' || alert.level === 'soon') {
          list.push({
            title: `CC Renewal · ${c.bankName}`,
            meta: `${alert.label} · A/c ${c.accountNo} · Due ${c.renewalDueDate}`,
            route: 'banking',
            severity: alert.level === 'expired' || alert.level === 'critical' ? 'crit' : 'warn',
          });
        }
      });

    // 2. Term Loan EMI Due / Overdue
    data.termLoans
      .filter((l) => l.status === 'Active' || l.status === 'Overdue')
      .forEach((l) => {
        const emiAlert = computeTermLoanEmiAlert(l);
        if (emiAlert.isDueSoon) {
          list.push({
            title: `Term Loan EMI · ${l.lenderName}`,
            meta: `${emiAlert.label} · ${formatINR(l.emiAmount)} · Due ${l.nextEmiDate}`,
            route: 'banking',
            severity: emiAlert.isOverdue ? 'crit' : 'warn',
          });
        }
      });

    // 3. Document / Enlistment Expiries
    docExpiryAlerts.forEach(({ doc, alert }) => {
      list.push({
        title: `${doc.vaultType === 'Enlistment' ? 'Enlistment' : 'Document'}: ${doc.title}`,
        meta: `${alert.label} · ${doc.enlistmentDepartment || doc.issuingAuthority || doc.financialYear || doc.category}`,
        route: 'documents',
        severity: alert.level === 'expired' || alert.level === 'critical' ? 'crit' : 'warn',
      });
    });

    // 4. Tender BG Expiries
    tenders.forEach((t) => {
      const days = daysUntil(t.bgExpiry);
      if (days !== null && days <= 90) {
        list.push({
          title: `${t.bgType || 'BG'} expiry · ${t.tenderNo}`,
          meta: `${days < 0 ? 'Expired' : `${days} days left`} · ${t.bgExpiry}`,
          route: 'tenders',
          severity: days <= 30 ? 'crit' : 'warn',
        });
      }
    });

    // 5. Flagged Operations
    ops
      .filter((o) => o.status === 'Flagged')
      .forEach((o) => {
        list.push({
          title: `${o.subType}: ${o.title}`,
          meta: `${o.refNo} · ${o.projectCode || 'Site'}`,
          route:
            o.module === 'procurement'
              ? 'procurement'
              : o.module === 'inventory'
              ? 'inventory'
              : 'qaqc',
          severity: 'crit',
        });
      });

    return list.slice(0, 8);
  }, [data.ccLoans, data.termLoans, docExpiryAlerts, tenders, ops]);

  const govShare =
    totals.govVal + totals.pvtVal > 0
      ? Math.round((totals.govVal / (totals.govVal + totals.pvtVal)) * 100)
      : 0;

  const ccUtilPercent =
    totals.ccEffectiveLimit > 0
      ? Math.min(100, Math.round((totals.ccUtilized / totals.ccEffectiveLimit) * 100))
      : 0;

  const costBurnPercent =
    totals.budget > 0 ? Math.min(100, Math.round((totals.actual / totals.budget) * 100)) : 0;

  return (
    <div className="space-y-6">
      {/* 1. Executive Architectural Command Hero */}
      <section className={`${cardClass} erp-stagger-1 p-6 erp-blueprint-grid`}>
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Singo Engineering India Pvt Ltd · Executive Operations &amp; Treasury Overview
            </div>
            <h1
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
              style={{ textWrap: 'balance' }}
            >
              {projects.length > 0
                ? `${formatINR(totals.orderBook, true)} order book across ${projects.length} active contracts`
                : 'Unified EPC operations, banking & loan governance'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {totalRecordCount.toLocaleString('en-IN')} live records · Bank liquidity{' '}
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {formatINR(totals.bankLiquidity, true)}
              </span>{' '}
              · {totals.pendingApr} pending Head Office approval
              {alerts.length > 0 ? ` · ${alerts.length} priority alerts` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('banking')}
              className={btnPrimaryClass}
            >
              <Landmark className="w-4 h-4" />
              Banking &amp; Loans
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sales-gst')}
              className={btnSecondaryClass}
            >
              <ReceiptText className="w-4 h-4" />
              Sales &amp; GST
            </button>
            <button
              type="button"
              onClick={() => onNavigate('planning')}
              className={btnSecondaryClass}
            >
              <GitBranch className="w-4 h-4" />
              Gantt Schedule
            </button>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className={btnSecondaryClass}
            >
              <FolderArchive className="w-4 h-4" />
              Docs Vault
              {docExpiryAlerts.length > 0 && (
                <span className="font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  ({docExpiryAlerts.length})
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('letters')}
              className={btnSecondaryClass}
            >
              <FilePenLine className="w-4 h-4" />
              Letterhead
            </button>
            {isEmpty && !data.loading && (
              <button
                type="button"
                onClick={onLoadSampleData}
                disabled={seeding}
                className={btnSecondaryClass}
              >
                <Database className="w-4 h-4" />
                {seeding ? 'Loading sample data…' : 'Load sample data'}
              </button>
            )}
          </div>
        </div>

        {/* Clean Dual-Progress Portfolio & Credit Bar */}
        <div className="mt-6 pt-5 border-t border-[var(--app-border)] grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Portfolio Mix · Government {govShare}% / Private {projects.length ? 100 - govShare : 0}%
              </span>
              <span className="font-mono">
                Gov {formatINR(totals.govVal, true)} · Pvt {formatINR(totals.pvtVal, true)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="erp-bar-fill h-full bg-[var(--accent)]"
                style={{ width: `${govShare}%` }}
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                CC / OD Credit Utilization · {ccUtilPercent}% drawn
              </span>
              <span className="font-mono">
                Drawn {formatINR(totals.ccUtilized, true)} / Avail {formatINR(totals.ccAvailable, true)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className={`erp-bar-fill h-full ${
                  ccUtilPercent >= 90
                    ? 'bg-rose-600'
                    : ccUtilPercent >= 75
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
                }`}
                style={{ width: `${ccUtilPercent}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Primary 4-Column Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('contracts')}
          className={`${cardClass} erp-stagger-2 erp-interactive-card p-5 text-left cursor-pointer`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">Contract Order Book</span>
            <span className="font-mono text-[11px] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]">
              {projects.length} active
            </span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(totals.orderBook, true)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Cost burn {costBurnPercent}% of budget</span>
            <span className="font-mono">{formatINR(totals.actual, true)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('banking')}
          className={`${cardClass} erp-stagger-3 erp-interactive-card p-5 text-left cursor-pointer`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">Bank Liquidity</span>
            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
              {totals.activeBankAccountsCount} accounts
            </span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(totals.bankLiquidity, true)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>In {formatINR(totals.bankCredits, true)}</span>
            <span>Out {formatINR(totals.bankDebits, true)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('banking')}
          className={`${cardClass} erp-stagger-4 erp-interactive-card p-5 text-left cursor-pointer`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">Loans &amp; CC Exposure</span>
            <span className="font-mono text-[11px] text-slate-500">
              {totals.activeTermLoansCount} TL · {totals.activeCcCount} CC
            </span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(totals.termLoanOutstanding + totals.ccUtilized, true)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>EMI {formatINR(totals.monthlyEmi)}/mo</span>
            <span>CC Int. {formatINR(totals.ccMonthlyInterest)}/mo</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sales-gst')}
          className={`${cardClass} erp-stagger-5 erp-interactive-card p-5 text-left cursor-pointer`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium">Sales, GST &amp; Approvals</span>
            <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
              {totals.pendingApr} HO pending
            </span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(totals.gstBilledTotal || totals.salesTotal || totals.tenderVal, true)}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>{data.gstBills.length} GST bills · {data.salesEntries.length} sales</span>
            <span>{tenders.length} bids</span>
          </div>
        </button>
      </div>

      {/* 3. Main Interactive Analytics + Priority Radar Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className={`${cardClass} erp-stagger-5 p-5 xl:col-span-2 flex flex-col`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {chartView === 'costing'
                  ? 'Site-Wise Job Costing (₹ Crores)'
                  : chartView === 'cashflow'
                  ? 'Bank Statement Inflow vs. Outflow (₹ Lakhs)'
                  : 'CC Limit & Term Loan Exposure (₹ Lakhs)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {chartView === 'costing'
                  ? 'Estimated budget vs. committed PO/WO cost vs. actual booked expense'
                  : chartView === 'cashflow'
                  ? 'Auto-fetched bank credits and debits across corporate accounts'
                  : 'Utilized / Principal outstanding compared against sanctioned limits'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] shrink-0">
              {(
                [
                  ['costing', 'Job Costing'],
                  ['cashflow', 'Bank Cashflow'],
                  ['debt', 'Loans & CC'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChartView(id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    chartView === id
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            {chartView === 'costing' ? (
              costingChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={costingChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip
                      formatter={(value: unknown) => [`₹${Number(value).toFixed(2)} Cr`, '']}
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '12px',
                        border: '1px solid var(--app-border)',
                        backgroundColor: 'var(--app-surface)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Budget" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Committed" fill="#334155" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Actual" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>No projects recorded yet. Load sample data or create a project in Module C.</span>
                  <button type="button" onClick={() => onNavigate('contracts')} className={btnSecondaryClass}>
                    Open Contracts
                  </button>
                </div>
              )
            ) : chartView === 'cashflow' ? (
              cashflowChartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cashflowChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip
                      formatter={(value: unknown) => [`₹${Number(value).toFixed(2)} L`, '']}
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '12px',
                        border: '1px solid var(--app-border)',
                        backgroundColor: 'var(--app-surface)',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area
                      type="monotone"
                      dataKey="Inflow"
                      stroke="#059669"
                      fill="#059669"
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="Outflow"
                      stroke="#e11d48"
                      fill="#e11d48"
                      fillOpacity={0.12}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>Upload a bank statement in Banking &amp; Loans to visualize daily inflow and outflow trends.</span>
                  <button type="button" onClick={() => onNavigate('banking')} className={btnSecondaryClass}>
                    Upload Bank Statement
                  </button>
                </div>
              )
            ) : debtChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={debtChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(value: unknown) => [`₹${Number(value).toFixed(2)} L`, '']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '12px',
                      border: '1px solid var(--app-border)',
                      backgroundColor: 'var(--app-surface)',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="LimitOrSanctioned" name="Sanctioned / DP" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="Utilized" name="Utilized / Principal" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>Add Term Loans or CC / OD facilities in Banking &amp; Loans to track exposure.</span>
                <button type="button" onClick={() => onNavigate('banking')} className={btnSecondaryClass}>
                  Manage Loans &amp; CC
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Priority Compliance, Renewal & EMI Radar */}
        <div className={`${cardClass} erp-stagger-6 p-5 flex flex-col`}>
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Priority Renewal &amp; Risk Radar
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                CC renewals, EMIs, enlistments, BGs &amp; site flags
              </p>
            </div>
            <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          {alerts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No overdue CC renewals, EMIs, expiring documents, or flagged site alerts.
            </div>
          ) : (
            <div className="divide-y divide-[var(--app-border)] flex-1">
              {alerts.map((a, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onNavigate(a.route)}
                  className="w-full py-2.5 text-left flex items-start justify-between gap-3 hover:translate-x-0.5 transition-transform duration-150 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {a.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {a.meta}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      a.severity === 'crit'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {a.severity === 'crit' ? 'Action' : 'Watch'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 4. Bottom Operational Grid: Active Contracts + Unified Governance Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className={`${cardClass} xl:col-span-2 overflow-hidden flex flex-col`}>
          <div className="px-5 py-4 border-b border-[var(--app-border)] flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Contracts Snapshot
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live execution progress and contract value across active sites
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('records')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                All Records
              </button>
              <button
                type="button"
                onClick={() => onNavigate('contracts')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
              >
                Manage all
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Project</th>
                  <th className="px-4 py-3 font-semibold">Sector</th>
                  <th className="px-4 py-3 font-semibold text-right">Value</th>
                  <th className="px-4 py-3 font-semibold text-right">Progress</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]/70 text-sm">
                {projects.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-xs text-slate-500">
                      No contracts recorded yet.
                    </td>
                  </tr>
                ) : (
                  projects.slice(0, 6).map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => onNavigate('contracts')}
                      className="erp-row-hover hover:bg-[var(--app-surface-muted)] cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                          {p.projectCode} · {p.client}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {p.sector === 'GOV' ? `Gov · ${p.departmentType || 'SOR'}` : 'Private EPC'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                        {formatINR(p.contractValue, true)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="erp-bar-fill h-full bg-[var(--accent)]"
                              style={{ width: `${Math.min(100, Math.max(0, p.progressPercent))}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs w-8">
                            {p.progressPercent}%
                          </span>
                        </div>
                      </td>
                      <td className={`px-4 py-3 text-xs font-semibold whitespace-nowrap ${statusTextClass(p.status)}`}>
                        {p.status}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Unified Governance & Team Rail (No stacked card clutter) */}
        <div className={`${cardClass} overflow-hidden flex flex-col`}>
          <div className="px-4 pt-3.5 pb-3 border-b border-[var(--app-border)] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Governance &amp; Team Pulse
              </h2>
              <button
                type="button"
                onClick={() =>
                  onNavigate(
                    railTab === 'approvals' ? 'admin' : railTab === 'letters' ? 'records' : 'admin'
                  )
                }
                className="text-xs font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
              >
                Open →
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
              {(
                [
                  ['approvals', `HO (${totals.pendingApr})`],
                  ['letters', `Letters (${data.letters.length})`],
                  ['staff', `Staff (${activeNonAdminUsers.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRailTab(id)}
                  className={`py-1.5 text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    railTab === id
                      ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--app-border)]/70 flex-1">
            {railTab === 'approvals' &&
              (data.approvals.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-slate-500">
                  No Head Office approvals queued.
                </p>
              ) : (
                data.approvals.slice(0, 6).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="w-full px-5 py-3 text-left flex items-start justify-between gap-3 hover:bg-[var(--app-surface-muted)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {a.title}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {a.docType} · {a.refNo}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatINR(a.amount, true)}
                      </div>
                      <div className={`text-[11px] font-semibold ${statusTextClass(a.stage)}`}>
                        {a.stage}
                      </div>
                    </div>
                  </button>
                ))
              ))}

            {railTab === 'letters' &&
              (data.letters.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-slate-500">
                  No official letters or board resolutions issued yet.
                </p>
              ) : (
                data.letters.slice(0, 6).map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => l.id && onOpenLetter(l.id)}
                    className="w-full px-5 py-3 text-left flex items-start justify-between gap-3 hover:bg-[var(--app-surface-muted)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {l.customTitle || l.subject}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {l.refNo} · {l.letterDate}
                      </div>
                    </div>
                    <span className={`text-[11px] font-semibold shrink-0 ${statusTextClass(l.hoStatus)}`}>
                      {l.hoStatus === 'Pending' ? 'Pending HO' : l.hoStatus}
                    </span>
                  </button>
                ))
              ))}

            {railTab === 'staff' &&
              (activeNonAdminUsers.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-slate-500 space-y-2">
                  <Users className="w-5 h-5 mx-auto text-slate-400" />
                  <p>No active staff listed yet (Super Admin excluded from staff directory).</p>
                </div>
              ) : (
                activeNonAdminUsers.slice(0, 7).map((u) => {
                  const initials = u.displayName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((s) => s[0]?.toUpperCase() || '')
                    .join('');
                  return (
                    <div
                      key={u.uid || u.id}
                      className="px-5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                          {initials || 'US'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                            {u.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {u.role}
                            {u.department ? ` · ${u.department}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        Active
                      </span>
                    </div>
                  );
                })
              ))}
          </div>
        </div>
      </div>

      {/* Live WO-Wise Profit & Loss + Fixed Assets Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className={`${cardClass} xl:col-span-2 overflow-hidden flex flex-col`}>
          <div className="px-5 py-4 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                WO-Wise Profit &amp; Loss (Live)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Net{' '}
                <span
                  className={`font-mono font-semibold ${
                    woPnl.summary.netProfitLoss >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {woPnl.summary.netProfitLoss >= 0 ? '+' : ''}
                  {formatINR(woPnl.summary.netProfitLoss, true)}
                </span>
                {' · '}Site Expenses {formatINR(woPnl.summary.totalSiteExpenses, true)} ·{' '}
                {woPnl.summary.profitableCount} Profit / {woPnl.summary.lossMakingCount} Loss
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
            >
              Open Full P&amp;L &amp; Site Expenses
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-[11px] text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5 font-semibold">Work Order</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Billed Rev.</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Site Exp.</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Total Cost</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Profit / Loss</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]/70 text-xs">
                {woPnl.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Add Work Orders &amp; Site Expenses in Finance to view live WO Profit &amp; Loss.
                    </td>
                  </tr>
                ) : (
                  woPnl.rows.slice(0, 6).map((r) => (
                    <tr
                      key={r.projectId || r.projectCode}
                      onClick={() => onNavigate('finance')}
                      className="erp-row-hover hover:bg-[var(--app-surface-muted)] cursor-pointer"
                    >
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {r.projectCode}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {r.projectName}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400 whitespace-nowrap">
                        {formatINR(r.totalRevenue, true)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatINR(r.siteExpensesTotal, true)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatINR(r.totalExpenses, true)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          r.netProfitLoss > 0.01
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : r.netProfitLoss < -0.01
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {r.netProfitLoss > 0 ? '+' : ''}
                        {formatINR(r.netProfitLoss, true)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          r.netProfitLoss > 0.01
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : r.netProfitLoss < -0.01
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {r.marginPercent > 0 ? '+' : ''}
                        {r.marginPercent.toFixed(1)}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className={`${cardClass} p-5 flex flex-col justify-between gap-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Fixed Assets (Land &amp; Buildings)
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="text-xs font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
              >
                Manage →
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Corporate land parcels, buildings, yards, machinery, and vehicles
            </p>

            <div className="mt-4 space-y-3 divide-y divide-[var(--app-border)]/70">
              <div className="pt-1 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Total Market Valuation</span>
                <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatINR(assetTotals.marketValue, true)}
                </span>
              </div>
              <div className="pt-3 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">
                  Land &amp; Buildings ({assetTotals.landBuildingsCount})
                </span>
                <span className="text-sm font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatINR(assetTotals.landBuildingsValue, true)}
                </span>
              </div>
              <div className="pt-3 flex items-baseline justify-between gap-2">
                <span className="text-xs text-slate-500">Total Registered Assets</span>
                <span className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {assetTotals.count}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('finance')}
            className={`${btnSecondaryClass} w-full justify-center text-xs`}
          >
            Open P&amp;L, Site Expenses &amp; Assets
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
