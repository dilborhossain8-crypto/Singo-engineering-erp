import {
  ErpDataState,
  FixedAssetRecord,
  OperationalRecord,
  ProjectRecord,
  SalesEntryRecord,
  SectorFilter,
  SiteExpenseCategory,
  SiteExpenseRecord,
  VendorRaBill,
  WoRaBillRecord,
} from './types';

export const SITE_EXPENSE_CATEGORIES: SiteExpenseCategory[] = [
  'Labor & Muster Roll',
  'Local Material',
  'Fuel & HSD',
  'Machinery Hire',
  'Site Camp & Utilities',
  'Freight & Transport',
  'Petty Subcontract',
  'Statutory & Permits',
  'Site Staff & Misc',
];

export interface WoPnlRow {
  project: ProjectRecord;
  projectId: string;
  projectCode: string;
  projectName: string;
  client: string;
  sector: 'GOV' | 'PRIVATE';
  workOrderRef: string;
  contractValue: number;
  budgetCost: number;
  // Revenue Breakdown
  woRaBillsRevenue: number;
  salesRevenue: number;
  billingOpsRevenue: number;
  totalRevenue: number;
  // Expense Breakdown
  siteExpensesTotal: number;
  siteExpenseCount: number;
  siteExpensesByCategory: Record<string, number>;
  vendorBillsTotal: number;
  opsExpensesTotal: number;
  totalExpenses: number;
  // Profit & Loss
  netProfitLoss: number;
  marginPercent: number;
  budgetVariance: number;
  status: 'Profit' | 'Loss' | 'Break-Even';
  // Drill-down line items
  raBills: WoRaBillRecord[];
  salesEntries: SalesEntryRecord[];
  billingOps: OperationalRecord[];
  siteExpenses: SiteExpenseRecord[];
  vendorBills: VendorRaBill[];
  expenseOps: OperationalRecord[];
}

export interface WoPnlSummary {
  totalContractValue: number;
  totalRevenue: number;
  totalSiteExpenses: number;
  totalVendorBills: number;
  totalOpsExpenses: number;
  totalExpenses: number;
  netProfitLoss: number;
  overallMarginPercent: number;
  profitableCount: number;
  lossMakingCount: number;
  breakEvenCount: number;
}

const EXPENSE_OPS_MODULES = new Set(['procurement', 'inventory', 'fleet', 'payroll', 'finance']);

function normCode(v?: string): string {
  return (v || '').trim().toUpperCase();
}

export function computeWoPnl(
  data: ErpDataState,
  sectorFilter: SectorFilter = 'ALL'
): { rows: WoPnlRow[]; summary: WoPnlSummary } {
  const projects = data.projects.filter(
    (p) => sectorFilter === 'ALL' || p.sector === sectorFilter
  );

  const rows: WoPnlRow[] = projects.map((p) => {
    const pid = p.id || '';
    const pCode = normCode(p.projectCode);

    const raBills = data.woRaBills.filter(
      (b) =>
        b.hoStatus !== 'Rejected' &&
        ((pid && b.projectId === pid) || (pCode && normCode(b.projectCode) === pCode))
    );
    const woRaBillsRevenue = raBills.reduce(
      (sum, b) => sum + Number(b.subTotal || b.currentGrossAmount || 0),
      0
    );

    const salesEntries = data.salesEntries.filter(
      (s) => s.hoStatus !== 'Rejected' && pCode && normCode(s.projectCode) === pCode
    );
    const salesRevenue = salesEntries.reduce(
      (sum, s) => sum + Number(s.taxableAmount || s.grandTotal || 0),
      0
    );

    const billingOps = data.operations.filter(
      (o) =>
        o.module === 'billing' &&
        o.status !== 'Rejected' &&
        pCode &&
        normCode(o.projectCode) === pCode
    );
    const billingOpsRevenue = billingOps.reduce((sum, o) => sum + Number(o.amount || 0), 0);

    const totalRevenue = woRaBillsRevenue + salesRevenue + billingOpsRevenue;

    const siteExpenses = data.siteExpenses.filter(
      (e) =>
        e.hoStatus !== 'Rejected' &&
        ((pid && e.projectId === pid) || (pCode && normCode(e.projectCode) === pCode))
    );
    const siteExpensesByCategory: Record<string, number> = {};
    let siteExpensesTotal = 0;
    siteExpenses.forEach((e) => {
      const amt = Number(e.totalAmount || 0);
      siteExpensesTotal += amt;
      siteExpensesByCategory[e.category] = (siteExpensesByCategory[e.category] || 0) + amt;
    });

    const vendorBills = data.vendorBills.filter(
      (vb) => vb.paymentStatus !== 'Rejected' && pCode && normCode(vb.projectCode) === pCode
    );
    const vendorBillsTotal = vendorBills.reduce(
      (sum, vb) => sum + Number(vb.netPayable || vb.currentGrossAmount || 0),
      0
    );

    const expenseOps = data.operations.filter(
      (o) =>
        EXPENSE_OPS_MODULES.has(o.module) &&
        o.status !== 'Rejected' &&
        pCode &&
        normCode(o.projectCode) === pCode
    );
    const opsExpensesTotal = expenseOps.reduce((sum, o) => sum + Number(o.amount || 0), 0);

    const totalExpenses = siteExpensesTotal + vendorBillsTotal + opsExpensesTotal;
    const netProfitLoss = totalRevenue - totalExpenses;
    const marginPercent =
      totalRevenue > 0
        ? (netProfitLoss / totalRevenue) * 100
        : totalExpenses > 0
        ? -100
        : 0;

    const contractValue = Number(p.revisedBoqValue || p.contractValue || 0);
    const budgetCost = Number(p.budgetCost || 0);
    const budgetVariance = budgetCost > 0 ? budgetCost - totalExpenses : 0;

    const status: 'Profit' | 'Loss' | 'Break-Even' =
      netProfitLoss > 0.01 ? 'Profit' : netProfitLoss < -0.01 ? 'Loss' : 'Break-Even';

    return {
      project: p,
      projectId: pid,
      projectCode: p.projectCode,
      projectName: p.name,
      client: p.client,
      sector: p.sector,
      workOrderRef: p.loaRef || p.projectCode,
      contractValue,
      budgetCost,
      woRaBillsRevenue,
      salesRevenue,
      billingOpsRevenue,
      totalRevenue,
      siteExpensesTotal,
      siteExpenseCount: siteExpenses.length,
      siteExpensesByCategory,
      vendorBillsTotal,
      opsExpensesTotal,
      totalExpenses,
      netProfitLoss,
      marginPercent,
      budgetVariance,
      status,
      raBills,
      salesEntries,
      billingOps,
      siteExpenses,
      vendorBills,
      expenseOps,
    };
  });

  const summary = rows.reduce<WoPnlSummary>(
    (acc, r) => {
      acc.totalContractValue += r.contractValue;
      acc.totalRevenue += r.totalRevenue;
      acc.totalSiteExpenses += r.siteExpensesTotal;
      acc.totalVendorBills += r.vendorBillsTotal;
      acc.totalOpsExpenses += r.opsExpensesTotal;
      acc.totalExpenses += r.totalExpenses;
      acc.netProfitLoss += r.netProfitLoss;
      if (r.status === 'Profit') acc.profitableCount += 1;
      else if (r.status === 'Loss') acc.lossMakingCount += 1;
      else acc.breakEvenCount += 1;
      return acc;
    },
    {
      totalContractValue: 0,
      totalRevenue: 0,
      totalSiteExpenses: 0,
      totalVendorBills: 0,
      totalOpsExpenses: 0,
      totalExpenses: 0,
      netProfitLoss: 0,
      overallMarginPercent: 0,
      profitableCount: 0,
      lossMakingCount: 0,
      breakEvenCount: 0,
    }
  );

  summary.overallMarginPercent =
    summary.totalRevenue > 0
      ? (summary.netProfitLoss / summary.totalRevenue) * 100
      : summary.totalExpenses > 0
      ? -100
      : 0;

  return { rows, summary };
}

export interface FixedAssetValuation {
  totalAcquisitionCost: number;
  elapsedYears: number;
  accumulatedDepreciation: number;
  netBookValue: number;
  currentMarketValue: number;
  appreciationAmount: number;
  appreciationPercent: number;
}

export function computeFixedAssetValuation(asset: FixedAssetRecord): FixedAssetValuation {
  const totalAcquisitionCost = Math.max(
    0,
    Number(asset.totalAcquisitionCost) ||
      (Number(asset.purchaseCost || 0) + Number(asset.stampAndRegCost || 0))
  );
  const currentMarketValue = Math.max(
    0,
    Number(asset.currentMarketValue) || totalAcquisitionCost
  );

  let elapsedYears = 0;
  if (asset.purchaseDate) {
    const dt = new Date(`${asset.purchaseDate}T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      const diffMs = Date.now() - dt.getTime();
      elapsedYears = Math.max(0, diffMs / (1000 * 60 * 60 * 24 * 365.25));
    }
  }

  const rate =
    asset.assetCategory === 'Land'
      ? 0
      : Math.min(100, Math.max(0, Number(asset.depreciationRatePa) || 0));

  // WDV (Written Down Value) depreciation per Indian corporate accounting norms
  const netBookValue =
    rate > 0 && elapsedYears > 0
      ? totalAcquisitionCost * Math.pow(1 - rate / 100, elapsedYears)
      : totalAcquisitionCost;

  const accumulatedDepreciation = Math.max(0, totalAcquisitionCost - netBookValue);
  const appreciationAmount = currentMarketValue - totalAcquisitionCost;
  const appreciationPercent =
    totalAcquisitionCost > 0 ? (appreciationAmount / totalAcquisitionCost) * 100 : 0;

  return {
    totalAcquisitionCost,
    elapsedYears: Number(elapsedYears.toFixed(1)),
    accumulatedDepreciation: Number(accumulatedDepreciation.toFixed(2)),
    netBookValue: Number(netBookValue.toFixed(2)),
    currentMarketValue,
    appreciationAmount: Number(appreciationAmount.toFixed(2)),
    appreciationPercent: Number(appreciationPercent.toFixed(1)),
  };
}
