import React from 'react';
import { FileDown, Mail, ShieldCheck } from 'lucide-react';
import { PayslipTemplate, SalarySlipRecord } from '../lib/types';
import { formatDate, formatINR } from '../lib/format';
import { buildPayslipEmailHtml } from '../lib/gmailService';
import { printHtmlToPdf } from '../lib/pdfExport';
import { btnPrimaryClass, btnSecondaryClass } from './Field';

interface PayslipPreviewProps {
  slip: SalarySlipRecord;
  template: PayslipTemplate;
  showActions?: boolean;
  onEmailClick?: () => void;
}

export function PayslipPreview({
  slip,
  template,
  showActions = true,
  onEmailClick,
}: PayslipPreviewProps) {
  const accent = template.accentColor || '#1d4ed8';

  const earnings: [string, number][] = [
    ['Basic Salary', slip.basicSalary || 0],
    ['House Rent Allowance (HRA)', slip.hra || 0],
    ['Conveyance Allowance', slip.conveyanceAllowance || 0],
    ['Special Allowance', slip.specialAllowance || 0],
    ...(slip.overtimeAmount ? ([['Overtime Allowance', slip.overtimeAmount]] as [string, number][]) : []),
    ...(slip.bonusAmount ? ([['Bonus / Incentive', slip.bonusAmount]] as [string, number][]) : []),
  ];

  const deductions: [string, number][] = [
    ['Provident Fund (EPF)', slip.pfDeduction || 0],
    ['ESIC Contribution', slip.esicDeduction || 0],
    ['Professional Tax (PT)', slip.professionalTax || 0],
    ['Income Tax (TDS)', slip.tdsDeduction || 0],
    ...(slip.advanceRecovery
      ? ([['Advance / Loan Recovery', slip.advanceRecovery]] as [string, number][])
      : []),
    ...(slip.otherDeduction
      ? ([['Other Deductions', slip.otherDeduction]] as [string, number][])
      : []),
  ];

  const handlePrintPdf = () => {
    const html = buildPayslipEmailHtml(slip, template);
    printHtmlToPdf(
      `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>Payslip ${slip.slipNo}</title><style>@page{size:A4 portrait;margin:14mm;}body{margin:0;padding:8px;background:#fff;}</style></head><body>${html}</body></html>`
    );
  };

  return (
    <div className="space-y-3">
      {showActions && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Template: <span className="font-semibold text-slate-800 dark:text-slate-200">{template.templateName}</span>
          </div>
          <div className="flex items-center gap-2">
            {onEmailClick && (
              <button type="button" onClick={onEmailClick} className={btnSecondaryClass}>
                <Mail className="w-3.5 h-3.5 text-[var(--accent)]" />
                Email Payslip
              </button>
            )}
            <button type="button" onClick={handlePrintPdf} className={btnPrimaryClass}>
              <FileDown className="w-3.5 h-3.5" />
              Print / Save PDF
            </button>
          </div>
        </div>
      )}

      {/* Printable A4-Style Corporate Payslip Sheet */}
      <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white text-slate-900 overflow-hidden shadow-sm">
        {/* Header Variations */}
        {template.headerStyle === 'modern-band' && (
          <div
            className="px-6 py-5 text-white flex items-start justify-between gap-4"
            style={{ backgroundColor: accent }}
          >
            <div className="flex items-center gap-3">
              {template.showLogo && (
                <div className="w-10 h-10 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center font-display font-bold text-base shrink-0">
                  SE
                </div>
              )}
              <div>
                <div className="font-display text-base font-bold tracking-wide">
                  {template.companyName}
                </div>
                {template.companySubtitle && (
                  <div className="text-[11px] opacity-90">{template.companySubtitle}</div>
                )}
                {template.companyAddress && (
                  <div className="text-[11px] opacity-80 mt-0.5">{template.companyAddress}</div>
                )}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-xs font-bold uppercase tracking-wider">Salary Slip</div>
              <div className="text-sm font-mono font-bold mt-0.5">{slip.payMonth}</div>
              <div className="text-[10px] font-mono opacity-85">{slip.slipNo}</div>
            </div>
          </div>
        )}

        {template.headerStyle === 'classic' && (
          <div className="px-6 py-5 border-b-4 bg-slate-50/70" style={{ borderColor: accent }}>
            <div className="text-center space-y-0.5">
              <div className="font-display text-lg font-bold tracking-wide" style={{ color: accent }}>
                {template.companyName}
              </div>
              {template.companySubtitle && (
                <div className="text-xs font-medium text-slate-600">{template.companySubtitle}</div>
              )}
              {template.companyAddress && (
                <div className="text-[11px] text-slate-500">{template.companyAddress}</div>
              )}
              {template.companyContact && (
                <div className="text-[11px] text-slate-500">{template.companyContact}</div>
              )}
            </div>
            <div className="mt-3 pt-2 border-t border-slate-200 flex items-center justify-between text-xs font-semibold">
              <span style={{ color: accent }}>PAYSLIP FOR THE MONTH OF {slip.payMonth}</span>
              <span className="font-mono text-slate-600">Slip No: {slip.slipNo}</span>
            </div>
          </div>
        )}

        {template.headerStyle === 'minimal-border' && (
          <div
            className="px-6 py-5 border-l-8 border-b border-b-slate-200 flex items-start justify-between gap-4"
            style={{ borderLeftColor: accent }}
          >
            <div>
              <div className="font-display text-base font-bold text-slate-900">
                {template.companyName}
              </div>
              {template.companySubtitle && (
                <div className="text-xs text-slate-500">{template.companySubtitle}</div>
              )}
              {template.companyAddress && (
                <div className="text-[11px] text-slate-500 mt-0.5">{template.companyAddress}</div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: accent }}>
                Pay Statement
              </div>
              <div className="font-mono text-sm font-bold text-slate-900">{slip.payMonth}</div>
              <div className="font-mono text-[10px] text-slate-500">{slip.slipNo}</div>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-6 space-y-5 text-xs">
          {/* Employee & Statutory Info Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Employee Name</div>
              <div className="font-semibold text-slate-900 mt-0.5">{slip.employeeName}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Employee Code</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">{slip.empCode}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Designation</div>
              <div className="font-medium text-slate-800 mt-0.5">{slip.designation}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Department</div>
              <div className="font-medium text-slate-800 mt-0.5">{slip.department || 'General'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Pay Date</div>
              <div className="font-mono text-slate-800 mt-0.5">{formatDate(slip.payDate)}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Site / Location</div>
              <div className="text-slate-800 mt-0.5 truncate">{slip.siteLocation || 'Head Office'}</div>
            </div>

            {template.showAttendanceSummary && (
              <>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">Working / Paid Days</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {slip.paidDays} / {slip.workingDays} days
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">LOP Days</div>
                  <div className="font-mono text-slate-800 mt-0.5 tabular-nums">{slip.lopDays || 0} days</div>
                </div>
              </>
            )}

            {template.showStatutoryIds && (
              <>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500">PAN / UAN</div>
                  <div className="font-mono text-slate-800 mt-0.5">
                    {slip.panNo || '—'} {slip.uanNo ? `· ${slip.uanNo}` : ''}
                  </div>
                </div>
              </>
            )}

            {template.showBankDetails && slip.bankSummary && (
              <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-500">
                  Bank Account: <strong className="font-mono text-slate-800">{slip.bankSummary}</strong>
                </span>
                {template.showStatutoryIds && (template.pfEstCode || template.cinNo) && (
                  <span className="font-mono text-[11px] text-slate-500">
                    {template.cinNo ? `CIN: ${template.cinNo}` : ''}
                    {template.pfEstCode ? ` · PF Code: ${template.pfEstCode}` : ''}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Earnings vs Deductions Two-Column Table */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div
                className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider text-white flex justify-between"
                style={{ backgroundColor: accent }}
              >
                <span>Earnings</span>
                <span>Amount (₹)</span>
              </div>
              <div className="divide-y divide-slate-100">
                {earnings.map(([label, val]) => (
                  <div key={label} className="px-3.5 py-2 flex justify-between gap-2">
                    <span className="text-slate-700">{label}</span>
                    <span className="font-mono tabular-nums font-medium">{formatINR(val)}</span>
                  </div>
                ))}
                <div className="px-3.5 py-2.5 bg-slate-50 font-semibold flex justify-between gap-2">
                  <span>Gross Earnings</span>
                  <span className="font-mono tabular-nums">{formatINR(slip.grossEarnings)}</span>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-hidden">
              <div className="px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider bg-slate-800 text-white flex justify-between">
                <span>Deductions</span>
                <span>Amount (₹)</span>
              </div>
              <div className="divide-y divide-slate-100">
                {deductions.map(([label, val]) => (
                  <div key={label} className="px-3.5 py-2 flex justify-between gap-2">
                    <span className="text-slate-700">{label}</span>
                    <span className="font-mono tabular-nums font-medium text-rose-700">
                      {formatINR(val)}
                    </span>
                  </div>
                ))}
                <div className="px-3.5 py-2.5 bg-slate-50 font-semibold flex justify-between gap-2">
                  <span>Total Deductions</span>
                  <span className="font-mono tabular-nums text-rose-700">
                    {formatINR(slip.totalDeductions)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Net Pay Highlight Bar */}
          <div
            className="rounded-xl p-4 border-2 flex flex-wrap items-center justify-between gap-3"
            style={{ borderColor: accent, backgroundColor: `${accent}0D` }}
          >
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Net Salary Payable ({slip.paymentStatus})
              </div>
              {template.showPaymentRef && slip.paymentRefNo && (
                <div className="text-[11px] font-mono text-slate-600 mt-0.5">
                  Mode: {slip.paymentMode || 'NEFT/RTGS'} · Ref No.: {slip.paymentRefNo}
                </div>
              )}
            </div>
            <div className="font-mono text-2xl font-bold tabular-nums" style={{ color: accent }}>
              {formatINR(slip.netPay)}
            </div>
          </div>

          {/* Authorized Signatory & Company Seal */}
          {(template.showAuthorizedSignatory || template.showCompanySeal) && (
            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-end justify-between gap-4">
              <div className="text-[11px] text-slate-500 max-w-sm">
                {template.footerNote}
              </div>
              <div className="flex items-center gap-4">
                {template.showCompanySeal && (
                  <div
                    className="w-16 h-16 rounded-full border-2 border-dashed flex flex-col items-center justify-center text-center p-1"
                    style={{ borderColor: accent, color: accent }}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span className="text-[7px] font-bold uppercase leading-tight mt-0.5">
                      Official Seal
                    </span>
                  </div>
                )}
                {template.showAuthorizedSignatory && (
                  <div className="text-right">
                    <div className="h-7 border-b border-slate-400 w-44 mb-1" />
                    <div className="font-semibold text-slate-800">
                      {template.authorizedSignatoryLabel || 'Authorized Signatory'}
                    </div>
                    <div className="text-[10px] text-slate-500">{template.companyName}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {template.confidentialityText && (
            <div className="pt-2 border-t border-slate-100 text-center text-[10px] font-mono tracking-wider uppercase text-slate-400">
              {template.confidentialityText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
