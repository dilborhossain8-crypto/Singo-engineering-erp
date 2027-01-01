import React from 'react';
import { CheckCircle2, ShieldCheck, Stamp } from 'lucide-react';
import { GstBillRecord } from '../lib/types';
import { formatINR } from '../lib/format';
import { LOGO_URL } from './Sidebar';

function numberToIndianWords(amount: number): string {
  const num = Math.round(Math.max(0, amount));
  if (num === 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ' ' + ones[n % 10] : ''}`.trim();
  };
  const threeDigits = (n: number): string => {
    if (n < 100) return twoDigits(n);
    return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ' ' + twoDigits(n % 100) : ''}`.trim();
  };

  let rem = num;
  const parts: string[] = [];
  const crore = Math.floor(rem / 10000000);
  if (crore) {
    parts.push(`${threeDigits(crore)} Crore`);
    rem %= 10000000;
  }
  const lakh = Math.floor(rem / 100000);
  if (lakh) {
    parts.push(`${twoDigits(lakh)} Lakh`);
    rem %= 100000;
  }
  const thousand = Math.floor(rem / 1000);
  if (thousand) {
    parts.push(`${twoDigits(thousand)} Thousand`);
    rem %= 1000;
  }
  if (rem > 0) parts.push(threeDigits(rem));
  return `Rupees ${parts.join(' ')} Only`;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function DefaultAccountantSealSvg({
  companyName,
  designation,
}: {
  companyName: string;
  designation?: string;
}) {
  return (
    <svg viewBox="0 0 140 140" className="w-20 h-20 text-indigo-800/85 select-none">
      <circle cx="70" cy="70" r="64" fill="none" stroke="currentColor" strokeWidth="2.4" />
      <circle cx="70" cy="70" r="56" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="3 2" />
      <circle cx="70" cy="70" r="38" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <text x="70" y="34" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="currentColor" letterSpacing="0.8">
        {companyName.slice(0, 18).toUpperCase()}
      </text>
      <text x="70" y="66" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="currentColor">
        ACCOUNTS
      </text>
      <text x="70" y="79" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="currentColor">
        {(designation || 'GST AUTHORIZED').slice(0, 16).toUpperCase()}
      </text>
      <text x="70" y="114" textAnchor="middle" fontSize="8" fontWeight="700" fill="currentColor" letterSpacing="0.8">
        GUWAHATI · ASSAM
      </text>
    </svg>
  );
}

export function buildGstBillHtml(bill: GstBillRecord, personalNote?: string): string {
  const isInter = bill.supplyType === 'Inter-State (IGST)';
  const showESign =
    bill.signingStatus === 'Signed' &&
    (bill.signingMethod === 'esign' || bill.signingMethod === 'both');
  const showOwnSealSign =
    bill.signingStatus === 'Signed' &&
    (bill.signingMethod === 'seal_and_sign' || bill.signingMethod === 'both');

  const itemRows = bill.items
    .map(
      (it, idx) => `
      <tr>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">${idx + 1}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;">${escapeHtml(it.description)}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;">${escapeHtml(it.hsnSac)}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${it.quantity} ${escapeHtml(it.unit)}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatINR(it.rate))}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatINR(it.taxableValue))}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;">${it.gstRate}%</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;">${escapeHtml(formatINR(it.taxAmount))}</td>
        <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;font-family:monospace;font-weight:600;">${escapeHtml(formatINR(it.lineTotal))}</td>
      </tr>`
    )
    .join('');

  const signHtml =
    bill.signingStatus === 'Signed'
      ? `
        <div style="display:flex;justify-content:flex-end;align-items:flex-end;gap:14px;flex-wrap:wrap;">
          ${
            showOwnSealSign && bill.sealMode === 'uploaded' && bill.sealDataUrl
              ? `<img src="${bill.sealDataUrl}" alt="Seal" style="width:74px;height:74px;object-fit:contain;" />`
              : showOwnSealSign && bill.sealMode === 'default'
              ? `<div style="width:76px;height:76px;border:2px solid #3730a3;border-radius:999px;display:flex;align-items:center;justify-content:center;text-align:center;font-size:8px;font-weight:700;color:#3730a3;padding:6px;">ACCOUNTS<br/>GST SEAL<br/>SINGO ERP</div>`
              : ''
          }
          <div style="text-align:right;">
            ${
              showOwnSealSign &&
              (bill.signatureMode === 'uploaded' || bill.signatureMode === 'drawn') &&
              bill.signatureDataUrl
                ? `<img src="${bill.signatureDataUrl}" alt="Signature" style="max-height:48px;max-width:160px;object-fit:contain;margin-left:auto;display:block;margin-bottom:4px;" />`
                : showOwnSealSign && bill.signatureMode === 'script'
                ? `<div style="font-family:Georgia,serif;font-style:italic;font-size:20px;color:#1e3a8a;margin-bottom:4px;">${escapeHtml(bill.signedByName || '')}</div>`
                : ''
            }
            ${
              showESign
                ? `<div style="display:inline-block;text-align:left;border:1.5px solid #059669;background:#ecfdf5;border-radius:8px;padding:7px 10px;margin-bottom:6px;font-size:10px;color:#065f46;">
                    <div style="font-weight:700;font-size:11px;">✓ DIGITALLY e-SIGNED BY ACCOUNTANT</div>
                    <div>Signer: <strong>${escapeHtml(bill.signedByName || '')}</strong> (${escapeHtml(bill.signedByDesignation || 'Accountant')})</div>
                    <div>Cert ID: <span style="font-family:monospace;">${escapeHtml(bill.eSignCertId || 'ESIGN-SEIPL')}</span></div>
                    <div>Timestamp: ${escapeHtml(bill.signedAt || '')}</div>
                  </div>`
                : ''
            }
            <div style="font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(bill.signedByName || bill.createdByAccountantName)}</div>
            <div style="font-size:10.5px;color:#475569;">${escapeHtml(bill.signedByDesignation || bill.createdByAccountantRole)}</div>
            <div style="font-size:10px;color:#64748b;">For ${escapeHtml(bill.sellerName)}</div>
          </div>
        </div>`
      : `<div style="text-align:right;font-size:11px;color:#b45309;font-weight:600;padding:12px 0;">Pending Accountant E-Sign / Seal &amp; Signature</div>`;

  return `
    <div style="font-family:'Segoe UI',Inter,Arial,sans-serif;color:#0f172a;max-width:860px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
      ${
        personalNote
          ? `<div style="padding:14px 20px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:13px;white-space:pre-line;color:#334155;">${escapeHtml(personalNote)}</div>`
          : ''
      }
      <div style="padding:18px 22px;border-bottom:2px solid #0f172a;display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
        <div>
          <div style="font-size:18px;font-weight:800;letter-spacing:-0.01em;color:#0f172a;">${escapeHtml(bill.sellerName)}</div>
          <div style="font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(bill.sellerAddress || 'Head Office: Guwahati, Assam')}</div>
          <div style="font-size:11px;font-family:monospace;color:#1e293b;margin-top:3px;">
            <strong>GSTIN:</strong> ${escapeHtml(bill.sellerGstin)} &nbsp;|&nbsp; <strong>State:</strong> ${escapeHtml(bill.sellerStateCode || '18 - Assam')}
          </div>
        </div>
        <div style="text-align:right;">
          <div style="display:inline-block;padding:4px 10px;background:#0f172a;color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.06em;border-radius:4px;">TAX INVOICE (GST)</div>
          <div style="font-size:12px;font-family:monospace;font-weight:700;margin-top:6px;">${escapeHtml(bill.invoiceNo)}</div>
          <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(bill.invoiceDate)}${bill.dueDate ? ` · Due: ${escapeHtml(bill.dueDate)}` : ''}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #cbd5e1;">
        <div style="padding:12px 18px;border-right:1px solid #cbd5e1;font-size:11.5px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;font-weight:700;">Billed To (Recipient)</div>
          <div style="font-weight:700;font-size:13px;margin-top:3px;">${escapeHtml(bill.buyerName)}</div>
          ${bill.buyerAddress ? `<div style="color:#475569;margin-top:2px;">${escapeHtml(bill.buyerAddress)}</div>` : ''}
          <div style="font-family:monospace;margin-top:4px;font-size:11px;">GSTIN: ${escapeHtml(bill.buyerGstin || 'Unregistered / N/A')}</div>
          ${bill.buyerState ? `<div style="color:#475569;font-size:11px;">State: ${escapeHtml(bill.buyerState)}</div>` : ''}
        </div>
        <div style="padding:12px 18px;font-size:11.5px;">
          <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;font-weight:700;">Invoice Metadata</div>
          <div style="margin-top:4px;line-height:1.6;">
            <div><strong>Supply Type:</strong> ${escapeHtml(bill.supplyType)}</div>
            <div><strong>Place of Supply:</strong> ${escapeHtml(bill.placeOfSupply || bill.buyerState || 'Assam (18)')}</div>
            <div><strong>Reverse Charge:</strong> ${bill.reverseCharge ? 'Yes' : 'No'} &nbsp;|&nbsp; <strong>Sector:</strong> ${escapeHtml(bill.sector)}</div>
            ${bill.projectCode || bill.workOrderRef ? `<div><strong>Project / WO:</strong> ${escapeHtml([bill.projectCode, bill.workOrderRef].filter(Boolean).join(' · '))}</div>` : ''}
            ${bill.raBillNo || bill.boqRevisionNo !== undefined ? `<div><strong>RA Bill / BOQ:</strong> ${escapeHtml([bill.raBillNo, bill.boqRevisionNo !== undefined ? `BOQ Rev ${bill.boqRevisionNo}` : ''].filter(Boolean).join(' · '))}</div>` : ''}
            ${bill.ewayBillNo ? `<div><strong>e-Way Bill:</strong> <span style="font-family:monospace;">${escapeHtml(bill.ewayBillNo)}</span></div>` : ''}
          </div>
        </div>
      </div>

      <div style="padding:14px 18px;">
        <table style="width:100%;border-collapse:collapse;font-size:11px;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">#</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:left;">Description of Goods / Services</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">HSN/SAC</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;">Qty</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;">Rate</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;">Taxable</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">GST %</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;">Tax Amt</th>
              <th style="padding:7px 8px;border:1px solid #cbd5e1;text-align:right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemRows}
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;gap:18px;margin-top:14px;flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;font-size:11px;">
            <div style="padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;">
              <div style="font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;">Amount Chargeable (in words)</div>
              <div style="font-weight:700;margin-top:3px;color:#0f172a;">${escapeHtml(numberToIndianWords(bill.grandTotal))}</div>
            </div>
            <div style="margin-top:8px;color:#475569;font-size:10.5px;">
              <strong>Prepared By:</strong> ${escapeHtml(bill.createdByAccountantName)} (${escapeHtml(bill.createdByAccountantRole)})<br/>
              <strong>Payment Status:</strong> ${escapeHtml(bill.paymentStatus)}${bill.paymentRefNo ? ` · Ref: ${escapeHtml(bill.paymentRefNo)}` : ''}
            </div>
          </div>

          <div style="width:270px;font-size:11.5px;border:1px solid #cbd5e1;border-radius:6px;overflow:hidden;">
            <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
              <span>Taxable Value</span><span style="font-family:monospace;">${escapeHtml(formatINR(bill.taxableAmount))}</span>
            </div>
            ${
              isInter
                ? `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
                    <span>IGST</span><span style="font-family:monospace;">${escapeHtml(formatINR(bill.igstAmount))}</span>
                  </div>`
                : `<div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
                    <span>CGST</span><span style="font-family:monospace;">${escapeHtml(formatINR(bill.cgstAmount))}</span>
                  </div>
                  <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
                    <span>SGST</span><span style="font-family:monospace;">${escapeHtml(formatINR(bill.sgstAmount))}</span>
                  </div>`
            }
            <div style="display:flex;justify-content:space-between;padding:6px 10px;border-bottom:1px solid #e2e8f0;">
              <span>Round Off</span><span style="font-family:monospace;">${bill.roundOff >= 0 ? '+' : ''}${bill.roundOff.toFixed(2)}</span>
            </div>
            <div style="display:flex;justify-content:space-between;padding:8px 10px;background:#0f172a;color:#ffffff;font-weight:700;font-size:13px;">
              <span>Grand Total</span><span style="font-family:monospace;">${escapeHtml(formatINR(bill.grandTotal))}</span>
            </div>
          </div>
        </div>

        <div style="margin-top:18px;padding-top:14px;border-top:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;">
          <div style="font-size:10px;color:#64748b;max-width:340px;">
            <strong>Declaration:</strong> We declare that this GST Tax Invoice shows the actual price of goods/services described and that all particulars are true and correct under CGST/SGST/IGST Act.
          </div>
          <div>${signHtml}</div>
        </div>
      </div>
    </div>
  `;
}

export function GstInvoicePreview({ bill }: { bill: GstBillRecord }) {
  const isInter = bill.supplyType === 'Inter-State (IGST)';
  const showESign =
    bill.signingStatus === 'Signed' &&
    (bill.signingMethod === 'esign' || bill.signingMethod === 'both');
  const showOwnSealSign =
    bill.signingStatus === 'Signed' &&
    (bill.signingMethod === 'seal_and_sign' || bill.signingMethod === 'both');

  return (
    <div className="bg-white text-slate-900 border border-slate-300 rounded-xl overflow-hidden shadow-xs text-xs">
      {/* Header */}
      <div className="p-5 border-b-2 border-slate-900 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <img
            src={LOGO_URL}
            alt="Singo Engineering"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
          />
          <div>
            <h4 className="font-display text-base font-bold text-slate-900">{bill.sellerName}</h4>
            <p className="text-[11px] text-slate-600">
              {bill.sellerAddress || 'Head Office: Guwahati, Assam'}
            </p>
            <p className="text-[11px] font-mono text-slate-800 mt-0.5">
              <strong>GSTIN:</strong> {bill.sellerGstin} · <strong>State:</strong>{' '}
              {bill.sellerStateCode || '18 - Assam'}
            </p>
          </div>
        </div>
        <div className="text-right">
          <span className="inline-block px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold tracking-wider uppercase">
            TAX INVOICE (GST)
          </span>
          <div className="font-mono text-sm font-bold text-slate-900 mt-1.5">{bill.invoiceNo}</div>
          <div className="text-[11px] text-slate-600">
            Date: {bill.invoiceDate}
            {bill.dueDate ? ` · Due: ${bill.dueDate}` : ''}
          </div>
        </div>
      </div>

      {/* Buyer & Metadata */}
      <div className="grid grid-cols-1 md:grid-cols-2 border-b border-slate-200">
        <div className="p-4 md:border-r border-slate-200 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Billed To (Recipient)
          </div>
          <div className="text-sm font-bold text-slate-900">{bill.buyerName}</div>
          {bill.buyerAddress && <div className="text-[11px] text-slate-600">{bill.buyerAddress}</div>}
          <div className="font-mono text-[11px] text-slate-800">
            GSTIN: {bill.buyerGstin || 'Unregistered / N/A'}
          </div>
          {bill.buyerState && <div className="text-[11px] text-slate-600">State: {bill.buyerState}</div>}
          {bill.buyerEmail && <div className="text-[11px] font-mono text-slate-500">{bill.buyerEmail}</div>}
        </div>
        <div className="p-4 space-y-1 text-[11px]">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Statutory &amp; Dispatch Details
          </div>
          <div>
            <strong>Supply Type:</strong> {bill.supplyType}
          </div>
          <div>
            <strong>Place of Supply:</strong> {bill.placeOfSupply || bill.buyerState || 'Assam (18)'}
          </div>
          <div>
            <strong>Reverse Charge:</strong> {bill.reverseCharge ? 'Yes' : 'No'} · <strong>Sector:</strong>{' '}
            {bill.sector}
          </div>
          {(bill.projectCode || bill.workOrderRef || bill.salesNo) && (
            <div>
              <strong>Ref:</strong>{' '}
              {[bill.projectCode, bill.workOrderRef, bill.salesNo].filter(Boolean).join(' · ')}
            </div>
          )}
          {(bill.raBillNo || bill.boqRevisionNo !== undefined) && (
            <div>
              <strong>RA Bill / BOQ:</strong>{' '}
              {[bill.raBillNo, bill.boqRevisionNo !== undefined ? `BOQ Rev ${bill.boqRevisionNo}` : '']
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          {bill.ewayBillNo && (
            <div>
              <strong>e-Way Bill:</strong> <span className="font-mono">{bill.ewayBillNo}</span>
            </div>
          )}
        </div>
      </div>

      {/* Line Items */}
      <div className="p-4 overflow-x-auto">
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr className="bg-slate-100 text-slate-700">
              <th className="p-2 border border-slate-300 text-center w-8">#</th>
              <th className="p-2 border border-slate-300 text-left">Description</th>
              <th className="p-2 border border-slate-300 text-center">HSN/SAC</th>
              <th className="p-2 border border-slate-300 text-right">Qty</th>
              <th className="p-2 border border-slate-300 text-right">Rate</th>
              <th className="p-2 border border-slate-300 text-right">Taxable</th>
              <th className="p-2 border border-slate-300 text-center">GST</th>
              <th className="p-2 border border-slate-300 text-right">Tax Amt</th>
              <th className="p-2 border border-slate-300 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {bill.items.map((it, i) => (
              <tr key={i}>
                <td className="p-2 border border-slate-300 text-center">{i + 1}</td>
                <td className="p-2 border border-slate-300 font-medium">{it.description}</td>
                <td className="p-2 border border-slate-300 text-center font-mono">{it.hsnSac}</td>
                <td className="p-2 border border-slate-300 text-right font-mono">
                  {it.quantity} {it.unit}
                </td>
                <td className="p-2 border border-slate-300 text-right font-mono">{formatINR(it.rate)}</td>
                <td className="p-2 border border-slate-300 text-right font-mono">
                  {formatINR(it.taxableValue)}
                </td>
                <td className="p-2 border border-slate-300 text-center font-mono">{it.gstRate}%</td>
                <td className="p-2 border border-slate-300 text-right font-mono">
                  {formatINR(it.taxAmount)}
                </td>
                <td className="p-2 border border-slate-300 text-right font-mono font-semibold">
                  {formatINR(it.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals & Amount in Words */}
        <div className="mt-4 flex flex-col md:flex-row justify-between gap-4">
          <div className="flex-1 space-y-2">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Amount Chargeable (in words)
              </div>
              <div className="text-xs font-bold text-slate-900 mt-0.5">
                {numberToIndianWords(bill.grandTotal)}
              </div>
            </div>
            <div className="text-[11px] text-slate-600 space-y-0.5">
              <div>
                <strong>Prepared By Accountant:</strong> {bill.createdByAccountantName} (
                {bill.createdByAccountantRole})
              </div>
              <div>
                <strong>Payment Status:</strong> {bill.paymentStatus}
                {bill.paymentRefNo ? ` · Ref: ${bill.paymentRefNo}` : ''}
              </div>
            </div>
          </div>

          <div className="w-full md:w-72 border border-slate-300 rounded-lg overflow-hidden text-xs">
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="text-slate-600">Taxable Value</span>
              <span className="font-mono">{formatINR(bill.taxableAmount)}</span>
            </div>
            {isInter ? (
              <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                <span className="text-slate-600">IGST</span>
                <span className="font-mono">{formatINR(bill.igstAmount)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                  <span className="text-slate-600">CGST</span>
                  <span className="font-mono">{formatINR(bill.cgstAmount)}</span>
                </div>
                <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
                  <span className="text-slate-600">SGST</span>
                  <span className="font-mono">{formatINR(bill.sgstAmount)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between px-3 py-1.5 border-b border-slate-200">
              <span className="text-slate-600">Round Off</span>
              <span className="font-mono">
                {bill.roundOff >= 0 ? '+' : ''}
                {bill.roundOff.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between px-3 py-2 bg-slate-900 text-white font-bold text-sm">
              <span>Grand Total</span>
              <span className="font-mono">{formatINR(bill.grandTotal)}</span>
            </div>
          </div>
        </div>

        {/* Signatory / E-Sign & Seal Footer */}
        <div className="mt-5 pt-4 border-t border-slate-300 flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4">
          <p className="text-[10px] text-slate-500 max-w-sm leading-relaxed">
            <strong>Declaration:</strong> We declare that this GST Tax Invoice shows the actual price of
            the goods/services described and that all particulars are true and correct.
          </p>

          <div className="w-full sm:w-auto flex flex-col items-end">
            {bill.signingStatus === 'Signed' ? (
              <div className="flex flex-wrap items-end justify-end gap-3">
                {showOwnSealSign && bill.sealMode === 'uploaded' && bill.sealDataUrl && (
                  <img
                    src={bill.sealDataUrl}
                    alt="Accountant Seal"
                    className="w-20 h-20 object-contain"
                  />
                )}
                {showOwnSealSign && bill.sealMode === 'default' && (
                  <DefaultAccountantSealSvg
                    companyName={bill.sellerName}
                    designation={bill.signedByDesignation}
                  />
                )}

                <div className="text-right space-y-1.5">
                  {showOwnSealSign &&
                    (bill.signatureMode === 'uploaded' || bill.signatureMode === 'drawn') &&
                    bill.signatureDataUrl && (
                      <img
                        src={bill.signatureDataUrl}
                        alt="Accountant Signature"
                        className="h-12 max-w-[170px] object-contain ml-auto"
                      />
                    )}
                  {showOwnSealSign && bill.signatureMode === 'script' && (
                    <div className="font-serif italic text-xl text-indigo-900">
                      {bill.signedByName}
                    </div>
                  )}

                  {showESign && (
                    <div className="inline-block text-left rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-2 text-[10px] text-emerald-900">
                      <div className="flex items-center gap-1 font-bold text-emerald-800">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        DIGITALLY e-SIGNED BY ACCOUNTANT
                      </div>
                      <div className="mt-0.5">
                        Signer: <strong>{bill.signedByName}</strong> ({bill.signedByDesignation})
                      </div>
                      <div className="font-mono">Cert: {bill.eSignCertId}</div>
                      <div>Signed: {bill.signedAt}</div>
                    </div>
                  )}

                  <div className="pt-0.5">
                    <div className="text-xs font-bold text-slate-900 flex items-center justify-end gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {bill.signedByName || bill.createdByAccountantName}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {bill.signedByDesignation || bill.createdByAccountantRole}
                    </div>
                    <div className="text-[10px] text-slate-500">For {bill.sellerName}</div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-[11px] font-medium">
                <Stamp className="w-3.5 h-3.5" />
                Unsigned — Awaiting Accountant E-Sign or Own Seal &amp; Sign
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
