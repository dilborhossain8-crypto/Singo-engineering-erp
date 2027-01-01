import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';
import { WoBoqItem } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface ParsedEmbRow {
  localKey: string;
  itemNo: string;
  description: string;
  mbPage?: string;
  nos: number;
  length: number;
  breadth: number;
  height: number;
  deduction: number;
  qty: number;
  unit: string;
  matchedBoqItemId?: string;
  matchedBoqItemNo?: string;
  matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
  selected: boolean;
}

export interface EmbParseResult {
  rows: ParsedEmbRow[];
  warnings: string[];
  detectedFormat: string;
  fileName: string;
  pageCount: number;
  detectedMbRef?: string;
  detectedBillDate?: string;
}

interface PositionedText {
  str: string;
  x: number;
  y: number;
  width: number;
}

function cleanStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function parseNum(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const str = cleanStr(raw);
  if (!str || str === '-' || str === '—' || str === 'nil') return 0;
  const cleaned = str.replace(/[₹$,\s]/g, '').replace(/INR/gi, '').replace(/Rs\.?/gi, '');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/**
 * Extracts coordinate-grouped rows and columns from any digital PDF using pdfjs-dist.
 * Reconstructs visual table columns using X-axis gaps between positioned text items.
 */
export async function extractPdfLines(buffer: ArrayBuffer): Promise<{
  columnRows: string[][];
  rawLines: string[];
  pageCount: number;
}> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const columnRows: string[][] = [];
  const rawLines: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const items: PositionedText[] = [];

    for (const rawItem of content.items) {
      if (!('str' in rawItem) || !Array.isArray(rawItem.transform)) continue;
      const text = rawItem.str.replace(/\u00a0/g, ' ');
      if (!text.trim()) continue;
      items.push({
        str: text,
        x: Number(rawItem.transform[4]) || 0,
        y: Number(rawItem.transform[5]) || 0,
        width: Number(rawItem.width) || text.length * 4.5,
      });
    }

    // Group items into horizontal rows (descending Y = top to bottom)
    items.sort((a, b) => b.y - a.y || a.x - b.x);

    const rowBuckets: PositionedText[][] = [];
    for (const it of items) {
      const lastRow = rowBuckets[rowBuckets.length - 1];
      if (lastRow && Math.abs(lastRow[0].y - it.y) <= 3.5) {
        lastRow.push(it);
      } else {
        rowBuckets.push([it]);
      }
    }

    for (const bucket of rowBuckets) {
      bucket.sort((a, b) => a.x - b.x);

      const cells: string[] = [];
      let currentCell = '';
      let prevRight = -1;

      for (const it of bucket) {
        const piece = it.str.trim();
        if (!piece) continue;

        if (prevRight < 0) {
          currentCell = piece;
        } else {
          const gap = it.x - prevRight;
          // Distinct PDF table columns typically have >= 11pt horizontal spacing
          if (gap >= 11) {
            cells.push(currentCell.trim());
            currentCell = piece;
          } else {
            currentCell = `${currentCell} ${piece}`.replace(/\s+/g, ' ');
          }
        }
        prevRight = Math.max(prevRight, it.x + Math.max(it.width, piece.length * 3.8));
      }
      if (currentCell.trim()) {
        cells.push(currentCell.trim());
      }

      if (cells.length > 0) {
        columnRows.push(cells);
        rawLines.push(cells.join('  '));
      }
    }
  }

  return { columnRows, rawLines, pageCount: pdf.numPages };
}

function isSummaryOrHeaderLine(itemNo: string, desc: string): boolean {
  const combined = `${itemNo} ${desc}`.toLowerCase().trim();
  if (!combined) return true;
  return (
    /^(grand\s*total|sub\s*-?\s*total|total\b|brought\s*forward|carried\s*over|page\s*\d+|certified\s*that|prepared\s*by|checked\s*by|approved\s*by|measurement\s*book|singo\s*engineering)/i.test(
      desc.trim()
    ) ||
    /^(total|grand total|sub total|sl\.?\s*no|sr\.?\s*no|item\s*code|item\s*no|boq\s*code)$/i.test(
      itemNo.trim()
    )
  );
}

function normalizeCode(code: string): string {
  return code
    .trim()
    .toLowerCase()
    .replace(/^(boq|item|sr|sl)[-_\s.#:]*/i, '')
    .replace(/[^a-z0-9.]/g, '');
}

function tokenizeWords(text: string): Set<string> {
  const stop = new Set([
    'and',
    'the',
    'for',
    'with',
    'from',
    'into',
    'all',
    'per',
    'work',
    'works',
    'providing',
    'laying',
    'supplying',
    'complete',
    'including',
  ]);
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stop.has(w))
  );
}

function matchToWoBoq(
  itemNo: string,
  description: string,
  unit: string,
  woBoqItems: WoBoqItem[]
): { boqItem?: WoBoqItem; confidence: 'exact' | 'fuzzy' | 'unmatched' } {
  if (!woBoqItems.length) return { confidence: 'unmatched' };
  const active = woBoqItems.filter((b) => b.status !== 'Omitted');

  const rawCode = itemNo.trim().toLowerCase();
  const normCode = normalizeCode(itemNo);

  // 1. Exact itemNo match
  if (rawCode) {
    const exact = active.find(
      (b) =>
        b.itemNo.trim().toLowerCase() === rawCode ||
        (normCode.length > 0 && normalizeCode(b.itemNo) === normCode)
    );
    if (exact) return { boqItem: exact, confidence: 'exact' };
  }

  // 2. Fuzzy description + unit token overlap match
  const rowTokens = tokenizeWords(description);
  if (rowTokens.size === 0) return { confidence: 'unmatched' };

  let bestItem: WoBoqItem | undefined;
  let bestScore = 0;

  for (const boq of active) {
    const boqTokens = tokenizeWords(boq.description);
    if (boqTokens.size === 0) continue;
    let hits = 0;
    rowTokens.forEach((t) => {
      if (boqTokens.has(t)) hits++;
    });
    const union = new Set([...rowTokens, ...boqTokens]).size;
    let score = union > 0 ? hits / union : 0;
    if (
      unit &&
      boq.unit &&
      unit.trim().toLowerCase() === boq.unit.trim().toLowerCase()
    ) {
      score += 0.14;
    }
    if (score > bestScore) {
      bestScore = score;
      bestItem = boq;
    }
  }

  if (bestItem && bestScore >= 0.32) {
    return { boqItem: bestItem, confidence: 'fuzzy' };
  }
  return { confidence: 'unmatched' };
}

interface EmbColMap {
  itemNoIdx: number;
  descIdx: number;
  mbPageIdx: number;
  nosIdx: number;
  lenIdx: number;
  brdIdx: number;
  htIdx: number;
  dedIdx: number;
  qtyIdx: number;
  unitIdx: number;
}

function detectEmbHeader(grid: unknown[][]): { headerIdx: number; map: EmbColMap } | null {
  const scanLimit = Math.min(grid.length, 35);
  for (let r = 0; r < scanLimit; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length < 3) continue;
    const cells = row.map((c) => cleanStr(c).toLowerCase());

    const descIdx = cells.findIndex((c) =>
      /(description|particular|item\s*name|work\s*item|location|details|scope)/.test(c)
    );
    const itemNoIdx = cells.findIndex((c) =>
      /\b(item\s*code|item\s*no|boq\s*code|boq\s*no|sl\.?\s*no|sr\.?\s*no|code)\b/.test(c)
    );
    const mbPageIdx = cells.findIndex((c) => /\b(mb\s*page|page\s*no|mb\s*ref|pg)\b/.test(c));
    const nosIdx = cells.findIndex((c) => /\b(nos\.?|no\.?\s*of|count|num)\b/.test(c));
    const lenIdx = cells.findIndex((c) => /^(l|len|length|l\s*\(m\))$/.test(c) || /\blength\b/.test(c));
    const brdIdx = cells.findIndex((c) => /^(b|w|brd|breadth|width|b\s*\(m\))$/.test(c) || /\b(breadth|width)\b/.test(c));
    const htIdx = cells.findIndex((c) => /^(h|d|ht|height|depth|thk|h\s*\(m\))$/.test(c) || /\b(height|depth|thickness)\b/.test(c));
    const dedIdx = cells.findIndex((c) => /\b(ded|deduct|deduction|less)\b/.test(c));
    const qtyIdx = cells.findIndex((c) =>
      /\b(net\s*qty|measured\s*qty|this\s*bill\s*qty|qty|quantity|contents|content|area|volume|wt|weight)\b/.test(c)
    );
    const unitIdx = cells.findIndex((c) => /\b(unit|uom|units)\b/.test(c));

    const hasMeasureCols = qtyIdx !== -1 || (nosIdx !== -1 && lenIdx !== -1);
    if ((descIdx !== -1 || itemNoIdx !== -1) && hasMeasureCols) {
      return {
        headerIdx: r,
        map: {
          itemNoIdx,
          descIdx,
          mbPageIdx,
          nosIdx,
          lenIdx,
          brdIdx,
          htIdx,
          dedIdx,
          qtyIdx,
          unitIdx,
        },
      };
    }
  }
  return null;
}

function parseEmbGrid(
  grid: unknown[][],
  woBoqItems: WoBoqItem[]
): { rows: ParsedEmbRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const detected = detectEmbHeader(grid);
  if (!detected) return { rows: [], warnings };

  const { headerIdx, map } = detected;
  const rows: ParsedEmbRow[] = [];
  let seq = 1;

  for (let r = headerIdx + 1; r < grid.length; r++) {
    const raw = grid[r];
    if (!Array.isArray(raw) || raw.length < 2) continue;

    const itemNoRaw = map.itemNoIdx >= 0 ? cleanStr(raw[map.itemNoIdx]) : '';
    const descRaw = map.descIdx >= 0 ? cleanStr(raw[map.descIdx]) : '';
    const mbPage = map.mbPageIdx >= 0 ? cleanStr(raw[map.mbPageIdx]) : '';
    const nos = map.nosIdx >= 0 ? parseNum(raw[map.nosIdx]) : 0;
    const length = map.lenIdx >= 0 ? parseNum(raw[map.lenIdx]) : 0;
    const breadth = map.brdIdx >= 0 ? parseNum(raw[map.brdIdx]) : 0;
    const height = map.htIdx >= 0 ? parseNum(raw[map.htIdx]) : 0;
    const deduction = map.dedIdx >= 0 ? parseNum(raw[map.dedIdx]) : 0;
    let qty = map.qtyIdx >= 0 ? parseNum(raw[map.qtyIdx]) : 0;
    const unitRaw = map.unitIdx >= 0 ? cleanStr(raw[map.unitIdx]) : '';

    if (isSummaryOrHeaderLine(itemNoRaw, descRaw)) continue;

    // Auto-calculate CPWD measurement formula when dimensions are present and qty is blank
    if (qty === 0 && (nos > 0 || length > 0)) {
      const n = nos > 0 ? nos : 1;
      const l = length > 0 ? length : 1;
      const b = breadth > 0 ? breadth : 1;
      const h = height > 0 ? height : 1;
      qty = Math.max(0, Math.round((n * l * b * h - deduction) * 1000) / 1000);
    }

    if (qty <= 0) continue;
    if (!descRaw && !itemNoRaw) continue;

    const itemNo = itemNoRaw || `MB-${String(seq).padStart(2, '0')}`;
    const description = descRaw || `Measured Item ${itemNo}`;
    const match = matchToWoBoq(itemNo, description, unitRaw, woBoqItems);
    const unit = unitRaw || match.boqItem?.unit || 'Cum';

    rows.push({
      localKey: `emb-${Date.now()}-${seq}`,
      itemNo: itemNo.slice(0, 32),
      description: description.slice(0, 260),
      mbPage: mbPage ? mbPage.slice(0, 24) : undefined,
      nos,
      length,
      breadth,
      height,
      deduction,
      qty: Math.round(qty * 1000) / 1000,
      unit: unit.slice(0, 20),
      matchedBoqItemId: match.boqItem?.id,
      matchedBoqItemNo: match.boqItem?.itemNo,
      matchConfidence: match.confidence,
      selected: true,
    });
    seq++;
  }

  return { rows, warnings };
}

function parseEmbRawLinesFallback(
  rawLines: string[],
  woBoqItems: WoBoqItem[]
): ParsedEmbRow[] {
  const unitGroup =
    '(Cum|Cu\\.m|Sqm|Sq\\.m|Rmt|Rm|MT|Kg|Nos|No\\.|Each|Job|LS|Km|Litre|Bag|Set|Pair|Day|Hr|Unit)';

  // Pattern A: Code  Description  Nos  L  B  H  [Deduct]  Qty  Unit
  const cpwdRegex = new RegExp(
    `^([A-Z0-9][A-Z0-9.\\-/]{0,16})\\s+(.{4,160}?)\\s+([0-9.,]+)\\s+([0-9.,]+)\\s+([0-9.,]+)\\s+([0-9.,]+)(?:\\s+([0-9.,]+))?\\s+([0-9.,]+)\\s+${unitGroup}$`,
    'i'
  );
  // Pattern B: Code  Description  Unit  Qty
  const unitThenQtyRegex = new RegExp(
    `^([A-Z0-9][A-Z0-9.\\-/]{0,16})\\s+(.{4,180}?)\\s+${unitGroup}\\s+([0-9,]+(?:\\.[0-9]+)?)$`,
    'i'
  );
  // Pattern C: Code  Description  Qty  Unit
  const qtyThenUnitRegex = new RegExp(
    `^([A-Z0-9][A-Z0-9.\\-/]{0,16})\\s+(.{4,180}?)\\s+([0-9,]+(?:\\.[0-9]+)?)\\s+${unitGroup}$`,
    'i'
  );

  const rows: ParsedEmbRow[] = [];
  let seq = 1;

  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (line.length < 8) continue;

    const mA = line.match(cpwdRegex);
    if (mA) {
      const itemNo = mA[1].trim();
      const description = mA[2].trim();
      if (isSummaryOrHeaderLine(itemNo, description)) continue;
      const nos = parseNum(mA[3]);
      const length = parseNum(mA[4]);
      const breadth = parseNum(mA[5]);
      const height = parseNum(mA[6]);
      const deduction = mA[7] ? parseNum(mA[7]) : 0;
      const qty = parseNum(mA[8]);
      const unit = mA[9].trim();
      if (qty <= 0) continue;
      const match = matchToWoBoq(itemNo, description, unit, woBoqItems);
      rows.push({
        localKey: `emb-a-${Date.now()}-${seq++}`,
        itemNo: itemNo.slice(0, 32),
        description: description.slice(0, 260),
        nos,
        length,
        breadth,
        height,
        deduction,
        qty: Math.round(qty * 1000) / 1000,
        unit: unit.slice(0, 20),
        matchedBoqItemId: match.boqItem?.id,
        matchedBoqItemNo: match.boqItem?.itemNo,
        matchConfidence: match.confidence,
        selected: true,
      });
      continue;
    }

    const mB = line.match(unitThenQtyRegex);
    if (mB) {
      const itemNo = mB[1].trim();
      const description = mB[2].trim();
      if (isSummaryOrHeaderLine(itemNo, description)) continue;
      const unit = mB[3].trim();
      const qty = parseNum(mB[4]);
      if (qty <= 0) continue;
      const match = matchToWoBoq(itemNo, description, unit, woBoqItems);
      rows.push({
        localKey: `emb-b-${Date.now()}-${seq++}`,
        itemNo: itemNo.slice(0, 32),
        description: description.slice(0, 260),
        nos: 0,
        length: 0,
        breadth: 0,
        height: 0,
        deduction: 0,
        qty: Math.round(qty * 1000) / 1000,
        unit: unit.slice(0, 20),
        matchedBoqItemId: match.boqItem?.id,
        matchedBoqItemNo: match.boqItem?.itemNo,
        matchConfidence: match.confidence,
        selected: true,
      });
      continue;
    }

    const mC = line.match(qtyThenUnitRegex);
    if (mC) {
      const itemNo = mC[1].trim();
      const description = mC[2].trim();
      if (isSummaryOrHeaderLine(itemNo, description)) continue;
      const qty = parseNum(mC[3]);
      const unit = mC[4].trim();
      if (qty <= 0) continue;
      const match = matchToWoBoq(itemNo, description, unit, woBoqItems);
      rows.push({
        localKey: `emb-c-${Date.now()}-${seq++}`,
        itemNo: itemNo.slice(0, 32),
        description: description.slice(0, 260),
        nos: 0,
        length: 0,
        breadth: 0,
        height: 0,
        deduction: 0,
        qty: Math.round(qty * 1000) / 1000,
        unit: unit.slice(0, 20),
        matchedBoqItemId: match.boqItem?.id,
        matchedBoqItemNo: match.boqItem?.itemNo,
        matchConfidence: match.confidence,
        selected: true,
      });
    }
  }

  return rows;
}

function detectEmbMetadata(lines: string[]): { mbRef?: string; billDate?: string } {
  let mbRef: string | undefined;
  let billDate: string | undefined;
  for (const line of lines.slice(0, 25)) {
    if (!mbRef) {
      const m = line.match(/(?:e-?mb\s*(?:ref|no\.?)?|mb\s*no\.?|measurement\s*book\s*no\.?)\s*[:#-]\s*([A-Z0-9/\-_]{3,40})/i);
      if (m?.[1]) mbRef = m[1].trim();
    }
    if (!billDate) {
      const d = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
      if (d?.[1]) billDate = d[1];
    }
  }
  return { mbRef, billDate };
}

export async function parseEmbFile(
  file: File,
  woBoqItems: WoBoqItem[] = []
): Promise<EmbParseResult> {
  const lower = file.name.toLowerCase();
  const warnings: string[] = [];

  if (lower.endsWith('.pdf')) {
    const buffer = await file.arrayBuffer();
    const { columnRows, rawLines, pageCount } = await extractPdfLines(buffer);
    const meta = detectEmbMetadata(rawLines);

    let { rows, warnings: gridWarnings } = parseEmbGrid(columnRows, woBoqItems);
    warnings.push(...gridWarnings);

    if (rows.length === 0) {
      rows = parseEmbRawLinesFallback(rawLines, woBoqItems);
    }

    if (rows.length === 0) {
      warnings.push(
        'No tabular e-MB measurement rows were detected in this PDF (scanned image PDFs require OCR or Excel/CSV export). Try downloading the Sample e-MB PDF to inspect the supported layout.'
      );
    }

    return {
      rows,
      warnings,
      detectedFormat: `Digital e-MB PDF (${pageCount} page${pageCount === 1 ? '' : 's'})`,
      fileName: file.name,
      pageCount,
      detectedMbRef: meta.mbRef,
      detectedBillDate: meta.billDate,
    };
  }

  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.ods')) {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const preferred =
      wb.SheetNames.find((n) => /emb|mb|measure|abstract|qty|bill/i.test(n)) || wb.SheetNames[0];
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[preferred], {
      header: 1,
      defval: '',
    });
    const rawLines = grid.map((r) => (Array.isArray(r) ? r.map(cleanStr).join('  ') : ''));
    const meta = detectEmbMetadata(rawLines);
    const { rows, warnings: gridWarnings } = parseEmbGrid(grid, woBoqItems);
    warnings.push(...gridWarnings);
    if (rows.length === 0) {
      warnings.push('No e-MB rows detected in Excel sheet. Include Item Code, Description, Qty, and Unit columns.');
    }
    return {
      rows,
      warnings,
      detectedFormat: `Excel e-MB (${preferred})`,
      fileName: file.name,
      pageCount: 1,
      detectedMbRef: meta.mbRef,
      detectedBillDate: meta.billDate,
    };
  }

  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
    const text = await file.text();
    const rawLines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
    const grid = rawLines.map((line) =>
      line.includes('\t') && !line.includes(',')
        ? line.split('\t').map((c) => c.trim())
        : line.split(',').map((c) => c.replace(/^"|"$/g, '').trim())
    );
    const meta = detectEmbMetadata(rawLines);
    const { rows, warnings: gridWarnings } = parseEmbGrid(grid, woBoqItems);
    warnings.push(...gridWarnings);
    return {
      rows,
      warnings,
      detectedFormat: 'CSV / TSV e-MB Sheet',
      fileName: file.name,
      pageCount: 1,
      detectedMbRef: meta.mbRef,
      detectedBillDate: meta.billDate,
    };
  }

  throw new Error('Unsupported e-MB file format. Upload a digital .pdf, .xlsx, .xls, or .csv file.');
}

function escapePdfString(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a valid, standards-compliant PDF 1.4 e-MB measurement sheet
 * (using the selected Work Order's active BOQ items when available) so users can
 * download a real .pdf and immediately test e-MB PDF Auto-Fetch.
 */
export function downloadSampleEmbPdf(
  projectCode = 'SEIPL-WO-01',
  boqItems: WoBoqItem[] = []
): void {
  const active = boqItems.filter((b) => b.status !== 'Omitted').slice(0, 8);
  const today = new Date().toISOString().slice(0, 10);
  const mbRef = `MB-${projectCode}-01`;

  const sampleLines =
    active.length > 0
      ? active.map((b, idx) => {
          const sampleQty = Math.max(1, Math.round(b.revisedQty * 0.15 * 100) / 100);
          const nos = 2;
          const length = 10;
          const breadth = 2;
          const height = Math.max(0.1, Math.round((sampleQty / (nos * length * breadth)) * 1000) / 1000);
          return {
            code: b.itemNo.slice(0, 12),
            desc: b.description.slice(0, 36),
            page: `P-${String(idx + 1).padStart(2, '0')}`,
            nos: String(nos),
            l: length.toFixed(2),
            b: breadth.toFixed(2),
            h: height.toFixed(3),
            ded: '0.00',
            qty: sampleQty.toFixed(2),
            unit: b.unit.slice(0, 8),
          };
        })
      : [
          {
            code: 'BOQ-1.01',
            desc: 'Earthwork excavation in foundation',
            page: 'P-01',
            nos: '4',
            l: '18.50',
            b: '3.20',
            h: '1.80',
            ded: '12.24',
            qty: '414.00',
            unit: 'Cum',
          },
          {
            code: 'BOQ-1.02',
            desc: 'PCC 1:4:8 leveling course',
            page: 'P-02',
            nos: '4',
            l: '18.50',
            b: '3.20',
            h: '0.15',
            ded: '0.00',
            qty: '35.52',
            unit: 'Cum',
          },
          {
            code: 'BOQ-2.01',
            desc: 'RCC M-25 in substructure piers',
            page: 'P-03',
            nos: '6',
            l: '8.00',
            b: '1.20',
            h: '3.50',
            ded: '1.60',
            qty: '200.00',
            unit: 'Cum',
          },
          {
            code: 'BOQ-2.02',
            desc: 'TMT Fe-550D reinforcement steel',
            page: 'P-04',
            nos: '1',
            l: '22.50',
            b: '1.00',
            h: '1.00',
            ded: '0.00',
            qty: '22.50',
            unit: 'MT',
          },
        ];

  const ops: string[] = [];
  const drawText = (x: number, y: number, text: string, size = 9, bold = false) => {
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escapePdfString(text)}) Tj ET`);
  };

  // A4 Landscape: 842 x 595 pt
  drawText(36, 558, 'SINGO ENGINEERING INDIA PVT. LTD. - ELECTRONIC MEASUREMENT BOOK (e-MB)', 13, true);
  drawText(36, 540, `Work Order: ${projectCode}   |   MB No: ${mbRef}   |   Date: ${today}`, 9.5, false);

  // Column X positions with generous gaps (>14pt) so pdfjs-dist cleanly separates columns
  const cols = {
    code: 36,
    desc: 112,
    page: 342,
    nos: 396,
    l: 444,
    b: 500,
    h: 556,
    ded: 616,
    qty: 682,
    unit: 760,
  };

  let y = 508;
  drawText(cols.code, y, 'Item Code', 9, true);
  drawText(cols.desc, y, 'Description', 9, true);
  drawText(cols.page, y, 'MB Page', 9, true);
  drawText(cols.nos, y, 'Nos', 9, true);
  drawText(cols.l, y, 'Length', 9, true);
  drawText(cols.b, y, 'Breadth', 9, true);
  drawText(cols.h, y, 'Height', 9, true);
  drawText(cols.ded, y, 'Deduct', 9, true);
  drawText(cols.qty, y, 'Net Qty', 9, true);
  drawText(cols.unit, y, 'Unit', 9, true);

  y -= 20;
  for (const r of sampleLines) {
    drawText(cols.code, y, r.code, 9);
    drawText(cols.desc, y, r.desc, 9);
    drawText(cols.page, y, r.page, 9);
    drawText(cols.nos, y, r.nos, 9);
    drawText(cols.l, y, r.l, 9);
    drawText(cols.b, y, r.b, 9);
    drawText(cols.h, y, r.h, 9);
    drawText(cols.ded, y, r.ded, 9);
    drawText(cols.qty, y, r.qty, 9, true);
    drawText(cols.unit, y, r.unit, 9);
    y -= 20;
  }

  drawText(36, Math.max(60, y - 24), 'Certified that the measurements recorded above were checked at site per CPWD specifications.', 8.5);

  const streamContent = ops.join('\n');
  const encoder = new TextEncoder();
  const streamBytesLen = encoder.encode(streamContent).length;

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamBytesLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }
  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const blob = new Blob([pdf], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Singo_Sample_eMB_${projectCode.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
