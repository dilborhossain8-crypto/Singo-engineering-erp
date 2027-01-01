import * as XLSX from 'xlsx';
import { extractPdfLines } from './embPdfParser';

export interface ParsedBoqRow {
  itemNo: string;
  description: string;
  category: string;
  hsnSac: string;
  unit: string;
  qty: number;
  rate: number;
  amount: number;
  remarks?: string;
}

export interface BoqParseResult {
  rows: ParsedBoqRow[];
  warnings: string[];
  detectedFormat: string;
  fileName: string;
  totalAmount: number;
}

function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

export function parseBoqNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const str = cleanCell(raw);
  if (!str) return 0;
  const cleaned = str.replace(/[₹$,\s]/g, '').replace(/INR/gi, '').replace(/Rs\.?/gi, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function isSummaryRow(itemNo: string, description: string): boolean {
  const combined = `${itemNo} ${description}`.toLowerCase();
  return (
    /^(grand\s*total|sub\s*-?\s*total|total\s*amount|total\s*boq|total\b|gst\s*@|cgst|sgst|igst|net\s*total|carried\s*over|brought\s*forward)/i.test(
      description.trim()
    ) ||
    /^(total|grand total|sub total)$/i.test(itemNo.trim()) ||
    combined.includes('grand total')
  );
}

interface ColumnMap {
  itemNoIdx: number;
  descIdx: number;
  unitIdx: number;
  qtyIdx: number;
  rateIdx: number;
  amountIdx: number;
  hsnIdx: number;
  catIdx: number;
}

function detectHeaderRow(grid: unknown[][]): { headerRowIdx: number; map: ColumnMap } | null {
  const scanLimit = Math.min(grid.length, 30);
  for (let r = 0; r < scanLimit; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length < 3) continue;
    const cells = row.map((c) => cleanCell(c).toLowerCase());

    const descIdx = cells.findIndex((c) =>
      /(description|particular|item\s*name|work\s*item|scope|specification|narration)/.test(c)
    );
    const qtyIdx = cells.findIndex((c) => /\b(qty|quantity|est\.?\s*qty|boq\s*qty|rev\.?\s*qty)\b/.test(c));
    const rateIdx = cells.findIndex((c) => /\b(rate|unit\s*rate|sor\s*rate|boq\s*rate|quoted\s*rate)\b/.test(c));
    const unitIdx = cells.findIndex((c) => /\b(unit|uom|units)\b/.test(c));
    const amountIdx = cells.findIndex((c) => /\b(amount|total|value|cost)\b/.test(c));
    const itemNoIdx = cells.findIndex((c) =>
      /\b(sl\.?\s*no|sr\.?\s*no|s\.?\s*no|item\s*no|item\s*code|boq\s*code|boq\s*no|code|no\.?)\b/.test(c)
    );
    const hsnIdx = cells.findIndex((c) => /\b(hsn|sac|hsn\/sac|tax\s*code)\b/.test(c));
    const catIdx = cells.findIndex((c) => /\b(category|section|head|group|trade|discipline)\b/.test(c));

    // Must have at least description + (qty or rate or amount)
    if (descIdx !== -1 && (qtyIdx !== -1 || rateIdx !== -1 || amountIdx !== -1)) {
      return {
        headerRowIdx: r,
        map: {
          itemNoIdx,
          descIdx,
          unitIdx,
          qtyIdx,
          rateIdx,
          amountIdx,
          hsnIdx,
          catIdx,
        },
      };
    }
  }
  return null;
}

function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  for (const line of lines) {
    if (!line.trim()) continue;
    // Detect TSV vs CSV
    if (line.includes('\t') && !line.includes(',')) {
      rows.push(line.split('\t').map((c) => c.trim()));
      continue;
    }
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

function extractRowsFromGrid(grid: unknown[][]): { rows: ParsedBoqRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const detected = detectHeaderRow(grid);

  let startRow = 0;
  let map: ColumnMap;

  if (detected) {
    startRow = detected.headerRowIdx + 1;
    map = detected.map;
  } else {
    warnings.push(
      'Header row was not explicitly labeled; applied standard BOQ column mapping (Item No, Description, Unit, Qty, Rate, Amount).'
    );
    map = {
      itemNoIdx: 0,
      descIdx: 1,
      unitIdx: 2,
      qtyIdx: 3,
      rateIdx: 4,
      amountIdx: 5,
      hsnIdx: -1,
      catIdx: -1,
    };
  }

  const rows: ParsedBoqRow[] = [];
  let currentSection = 'Civil & EPC Works';
  let seq = 1;

  for (let r = startRow; r < grid.length; r++) {
    const rawRow = grid[r];
    if (!Array.isArray(rawRow)) continue;

    const itemNoRaw = map.itemNoIdx >= 0 ? cleanCell(rawRow[map.itemNoIdx]) : '';
    const descRaw = map.descIdx >= 0 ? cleanCell(rawRow[map.descIdx]) : '';
    const unitRaw = map.unitIdx >= 0 ? cleanCell(rawRow[map.unitIdx]) : '';
    const qtyRaw = map.qtyIdx >= 0 ? parseBoqNumber(rawRow[map.qtyIdx]) : 0;
    const rateRaw = map.rateIdx >= 0 ? parseBoqNumber(rawRow[map.rateIdx]) : 0;
    const amtRaw = map.amountIdx >= 0 ? parseBoqNumber(rawRow[map.amountIdx]) : 0;
    const hsnRaw = map.hsnIdx >= 0 ? cleanCell(rawRow[map.hsnIdx]) : '';
    const catRaw = map.catIdx >= 0 ? cleanCell(rawRow[map.catIdx]) : '';

    if (!descRaw && !itemNoRaw) continue;
    if (isSummaryRow(itemNoRaw, descRaw)) continue;

    // Detect section heading rows (description only, zero qty/rate/amount)
    if (descRaw && qtyRaw === 0 && rateRaw === 0 && amtRaw === 0 && !unitRaw) {
      if (descRaw.length <= 80) {
        currentSection = descRaw;
      }
      continue;
    }

    if (!descRaw) continue;

    let qty = qtyRaw;
    let rate = rateRaw;
    let amount = amtRaw;

    if (qty > 0 && rate > 0) {
      amount = Number((qty * rate).toFixed(2));
    } else if (qty > 0 && amount > 0 && rate === 0) {
      rate = Number((amount / qty).toFixed(2));
    } else if (rate > 0 && amount > 0 && qty === 0) {
      qty = Number((amount / rate).toFixed(3));
    } else if (qty === 0 && rate === 0 && amount > 0) {
      qty = 1;
      rate = amount;
    }

    if (qty === 0 && rate === 0 && amount === 0) continue;

    const itemNo = itemNoRaw || `BOQ-${String(seq).padStart(2, '0')}`;
    seq++;

    rows.push({
      itemNo: itemNo.slice(0, 32),
      description: descRaw.slice(0, 300),
      category: (catRaw || currentSection || 'Civil Works').slice(0, 80),
      hsnSac: (hsnRaw || '9954').slice(0, 20),
      unit: (unitRaw || 'Unit').slice(0, 24),
      qty: Number(qty.toFixed(3)),
      rate: Number(rate.toFixed(2)),
      amount: Number(amount.toFixed(2)),
    });
  }

  return { rows, warnings };
}

/**
 * Best-effort extraction of tabular BOQ lines from a digital (text-based) PDF.
 * Matches patterns like: "1.01 Earthwork excavation in foundation Cum 1250 420.00 525000"
 */
function parseDigitalPdfText(rawText: string): { rows: ParsedBoqRow[]; warnings: string[] } {
  const warnings: string[] = [];
  // Extract printable ASCII runs & PDF parenthesized strings
  const extractedChunks: string[] = [];
  const parenRegex = /\(([^()]{2,260})\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(rawText)) !== null) {
    const cleaned = match[1].replace(/\\([()\\])/g, '$1').replace(/[^\x20-\x7E]/g, ' ').trim();
    if (cleaned.length >= 2) extractedChunks.push(cleaned);
  }
  const sourceLines =
    extractedChunks.length > 6
      ? extractedChunks
      : rawText
          .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length > 8);

  const unitPattern =
    '(Cum|Cu\\.m|Sqm|Sq\\.m|Rmt|Rm|MT|Kg|Nos|No\\.|Each|Job|LS|Lump\\s*Sum|Km|Litre|Bag|Set|Pair|Day|Hr)';
  const lineRegex = new RegExp(
    `^([A-Z0-9][A-Z0-9.\\-/]{0,14})\\s+(.{6,200}?)\\s+${unitPattern}\\s+([0-9,]+(?:\\.[0-9]+)?)\\s+([0-9,]+(?:\\.[0-9]+)?)(?:\\s+([0-9,]+(?:\\.[0-9]+)?))?$`,
    'i'
  );

  const rows: ParsedBoqRow[] = [];
  for (const line of sourceLines) {
    const m = line.match(lineRegex);
    if (!m) continue;
    const itemNo = m[1].trim();
    const description = m[2].trim();
    if (isSummaryRow(itemNo, description)) continue;
    const unit = m[3].trim();
    const qty = parseBoqNumber(m[4]);
    const rate = parseBoqNumber(m[5]);
    const amount = m[6] ? parseBoqNumber(m[6]) : Number((qty * rate).toFixed(2));
    if (qty > 0 && rate > 0) {
      rows.push({
        itemNo: itemNo.slice(0, 32),
        description: description.slice(0, 300),
        category: 'PDF Imported BOQ',
        hsnSac: '9954',
        unit: unit.slice(0, 24),
        qty,
        rate,
        amount: Number((qty * rate).toFixed(2)) || amount,
      });
    }
  }

  if (rows.length === 0) {
    warnings.push(
      'Could not detect tabular rows from this PDF (scanned/image PDFs cannot be auto-parsed). Upload the BOQ in Excel (.xlsx/.xls) or CSV format for 100% accurate auto-fetch.'
    );
  }
  return { rows, warnings };
}

export async function parseBoqFile(file: File): Promise<BoqParseResult> {
  const lower = file.name.toLowerCase();
  let rows: ParsedBoqRow[] = [];
  let warnings: string[] = [];
  let detectedFormat = 'Excel / Spreadsheet';

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods')) {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    // Pick the sheet with the most rows (often "BOQ" or "Abstract")
    const preferredSheet =
      wb.SheetNames.find((n) => /boq|schedule|abstract|bill|estimate|sor/i.test(n)) ||
      wb.SheetNames[0];
    const sheet = wb.Sheets[preferredSheet];
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
    const res = extractRowsFromGrid(grid);
    rows = res.rows;
    warnings = res.warnings;
    detectedFormat = `Excel Sheet (${preferredSheet})`;
  } else if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const grid = parseCsvLines(text);
    const res = extractRowsFromGrid(grid);
    rows = res.rows;
    warnings = res.warnings;
    detectedFormat = lower.endsWith('.tsv') ? 'Tab-Separated BOQ' : 'CSV BOQ Schedule';
  } else if (lower.endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const { columnRows, rawLines, pageCount } = await extractPdfLines(buf);
    const gridRes = extractRowsFromGrid(columnRows);
    if (gridRes.rows.length > 0) {
      rows = gridRes.rows;
      warnings = gridRes.warnings;
    } else {
      const fallback = parseDigitalPdfText(rawLines.join('\n'));
      rows = fallback.rows;
      warnings = fallback.warnings;
    }
    detectedFormat = `Digital PDF BOQ (${pageCount} page${pageCount === 1 ? '' : 's'})`;
  } else {
    throw new Error('Unsupported BOQ file format. Please upload .xlsx, .xls, .csv, .tsv, or digital .pdf.');
  }

  const totalAmount = Number(rows.reduce((sum, r) => sum + r.amount, 0).toFixed(2));
  return {
    rows,
    warnings,
    detectedFormat,
    fileName: file.name,
    totalAmount,
  };
}

export function downloadSampleBoqCsv(): void {
  const csv = [
    'Item Code,Description of Work,Category,HSN/SAC,Unit,BOQ Qty,BOQ Rate,Amount',
    'BOQ-1.01,Earthwork in excavation in foundation trenches in all kinds of soil including dressing & disposal,Earthwork,9954,Cum,1850,385,712250',
    'BOQ-1.02,Providing and laying Plain Cement Concrete (PCC 1:4:8) with 40mm graded stone aggregate,Foundation,9954,Cum,420,5450,2289000',
    'BOQ-2.01,Providing and laying Reinforced Cement Concrete (RCC M-25) in substructure piers & pile caps,RCC Works,9954,Cum,960,8250,7920000',
    'BOQ-2.02,Supplying, cutting, bending and tying Thermo-Mechanically Treated (TMT Fe-550D) reinforcement steel,Reinforcement,9954,MT,115,74500,8567500',
    'BOQ-3.01,Providing and laying Dense Bituminous Macadam (DBM 50mm thick) with VG-30 bitumen using paver finisher,Road Works,9954,Sqm,12400,640,7936000',
    'BOQ-3.02,Providing and laying Bituminous Concrete (BC 40mm thick) wearing course with vibratory roller compaction,Road Works,9954,Sqm,12400,520,6448000',
    'BOQ-4.01,Construction of RCC Box Culvert & Side Drain with M-25 concrete and formwork complete,Drainage,9954,Rmt,650,4800,3120000',
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Singo_Sample_WO_BOQ.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
