import { Sector } from './types';

export function formatINR(amount: number | undefined | null, compact = false): string {
  const val = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  if (compact) {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
    if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
    if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(1)} K`;
    return `${sign}₹${abs.toFixed(0)}`;
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(val);
}

export function formatNumber(value: number | undefined | null, decimals = 2): string {
  const val = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

export function daysUntil(dateStr?: string): number | null {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function slugId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'rec';
  const rand = Math.random().toString(36).slice(2, 9);
  return `${cleanPrefix}-${Date.now().toString(36)}-${rand}`.slice(0, 120);
}

export function sanitizeCode(value: string, maxLen = 32): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-');
  return (cleaned || 'ITEM').slice(0, maxLen);
}

export function clampStr(value: string | undefined, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function exportToCsv(filename: string, rows: Record<string, string | number | boolean | undefined>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.join(','), ...rows.map((r) => headers.map((h) => escape(r[h])).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface BillDeductionResult {
  grossAmount: number;
  escalationAmount: number;
  subTotal: number;
  gstAmount: number;
  gstTds: number;
  itTds: number;
  labourCess: number;
  royalty: number;
  retention: number;
  mobAdvanceRecovery: number;
  contraCharges: number;
  totalDeductions: number;
  netPayable: number;
}

export function calculateRaBillDeductions(params: {
  grossAmount: number;
  sector: Sector;
  gstPercent: number;
  itTdsPercent: number;
  retentionPercent: number;
  escalationPercent: number;
  royaltyAmount: number;
  mobAdvanceRecovery: number;
  contraCharges: number;
}): BillDeductionResult {
  const gross = Math.max(0, Number(params.grossAmount) || 0);
  const escalationAmount = params.sector === 'GOV' ? (gross * (Number(params.escalationPercent) || 0)) / 100 : 0;
  const subTotal = gross + escalationAmount;
  const gstAmount = (subTotal * (Number(params.gstPercent) || 0)) / 100;
  const gstTds = params.sector === 'GOV' ? subTotal * 0.02 : 0; // 2% GST-TDS for Gov contracts
  const itTds = (subTotal * (Number(params.itTdsPercent) || 0)) / 100;
  const labourCess = params.sector === 'GOV' ? subTotal * 0.01 : 0; // 1% BOCW Labour Cess for Gov
  const royalty = params.sector === 'GOV' ? Math.max(0, Number(params.royaltyAmount) || 0) : 0;
  const retention = (subTotal * (Number(params.retentionPercent) || 0)) / 100;
  const mobAdvanceRecovery = Math.max(0, Number(params.mobAdvanceRecovery) || 0);
  const contraCharges = params.sector === 'PRIVATE' ? Math.max(0, Number(params.contraCharges) || 0) : 0;
  const totalDeductions = gstTds + itTds + labourCess + royalty + retention + mobAdvanceRecovery + contraCharges;
  const netPayable = Math.max(0, subTotal + gstAmount - totalDeductions);
  return {
    grossAmount: gross,
    escalationAmount,
    subTotal,
    gstAmount,
    gstTds,
    itTds,
    labourCess,
    royalty,
    retention,
    mobAdvanceRecovery,
    contraCharges,
    totalDeductions,
    netPayable,
  };
}

export function statusTextClass(status: string): string {
  switch (status) {
    case 'Approved':
    case 'Completed':
    case 'Won':
    case 'active':
    case 'Active':
    case 'Verified':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Pending':
    case 'Checker':
    case 'Pre-Bid':
    case 'Tracking':
    case 'Submitted':
    case 'Planning':
    case 'DLP':
    case 'Draft':
    case 'Maker':
      return 'text-amber-700 dark:text-amber-400';
    case 'Rejected':
    case 'Lost':
    case 'Flagged':
    case 'suspended':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}
