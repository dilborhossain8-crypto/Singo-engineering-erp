import { LOGO_URL } from '../components/Sidebar';
import { formatINR } from './format';
import { printHtmlToPdf } from './pdfExport';
import {
  ProjectRecord,
  WoBoqItem,
  WoBoqRevisionRecord,
  WoRaBillRecord,
} from './types';

export interface PerRaBillCell {
  qty: number;
  amount: number;
}

export interface WoBoqExecutionRow {
  item: WoBoqItem;
  perBill: Record<string, PerRaBillCell>;
  totalBilledQty: number;
  totalBilledAmount: number;
  balanceQty: number;
  balanceAmount: number;
  progressPercent: number;
}

export interface WoBoqExecutionSummary {
  sortedRaBills: WoRaBillRecord[];
  rows: WoBoqExecutionRow[];
  totals: {
    originalBoqTotal: number;
    activeBoqTotal: number;
    variationDelta: number;
    perBillTotals: Record<string, number>;
    totalBilledAmount: number;
    totalBalanceAmount: number;
    totalBoqQty: number;
    totalBilledQty: number;
    totalBalanceQty: number;
    overallProgressPercent: number;
  };
}

export function raBillKey(bill: WoRaBillRecord): string {
  return bill.id || bill.raBillNo;
}

/**
 * Single source of truth for WO BOQ item-wise execution across all non-rejected RA Bills,
 * computing per-RA-Bill-No. Qty & Amount, Total Billed Qty & Amount, and Total Balance Qty & Amount.
 */
export function computeWoBoqExecutionSummary(
  boqItems: WoBoqItem[],
  raBills: WoRaBillRecord[],
  projectId?: string
): WoBoqExecutionSummary {
  const filteredBoq = (projectId ? boqItems.filter((i) => i.projectId === projectId) : boqItems)
    .slice()
    .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999) || a.itemNo.localeCompare(b.itemNo));

  const sortedRaBills = (projectId ? raBills.filter((b) => b.projectId === projectId) : raBills)
    .filter((b) => b.hoStatus !== 'Rejected')
    .slice()
    .sort(
      (a, b) =>
        (a.billDate || '').localeCompare(b.billDate || '') ||
        (a.raBillNo || '').localeCompare(b.raBillNo || '')
    );

  const perBillTotals: Record<string, number> = {};
  sortedRaBills.forEach((b) => {
    perBillTotals[raBillKey(b)] = 0;
  });

  let originalBoqTotal = 0;
  let activeBoqTotal = 0;
  let totalBilledAmount = 0;
  let totalBalanceAmount = 0;
  let totalBoqQty = 0;
  let totalBilledQty = 0;
  let totalBalanceQty = 0;

  const rows: WoBoqExecutionRow[] = filteredBoq.map((item) => {
    const isOmitted = item.status === 'Omitted';
    const perBill: Record<string, PerRaBillCell> = {};
    let rowBilledQty = 0;
    let rowBilledAmt = 0;

    sortedRaBills.forEach((bill) => {
      const bKey = raBillKey(bill);
      let q = 0;
      let amt = 0;
      (bill.items || []).forEach((line) => {
        const matchesId = Boolean(item.id && line.boqItemId === item.id);
        const matchesCode =
          !matchesId &&
          line.itemNo.trim().toLowerCase() === item.itemNo.trim().toLowerCase();
        if (matchesId || matchesCode) {
          q += Number(line.currentQty) || 0;
          amt += Number(line.currentAmount) || 0;
        }
      });
      q = Math.round(q * 1000) / 1000;
      amt = Math.round(amt * 100) / 100;
      perBill[bKey] = { qty: q, amount: amt };
      rowBilledQty += q;
      rowBilledAmt += amt;
      perBillTotals[bKey] = Math.round((perBillTotals[bKey] + amt) * 100) / 100;
    });

    rowBilledQty = Math.round(rowBilledQty * 1000) / 1000;
    rowBilledAmt = Math.round(rowBilledAmt * 100) / 100;

    const balanceQty = isOmitted
      ? 0
      : Math.max(0, Math.round((item.revisedQty - rowBilledQty) * 1000) / 1000);
    const balanceAmount = isOmitted
      ? 0
      : Math.max(0, Math.round(balanceQty * item.revisedRate * 100) / 100);
    const progressPercent =
      !isOmitted && item.revisedQty > 0
        ? Math.min(100, (rowBilledQty / item.revisedQty) * 100)
        : 0;

    originalBoqTotal += Number(item.originalAmount) || 0;
    if (!isOmitted) {
      activeBoqTotal += Number(item.revisedAmount) || 0;
      totalBoqQty += Number(item.revisedQty) || 0;
      totalBilledQty += rowBilledQty;
      totalBalanceQty += balanceQty;
      totalBalanceAmount += balanceAmount;
    }
    totalBilledAmount += rowBilledAmt;

    return {
      item,
      perBill,
      totalBilledQty: rowBilledQty,
      totalBilledAmount: rowBilledAmt,
      balanceQty,
      balanceAmount,
      progressPercent,
    };
  });

  originalBoqTotal = Math.round(originalBoqTotal * 100) / 100;
  activeBoqTotal = Math.round(activeBoqTotal * 100) / 100;
  totalBilledAmount = Math.round(totalBilledAmount * 100) / 100;
  totalBalanceAmount = Math.round(totalBalanceAmount * 100) / 100;
  totalBoqQty = Math.round(totalBoqQty * 1000) / 1000;
  totalBilledQty = Math.round(totalBilledQty * 1000) / 1000;
  totalBalanceQty = Math.round(totalBalanceQty * 1000) / 1000;

  return {
    sortedRaBills,
    rows,
    totals: {
      originalBoqTotal,
      activeBoqTotal,
      variationDelta: Math.round((activeBoqTotal - originalBoqTotal) * 100) / 100,
      perBillTotals,
      totalBilledAmount,
      totalBalanceAmount,
      totalBoqQty,
      totalBilledQty,
      totalBalanceQty,
      overallProgressPercent:
        activeBoqTotal > 0 ? Math.min(100, (totalBilledAmount / activeBoqTotal) * 100) : 0,
    },
  };
}

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtQty(n: number): string {
  if (!n) return '—';
  return n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
}

export function printWoAbstractPdf(params: {
  project: ProjectRecord;
  boqItems: WoBoqItem[];
  raBills: WoRaBillRecord[];
  revisions?: WoBoqRevisionRecord[];
}): void {
  const { project, boqItems, raBills, revisions = [] } = params;
  const summary = computeWoBoqExecutionSummary(boqItems, raBills, project.id);
  const { sortedRaBills, rows, totals } = summary;

  const projectRevs = (project.id ? revisions.filter((r) => r.projectId === project.id) : revisions)
    .slice()
    .sort((a, b) => a.revisionNo - b.revisionNo);

  const generatedAt = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const absoluteLogoUrl =
    typeof window !== 'undefined' && LOGO_URL.startsWith('/')
      ? `${window.location.origin}${LOGO_URL}`
      : LOGO_URL;

  // Section A: RA Bill No.-wise Financial Abstract
  const raTotals = sortedRaBills.reduce(
    (acc, b) => ({
      gross: acc.gross + (Number(b.currentGrossAmount) || 0),
      esc: acc.esc + (Number(b.escalationAmount) || 0),
      gst: acc.gst + (Number(b.gstAmount) || 0),
      ded: acc.ded + (Number(b.totalDeductions) || 0),
      net: acc.net + (Number(b.netPayable) || 0),
    }),
    { gross: 0, esc: 0, gst: 0, ded: 0, net: 0 }
  );

  const raAbstractRowsHtml =
    sortedRaBills.length === 0
      ? `<tr><td colspan="10" style="text-align:center;color:#64748b;padding:12px;">No RA Bills have been raised against this Work Order yet.</td></tr>`
      : sortedRaBills
          .map(
            (b, idx) => `
          <tr class="${idx % 2 === 1 ? 'alt' : ''}">
            <td style="font-family:monospace;font-weight:600;white-space:nowrap;">${esc(b.raBillNo)}</td>
            <td style="white-space:nowrap;">${esc(b.billDate)}</td>
            <td style="font-family:monospace;">${esc(b.mbRefNo || '—')}</td>
            <td style="text-align:center;font-family:monospace;">Rev ${b.boqRevisionNo ?? 0}</td>
            <td style="text-align:right;font-family:monospace;font-weight:600;">${formatINR(b.currentGrossAmount)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(b.cumulativeGrossAmount)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(b.gstAmount)}</td>
            <td style="text-align:right;font-family:monospace;color:#b45309;">−${formatINR(b.totalDeductions)}</td>
            <td style="text-align:right;font-family:monospace;font-weight:700;color:#15803d;">${formatINR(b.netPayable)}</td>
            <td style="white-space:nowrap;">${esc(b.hoStatus)}${b.gstBillNo ? ` · ${esc(b.gstBillNo)}` : ''}</td>
          </tr>`
          )
          .join('');

  // Section B: BOQ Item-wise Measurement & Balance Abstract (with per-RA-Bill-No. columns)
  const raColHeadersHtml = sortedRaBills
    .map(
      (b) =>
        `<th style="text-align:right;">${esc(b.raBillNo)}<div style="font-weight:400;font-size:8px;color:#64748b;">Qty / Amt</div></th>`
    )
    .join('');

  const boqRowsHtml =
    rows.length === 0
      ? `<tr><td colspan="${9 + sortedRaBills.length}" style="text-align:center;color:#64748b;padding:12px;">No BOQ line items registered for this Work Order.</td></tr>`
      : rows
          .map((row, idx) => {
            const { item } = row;
            const isOmitted = item.status === 'Omitted';
            const raCellsHtml = sortedRaBills
              .map((b) => {
                const cell = row.perBill[raBillKey(b)] || { qty: 0, amount: 0 };
                return `<td style="text-align:right;font-family:monospace;white-space:nowrap;">
                  <div>${fmtQty(cell.qty)}</div>
                  <div style="font-size:8.5px;color:#475569;">${cell.amount > 0 ? formatINR(cell.amount) : '—'}</div>
                </td>`;
              })
              .join('');

            return `
            <tr class="${idx % 2 === 1 ? 'alt' : ''}" style="${isOmitted ? 'opacity:0.55;text-decoration:line-through;' : ''}">
              <td style="font-family:monospace;font-weight:600;white-space:nowrap;">${esc(item.itemNo)}</td>
              <td>
                <div style="font-weight:500;">${esc(item.description)}</div>
                <div style="font-size:8px;color:#64748b;">HSN: ${esc(item.hsnSac || '9954')} · ${esc(item.status)}</div>
              </td>
              <td style="text-align:center;white-space:nowrap;">${esc(item.unit)}</td>
              <td style="text-align:right;font-family:monospace;">${item.revisedQty.toLocaleString('en-IN')}</td>
              <td style="text-align:right;font-family:monospace;">${formatINR(item.revisedRate)}</td>
              <td style="text-align:right;font-family:monospace;font-weight:600;">${formatINR(item.revisedAmount)}</td>
              ${raCellsHtml}
              <td style="text-align:right;font-family:monospace;background:#f0fdf4;white-space:nowrap;">
                <div style="font-weight:600;color:#15803d;">${fmtQty(row.totalBilledQty)}</div>
                <div style="font-size:8.5px;color:#166534;">${formatINR(row.totalBilledAmount)}</div>
              </td>
              <td style="text-align:right;font-family:monospace;background:#eff6ff;white-space:nowrap;">
                <div style="font-weight:600;color:#1d4ed8;">${row.balanceQty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</div>
                <div style="font-size:8.5px;color:#1e3a8a;font-weight:600;">${formatINR(row.balanceAmount)}</div>
              </td>
            </tr>`;
          })
          .join('');

  const raFooterTotalsHtml = sortedRaBills
    .map(
      (b) =>
        `<td style="text-align:right;font-family:monospace;font-weight:700;">${formatINR(
          totals.perBillTotals[raBillKey(b)] || 0
        )}</td>`
    )
    .join('');

  const revHtml =
    projectRevs.length > 0
      ? `
      <h3>Section C · BOQ Revision &amp; Variation Audit Trail</h3>
      <table>
        <thead>
          <tr>
            <th>Rev</th>
            <th>Revision Ref</th>
            <th>Date</th>
            <th>Reason / Source File</th>
            <th style="text-align:right;">Previous BOQ</th>
            <th style="text-align:right;">Revised BOQ</th>
            <th style="text-align:right;">Variation Delta</th>
          </tr>
        </thead>
        <tbody>
          ${projectRevs
            .map(
              (r, i) => `
            <tr class="${i % 2 === 1 ? 'alt' : ''}">
              <td style="font-family:monospace;font-weight:600;">Rev ${r.revisionNo}</td>
              <td style="font-family:monospace;">${esc(r.revisionRef)}</td>
              <td>${esc(r.revisionDate)}</td>
              <td>${esc(r.reason)}${r.sourceFileName ? ` (${esc(r.sourceFileName)})` : ''}</td>
              <td style="text-align:right;font-family:monospace;">${formatINR(r.previousValue)}</td>
              <td style="text-align:right;font-family:monospace;font-weight:600;">${formatINR(r.revisedValue)}</td>
              <td style="text-align:right;font-family:monospace;">${r.deltaValue >= 0 ? '+' : ''}${formatINR(r.deltaValue)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>WO Abstract — ${esc(project.projectCode)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand img { width: 40px; height: 40px; border-radius: 8px; object-fit: cover; border: 1px solid #cbd5e1; }
    .brand h1 { margin: 0; font-size: 15px; letter-spacing: -0.01em; }
    .brand p { margin: 2px 0 0; font-size: 9.5px; color: #475569; }
    .doc-title { text-align: right; }
    .doc-title h2 { margin: 0; font-size: 13.5px; color: #1e3a8a; letter-spacing: 0.02em; }
    .doc-title p { margin: 2px 0 0; font-size: 9.5px; color: #64748b; }
    .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 9.5px; }
    .meta-table td { border: 1px solid #cbd5e1; padding: 5px 8px; vertical-align: top; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .kpi {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .kpi-lbl { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; font-weight: 600; }
    .kpi-val { margin-top: 3px; font-size: 13px; font-weight: 700; font-family: monospace; color: #0f172a; }
    .kpi-sub { margin-top: 2px; font-size: 8.5px; color: #475569; }
    h3 {
      margin: 14px 0 6px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1e3a8a;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 4px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 9px; margin-bottom: 10px; }
    th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
      padding: 6px 6px;
      border: 1px solid #cbd5e1;
      text-align: left;
      white-space: nowrap;
    }
    td {
      padding: 5px 6px;
      border: 1px solid #e2e8f0;
      color: #1e293b;
      vertical-align: top;
      font-variant-numeric: tabular-nums;
    }
    tr.alt td { background: #f8fafc; }
    tfoot td {
      background: #f1f5f9 !important;
      border-top: 1.5px solid #64748b;
      font-weight: 700;
    }
    .sign-grid {
      margin-top: 22px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
      font-size: 9.5px;
      color: #334155;
    }
    .sign-box {
      border-top: 1px solid #94a3b8;
      padding-top: 6px;
      margin-top: 28px;
    }
    .footer {
      margin-top: 14px;
      padding-top: 6px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 8.5px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <img src="${esc(absoluteLogoUrl)}" alt="Singo Engineering" />
      <div>
        <h1>SINGO ENGINEERING INDIA PVT LTD</h1>
        <p>Enterprise EPC &amp; Infrastructure ERP · CIN: U45201AS2018PTC · Guwahati, Assam</p>
      </div>
    </div>
    <div class="doc-title">
      <h2>WORK ORDER ABSTRACT &amp; BOQ EXECUTION STATEMENT</h2>
      <p>WO Code: ${esc(project.projectCode)} · Active BOQ Rev ${project.boqRevisionNo ?? 0} · Generated ${esc(generatedAt)}</p>
    </div>
  </div>

  <table class="meta-table">
    <tr>
      <td style="width:36%;">
        <strong>Work Order / Project:</strong> ${esc(project.projectCode)} — ${esc(project.name)}<br/>
        <strong>WO / LoA Reference:</strong> ${esc(project.loaRef || '—')}
      </td>
      <td style="width:34%;">
        <strong>Client / Authority:</strong> ${esc(project.client)}<br/>
        <strong>Sector / Location:</strong> ${esc(project.sector)} ${project.departmentType ? `(${esc(project.departmentType)})` : ''} · ${esc(project.location || '—')}
      </td>
      <td style="width:30%;">
        <strong>DPR Document:</strong> ${esc(project.dprFileName || 'Pending DPR')}<br/>
        <strong>Contract Period:</strong> ${esc(project.startDate || '—')} to ${esc(project.endDate || '—')} · Ret: ${project.retentionPercent ?? 5}%
      </td>
    </tr>
  </table>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-lbl">Active WO BOQ Value (Rev ${project.boqRevisionNo ?? 0})</div>
      <div class="kpi-val">${formatINR(totals.activeBoqTotal)}</div>
      <div class="kpi-sub">Original: ${formatINR(totals.originalBoqTotal)} · ${rows.filter((r) => r.item.status !== 'Omitted').length} active items</div>
    </div>
    <div class="kpi">
      <div class="kpi-lbl">Total Billed Across ${sortedRaBills.length} RA Bill${sortedRaBills.length === 1 ? '' : 's'}</div>
      <div class="kpi-val" style="color:#15803d;">${formatINR(totals.totalBilledAmount)}</div>
      <div class="kpi-sub">Billed Qty Sum: ${totals.totalBilledQty.toLocaleString('en-IN')} · ${totals.overallProgressPercent.toFixed(1)}% executed</div>
    </div>
    <div class="kpi">
      <div class="kpi-lbl">Total Balance BOQ Amount</div>
      <div class="kpi-val" style="color:#1d4ed8;">${formatINR(totals.totalBalanceAmount)}</div>
      <div class="kpi-sub">Balance Qty Sum: ${totals.totalBalanceQty.toLocaleString('en-IN')} · ${(100 - totals.overallProgressPercent).toFixed(1)}% remaining</div>
    </div>
    <div class="kpi">
      <div class="kpi-lbl">Net Payable Certified (RA Bills)</div>
      <div class="kpi-val">${formatINR(raTotals.net)}</div>
      <div class="kpi-sub">GST: ${formatINR(raTotals.gst)} · Deductions: −${formatINR(raTotals.ded)}</div>
    </div>
  </div>

  <h3>Section A · RA Bill No.-wise Financial Abstract</h3>
  <table>
    <thead>
      <tr>
        <th>RA Bill No.</th>
        <th>Bill Date</th>
        <th>e-MB Ref</th>
        <th style="text-align:center;">BOQ Rev</th>
        <th style="text-align:right;">This Bill Gross</th>
        <th style="text-align:right;">Cumulative Gross</th>
        <th style="text-align:right;">GST Amount</th>
        <th style="text-align:right;">Total Deductions</th>
        <th style="text-align:right;">Net Payable</th>
        <th>HO Status / GST Inv</th>
      </tr>
    </thead>
    <tbody>
      ${raAbstractRowsHtml}
    </tbody>
    ${
      sortedRaBills.length > 0
        ? `<tfoot>
          <tr>
            <td colspan="4" style="text-align:right;">Total Across ${sortedRaBills.length} RA Bill${sortedRaBills.length === 1 ? '' : 's'}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(raTotals.gross)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(raTotals.gross)}</td>
            <td style="text-align:right;font-family:monospace;">${formatINR(raTotals.gst)}</td>
            <td style="text-align:right;font-family:monospace;">−${formatINR(raTotals.ded)}</td>
            <td style="text-align:right;font-family:monospace;color:#15803d;">${formatINR(raTotals.net)}</td>
            <td></td>
          </tr>
        </tfoot>`
        : ''
    }
  </table>

  <h3>Section B · BOQ Item-wise Execution, RA Bill No.-wise Quantities &amp; Total Balance Statement</h3>
  <table>
    <thead>
      <tr>
        <th>Code</th>
        <th>BOQ Description &amp; HSN</th>
        <th style="text-align:center;">Unit</th>
        <th style="text-align:right;">Active Qty</th>
        <th style="text-align:right;">Rate (₹)</th>
        <th style="text-align:right;">Active BOQ Amt</th>
        ${raColHeadersHtml}
        <th style="text-align:right;background:#dcfce7;">Total Billed<div style="font-weight:400;font-size:8px;color:#166534;">Qty / Amt</div></th>
        <th style="text-align:right;background:#dbeafe;">Total Balance<div style="font-weight:400;font-size:8px;color:#1e3a8a;">Qty / Amt</div></th>
      </tr>
    </thead>
    <tbody>
      ${boqRowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="5" style="text-align:right;">Grand Total (Active BOQ vs. Billed vs. Balance)</td>
        <td style="text-align:right;font-family:monospace;">${formatINR(totals.activeBoqTotal)}</td>
        ${raFooterTotalsHtml}
        <td style="text-align:right;font-family:monospace;color:#15803d;">${formatINR(totals.totalBilledAmount)}</td>
        <td style="text-align:right;font-family:monospace;color:#1d4ed8;">${formatINR(totals.totalBalanceAmount)}</td>
      </tr>
    </tfoot>
  </table>

  ${revHtml}

  <div class="sign-grid">
    <div class="sign-box"><strong>Prepared By</strong><br/>Billing Engineer / Quantity Surveyor</div>
    <div class="sign-box"><strong>Checked &amp; Verified By</strong><br/>Project Manager / Site In-Charge</div>
    <div class="sign-box"><strong>Approved By</strong><br/>Head Office Approver / Director</div>
  </div>

  <div class="footer">
    <span>Singo Engineering ERP · Official Work Order Abstract &amp; BOQ Balance Statement</span>
    <span>WO: ${esc(project.projectCode)} · Rev ${project.boqRevisionNo ?? 0} · Generated ${esc(generatedAt)}</span>
  </div>
</body>
</html>`;

  printHtmlToPdf(html, `WO-Abstract-${project.projectCode}`);
}
