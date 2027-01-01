import { LOGO_URL } from '../components/Sidebar';
import { formatDate, formatINR } from './format';

export interface PdfTableColumn {
  label: string;
  align?: 'left' | 'right';
}

export interface PdfTableOptions {
  title: string;
  subtitle?: string;
  exportName: string;
  columns: PdfTableColumn[];
  rows: (string | number | undefined)[][];
  meta?: { label: string; value: string }[];
  landscape?: boolean;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Prints an HTML document directly to PDF using a hidden iframe so it works
 * cleanly inside sandboxed iframes without ever calling window.open().
 */
export function printHtmlToPdf(html: string, title = 'Singo Engineering ERP Report'): void {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();
  doc.title = title;

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 2500);
    }
  };

  window.setTimeout(triggerPrint, 320);
}

export function exportTableToPdf(options: PdfTableOptions): void {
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

  const colCount = options.columns.length;
  const landscape = options.landscape ?? colCount >= 6;

  const metaHtml =
    options.meta && options.meta.length > 0
      ? `<div class="meta-grid">${options.meta
          .map(
            (m) =>
              `<div class="meta-item"><span class="meta-lbl">${escapeHtml(m.label)}</span><span class="meta-val">${escapeHtml(m.value)}</span></div>`
          )
          .join('')}</div>`
      : '';

  const theadHtml = options.columns
    .map(
      (c) =>
        `<th style="text-align:${c.align === 'right' ? 'right' : 'left'}">${escapeHtml(c.label)}</th>`
    )
    .join('');

  const tbodyHtml = options.rows
    .map(
      (r, idx) =>
        `<tr class="${idx % 2 === 1 ? 'alt' : ''}">${r
          .map((cell, ci) => {
            const align = options.columns[ci]?.align === 'right' ? 'right' : 'left';
            return `<td style="text-align:${align}">${escapeHtml(cell ?? '—')}</td>`;
          })
          .join('')}</tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(options.exportName)}</title>
  <style>
    @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 12mm; }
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
      border-bottom: 2px solid #1e3a8a;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand img {
      width: 40px;
      height: 40px;
      border-radius: 8px;
      object-fit: cover;
      border: 1px solid #cbd5e1;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      letter-spacing: -0.01em;
      color: #0f172a;
    }
    .brand p {
      margin: 2px 0 0;
      font-size: 10px;
      color: #475569;
    }
    .doc-title {
      text-align: right;
    }
    .doc-title h2 {
      margin: 0;
      font-size: 14px;
      color: #1e3a8a;
    }
    .doc-title p {
      margin: 2px 0 0;
      font-size: 10px;
      color: #64748b;
    }
    .meta-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      margin-bottom: 12px;
      padding: 8px 10px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
    }
    .meta-lbl {
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
      font-weight: 600;
    }
    .meta-val {
      font-size: 11px;
      font-weight: 600;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
    }
    th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
      padding: 7px 8px;
      border-top: 1px solid #cbd5e1;
      border-bottom: 1px solid #94a3b8;
      white-space: nowrap;
    }
    td {
      padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0;
      color: #1e293b;
      vertical-align: top;
      font-variant-numeric: tabular-nums;
      word-break: break-word;
    }
    tr.alt td {
      background: #f8fafc;
    }
    .footer {
      margin-top: 16px;
      padding-top: 8px;
      border-top: 1px solid #cbd5e1;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="brand">
      <img src="${escapeHtml(absoluteLogoUrl)}" alt="Singo Engineering" />
      <div>
        <h1>SINGO ENGINEERING INDIA PVT LTD</h1>
        <p>Enterprise EPC &amp; Infrastructure ERP · CIN: U45201AS2018PTC · Guwahati, Assam</p>
      </div>
    </div>
    <div class="doc-title">
      <h2>${escapeHtml(options.title)}</h2>
      <p>${escapeHtml(options.subtitle || `${options.rows.length} exported records`)}</p>
    </div>
  </div>
  ${metaHtml}
  <table>
    <thead><tr>${theadHtml}</tr></thead>
    <tbody>${tbodyHtml}</tbody>
  </table>
  <div class="footer">
    <span>Generated from Singo Engineering ERP on ${escapeHtml(generatedAt)}</span>
    <span>Total Entries: ${options.rows.length} · Official System Export</span>
  </div>
</body>
</html>`;

  printHtmlToPdf(html, options.title);
}

export function formatExportAmount(amount?: number): string {
  if (amount === undefined || amount === null || Number.isNaN(amount)) return '—';
  return formatINR(amount);
}

export function formatExportDate(iso?: string): string {
  return formatDate(iso);
}
