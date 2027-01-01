import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Download,
  Eye,
  FileDown,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { ErpDataState, SectorFilter } from '../lib/types';
import { computeWoPnl, WoPnlRow } from '../lib/woPnlAnalytics';
import { exportToCsv, formatDate, formatINR } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import { Modal } from './Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, inputClass } from './Field';

interface WoPnlPanelProps {
  data: ErpDataState;
  sectorFilter: SectorFilter;
  onAddSiteExpenseForWo: (projectId: string) => void;
  onViewSiteExpensesForWo: (projectId: string) => void;
}

type PnlStatusFilter = 'ALL' | 'Profit' | 'Loss' | 'Break-Even';

export function WoPnlPanel({
  data,
  sectorFilter,
  onAddSiteExpenseForWo,
  onViewSiteExpensesForWo,
}: WoPnlPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PnlStatusFilter>('ALL');
  const [selectedRow, setSelectedRow] = useState<WoPnlRow | null>(null);

  const { rows, summary } = useMemo(
    () => computeWoPnl(data, sectorFilter),
    [data, sectorFilter]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.projectCode.toLowerCase().includes(q) ||
        r.projectName.toLowerCase().includes(q) ||
        r.client.toLowerCase().includes(q) ||
        r.workOrderRef.toLowerCase().includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const chartData = useMemo(
    () =>
      filteredRows.slice(0, 10).map((r) => ({
        code: r.projectCode,
        name: r.projectName,
        Revenue: Number((r.totalRevenue / 1e5).toFixed(2)),
        Expenses: Number((r.totalExpenses / 1e5).toFixed(2)),
        NetPL: Number((r.netProfitLoss / 1e5).toFixed(2)),
      })),
    [filteredRows]
  );

  const handleExportCsv = () => {
    exportToCsv(
      'singo-wo-wise-profit-loss',
      filteredRows.map((r) => ({
        'WO / Project Code': r.projectCode,
        'Project Name': r.projectName,
        Client: r.client,
        Sector: r.sector,
        'Contract / Revised BOQ (INR)': r.contractValue,
        'WO RA Bills Revenue (INR)': r.woRaBillsRevenue,
        'Sales & Billing Revenue (INR)': r.salesRevenue + r.billingOpsRevenue,
        'Total Billed Revenue (INR)': r.totalRevenue,
        'Site Expenses (INR)': r.siteExpensesTotal,
        'Vendor Bills (INR)': r.vendorBillsTotal,
        'Other Ops Cost (INR)': r.opsExpensesTotal,
        'Total Expenses (INR)': r.totalExpenses,
        'Net Profit / Loss (INR)': r.netProfitLoss,
        'Margin (%)': r.marginPercent.toFixed(2),
        Status: r.status,
      }))
    );
  };

  const handleExportPdf = () => {
    exportTableToPdf({
      title: 'Work Order-Wise Profit & Loss Statement',
      subtitle: `Live P&L across ${filteredRows.length} Work Order(s) · Sector: ${sectorFilter}`,
      exportName: 'singo-wo-wise-profit-loss',
      landscape: true,
      meta: [
        { label: 'Total Billed Revenue', value: formatINR(summary.totalRevenue) },
        { label: 'Total Site Expenses', value: formatINR(summary.totalSiteExpenses) },
        { label: 'Total WO Expenses', value: formatINR(summary.totalExpenses) },
        {
          label: summary.netProfitLoss >= 0 ? 'Net Profit' : 'Net Loss',
          value: `${formatINR(summary.netProfitLoss)} (${summary.overallMarginPercent.toFixed(1)}%)`,
        },
      ],
      columns: [
        { label: 'WO Code' },
        { label: 'Work Order / Project' },
        { label: 'Contract Value', align: 'right' },
        { label: 'Billed Revenue', align: 'right' },
        { label: 'Site Expenses', align: 'right' },
        { label: 'Vendor & Ops', align: 'right' },
        { label: 'Total Cost', align: 'right' },
        { label: 'Net Profit / Loss', align: 'right' },
        { label: 'Margin %', align: 'right' },
        { label: 'Status' },
      ],
      rows: filteredRows.map((r) => [
        r.projectCode,
        `${r.projectName} (${r.client})`,
        formatINR(r.contractValue),
        formatINR(r.totalRevenue),
        formatINR(r.siteExpensesTotal),
        formatINR(r.vendorBillsTotal + r.opsExpensesTotal),
        formatINR(r.totalExpenses),
        formatINR(r.netProfitLoss),
        `${r.marginPercent.toFixed(1)}%`,
        r.status,
      ]),
    });
  };

  const handleExportSingleWoPdf = (row: WoPnlRow) => {
    const expenseRows = [
      ...row.siteExpenses.map((e) => [
        formatDate(e.expenseDate),
        'Site Expense',
        e.voucherNo,
        `${e.category} · ${e.payeeName} — ${e.description}`,
        formatINR(e.totalAmount),
      ]),
      ...row.vendorBills.map((v) => [
        formatDate(v.billDate),
        'Vendor Bill',
        v.billNo,
        `${v.vendorName} (${v.billType})`,
        formatINR(v.netPayable || v.currentGrossAmount),
      ]),
      ...row.expenseOps.map((o) => [
        formatDate(o.date || ''),
        `Ops (${o.module})`,
        o.refNo,
        `${o.subType} · ${o.title}`,
        formatINR(o.amount || 0),
      ]),
    ];

    exportTableToPdf({
      title: `Work Order P&L Ledger — ${row.projectCode}`,
      subtitle: `${row.projectName} · Client: ${row.client} · LoA/WO: ${row.workOrderRef}`,
      exportName: `wo-pnl-${row.projectCode}`,
      landscape: true,
      meta: [
        { label: 'Contract / BOQ Value', value: formatINR(row.contractValue) },
        { label: 'Total Billed Revenue', value: formatINR(row.totalRevenue) },
        { label: 'Total Expenses', value: formatINR(row.totalExpenses) },
        {
          label: row.netProfitLoss >= 0 ? 'Net Profit' : 'Net Loss',
          value: `${formatINR(row.netProfitLoss)} (${row.marginPercent.toFixed(1)}%)`,
        },
      ],
      columns: [
        { label: 'Date' },
        { label: 'Cost Head' },
        { label: 'Ref / Voucher No.' },
        { label: 'Particulars' },
        { label: 'Amount (INR)', align: 'right' },
      ],
      rows:
        expenseRows.length > 0
          ? expenseRows
          : [['—', 'No Expense Entries', '—', 'No site expenses, vendor bills, or operational costs recorded yet.', '₹0']],
    });
  };

  const netIsProfit = summary.netProfitLoss >= 0;

  return (
    <div className="space-y-6">
      {/* Executive P&L Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Billed Revenue (All WOs)
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(summary.totalRevenue, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Contract Order Book: {formatINR(summary.totalContractValue, true)}
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total WO Expenses
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(summary.totalExpenses, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Site: {formatINR(summary.totalSiteExpenses, true)} · Vendor/Ops:{' '}
            {formatINR(summary.totalVendorBills + summary.totalOpsExpenses, true)}
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Net Profit / Loss (Live)
            </span>
            {netIsProfit ? (
              <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              netIsProfit
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {summary.netProfitLoss >= 0 ? '+' : ''}
            {formatINR(summary.netProfitLoss, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {netIsProfit ? 'Net Surplus across active WOs' : 'Net Deficit across active WOs'}
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Overall Margin &amp; WO Health
          </div>
          <div
            className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              summary.overallMarginPercent >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {summary.overallMarginPercent >= 0 ? '+' : ''}
            {summary.overallMarginPercent.toFixed(1)}%
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {summary.profitableCount} Profit
            </span>
            {' · '}
            <span className="text-rose-700 dark:text-rose-400 font-medium">
              {summary.lossMakingCount} Loss
            </span>
            {' · '}
            <span>{summary.breakEvenCount} Even</span>
          </div>
        </div>
      </div>

      {/* Live Visual P&L Comparison Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                WO-Wise Revenue vs. Total Cost (₹ Lakhs)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Billed revenue compared directly against Site Expenses, Vendor Bills &amp; Ops Cost
              </p>
            </div>
          </div>
          {chartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(v: unknown) => `₹${Number(v).toFixed(2)} L`} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Revenue" name="Billed Revenue (₹L)" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Expenses" name="Total Expenses (₹L)" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              No Work Orders available for the current filter.
            </div>
          )}
        </div>

        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                WO-Wise Net Profit / Loss Position (₹ Lakhs)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Positive bars indicate Profit (Green); negative bars indicate Loss (Red)
              </p>
            </div>
          </div>
          {chartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.2} />
                  <Tooltip formatter={(v: unknown) => `₹${Number(v).toFixed(2)} L`} />
                  <Bar dataKey="NetPL" name="Net Profit / Loss (₹L)" radius={[4, 4, 0, 0]}>
                    {chartData.map((entry, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={entry.NetPL >= 0 ? '#16a34a' : '#dc2626'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-slate-500">
              Add Work Orders and Site Expenses to view live Profit &amp; Loss bars.
            </div>
          )}
        </div>
      </div>

      {/* Filter Toolbar & Statement Table */}
      <div className={`${cardClass} overflow-hidden`}>
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64 max-w-full">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search WO code, name, client..."
                className={`${inputClass} pl-8 py-1.5 text-xs`}
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-lg">
              {(['ALL', 'Profit', 'Loss', 'Break-Even'] as PnlStatusFilter[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {st === 'ALL' ? 'All WOs' : st}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
            >
              <FileDown className="w-3.5 h-3.5" />
              P&amp;L PDF
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => onAddSiteExpenseForWo(rows[0].projectId)}
                className={`${btnPrimaryClass} text-xs py-1.5 px-3`}
              >
                <Plus className="w-3.5 h-3.5" />
                Log Site Expense
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Work Order / Project</th>
                <th className="py-3 px-3 text-right">Contract / BOQ</th>
                <th className="py-3 px-3 text-right">Billed Revenue</th>
                <th className="py-3 px-3 text-right">Site Expenses</th>
                <th className="py-3 px-3 text-right">Vendor &amp; Ops</th>
                <th className="py-3 px-3 text-right">Total Cost</th>
                <th className="py-3 px-3 text-right">Net Profit / Loss</th>
                <th className="py-3 px-3 text-right">Margin</th>
                <th className="py-3 px-3">Result</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No Work Orders found. Register a Work Order in Module C (Contracts &amp; WOs) to see live Profit &amp; Loss here.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const isProfit = row.netProfitLoss > 0.01;
                  const isLoss = row.netProfitLoss < -0.01;
                  return (
                    <tr
                      key={row.projectId || row.projectCode}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.projectCode}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate max-w-[230px]">
                          {row.projectName}
                        </div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          {row.client} · {row.sector}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatINR(row.contractValue, true)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-teal-700 dark:text-teal-400 whitespace-nowrap">
                        {formatINR(row.totalRevenue, true)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onViewSiteExpensesForWo(row.projectId)}
                          className="hover:underline text-right cursor-pointer"
                          title="View WO Site Expenses"
                        >
                          {formatINR(row.siteExpensesTotal, true)}
                          <div className="text-[10px] text-slate-400">
                            {row.siteExpenseCount} voucher{row.siteExpenseCount === 1 ? '' : 's'}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatINR(row.vendorBillsTotal + row.opsExpensesTotal, true)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(row.totalExpenses, true)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          isProfit
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isLoss
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {row.netProfitLoss > 0 ? '+' : ''}
                        {formatINR(row.netProfitLoss, true)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isProfit
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : isLoss
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {row.marginPercent > 0 ? '+' : ''}
                        {row.marginPercent.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            isProfit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isLoss
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAddSiteExpenseForWo(row.projectId)}
                            className="px-2 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            title="Add Site Expense for this WO"
                          >
                            + Expense
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedRow(row)}
                            className="px-2 py-1 text-[11px] font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 transition-opacity inline-flex items-center gap-1 cursor-pointer"
                            title="View Full WO Profit & Loss Ledger"
                          >
                            <Eye className="w-3 h-3" />
                            Ledger
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filteredRows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/90 dark:bg-slate-900/60 text-xs font-bold">
                  <td className="py-3 px-4 text-slate-900 dark:text-slate-100">
                    Total ({filteredRows.length} Work Order{filteredRows.length === 1 ? '' : 's'})
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.contractValue, 0),
                      true
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-teal-700 dark:text-teal-400">
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.totalRevenue, 0),
                      true
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.siteExpensesTotal, 0),
                      true
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.vendorBillsTotal + r.opsExpensesTotal, 0),
                      true
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.totalExpenses, 0),
                      true
                    )}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums ${
                      filteredRows.reduce((s, r) => s + r.netProfitLoss, 0) >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {filteredRows.reduce((s, r) => s + r.netProfitLoss, 0) >= 0 ? '+' : ''}
                    {formatINR(
                      filteredRows.reduce((s, r) => s + r.netProfitLoss, 0),
                      true
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {(() => {
                      const rev = filteredRows.reduce((s, r) => s + r.totalRevenue, 0);
                      const net = filteredRows.reduce((s, r) => s + r.netProfitLoss, 0);
                      const m = rev > 0 ? (net / rev) * 100 : 0;
                      return `${m >= 0 ? '+' : ''}${m.toFixed(1)}%`;
                    })()}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* WO Profit & Loss Drill-Down Ledger Modal */}
      <Modal
        open={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        title={selectedRow ? `WO Profit & Loss Ledger · ${selectedRow.projectCode}` : ''}
        subtitle={
          selectedRow
            ? `${selectedRow.projectName} · Client: ${selectedRow.client} · LoA/WO: ${selectedRow.workOrderRef}`
            : undefined
        }
        extraWide
      >
        {selectedRow && (
          <div className="space-y-6">
            {/* Summary Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500">Contract / Revised BOQ</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatINR(selectedRow.contractValue)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Total Billed Revenue</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {formatINR(selectedRow.totalRevenue)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Total WO Expenses</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400">
                  {formatINR(selectedRow.totalExpenses)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  Net {selectedRow.netProfitLoss >= 0 ? 'Profit' : 'Loss'} ({selectedRow.marginPercent.toFixed(1)}%)
                </div>
                <div
                  className={`mt-1 text-base font-bold font-mono tabular-nums ${
                    selectedRow.netProfitLoss >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {selectedRow.netProfitLoss >= 0 ? '+' : ''}
                  {formatINR(selectedRow.netProfitLoss)}
                </div>
              </div>
            </div>

            {/* Income vs. Cost Split */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Revenue Sources ({formatINR(selectedRow.totalRevenue)})
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      WO BOQ RA Bills ({selectedRow.raBills.length})
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.woRaBillsRevenue)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      Sales Entries ({selectedRow.salesEntries.length})
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.salesRevenue)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      Other Billing Records ({selectedRow.billingOps.length})
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.billingOpsRevenue)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Cost Breakdown ({formatINR(selectedRow.totalExpenses)})
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      Site Expenses ({selectedRow.siteExpenses.length} vouchers)
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.siteExpensesTotal)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      Vendor &amp; Subcontractor Bills ({selectedRow.vendorBills.length})
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.vendorBillsTotal)}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">
                      Procurement, Fleet, Payroll &amp; Finance Ops ({selectedRow.expenseOps.length})
                    </span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatINR(selectedRow.opsExpensesTotal)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Site Expense Category Breakdown */}
            {Object.keys(selectedRow.siteExpensesByCategory).length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Site Expenses by Category
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {Object.entries(selectedRow.siteExpensesByCategory)
                    .sort((a, b) => b[1] - a[1])
                    .map(([cat, amt]) => (
                      <div
                        key={cat}
                        className="py-2 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-600 dark:text-slate-300 truncate">{cat}</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                          {formatINR(amt, true)}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Itemized Site Expenses Table */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  WO Site Expense Vouchers ({selectedRow.siteExpenses.length})
                </h4>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportSingleWoPdf(selectedRow)}
                    className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Export WO P&amp;L PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pid = selectedRow.projectId;
                      setSelectedRow(null);
                      onAddSiteExpenseForWo(pid);
                    }}
                    className={`${btnPrimaryClass} text-xs py-1.5 px-3`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Site Expense
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      <th className="py-2.5 px-3">Voucher No</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Payee &amp; Particulars</th>
                      <th className="py-2.5 px-3">Payment</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedRow.siteExpenses.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          No site expenses recorded for {selectedRow.projectCode} yet.
                        </td>
                      </tr>
                    ) : (
                      selectedRow.siteExpenses.map((e) => (
                        <tr key={e.id}>
                          <td className="py-2.5 px-3 font-mono text-slate-800 dark:text-slate-200">
                            {e.voucherNo}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">
                            {formatDate(e.expenseDate)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                            {e.category}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {e.payeeName}
                            </div>
                            <div className="text-[11px] text-slate-500">{e.description}</div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">
                            {e.paymentStatus}
                            {e.paymentMode ? ` · ${e.paymentMode}` : ''}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatINR(e.totalAmount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
