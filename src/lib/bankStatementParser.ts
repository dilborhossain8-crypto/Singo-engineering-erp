import * as XLSX from 'xlsx';
import { BankTransactionRecord, BankTxnCategory } from './types';

export interface ParsedBankRow {
  tempId: string;
  txnDate: string;
  valueDate?: string;
  description: string;
  chequeOrRefNo?: string;
  debit: number;
  credit: number;
  balance?: number;
  category: BankTxnCategory;
  isDuplicate: boolean;
  selected: boolean;
}

export interface BankStatementParseResult {
  fileName: string;
  detectedFormat: string;
  detectedBankHint?: string;
  rows: ParsedBankRow[];
  totalDebit: number;
  totalCredit: number;
  duplicateCount: number;
  warnings: string[];
}

const MONTH_MAP: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  sept: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

export function normalizeStatementDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  // Excel serial date number
  if (typeof raw === 'number' && raw > 25000 && raw < 65000) {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const dt = new Date(excelEpoch.getTime() + Math.round(raw) * 86400000);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }

  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }

  const s = String(raw).trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const yr = Number(m[1]);
    const mo = Number(m[2]);
    const dy = Number(m[3]);
    if (yr >= 2000 && yr <= 2100 && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const dy = Number(m[1]);
    const mo = Number(m[2]);
    let yr = Number(m[3]);
    if (yr < 100) yr += yr >= 70 ? 1900 : 2000;
    if (yr >= 2000 && yr <= 2100 && mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
      return `${yr}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YYYY or DD MMM YYYY or DD-MMM-YY (common in SBI, HDFC, ICICI)
  m = s.match(/^(\d{1,2})[\s\-/.]([A-Za-z]{3,4})[\s\-/.,]+(\d{2,4})/);
  if (m) {
    const dy = Number(m[1]);
    const moKey = m[2].toLowerCase();
    let yr = Number(m[3]);
    if (yr < 100) yr += yr >= 70 ? 1900 : 2000;
    const mo = MONTH_MAP[moKey];
    if (mo && dy >= 1 && dy <= 31) {
      return `${yr}-${mo}-${String(dy).padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseIndianAmount(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.abs(Math.round(raw * 100) / 100) : 0;
  }
  const s = String(raw)
    .replace(/₹|INR|Rs\.?/gi, '')
    .replace(/,/g, '')
    .replace(/\b(DR|CR)\b/gi, '')
    .replace(/[()]/g, '')
    .trim();
  if (!s || s === '-' || s === '--') return 0;
  const n = Number(s);
  return Number.isFinite(n) ? Math.abs(Math.round(n * 100) / 100) : 0;
}

function parseSignedBalance(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.round(raw * 100) / 100;
  }
  const str = String(raw).trim();
  if (!str || str === '-' || str === '--') return undefined;
  const isNegative = /\bDR\b/i.test(str) || str.startsWith('-') || (str.startsWith('(') && str.endsWith(')'));
  const absVal = parseIndianAmount(str);
  if (absVal === 0 && !/0/.test(str)) return undefined;
  return isNegative ? -absVal : absVal;
}

export function autoCategorizeBankEntry(description: string, debit: number, credit: number): BankTxnCategory {
  const d = description.toLowerCase();
  if (/(salary|payroll|wages|epf|esic|staff\s*pay)/.test(d)) return 'Payroll / Salary';
  if (/(gst|igst|cgst|sgst|tds|income\s*tax|challan|cbic|nsdl|tin)/.test(d)) return 'Tax / GST / TDS';
  if (/(emi|term\s*loan|loan\s*repay|hdb|tata\s*capital|cholamandalam|l&t\s*fin|hdfc\s*loan|equip\s*fin)/.test(d)) {
    return 'Loan EMI';
  }
  if (/(cc\s*int|od\s*int|int\.?pd|interest\s*debit|interest\s*coll|penal\s*int|renewal\s*fee|processing\s*fee)/.test(d)) {
    return 'CC Interest / Charges';
  }
  if (/(bank\s*chg|sms\s*chg|neft\s*chg|rtgs\s*chg|service\s*chg|folio\s*chg|amb\s*chg|bg\s*comm)/.test(d)) {
    return 'Bank Charges';
  }
  if (/(imprest|petty\s*cash|site\s*exp|diesel|fuel|hpcl|iocl|bpcl|atm\s*wdl)/.test(d)) {
    return 'Site Imprest';
  }
  if (/(self\s*trf|internal\s*trf|contra|sweep|fd\s*clos|own\s*a\/c)/.test(d)) {
    return 'Transfer';
  }
  if (credit > 0 && debit === 0) {
    if (/(pwd|cpwd|nhai|phe|wrdd|apgcl|apdcl|ra\s*bill|dept|govt|treasury|client|sales|invoice|bill)/.test(d)) {
      return 'Client Receipt / RA Bill';
    }
    return 'Client Receipt / RA Bill';
  }
  if (debit > 0) {
    return 'Vendor Payment';
  }
  return 'Other';
}

function detectBankHint(text: string): string | undefined {
  const sample = text.slice(0, 3000).toLowerCase();
  if (sample.includes('state bank of india') || sample.includes('sbin')) return 'State Bank of India (SBI)';
  if (sample.includes('hdfc bank') || sample.includes('hdfc0')) return 'HDFC Bank';
  if (sample.includes('icici bank') || sample.includes('icic0')) return 'ICICI Bank';
  if (sample.includes('axis bank') || sample.includes('utib0')) return 'Axis Bank';
  if (sample.includes('punjab national') || sample.includes('punb0')) return 'Punjab National Bank (PNB)';
  if (sample.includes('bandhan bank') || sample.includes('bdbl0')) return 'Bandhan Bank';
  if (sample.includes('kotak mahindra') || sample.includes('kkbk0')) return 'Kotak Mahindra Bank';
  if (sample.includes('canara bank') || sample.includes('cnrb0')) return 'Canara Bank';
  if (sample.includes('bank of baroda') || sample.includes('barb0')) return 'Bank of Baroda';
  return undefined;
}

interface ColumnMap {
  dateIdx: number;
  valueDateIdx: number;
  descIdx: number;
  refIdx: number;
  debitIdx: number;
  creditIdx: number;
  amountIdx: number;
  drCrIdx: number;
  balanceIdx: number;
}

function detectHeaderRow(grid: unknown[][]): { headerRowIndex: number; map: ColumnMap } | null {
  const scanLimit = Math.min(grid.length, 40);
  for (let r = 0; r < scanLimit; r++) {
    const row = grid[r];
    if (!Array.isArray(row) || row.length < 3) continue;
    const cells = row.map((c) => String(c ?? '').trim().toLowerCase());

    let dateIdx = -1;
    let valueDateIdx = -1;
    let descIdx = -1;
    let refIdx = -1;
    let debitIdx = -1;
    let creditIdx = -1;
    let amountIdx = -1;
    let drCrIdx = -1;
    let balanceIdx = -1;

    cells.forEach((c, idx) => {
      if (!c) return;
      if (valueDateIdx === -1 && /value\s*dt|value\s*date|val\s*date/.test(c)) {
        valueDateIdx = idx;
      } else if (dateIdx === -1 && /(txn\s*date|tran\s*date|transaction\s*date|post\s*date|^date$|dt\b)/.test(c)) {
        dateIdx = idx;
      } else if (descIdx === -1 && /(narration|particulars|description|remarks|transaction\s*details|details)/.test(c)) {
        descIdx = idx;
      } else if (refIdx === -1 && /(chq|cheque|ref\s*no|reference|utr|instrument|txn\s*id)/.test(c)) {
        refIdx = idx;
      } else if (debitIdx === -1 && /(debit|withdrawal|withdraw|dr\s*amt|paid\s*out|\bdr\b)/.test(c) && !/cr\/dr|dr\/cr|type/.test(c)) {
        debitIdx = idx;
      } else if (creditIdx === -1 && /(credit|deposit|cr\s*amt|paid\s*in|\bcr\b)/.test(c) && !/cr\/dr|dr\/cr|type/.test(c)) {
        creditIdx = idx;
      } else if (drCrIdx === -1 && /(dr\/cr|cr\/dr|type|txn\s*type|indicator)/.test(c)) {
        drCrIdx = idx;
      } else if (amountIdx === -1 && /(amount|txn\s*amt|transaction\s*amount)/.test(c)) {
        amountIdx = idx;
      } else if (balanceIdx === -1 && /(balance|closing\s*bal|running\s*bal)/.test(c)) {
        balanceIdx = idx;
      }
    });

    const hasDate = dateIdx !== -1 || valueDateIdx !== -1;
    const hasAmount = debitIdx !== -1 || creditIdx !== -1 || amountIdx !== -1;
    if (hasDate && hasAmount) {
      if (dateIdx === -1) dateIdx = valueDateIdx;
      return {
        headerRowIndex: r,
        map: {
          dateIdx,
          valueDateIdx,
          descIdx,
          refIdx,
          debitIdx,
          creditIdx,
          amountIdx,
          drCrIdx,
          balanceIdx,
        },
      };
    }
  }
  return null;
}

function parseDelimitedText(text: string): string[][] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const firstNonEmpty = lines.slice(0, 25).find((l) => l.includes(',') || l.includes('\t') || l.includes(';')) || '';
  const delimiter =
    (firstNonEmpty.match(/\t/g)?.length || 0) >= 2
      ? '\t'
      : (firstNonEmpty.match(/;/g)?.length || 0) > (firstNonEmpty.match(/,/g)?.length || 0)
      ? ';'
      : ',';

  const rows: string[][] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const row: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        row.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    row.push(cur.trim());
    rows.push(row);
  }
  return rows;
}

/**
 * Lightweight client-side text extractor for text-based PDF bank statements (scans parenthesized PDF text strings and line-based date+amount rows).
 */
function extractLinesFromRawPdfOrText(rawText: string): ParsedBankRow[] {
  // Collect printable text segments from PDF streams or plain text
  const chunks: string[] = [];
  const parenRegex = /\(([^()\\]{2,200})\)/g;
  let m: RegExpExecArray | null;
  while ((m = parenRegex.exec(rawText)) !== null) {
    const cleaned = m[1].replace(/\\r|\\n|\\t/g, ' ').replace(/[^\x20-\x7E]/g, ' ').trim();
    if (cleaned) chunks.push(cleaned);
  }

  const combined =
    chunks.length > 20 ? chunks.join(' ') : rawText.replace(/[^\x20-\x7E\n\r\t]/g, ' ');

  const lines = combined
    .split(/\n|\r|(?=\b\d{1,2}[-/.](?:\d{1,2}|[A-Za-z]{3})[-/.]\d{2,4}\b)/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 12);

  const parsed: ParsedBankRow[] = [];
  const datePrefixRegex = /^(\d{1,2}[-/.](?:\d{1,2}|[A-Za-z]{3})[-/.]\d{2,4})\s+(.+)$/;
  const amountTokenRegex = /(?:₹|INR|Rs\.?\s*)?\b\d{1,3}(?:,\d{2,3})*(?:\.\d{2})\b(?:\s*(?:DR|CR))?/gi;

  lines.forEach((line, idx) => {
    const dm = line.match(datePrefixRegex);
    if (!dm) return;
    const iso = normalizeStatementDate(dm[1]);
    if (!iso) return;

    const rest = dm[2];
    const amounts = rest.match(amountTokenRegex);
    if (!amounts || amounts.length === 0) return;

    // Extract narration by stripping trailing numeric tokens
    const firstAmtPos = rest.indexOf(amounts[0]);
    const narration = rest
      .slice(0, firstAmtPos > 3 ? firstAmtPos : rest.length)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);

    if (!narration || /^(opening|closing)\s+balance/i.test(narration)) return;

    let debit = 0;
    let credit = 0;
    let balance: number | undefined;

    if (amounts.length >= 2) {
      const txnToken = amounts[0];
      const balToken = amounts[amounts.length - 1];
      const txnVal = parseIndianAmount(txnToken);
      balance = parseSignedBalance(balToken);
      const isCredit =
        /\bCR\b/i.test(txnToken) ||
        /(by\s+transfer|neft\s*cr|rtgs\s*cr|imps\s*cr|credit|deposit|receipt|pwd|cpwd|nhai|refund)/i.test(
          narration
        );
      if (isCredit) credit = txnVal;
      else debit = txnVal;
    } else {
      const txnVal = parseIndianAmount(amounts[0]);
      if (/\bCR\b/i.test(amounts[0])) credit = txnVal;
      else debit = txnVal;
    }

    if (debit === 0 && credit === 0) return;

    const refMatch = narration.match(/\b([A-Z]{4}\d{8,}|UTR[A-Z0-9]{6,}|CHQ\s*\d{5,}|\d{10,16})\b/i);
    parsed.push({
      tempId: `pdf-${idx}-${Date.now().toString(36)}`,
      txnDate: iso,
      description: narration,
      chequeOrRefNo: refMatch ? refMatch[1] : undefined,
      debit,
      credit,
      balance,
      category: autoCategorizeBankEntry(narration, debit, credit),
      isDuplicate: false,
      selected: true,
    });
  });

  return parsed;
}

function buildDupKey(txnDate: string, debit: number, credit: number, refOrDesc: string): string {
  const normRef = refOrDesc.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 28);
  return `${txnDate}|${debit.toFixed(2)}|${credit.toFixed(2)}|${normRef}`;
}

export async function parseBankStatementFile(
  file: File,
  existingTxns: BankTransactionRecord[],
  selectedBankAccountId?: string
): Promise<BankStatementParseResult> {
  const warnings: string[] = [];
  const lowerName = file.name.toLowerCase();
  const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
  const isPdf = lowerName.endsWith('.pdf');

  let grid: unknown[][] = [];
  let rawTextForHint = '';
  let detectedFormat = 'CSV / Delimited Statement';
  let rows: ParsedBankRow[] = [];

  if (isExcel) {
    detectedFormat = 'Excel Workbook (.xlsx / .xls)';
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    const firstSheetName = workbook.SheetNames[0];
    if (firstSheetName) {
      const sheet = workbook.Sheets[firstSheetName];
      grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' });
      rawTextForHint = grid
        .slice(0, 15)
        .map((r) => (Array.isArray(r) ? r.join(' ') : ''))
        .join('\n');
    }
  } else if (isPdf) {
    detectedFormat = 'PDF Bank Statement';
    const buffer = await file.arrayBuffer();
    const decoder = new TextDecoder('latin1');
    const rawPdf = decoder.decode(buffer);
    rawTextForHint = rawPdf.slice(0, 4000);
    rows = extractLinesFromRawPdfOrText(rawPdf);
    if (rows.length === 0) {
      warnings.push(
        'This PDF appears to be scanned or compressed-stream encoded. For 100% accuracy, download your statement in Excel (.xlsx) or CSV format from NetBanking and upload it here.'
      );
    }
  } else {
    const text = await file.text();
    rawTextForHint = text.slice(0, 4000);
    grid = parseDelimitedText(text);
    detectedFormat = lowerName.endsWith('.tsv') ? 'TSV Statement' : 'CSV / Text Statement';
  }

  if (!isPdf && grid.length > 0) {
    const headerInfo = detectHeaderRow(grid);
    if (!headerInfo) {
      // Try line-based fallback for plain text statements
      const fallbackText = grid.map((r) => (Array.isArray(r) ? r.join(' ') : '')).join('\n');
      rows = extractLinesFromRawPdfOrText(fallbackText);
      if (rows.length === 0) {
        warnings.push(
          'Could not auto-detect Date and Debit/Credit columns. Ensure your CSV/Excel has headers like Date, Narration/Particulars, Debit/Withdrawal, Credit/Deposit, and Balance.'
        );
      }
    } else {
      const { headerRowIndex, map } = headerInfo;
      for (let r = headerRowIndex + 1; r < grid.length; r++) {
        const line = grid[r];
        if (!Array.isArray(line) || line.length < 2) continue;

        const rawDate = line[map.dateIdx];
        const txnDate = normalizeStatementDate(rawDate);
        if (!txnDate) continue;

        const valueDate =
          map.valueDateIdx !== -1 ? normalizeStatementDate(line[map.valueDateIdx]) || undefined : undefined;

        const descParts: string[] = [];
        if (map.descIdx !== -1 && line[map.descIdx] !== undefined) {
          descParts.push(String(line[map.descIdx]).trim());
        }
        const description = (descParts.join(' ').replace(/\s+/g, ' ').trim() || 'Bank Statement Entry').slice(
          0,
          250
        );

        if (/^(opening|closing)\s+balance$/i.test(description)) continue;

        const refNo =
          map.refIdx !== -1 && line[map.refIdx] !== undefined
            ? String(line[map.refIdx]).trim().slice(0, 80) || undefined
            : undefined;

        let debit = 0;
        let credit = 0;

        if (map.debitIdx !== -1 || map.creditIdx !== -1) {
          debit = map.debitIdx !== -1 ? parseIndianAmount(line[map.debitIdx]) : 0;
          credit = map.creditIdx !== -1 ? parseIndianAmount(line[map.creditIdx]) : 0;
        } else if (map.amountIdx !== -1) {
          const rawAmtStr = String(line[map.amountIdx] ?? '').trim();
          const amt = parseIndianAmount(line[map.amountIdx]);
          const drCrVal =
            map.drCrIdx !== -1 ? String(line[map.drCrIdx] ?? '').trim().toUpperCase() : '';
          if (drCrVal.startsWith('CR') || /\bCR\b/i.test(rawAmtStr) || rawAmtStr.startsWith('+')) {
            credit = amt;
          } else if (drCrVal.startsWith('DR') || /\bDR\b/i.test(rawAmtStr) || rawAmtStr.startsWith('-')) {
            debit = amt;
          } else {
            debit = amt;
          }
        }

        if (debit === 0 && credit === 0) continue;

        const balance = map.balanceIdx !== -1 ? parseSignedBalance(line[map.balanceIdx]) : undefined;

        rows.push({
          tempId: `row-${r}-${Date.now().toString(36)}`,
          txnDate,
          valueDate,
          description,
          chequeOrRefNo: refNo,
          debit,
          credit,
          balance,
          category: autoCategorizeBankEntry(description, debit, credit),
          isDuplicate: false,
          selected: true,
        });
      }
    }
  }

  // Flag duplicates against existing transactions for the selected bank account
  const existingKeys = new Set<string>();
  existingTxns
    .filter((t) => !selectedBankAccountId || t.bankAccountId === selectedBankAccountId)
    .forEach((t) => {
      existingKeys.add(buildDupKey(t.txnDate, t.debit || 0, t.credit || 0, t.chequeOrRefNo || t.description));
    });

  let duplicateCount = 0;
  rows = rows.map((row) => {
    const key = buildDupKey(row.txnDate, row.debit, row.credit, row.chequeOrRefNo || row.description);
    const isDup = existingKeys.has(key);
    if (isDup) duplicateCount++;
    return {
      ...row,
      isDuplicate: isDup,
      selected: !isDup,
    };
  });

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);

  return {
    fileName: file.name,
    detectedFormat,
    detectedBankHint: detectBankHint(rawTextForHint),
    rows,
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
    duplicateCount,
    warnings,
  };
}

export function downloadSampleBankStatementCsv(): void {
  const today = new Date();
  const fmt = (daysAgo: number) => {
    const d = new Date(today.getTime() - daysAgo * 86400000);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = d.getFullYear();
    return `${dd}/${mm}/${yy}`;
  };

  const lines = [
    'State Bank of India - Corporate Current Account Statement',
    'Account Name: SINGO ENGINEERING INDIA PVT LTD,Account No: 39481022984,IFSC: SBIN0000078',
    '',
    'Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance',
    `${fmt(12)},${fmt(12)},NEFT CR-PWD ASSAM RA BILL 04 NH-27 WIDENING,SBIN2601148921,,2450000.00,4820000.00`,
    `${fmt(10)},${fmt(10)},RTGS DR-ULTRA TECH CEMENT SUPPLY PO-2026-88,SBINR2601157741,685000.00,,4135000.00`,
    `${fmt(8)},${fmt(8)},NEFT DR-TATA CAPITAL EXCAVATOR TERM LOAN EMI,SBIN2601164019,142500.00,,3992500.00`,
    `${fmt(6)},${fmt(6)},GST CHALLAN PAYMENT CPIN 26041800459122,CBIC2601189031,318400.00,,3674100.00`,
    `${fmt(4)},${fmt(4)},NEFT DR-MONTHLY STAFF SALARY PAYROLL BATCH,SBIN2601201122,524000.00,,3150100.00`,
    `${fmt(2)},${fmt(2)},CC ACCOUNT MONTHLY INTEREST DEBIT,INT2601220008,48750.00,,3101350.00`,
    `${fmt(1)},${fmt(1)},IMPS CR-GUWAHATI LOGISTICS PARK MILESTONE 2,IMPS2601238845,,1180000.00,4281350.00`,
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Singo_Sample_SBI_Bank_Statement.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
