import { CcCompoundingBasis, CcLoanRecord, TermLoanRecord } from './types';
import { daysUntil } from './format';

export interface EmiScheduleRow {
  installmentNo: number;
  dueDate: string;
  openingPrincipal: number;
  emi: number;
  principalComponent: number;
  interestComponent: number;
  closingPrincipal: number;
  status: 'Paid' | 'Due / Overdue' | 'Upcoming';
}

export interface TermLoanSummary {
  emiAmount: number;
  totalPayable: number;
  totalInterest: number;
  principalOutstanding: number;
  remainingMonths: number;
  nextEmiDate: string;
  progressPercent: number;
  schedule: EmiScheduleRow[];
}

function addMonthsToDate(startIso: string, monthsToAdd: number, targetDay?: number): string {
  const base = startIso ? new Date(`${startIso}T00:00:00`) : new Date();
  if (Number.isNaN(base.getTime())) {
    const fallback = new Date();
    fallback.setMonth(fallback.getMonth() + monthsToAdd);
    return fallback.toISOString().slice(0, 10);
  }
  const year = base.getFullYear();
  const month = base.getMonth() + monthsToAdd;
  const day = targetDay ? Math.min(28, Math.max(1, targetDay)) : Math.min(28, base.getDate());
  const d = new Date(year, month, day);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

/**
 * Standard Indian reducing-balance EMI calculation and full amortization schedule.
 */
export function computeTermLoanDetails(params: {
  principal: number;
  interestRatePa: number;
  tenureMonths: number;
  startDate: string;
  emiDueDay?: number;
  emisPaid?: number;
}): TermLoanSummary {
  const P = Math.max(0, Number(params.principal) || 0);
  const annualRate = Math.max(0, Number(params.interestRatePa) || 0);
  const n = Math.max(1, Math.min(360, Math.round(Number(params.tenureMonths) || 12)));
  const paid = Math.max(0, Math.min(n, Math.round(Number(params.emisPaid) || 0)));
  const monthlyRate = annualRate / 12 / 100;

  let emi = 0;
  if (P > 0) {
    if (monthlyRate === 0) {
      emi = P / n;
    } else {
      const factor = Math.pow(1 + monthlyRate, n);
      emi = (P * monthlyRate * factor) / (factor - 1);
    }
  }
  emi = Math.round(emi * 100) / 100;

  const schedule: EmiScheduleRow[] = [];
  let balance = P;
  let totalInterestAcc = 0;
  let totalPayableAcc = 0;
  const todayIso = new Date().toISOString().slice(0, 10);

  for (let i = 1; i <= n; i++) {
    const opening = Math.max(0, balance);
    const interest = Math.round(opening * monthlyRate * 100) / 100;
    let principalPart = Math.round((emi - interest) * 100) / 100;
    let actualEmi = emi;

    if (i === n || principalPart >= opening) {
      principalPart = Math.round(opening * 100) / 100;
      actualEmi = Math.round((principalPart + interest) * 100) / 100;
    }

    const closing = Math.max(0, Math.round((opening - principalPart) * 100) / 100);
    const dueDate = addMonthsToDate(params.startDate, i, params.emiDueDay);

    const status: EmiScheduleRow['status'] =
      i <= paid ? 'Paid' : dueDate <= todayIso ? 'Due / Overdue' : 'Upcoming';

    schedule.push({
      installmentNo: i,
      dueDate,
      openingPrincipal: opening,
      emi: actualEmi,
      principalComponent: principalPart,
      interestComponent: interest,
      closingPrincipal: closing,
      status,
    });

    totalInterestAcc += interest;
    totalPayableAcc += actualEmi;
    balance = closing;
  }

  const principalOutstanding =
    paid === 0
      ? P
      : paid >= n
      ? 0
      : schedule[paid - 1]?.closingPrincipal ?? 0;

  const nextRow = schedule.find((r) => r.installmentNo === paid + 1);
  const nextEmiDate = nextRow ? nextRow.dueDate : '';
  const progressPercent = n > 0 ? Math.min(100, Math.round((paid / n) * 100)) : 0;

  return {
    emiAmount: emi,
    totalPayable: Math.round(totalPayableAcc * 100) / 100,
    totalInterest: Math.round(totalInterestAcc * 100) / 100,
    principalOutstanding: Math.round(principalOutstanding * 100) / 100,
    remainingMonths: Math.max(0, n - paid),
    nextEmiDate,
    progressPercent,
    schedule,
  };
}

export interface CcInterestResult {
  effectiveLimit: number;
  availableLimit: number;
  overdrawnAmount: number;
  utilizationPercent: number;
  dailyBaseInterest: number;
  dailyPenalInterest: number;
  dailyTotalInterest: number;
  periodBaseInterest: number;
  periodPenalInterest: number;
  periodTotalInterest: number;
  monthlyProjectedInterest: number;
  annualProjectedInterest: number;
  daysCalculated: number;
}

/**
 * Cash Credit (CC) / Overdraft interest calculator using Indian bank daily-product / monthly-rest convention.
 */
export function computeCcInterest(params: {
  sanctionedLimit: number;
  drawingPower: number;
  utilizedAmount: number;
  interestRatePa: number;
  penalInterestRatePa?: number;
  days?: number;
  compoundingBasis?: CcCompoundingBasis;
}): CcInterestResult {
  const sanctioned = Math.max(0, Number(params.sanctionedLimit) || 0);
  const dp = Math.max(0, Number(params.drawingPower) || 0);
  const effectiveLimit = dp > 0 ? Math.min(sanctioned, dp) : sanctioned;
  const utilized = Math.max(0, Number(params.utilizedAmount) || 0);
  const rate = Math.max(0, Number(params.interestRatePa) || 0);
  const penalRate = Math.max(0, Number(params.penalInterestRatePa) || 0);
  const days = Math.max(1, Math.min(366, Math.round(Number(params.days) || 30)));

  const overdrawnAmount = Math.max(0, utilized - effectiveLimit);
  const availableLimit = Math.max(0, effectiveLimit - utilized);
  const utilizationPercent =
    effectiveLimit > 0 ? Math.round((utilized / effectiveLimit) * 1000) / 10 : 0;

  const dailyBaseInterest = (utilized * (rate / 100)) / 365;
  const dailyPenalInterest = (overdrawnAmount * (penalRate / 100)) / 365;
  const dailyTotalInterest = dailyBaseInterest + dailyPenalInterest;

  let periodBaseInterest = dailyBaseInterest * days;
  let periodPenalInterest = dailyPenalInterest * days;

  // Monthly compounding adjustment if period spans > 31 days and Monthly Compounding selected
  if (params.compoundingBasis === 'Monthly Compounding' && days > 31) {
    const months = days / 30.4375;
    const mRate = rate / 12 / 100;
    periodBaseInterest = utilized * (Math.pow(1 + mRate, months) - 1);
    if (overdrawnAmount > 0 && penalRate > 0) {
      const pRate = penalRate / 12 / 100;
      periodPenalInterest = overdrawnAmount * (Math.pow(1 + pRate, months) - 1);
    }
  }

  const periodTotalInterest = periodBaseInterest + periodPenalInterest;
  const monthlyProjectedInterest = dailyTotalInterest * 30;
  const annualProjectedInterest = dailyTotalInterest * 365;

  return {
    effectiveLimit: Math.round(effectiveLimit * 100) / 100,
    availableLimit: Math.round(availableLimit * 100) / 100,
    overdrawnAmount: Math.round(overdrawnAmount * 100) / 100,
    utilizationPercent,
    dailyBaseInterest: Math.round(dailyBaseInterest * 100) / 100,
    dailyPenalInterest: Math.round(dailyPenalInterest * 100) / 100,
    dailyTotalInterest: Math.round(dailyTotalInterest * 100) / 100,
    periodBaseInterest: Math.round(periodBaseInterest * 100) / 100,
    periodPenalInterest: Math.round(periodPenalInterest * 100) / 100,
    periodTotalInterest: Math.round(periodTotalInterest * 100) / 100,
    monthlyProjectedInterest: Math.round(monthlyProjectedInterest * 100) / 100,
    annualProjectedInterest: Math.round(annualProjectedInterest * 100) / 100,
    daysCalculated: days,
  };
}

export interface RenewalAlertMeta {
  level: 'expired' | 'critical' | 'soon' | 'active';
  daysLeft: number | null;
  label: string;
  textClass: string;
}

export function computeCcRenewalAlert(cc: Pick<CcLoanRecord, 'renewalDueDate' | 'alertDaysBefore' | 'status'>): RenewalAlertMeta {
  if (cc.status === 'Closed') {
    return {
      level: 'active',
      daysLeft: null,
      label: 'Closed',
      textClass: 'text-slate-500 dark:text-slate-400',
    };
  }
  const days = daysUntil(cc.renewalDueDate);
  const windowDays = Math.max(7, Number(cc.alertDaysBefore) || 45);
  if (days === null) {
    return {
      level: 'active',
      daysLeft: null,
      label: 'No Renewal Date',
      textClass: 'text-slate-500 dark:text-slate-400',
    };
  }
  if (days < 0) {
    return {
      level: 'expired',
      daysLeft: days,
      label: `Expired ${Math.abs(days)}d ago`,
      textClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (days <= 15) {
    return {
      level: 'critical',
      daysLeft: days,
      label: days === 0 ? 'Renew Today' : `Renew in ${days}d`,
      textClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (days <= windowDays) {
    return {
      level: 'soon',
      daysLeft: days,
      label: `Renewal in ${days}d`,
      textClass: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    level: 'active',
    daysLeft: days,
    label: `Valid (${days}d left)`,
    textClass: 'text-emerald-700 dark:text-emerald-400',
  };
}

export function computeTermLoanEmiAlert(loan: Pick<TermLoanRecord, 'nextEmiDate' | 'status'>): {
  isDueSoon: boolean;
  isOverdue: boolean;
  daysLeft: number | null;
  label: string;
} {
  if (loan.status === 'Closed' || loan.status === 'Foreclosed' || !loan.nextEmiDate) {
    return { isDueSoon: false, isOverdue: false, daysLeft: null, label: loan.status };
  }
  const days = daysUntil(loan.nextEmiDate);
  if (days === null) {
    return { isDueSoon: false, isOverdue: false, daysLeft: null, label: 'Active' };
  }
  if (days < 0) {
    return {
      isDueSoon: true,
      isOverdue: true,
      daysLeft: days,
      label: `EMI Overdue ${Math.abs(days)}d`,
    };
  }
  if (days <= 7) {
    return {
      isDueSoon: true,
      isOverdue: false,
      daysLeft: days,
      label: days === 0 ? 'EMI Due Today' : `EMI in ${days}d`,
    };
  }
  return {
    isDueSoon: false,
    isOverdue: false,
    daysLeft: days,
    label: `Next EMI in ${days}d`,
  };
}
