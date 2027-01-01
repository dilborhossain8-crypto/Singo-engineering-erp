import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BankAccountRecord,
  BankAccountType,
  BankTransactionRecord,
  BankTxnCategory,
  CcCompoundingBasis,
  CcFacilityType,
  CcLoanRecord,
  ErpDataState,
  TermLoanRecord,
  TermLoanType,
} from '../lib/types';
import {
  deleteBankAccount,
  deleteBankTransaction,
  deleteCcLoan,
  deleteTermLoan,
  importBankTransactionsBatch,
  recordCcLoanActivity,
  recordTermLoanEmiPayment,
  saveBankAccount,
  saveBankTransaction,
  saveCcLoan,
  saveTermLoan,
  updateBankTransactionStatus,
} from '../lib/erpService';
import {
  computeCcInterest,
  computeCcRenewalAlert,
  computeTermLoanDetails,
  computeTermLoanEmiAlert,
} from '../lib/loanCalculations';
import {
  BankStatementParseResult,
  downloadSampleBankStatementCsv,
  parseBankStatementFile,
  ParsedBankRow,
} from '../lib/bankStatementParser';
import { exportTableToPdf, printHtmlToPdf } from '../lib/pdfExport';
import { saveLocalDocFile } from '../lib/docFileStore';
import { formatINR } from '../lib/format';
import { Modal } from '../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';
import { NotificationTone } from '../components/NotificationFooterDock';

interface BankingLoansViewProps {
  data: ErpDataState;
  uid: string;
  onRefresh: () => Promise<void>;
  onToast?: (
    message: string,
    tone?: NotificationTone,
    options?: { title?: string; durationMs?: number }
  ) => void;
}

type BankingTab = 'banking' | 'term-loans' | 'cc-loans';

const BANK_TXN_CATEGORIES: BankTxnCategory[] = [
  'Client Receipt / RA Bill',
  'Vendor Payment',
  'Payroll / Salary',
  'Tax / GST / TDS',
  'Loan EMI',
  'CC Interest / Charges',
  'Bank Charges',
  'Site Imprest',
  'Transfer',
  'Other',
];

const TERM_LOAN_TYPES: TermLoanType[] = [
  'Equipment Finance',
  'Vehicle / Fleet Loan',
  'Machinery Loan',
  'Working Capital Term Loan',
  'Project Term Loan',
  'Property / Office Loan',
];

const CC_FACILITY_TYPES: CcFacilityType[] = [
  'Cash Credit (CC)',
  'Overdraft (OD)',
  'Dropline OD',
  'BG / LC Composite',
];

const CC_COMPOUNDING_OPTIONS: CcCompoundingBasis[] = [
  'Daily Product - Monthly Rest',
  'Monthly Compounding',
  'Quarterly Rest',
];

const todayIso = () => new Date().toISOString().slice(0, 10);

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return todayIso();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function BankingLoansView({ data, uid, onRefresh, onToast }: BankingLoansViewProps) {
  const [tab, setTab] = useState<BankingTab>('banking');
  const [busy, setBusy] = useState(false);

  // Filters
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<string>('ALL');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Statement Upload & Auto-Fetch state
  const stmtInputRef = useRef<HTMLInputElement | null>(null);
  const [stmtTargetAccountId, setStmtTargetAccountId] = useState<string>('');
  const [parsingStmt, setParsingStmt] = useState(false);
  const [parseResult, setParseResult] = useState<BankStatementParseResult | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedBankRow[]>([]);

  // Bank Account modal
  const [accModalOpen, setAccModalOpen] = useState(false);
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [accForm, setAccForm] = useState({
    bankName: '',
    branchName: '',
    accountNumber: '',
    ifscCode: '',
    accountType: 'Current' as BankAccountType,
    companyCode: 'SEIPL-HQ',
    openingBalance: 0,
    currentBalance: 0,
    status: 'Active' as BankAccountRecord['status'],
    notes: '',
  });

  // Manual Bank Transaction modal
  const [txnModalOpen, setTxnModalOpen] = useState(false);
  const [txnForm, setTxnForm] = useState({
    bankAccountId: '',
    txnDate: todayIso(),
    description: '',
    chequeOrRefNo: '',
    entryType: 'credit' as 'credit' | 'debit',
    amount: 0,
    category: 'Client Receipt / RA Bill' as BankTxnCategory,
    projectCode: '',
    notes: '',
  });

  // Term Loan modal
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [editingLoanId, setEditingLoanId] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState({
    lenderName: '',
    loanAccountNo: '',
    loanType: 'Equipment Finance' as TermLoanType,
    linkedAssetOrProject: '',
    sanctionedAmount: 2500000,
    interestRatePa: 10.5,
    tenureMonths: 36,
    startDate: todayIso(),
    emiDueDay: 5,
    emisPaid: 0,
    processingFee: 0,
    collateralDetails: '',
    status: 'Active' as TermLoanRecord['status'],
    notes: '',
  });

  // Term Loan Amortization Schedule modal
  const [scheduleLoan, setScheduleLoan] = useState<TermLoanRecord | null>(null);

  // Record Term Loan EMI Payment modal
  const [emiPayLoan, setEmiPayLoan] = useState<TermLoanRecord | null>(null);
  const [emiPayForm, setEmiPayForm] = useState({
    paymentDate: todayIso(),
    paymentRefNo: '',
    paymentReceiptName: '',
    paymentReceiptLocalKey: '',
    postToBankAccountId: '',
    notes: '',
  });

  // CC Loan modal
  const [ccModalOpen, setCcModalOpen] = useState(false);
  const [editingCcId, setEditingCcId] = useState<string | null>(null);
  const [ccForm, setCcForm] = useState({
    bankName: '',
    accountNo: '',
    facilityType: 'Cash Credit (CC)' as CcFacilityType,
    linkedEntityOrProject: 'SEIPL-HQ Working Capital',
    sanctionedLimit: 10000000,
    drawingPower: 10000000,
    utilizedAmount: 6500000,
    interestRatePa: 10.25,
    penalInterestRatePa: 2.0,
    compoundingBasis: 'Daily Product - Monthly Rest' as CcCompoundingBasis,
    sanctionDate: todayIso(),
    renewalDueDate: addDaysIso(todayIso(), 365),
    alertDaysBefore: 45,
    stockStatementDueDay: 10,
    securityMarginPercent: 25,
    status: 'Active' as CcLoanRecord['status'],
    notes: '',
  });

  // CC Interest Calculator & Activity modal
  const [calcCc, setCalcCc] = useState<CcLoanRecord | null>(null);
  const [calcDays, setCalcDays] = useState<number>(30);
  const [calcSimUtilized, setCalcSimUtilized] = useState<number>(0);
  const [ccActionType, setCcActionType] = useState<'repayment' | 'drawdown' | 'interest_debit' | 'renew'>('repayment');
  const [ccActionAmount, setCcActionAmount] = useState<number>(0);
  const [ccActionRefNo, setCcActionRefNo] = useState<string>('');
  const [ccActionReceiptName, setCcActionReceiptName] = useState<string>('');
  const [ccActionReceiptKey, setCcActionReceiptKey] = useState<string>('');
  const [ccNewRenewalDate, setCcNewRenewalDate] = useState<string>('');

  // --- Computed KPIs ---
  const summary = useMemo(() => {
    const activeAccounts = data.bankAccounts.filter((a) => a.status !== 'Closed');
    const totalBankBalance = activeAccounts.reduce((s, a) => s + (a.currentBalance || 0), 0);
    const totalCredits = data.bankTransactions.reduce((s, t) => s + (t.credit || 0), 0);
    const totalDebits = data.bankTransactions.reduce((s, t) => s + (t.debit || 0), 0);
    const activeTermLoans = data.termLoans.filter((l) => l.status === 'Active' || l.status === 'Overdue');
    const totalTermPrincipal = activeTermLoans.reduce((s, l) => s + (l.principalOutstanding || 0), 0);
    const monthlyEmiCommitment = activeTermLoans.reduce((s, l) => s + (l.emiAmount || 0), 0);

    const activeCcLoans = data.ccLoans.filter((c) => c.status !== 'Closed');
    const totalCcLimit = activeCcLoans.reduce(
      (s, c) => s + Math.min(c.sanctionedLimit || 0, c.drawingPower || c.sanctionedLimit || 0),
      0
    );
    const totalCcUtilized = activeCcLoans.reduce((s, c) => s + (c.utilizedAmount || 0), 0);
    const monthlyCcInterest = activeCcLoans.reduce((s, c) => {
      const calc = computeCcInterest({
        sanctionedLimit: c.sanctionedLimit,
        drawingPower: c.drawingPower,
        utilizedAmount: c.utilizedAmount,
        interestRatePa: c.interestRatePa,
        penalInterestRatePa: c.penalInterestRatePa,
        days: 30,
        compoundingBasis: c.compoundingBasis,
      });
      return s + calc.monthlyProjectedInterest;
    }, 0);

    const ccRenewalAlerts = activeCcLoans
      .map((c) => ({ cc: c, alert: computeCcRenewalAlert(c) }))
      .filter(({ alert }) => alert.level === 'expired' || alert.level === 'critical' || alert.level === 'soon')
      .sort((a, b) => (a.alert.daysLeft ?? 999) - (b.alert.daysLeft ?? 999));

    const emiDueAlerts = activeTermLoans
      .map((l) => ({ loan: l, alert: computeTermLoanEmiAlert(l) }))
      .filter(({ alert }) => alert.isDueSoon);

    return {
      activeAccountsCount: activeAccounts.length,
      totalBankBalance,
      totalCredits,
      totalDebits,
      activeTermLoansCount: activeTermLoans.length,
      totalTermPrincipal,
      monthlyEmiCommitment,
      activeCcCount: activeCcLoans.length,
      totalCcLimit,
      totalCcUtilized,
      monthlyCcInterest,
      ccRenewalAlerts,
      emiDueAlerts,
    };
  }, [data.bankAccounts, data.bankTransactions, data.termLoans, data.ccLoans]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...data.bankTransactions]
      .filter((t) => selectedAccountFilter === 'ALL' || t.bankAccountId === selectedAccountFilter)
      .filter((t) => selectedCategoryFilter === 'ALL' || t.category === selectedCategoryFilter)
      .filter((t) => {
        if (!q) return true;
        return (
          t.description.toLowerCase().includes(q) ||
          (t.chequeOrRefNo || '').toLowerCase().includes(q) ||
          t.bankAccountLabel.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.projectCode || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.txnDate.localeCompare(a.txnDate));
  }, [data.bankTransactions, selectedAccountFilter, selectedCategoryFilter, searchQuery]);

  // Live previews for modals
  const loanFormPreview = useMemo(
    () =>
      computeTermLoanDetails({
        principal: loanForm.sanctionedAmount,
        interestRatePa: loanForm.interestRatePa,
        tenureMonths: loanForm.tenureMonths,
        startDate: loanForm.startDate,
        emiDueDay: loanForm.emiDueDay,
        emisPaid: loanForm.emisPaid,
      }),
    [loanForm]
  );

  const ccFormPreview = useMemo(
    () =>
      computeCcInterest({
        sanctionedLimit: ccForm.sanctionedLimit,
        drawingPower: ccForm.drawingPower,
        utilizedAmount: ccForm.utilizedAmount,
        interestRatePa: ccForm.interestRatePa,
        penalInterestRatePa: ccForm.penalInterestRatePa,
        days: 30,
        compoundingBasis: ccForm.compoundingBasis,
      }),
    [ccForm]
  );

  const activeCalcPreview = useMemo(() => {
    if (!calcCc) return null;
    return computeCcInterest({
      sanctionedLimit: calcCc.sanctionedLimit,
      drawingPower: calcCc.drawingPower,
      utilizedAmount: calcSimUtilized,
      interestRatePa: calcCc.interestRatePa,
      penalInterestRatePa: calcCc.penalInterestRatePa,
      days: calcDays,
      compoundingBasis: calcCc.compoundingBasis,
    });
  }, [calcCc, calcDays, calcSimUtilized]);

  // --- Handlers: Bank Accounts ---
  const openAddAccount = () => {
    setEditingAccId(null);
    setAccForm({
      bankName: '',
      branchName: '',
      accountNumber: '',
      ifscCode: '',
      accountType: 'Current',
      companyCode: 'SEIPL-HQ',
      openingBalance: 0,
      currentBalance: 0,
      status: 'Active',
      notes: '',
    });
    setAccModalOpen(true);
  };

  const openEditAccount = (acc: BankAccountRecord) => {
    setEditingAccId(acc.id || null);
    setAccForm({
      bankName: acc.bankName,
      branchName: acc.branchName || '',
      accountNumber: acc.accountNumber,
      ifscCode: acc.ifscCode || '',
      accountType: acc.accountType,
      companyCode: acc.companyCode || 'SEIPL-HQ',
      openingBalance: acc.openingBalance,
      currentBalance: acc.currentBalance,
      status: acc.status,
      notes: acc.notes || '',
    });
    setAccModalOpen(true);
  };

  const submitAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveBankAccount(uid, accForm, editingAccId || undefined);
      setAccModalOpen(false);
      onToast?.(
        editingAccId ? `Updated bank account ${accForm.bankName}.` : `Added bank account ${accForm.bankName}.`,
        'success',
        { title: 'Banking Master' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save bank account.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (acc: BankAccountRecord) => {
    if (!acc.id) return;
    setBusy(true);
    try {
      await deleteBankAccount(acc.id);
      onToast?.(`Removed bank account ${acc.bankName}.`, 'info');
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to delete account.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // --- Handlers: Bank Statement Auto-Fetch Upload ---
  const handleStatementFileSelect = async (file?: File | null) => {
    if (!file) return;
    if (data.bankAccounts.length === 0) {
      onToast?.('Please add at least one corporate bank account before uploading a statement.', 'warning', {
        title: 'Bank Account Required',
      });
      openAddAccount();
      return;
    }

    const defaultAccountId =
      stmtTargetAccountId ||
      (selectedAccountFilter !== 'ALL' ? selectedAccountFilter : data.bankAccounts[0]?.id || '');
    setStmtTargetAccountId(defaultAccountId);
    setParsingStmt(true);
    try {
      const result = await parseBankStatementFile(file, data.bankTransactions, defaultAccountId);
      setParseResult(result);
      setParsedRows(result.rows);
      if (result.rows.length > 0) {
        onToast?.(
          `Auto-fetched ${result.rows.length} bank entries from ${file.name}. Review and confirm import.`,
          'info',
          { title: 'Statement Parsed' }
        );
      } else {
        onToast?.(
          result.warnings[0] || 'No transaction rows detected in the uploaded file.',
          'warning',
          { title: 'Check Statement Format' }
        );
      }
    } catch (err) {
      onToast?.(
        err instanceof Error ? err.message : 'Failed to parse bank statement file.',
        'error',
        { title: 'Statement Parse Error' }
      );
    } finally {
      setParsingStmt(false);
      if (stmtInputRef.current) stmtInputRef.current.value = '';
    }
  };

  const handleConfirmStatementImport = async () => {
    const account = data.bankAccounts.find((a) => a.id === stmtTargetAccountId);
    if (!account || !parseResult) {
      onToast?.('Please select a target bank account.', 'warning');
      return;
    }
    const chosen = parsedRows.filter((r) => r.selected);
    if (chosen.length === 0) {
      onToast?.('Select at least one transaction row to import.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const count = await importBankTransactionsBatch(uid, account, chosen, parseResult.fileName);
      setParseResult(null);
      setParsedRows([]);
      onToast?.(
        `Imported ${count} bank statement entries into ${account.bankName} and updated closing balance.`,
        'success',
        { title: 'Statement Imported' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Statement import failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // --- Handlers: Manual Bank Entry ---
  const openManualTxnModal = () => {
    if (data.bankAccounts.length === 0) {
      onToast?.('Add a bank account first to post ledger entries.', 'warning');
      openAddAccount();
      return;
    }
    setTxnForm({
      bankAccountId:
        selectedAccountFilter !== 'ALL' ? selectedAccountFilter : data.bankAccounts[0]?.id || '',
      txnDate: todayIso(),
      description: '',
      chequeOrRefNo: '',
      entryType: 'credit',
      amount: 0,
      category: 'Client Receipt / RA Bill',
      projectCode: '',
      notes: '',
    });
    setTxnModalOpen(true);
  };

  const submitManualTxn = async (e: React.FormEvent) => {
    e.preventDefault();
    const account = data.bankAccounts.find((a) => a.id === txnForm.bankAccountId);
    if (!account || !account.id) return;
    if (txnForm.amount <= 0) {
      onToast?.('Amount must be greater than zero.', 'warning');
      return;
    }
    setBusy(true);
    try {
      const debit = txnForm.entryType === 'debit' ? txnForm.amount : 0;
      const credit = txnForm.entryType === 'credit' ? txnForm.amount : 0;
      const nextBalance = (account.currentBalance || 0) + credit - debit;
      await saveBankTransaction(
        uid,
        {
          bankAccountId: account.id,
          bankAccountLabel: `${account.bankName} · ••••${account.accountNumber.slice(-4)}`,
          txnDate: txnForm.txnDate,
          description: txnForm.description,
          chequeOrRefNo: txnForm.chequeOrRefNo || undefined,
          debit,
          credit,
          balance: nextBalance,
          category: txnForm.category,
          projectCode: txnForm.projectCode || undefined,
          source: 'Manual Entry',
          reconciliationStatus: 'Matched',
          notes: txnForm.notes || undefined,
        },
        undefined,
        nextBalance
      );
      setTxnModalOpen(false);
      onToast?.('Bank entry recorded and account balance updated.', 'success', {
        title: 'Bank Ledger Updated',
      });
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save bank entry.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // --- Handlers: Term Loans ---
  const openAddTermLoan = () => {
    setEditingLoanId(null);
    setLoanForm({
      lenderName: '',
      loanAccountNo: '',
      loanType: 'Equipment Finance',
      linkedAssetOrProject: '',
      sanctionedAmount: 2500000,
      interestRatePa: 10.5,
      tenureMonths: 36,
      startDate: todayIso(),
      emiDueDay: 5,
      emisPaid: 0,
      processingFee: 0,
      collateralDetails: '',
      status: 'Active',
      notes: '',
    });
    setLoanModalOpen(true);
  };

  const openEditTermLoan = (l: TermLoanRecord) => {
    setEditingLoanId(l.id || null);
    setLoanForm({
      lenderName: l.lenderName,
      loanAccountNo: l.loanAccountNo,
      loanType: l.loanType,
      linkedAssetOrProject: l.linkedAssetOrProject || '',
      sanctionedAmount: l.sanctionedAmount,
      interestRatePa: l.interestRatePa,
      tenureMonths: l.tenureMonths,
      startDate: l.startDate,
      emiDueDay: l.emiDueDay,
      emisPaid: l.emisPaid,
      processingFee: l.processingFee || 0,
      collateralDetails: l.collateralDetails || '',
      status: l.status,
      notes: l.notes || '',
    });
    setLoanModalOpen(true);
  };

  const submitTermLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveTermLoan(uid, loanForm, editingLoanId || undefined);
      setLoanModalOpen(false);
      onToast?.(
        editingLoanId
          ? `Updated Term Loan ${loanForm.loanAccountNo}.`
          : `Added Term Loan (${loanForm.lenderName}) with monthly EMI ${formatINR(loanFormPreview.emiAmount)}.`,
        'success',
        { title: 'Term Loan Saved' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save term loan.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEmiPaymentModal = (loan: TermLoanRecord) => {
    setEmiPayLoan(loan);
    setEmiPayForm({
      paymentDate: todayIso(),
      paymentRefNo: '',
      paymentReceiptName: '',
      paymentReceiptLocalKey: '',
      postToBankAccountId: data.bankAccounts[0]?.id || '',
      notes: '',
    });
  };

  const handleUploadEmiReceipt = async (file?: File | null) => {
    if (!file) return;
    try {
      const key = `emi-rcpt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      await saveLocalDocFile(key, file);
      setEmiPayForm((f) => ({
        ...f,
        paymentReceiptName: file.name,
        paymentReceiptLocalKey: key,
      }));
      onToast?.(`Attached EMI payment receipt (${file.name}).`, 'info');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Could not store receipt file.', 'error');
    }
  };

  const submitEmiPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emiPayLoan) return;
    if (!emiPayForm.paymentRefNo.trim() || !emiPayForm.paymentReceiptName.trim()) {
      onToast?.('Payment Reference No. and Payment Receipt are mandatory to record EMI.', 'warning');
      return;
    }
    setBusy(true);
    try {
      await recordTermLoanEmiPayment(emiPayLoan, {
        paymentDate: emiPayForm.paymentDate,
        paymentRefNo: emiPayForm.paymentRefNo.trim(),
        paymentReceiptName: emiPayForm.paymentReceiptName.trim(),
        paymentReceiptLocalKey: emiPayForm.paymentReceiptLocalKey || undefined,
        notes: emiPayForm.notes || undefined,
      });

      // Optionally mirror EMI debit in the selected bank ledger
      if (emiPayForm.postToBankAccountId) {
        const bankAcc = data.bankAccounts.find((a) => a.id === emiPayForm.postToBankAccountId);
        if (bankAcc?.id) {
          const nextBal = (bankAcc.currentBalance || 0) - emiPayLoan.emiAmount;
          await saveBankTransaction(
            uid,
            {
              bankAccountId: bankAcc.id,
              bankAccountLabel: `${bankAcc.bankName} · ••••${bankAcc.accountNumber.slice(-4)}`,
              txnDate: emiPayForm.paymentDate,
              description: `EMI #${emiPayLoan.emisPaid + 1} - ${emiPayLoan.lenderName} (${emiPayLoan.loanAccountNo})`,
              chequeOrRefNo: emiPayForm.paymentRefNo.trim(),
              debit: emiPayLoan.emiAmount,
              credit: 0,
              balance: nextBal,
              category: 'Loan EMI',
              source: 'Manual Entry',
              reconciliationStatus: 'Matched',
              notes: `Receipt: ${emiPayForm.paymentReceiptName}`,
            },
            undefined,
            nextBal
          );
        }
      }

      setEmiPayLoan(null);
      onToast?.(
        `Recorded EMI #${emiPayLoan.emisPaid + 1} (${formatINR(emiPayLoan.emiAmount)}) for ${emiPayLoan.lenderName}.`,
        'success',
        { title: 'EMI Recorded' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to record EMI payment.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const printAmortizationSchedule = (loan: TermLoanRecord) => {
    const details = computeTermLoanDetails({
      principal: loan.sanctionedAmount,
      interestRatePa: loan.interestRatePa,
      tenureMonths: loan.tenureMonths,
      startDate: loan.startDate,
      emiDueDay: loan.emiDueDay,
      emisPaid: loan.emisPaid,
    });
    const rowsHtml = details.schedule
      .map(
        (r) => `<tr>
          <td style="text-align:center;">${r.installmentNo}</td>
          <td>${r.dueDate}</td>
          <td style="text-align:right;">${formatINR(r.openingPrincipal)}</td>
          <td style="text-align:right;font-weight:600;">${formatINR(r.emi)}</td>
          <td style="text-align:right;">${formatINR(r.principalComponent)}</td>
          <td style="text-align:right;">${formatINR(r.interestComponent)}</td>
          <td style="text-align:right;">${formatINR(r.closingPrincipal)}</td>
          <td style="text-align:center;">${r.status}</td>
        </tr>`
      )
      .join('');

    const html = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; padding: 20px;">
        <h2 style="margin:0 0 4px 0;">Singo Engineering India Pvt Ltd — Term Loan EMI Schedule</h2>
        <p style="margin:0 0 14px 0; font-size:12px; color:#475569;">
          Lender: <b>${loan.lenderName}</b> · Loan A/c: <b>${loan.loanAccountNo}</b> · Type: ${loan.loanType}
        </p>
        <div style="display:flex; gap:16px; margin-bottom:14px; font-size:12px;">
          <div>Sanctioned: <b>${formatINR(loan.sanctionedAmount)}</b></div>
          <div>Rate: <b>${loan.interestRatePa}% p.a.</b></div>
          <div>Tenure: <b>${loan.tenureMonths} months</b></div>
          <div>Monthly EMI: <b>${formatINR(details.emiAmount)}</b></div>
          <div>Total Interest: <b>${formatINR(details.totalInterest)}</b></div>
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:11px;">
          <thead>
            <tr style="background:#f1f5f9;">
              <th style="border:1px solid #cbd5e1; padding:6px;">#</th>
              <th style="border:1px solid #cbd5e1; padding:6px;">Due Date</th>
              <th style="border:1px solid #cbd5e1; padding:6px; text-align:right;">Opening Principal</th>
              <th style="border:1px solid #cbd5e1; padding:6px; text-align:right;">EMI</th>
              <th style="border:1px solid #cbd5e1; padding:6px; text-align:right;">Principal</th>
              <th style="border:1px solid #cbd5e1; padding:6px; text-align:right;">Interest</th>
              <th style="border:1px solid #cbd5e1; padding:6px; text-align:right;">Closing Balance</th>
              <th style="border:1px solid #cbd5e1; padding:6px;">Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
    printHtmlToPdf(html, `EMI_Schedule_${loan.loanAccountNo}`);
  };

  // --- Handlers: CC Loans ---
  const openAddCcLoan = () => {
    setEditingCcId(null);
    setCcForm({
      bankName: '',
      accountNo: '',
      facilityType: 'Cash Credit (CC)',
      linkedEntityOrProject: 'SEIPL-HQ Working Capital',
      sanctionedLimit: 10000000,
      drawingPower: 10000000,
      utilizedAmount: 6500000,
      interestRatePa: 10.25,
      penalInterestRatePa: 2.0,
      compoundingBasis: 'Daily Product - Monthly Rest',
      sanctionDate: todayIso(),
      renewalDueDate: addDaysIso(todayIso(), 365),
      alertDaysBefore: 45,
      stockStatementDueDay: 10,
      securityMarginPercent: 25,
      status: 'Active',
      notes: '',
    });
    setCcModalOpen(true);
  };

  const openEditCcLoan = (c: CcLoanRecord) => {
    setEditingCcId(c.id || null);
    setCcForm({
      bankName: c.bankName,
      accountNo: c.accountNo,
      facilityType: c.facilityType,
      linkedEntityOrProject: c.linkedEntityOrProject || '',
      sanctionedLimit: c.sanctionedLimit,
      drawingPower: c.drawingPower,
      utilizedAmount: c.utilizedAmount,
      interestRatePa: c.interestRatePa,
      penalInterestRatePa: c.penalInterestRatePa || 2,
      compoundingBasis: c.compoundingBasis,
      sanctionDate: c.sanctionDate,
      renewalDueDate: c.renewalDueDate,
      alertDaysBefore: c.alertDaysBefore || 45,
      stockStatementDueDay: c.stockStatementDueDay || 10,
      securityMarginPercent: c.securityMarginPercent || 25,
      status: c.status,
      notes: c.notes || '',
    });
    setCcModalOpen(true);
  };

  const submitCcLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const renewalAlert = computeCcRenewalAlert({
        renewalDueDate: ccForm.renewalDueDate,
        alertDaysBefore: ccForm.alertDaysBefore,
        status: ccForm.status,
      });
      const computedStatus: CcLoanRecord['status'] =
        ccForm.status === 'Closed'
          ? 'Closed'
          : renewalAlert.level === 'expired'
          ? 'Expired'
          : renewalAlert.level === 'critical' || renewalAlert.level === 'soon'
          ? 'Renewal Due'
          : 'Active';

      await saveCcLoan(
        uid,
        {
          ...ccForm,
          accruedInterestMonth: ccFormPreview.monthlyProjectedInterest,
          status: computedStatus,
        },
        editingCcId || undefined
      );
      setCcModalOpen(false);
      onToast?.(
        editingCcId ? `Updated CC facility ${ccForm.accountNo}.` : `Added CC / OD facility with ${ccForm.bankName}.`,
        'success',
        { title: 'CC Facility Saved' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to save CC facility.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openCcCalculator = (cc: CcLoanRecord, defaultAction: 'repayment' | 'drawdown' | 'interest_debit' | 'renew' = 'repayment') => {
    setCalcCc(cc);
    setCalcDays(30);
    setCalcSimUtilized(cc.utilizedAmount);
    setCcActionType(defaultAction);
    const interestEst = computeCcInterest({
      sanctionedLimit: cc.sanctionedLimit,
      drawingPower: cc.drawingPower,
      utilizedAmount: cc.utilizedAmount,
      interestRatePa: cc.interestRatePa,
      penalInterestRatePa: cc.penalInterestRatePa,
      days: 30,
      compoundingBasis: cc.compoundingBasis,
    });
    setCcActionAmount(defaultAction === 'interest_debit' ? interestEst.monthlyProjectedInterest : 0);
    setCcActionRefNo('');
    setCcActionReceiptName('');
    setCcActionReceiptKey('');
    setCcNewRenewalDate(addDaysIso(cc.renewalDueDate || todayIso(), 365));
  };

  const handleUploadCcReceipt = async (file?: File | null) => {
    if (!file) return;
    try {
      const key = `cc-rcpt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      await saveLocalDocFile(key, file);
      setCcActionReceiptName(file.name);
      setCcActionReceiptKey(key);
      onToast?.(`Attached receipt (${file.name}).`, 'info');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Could not store receipt file.', 'error');
    }
  };

  const submitCcActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calcCc) return;
    if (ccActionType === 'repayment' && (!ccActionRefNo.trim() || !ccActionReceiptName.trim())) {
      onToast?.('Payment Reference No. and Payment Receipt are required for CC repayments.', 'warning');
      return;
    }
    setBusy(true);
    try {
      let nextUtilized = calcCc.utilizedAmount;
      let nextRenewal = calcCc.renewalDueDate;
      let nextStatus = calcCc.status;

      if (ccActionType === 'repayment') {
        nextUtilized = Math.max(0, calcCc.utilizedAmount - ccActionAmount);
      } else if (ccActionType === 'drawdown' || ccActionType === 'interest_debit') {
        nextUtilized = calcCc.utilizedAmount + ccActionAmount;
      } else if (ccActionType === 'renew') {
        nextRenewal = ccNewRenewalDate;
        nextStatus = 'Active';
      }

      const nextCalc = computeCcInterest({
        sanctionedLimit: calcCc.sanctionedLimit,
        drawingPower: calcCc.drawingPower,
        utilizedAmount: nextUtilized,
        interestRatePa: calcCc.interestRatePa,
        penalInterestRatePa: calcCc.penalInterestRatePa,
        days: 30,
        compoundingBasis: calcCc.compoundingBasis,
      });

      await recordCcLoanActivity(calcCc, {
        utilizedAmount: nextUtilized,
        accruedInterestMonth: nextCalc.monthlyProjectedInterest,
        renewalDueDate: nextRenewal,
        status: nextStatus,
        lastTxnRefNo: ccActionRefNo.trim() || undefined,
        lastTxnReceiptName: ccActionReceiptName.trim() || undefined,
        lastTxnReceiptLocalKey: ccActionReceiptKey || undefined,
      });

      setCalcCc(null);
      onToast?.(
        ccActionType === 'renew'
          ? `CC facility renewed until ${nextRenewal}.`
          : `Updated CC utilized balance to ${formatINR(nextUtilized)}.`,
        'success',
        { title: 'CC Facility Updated' }
      );
      await onRefresh();
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to update CC facility.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // --- PDF Exports ---
  const handleExportLedgerPdf = () => {
    exportTableToPdf({
      title: 'Bank Statement & Cashflow Ledger',
      subtitle: `${filteredTransactions.length} entries · Total Credits ${formatINR(summary.totalCredits)} · Total Debits ${formatINR(summary.totalDebits)}`,
      exportName: 'Singo_Bank_Ledger',
      columns: [
        { label: 'Date' },
        { label: 'Account' },
        { label: 'Description' },
        { label: 'Ref No.' },
        { label: 'Category' },
        { label: 'Debit (₹)', align: 'right' },
        { label: 'Credit (₹)', align: 'right' },
        { label: 'Balance (₹)', align: 'right' },
      ],
      rows: filteredTransactions.map((t) => [
        t.txnDate,
        t.bankAccountLabel,
        t.description,
        t.chequeOrRefNo || '—',
        t.category,
        t.debit ? formatINR(t.debit) : '—',
        t.credit ? formatINR(t.credit) : '—',
        t.balance !== undefined ? formatINR(t.balance) : '—',
      ]),
    });
  };

  const handleExportLoansPdf = () => {
    exportTableToPdf({
      title: 'Term Loans & EMI Register',
      subtitle: `${data.termLoans.length} loans · Principal Outstanding ${formatINR(summary.totalTermPrincipal)} · Monthly EMI ${formatINR(summary.monthlyEmiCommitment)}`,
      exportName: 'Singo_Term_Loans_EMI',
      columns: [
        { label: 'Lender' },
        { label: 'Loan A/c' },
        { label: 'Type' },
        { label: 'Sanctioned', align: 'right' },
        { label: 'Rate', align: 'right' },
        { label: 'Monthly EMI', align: 'right' },
        { label: 'Paid / Tenure', align: 'right' },
        { label: 'Outstanding', align: 'right' },
        { label: 'Next EMI' },
      ],
      rows: data.termLoans.map((l) => [
        l.lenderName,
        l.loanAccountNo,
        l.loanType,
        formatINR(l.sanctionedAmount),
        `${l.interestRatePa}%`,
        formatINR(l.emiAmount),
        `${l.emisPaid}/${l.tenureMonths}`,
        formatINR(l.principalOutstanding),
        l.nextEmiDate || 'Closed',
      ]),
    });
  };

  const handleExportCcPdf = () => {
    exportTableToPdf({
      title: 'Cash Credit (CC) & Overdraft Facilities',
      subtitle: `${data.ccLoans.length} facilities · Effective Limit ${formatINR(summary.totalCcLimit)} · Utilized ${formatINR(summary.totalCcUtilized)}`,
      exportName: 'Singo_CC_OD_Facilities',
      columns: [
        { label: 'Bank' },
        { label: 'Account No.' },
        { label: 'Facility' },
        { label: 'Drawing Power', align: 'right' },
        { label: 'Utilized', align: 'right' },
        { label: 'Rate', align: 'right' },
        { label: 'Est. Monthly Int.', align: 'right' },
        { label: 'Renewal Due' },
        { label: 'Alert' },
      ],
      rows: data.ccLoans.map((c) => {
        const calc = computeCcInterest({
          sanctionedLimit: c.sanctionedLimit,
          drawingPower: c.drawingPower,
          utilizedAmount: c.utilizedAmount,
          interestRatePa: c.interestRatePa,
          penalInterestRatePa: c.penalInterestRatePa,
          days: 30,
          compoundingBasis: c.compoundingBasis,
        });
        const alert = computeCcRenewalAlert(c);
        return [
          c.bankName,
          c.accountNo,
          c.facilityType,
          formatINR(c.drawingPower),
          formatINR(c.utilizedAmount),
          `${c.interestRatePa}%`,
          formatINR(calc.monthlyProjectedInterest),
          c.renewalDueDate,
          alert.label,
        ];
      }),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Treasury, Banking &amp; Debt Management
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Banking, Statement Auto-Fetch &amp; Loan Facilities
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Upload bank statements (Excel/CSV/PDF) to auto-fetch ledger entries, track Term Loan EMIs, and calculate CC interest with automated renewal alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {tab === 'banking' && (
            <>
              <button type="button" onClick={openAddAccount} className={btnSecondaryClass}>
                <Building2 className="w-4 h-4" />
                Add Bank Account
              </button>
              <button type="button" onClick={openManualTxnModal} className={btnSecondaryClass}>
                <Plus className="w-4 h-4" />
                Manual Entry
              </button>
              <button
                type="button"
                onClick={() => stmtInputRef.current?.click()}
                disabled={parsingStmt}
                className={btnPrimaryClass}
              >
                <Upload className="w-4 h-4" />
                {parsingStmt ? 'Reading Statement…' : 'Upload Statement'}
              </button>
            </>
          )}
          {tab === 'term-loans' && (
            <>
              <button type="button" onClick={handleExportLoansPdf} className={btnSecondaryClass}>
                <Printer className="w-4 h-4" />
                Export PDF
              </button>
              <button type="button" onClick={openAddTermLoan} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                Add Term Loan
              </button>
            </>
          )}
          {tab === 'cc-loans' && (
            <>
              <button type="button" onClick={handleExportCcPdf} className={btnSecondaryClass}>
                <Printer className="w-4 h-4" />
                Export PDF
              </button>
              <button type="button" onClick={openAddCcLoan} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                Add CC / OD Facility
              </button>
            </>
          )}
        </div>
      </div>

      {/* Hidden Statement File Input */}
      <input
        ref={stmtInputRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.xls,.pdf"
        className="hidden"
        onChange={(e) => handleStatementFileSelect(e.target.files?.[0])}
      />

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-5`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total Bank Liquidity
          </div>
          <div className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(summary.totalBankBalance, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.activeAccountsCount} active accounts · {data.bankTransactions.length} ledger entries
          </div>
        </div>

        <div className={`${cardClass} p-5`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Statement Inflow / Outflow
          </div>
          <div className="mt-2 font-display text-2xl font-bold tracking-tight text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatINR(summary.totalCredits, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Debits {formatINR(summary.totalDebits, true)} · Net {formatINR(summary.totalCredits - summary.totalDebits, true)}
          </div>
        </div>

        <div className={`${cardClass} p-5`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Term Loan Principal &amp; EMI
          </div>
          <div className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(summary.totalTermPrincipal, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {summary.activeTermLoansCount} active loans · Monthly EMI {formatINR(summary.monthlyEmiCommitment)}
          </div>
        </div>

        <div className={`${cardClass} p-5`}>
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>CC / OD Utilized &amp; Renewal</span>
            {summary.ccRenewalAlerts.length > 0 && (
              <span className="font-mono text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                {summary.ccRenewalAlerts.length} alert{summary.ccRenewalAlerts.length > 1 ? 's' : ''}
              </span>
            )}
          </div>
          <div className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 tabular-nums">
            {formatINR(summary.totalCcUtilized, true)}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Limit {formatINR(summary.totalCcLimit, true)} · Est. {formatINR(summary.monthlyCcInterest)}/mo int.
          </div>
        </div>
      </div>

      {/* Urgent CC Renewal or Overdue EMI Alert Strip */}
      {(summary.ccRenewalAlerts.length > 0 || summary.emiDueAlerts.length > 0) && (
        <div className={`${cardClass} p-4 bg-amber-50/70 dark:bg-amber-950/20 border-amber-200/80 dark:border-amber-900/60`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 dark:text-slate-200 space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Treasury Alerts Requiring Attention
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                  {summary.ccRenewalAlerts.map(({ cc, alert }) => (
                    <button
                      key={cc.id}
                      type="button"
                      onClick={() => {
                        setTab('cc-loans');
                        openCcCalculator(cc, 'renew');
                      }}
                      className="hover:underline font-medium cursor-pointer text-left"
                    >
                      CC {cc.bankName} ({cc.accountNo}):{' '}
                      <span className={alert.textClass}>{alert.label}</span> (Due {cc.renewalDueDate})
                    </button>
                  ))}
                  {summary.emiDueAlerts.map(({ loan, alert }) => (
                    <button
                      key={loan.id}
                      type="button"
                      onClick={() => {
                        setTab('term-loans');
                        openEmiPaymentModal(loan);
                      }}
                      className="hover:underline font-medium cursor-pointer text-left"
                    >
                      EMI {loan.lenderName} ({formatINR(loan.emiAmount)}):{' '}
                      <span className={alert.isOverdue ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}>
                        {alert.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
        {(
          [
            ['banking', `Banking & Statements (${data.bankTransactions.length})`, Landmark],
            ['term-loans', `Term Loans & EMI (${data.termLoans.length})`, CalendarClock],
            ['cc-loans', `CC / OD & Renewal Alerts (${data.ccLoans.length})`, Calculator],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: BANKING & AUTO-FETCH STATEMENT LEDGER                          */}
      {/* ===================================================================== */}
      {tab === 'banking' && (
        <div className="space-y-6">
          {/* Corporate Bank Accounts Strip */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Corporate Bank Accounts ({data.bankAccounts.length})
              </h2>
              <button
                type="button"
                onClick={openAddAccount}
                className="text-xs font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
              >
                + Add account
              </button>
            </div>

            {data.bankAccounts.length === 0 ? (
              <div className={`${cardClass} p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    No bank accounts configured yet
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Add your SBI, HDFC, ICICI, Axis, or project escrow accounts to start auto-fetching entries from uploaded statements.
                  </p>
                </div>
                <button type="button" onClick={openAddAccount} className={btnPrimaryClass}>
                  <Plus className="w-4 h-4" />
                  Add First Bank Account
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {data.bankAccounts.map((acc) => {
                  const isSelected = selectedAccountFilter === acc.id;
                  const accTxnCount = data.bankTransactions.filter((t) => t.bankAccountId === acc.id).length;
                  return (
                    <div
                      key={acc.id}
                      onClick={() => setSelectedAccountFilter(isSelected ? 'ALL' : acc.id || 'ALL')}
                      className={`${cardClass} p-4 cursor-pointer transition-colors ${
                        isSelected
                          ? 'ring-2 ring-[var(--accent)] border-[var(--accent)]'
                          : 'hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {acc.bankName}
                          </div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            A/c {acc.accountNumber} {acc.ifscCode ? `· ${acc.ifscCode}` : ''}
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openEditAccount(acc)}
                            aria-label={`Edit ${acc.bankName}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAccount(acc)}
                            aria-label={`Delete ${acc.bankName}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-[var(--app-border)] flex items-end justify-between gap-2">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {acc.accountType} · {acc.companyCode || 'SEIPL-HQ'}
                          </div>
                          <div className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                            {formatINR(acc.currentBalance)}
                          </div>
                        </div>
                        <div className="text-right text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <div>{accTxnCount} entries</div>
                          <div className={acc.status === 'Active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-600'}>
                            {acc.status}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bank Statement Upload & Auto-Fetch Bar */}
          <div className={`${cardClass} p-5`}>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Upload Bank Statement to Auto-Fetch Entries
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Supports NetBanking Excel (.xlsx, .xls), CSV, TSV, and digital PDF statements from SBI, HDFC, ICICI, Axis, PNB, Kotak, and Bandhan Bank. Automatically detects columns, skips duplicates, categorizes transactions, and updates closing balance.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {data.bankAccounts.length > 0 && (
                  <select
                    aria-label="Target bank account for statement import"
                    value={stmtTargetAccountId || data.bankAccounts[0]?.id || ''}
                    onChange={(e) => setStmtTargetAccountId(e.target.value)}
                    className="h-9 px-3 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200"
                  >
                    {data.bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.bankName} (••••{a.accountNumber.slice(-4)})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={downloadSampleBankStatementCsv}
                  className={btnSecondaryClass}
                >
                  <Download className="w-3.5 h-3.5" />
                  Sample CSV
                </button>
                <button
                  type="button"
                  disabled={parsingStmt}
                  onClick={() => stmtInputRef.current?.click()}
                  className={btnPrimaryClass}
                >
                  <Upload className="w-3.5 h-3.5" />
                  {parsingStmt ? 'Parsing…' : 'Choose Statement File'}
                </button>
              </div>
            </div>
          </div>

          {/* Bank Statement Ledger Table */}
          <div className={`${cardClass} overflow-hidden`}>
            <div className="px-5 py-4 border-b border-[var(--app-border)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Bank Statement Ledger ({filteredTransactions.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Auto-fetched statement transactions and manual treasury entries
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search narration, UTR, ref…"
                  className="h-9 px-3 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] text-slate-800 dark:text-slate-100 w-48"
                />
                <select
                  aria-label="Filter by account"
                  value={selectedAccountFilter}
                  onChange={(e) => setSelectedAccountFilter(e.target.value)}
                  className="h-9 px-2.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Accounts</option>
                  {data.bankAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.bankName} (••••{a.accountNumber.slice(-4)})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by category"
                  value={selectedCategoryFilter}
                  onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                  className="h-9 px-2.5 text-xs rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200"
                >
                  <option value="ALL">All Categories</option>
                  {BANK_TXN_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={handleExportLedgerPdf} className={btnSecondaryClass}>
                  <Printer className="w-3.5 h-3.5" />
                  PDF
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-xs text-slate-500 dark:text-slate-400">
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Bank Account</th>
                    <th className="px-4 py-3 font-semibold">Narration / Ref No.</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold text-right">Debit (₹)</th>
                    <th className="px-4 py-3 font-semibold text-right">Credit (₹)</th>
                    <th className="px-4 py-3 font-semibold text-right">Balance (₹)</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--app-border)]/70 text-xs">
                  {filteredTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                        No bank transactions yet. Upload a CSV / Excel / PDF bank statement above or download our sample SBI CSV to test auto-fetch.
                      </td>
                    </tr>
                  ) : (
                    filteredTransactions.slice(0, 150).map((t) => (
                      <tr key={t.id} className="hover:bg-[var(--app-surface-muted)]/60">
                        <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {t.txnDate}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                          <div>{t.bankAccountLabel}</div>
                          <div className="text-[11px] text-slate-400">{t.source}</div>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate" title={t.description}>
                            {t.description}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 truncate">
                            {t.chequeOrRefNo || 'No ref'} {t.projectCode ? `· ${t.projectCode}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {t.category}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-rose-600 dark:text-rose-400 font-medium">
                          {t.debit > 0 ? formatINR(t.debit) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-emerald-700 dark:text-emerald-400 font-medium">
                          {t.credit > 0 ? formatINR(t.credit) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                          {t.balance !== undefined ? formatINR(t.balance) : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              t.reconciliationStatus === 'Matched'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : t.reconciliationStatus === 'Flagged'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {t.reconciliationStatus}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {t.id && t.reconciliationStatus !== 'Matched' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await updateBankTransactionStatus(t.id!, 'Matched');
                                  onToast?.('Marked transaction as matched.', 'success');
                                  await onRefresh();
                                }}
                                title="Mark reconciled"
                                className="px-2 py-1 rounded-lg border border-[var(--app-border)] text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                              >
                                Match
                              </button>
                            )}
                            {t.id && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteBankTransaction(t.id!);
                                  onToast?.('Deleted bank entry.', 'info');
                                  await onRefresh();
                                }}
                                aria-label="Delete entry"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: TERM LOANS & EMI AMORTIZATION                                  */}
      {/* ===================================================================== */}
      {tab === 'term-loans' && (
        <div className={`${cardClass} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Term Loans &amp; Monthly EMI Register ({data.termLoans.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Reducing-balance EMI engine with amortization schedules, overdue tracking, and mandatory payment receipts
              </p>
            </div>
            <button type="button" onClick={openAddTermLoan} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              Add Term Loan
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Lender &amp; Loan A/c</th>
                  <th className="px-4 py-3 font-semibold">Type / Linked Asset</th>
                  <th className="px-4 py-3 font-semibold text-right">Sanctioned</th>
                  <th className="px-4 py-3 font-semibold text-right">Rate &amp; Tenure</th>
                  <th className="px-4 py-3 font-semibold text-right">Monthly EMI</th>
                  <th className="px-4 py-3 font-semibold text-right">Principal Outst.</th>
                  <th className="px-4 py-3 font-semibold">Repayment Progress</th>
                  <th className="px-4 py-3 font-semibold">Next EMI Due</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]/70 text-xs">
                {data.termLoans.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                      No term loans added yet. Click &ldquo;Add Term Loan&rdquo; to auto-calculate monthly EMI and full amortization schedule.
                    </td>
                  </tr>
                ) : (
                  data.termLoans.map((l) => {
                    const progress = l.tenureMonths > 0 ? Math.min(100, Math.round((l.emisPaid / l.tenureMonths) * 100)) : 0;
                    const emiAlert = computeTermLoanEmiAlert(l);
                    return (
                      <tr key={l.id} className="hover:bg-[var(--app-surface-muted)]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{l.lenderName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{l.loanAccountNo}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          <div>{l.loanType}</div>
                          <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                            {l.linkedAssetOrProject || 'General Corporate'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {formatINR(l.sanctionedAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          <div>{l.interestRatePa}% p.a.</div>
                          <div className="text-[11px] text-slate-400">{l.tenureMonths} mos · Day {l.emiDueDay}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-50">
                          {formatINR(l.emiAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                          {formatINR(l.principalOutstanding)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div className="h-full bg-[var(--accent)]" style={{ width: `${progress}%` }} />
                            </div>
                            <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                              {l.emisPaid}/{l.tenureMonths}
                            </span>
                          </div>
                          {l.lastPaymentRefNo && (
                            <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate max-w-[130px]">
                              Ref: {l.lastPaymentRefNo}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-slate-700 dark:text-slate-300">
                            {l.nextEmiDate || 'Completed'}
                          </div>
                          <div
                            className={`text-[11px] font-semibold ${
                              l.status === 'Closed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : emiAlert.isOverdue
                                ? 'text-rose-600 dark:text-rose-400'
                                : emiAlert.isDueSoon
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {emiAlert.label}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setScheduleLoan(l)}
                              className="px-2.5 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] cursor-pointer"
                            >
                              EMI Schedule
                            </button>
                            {l.status !== 'Closed' && l.emisPaid < l.tenureMonths && (
                              <button
                                type="button"
                                onClick={() => openEmiPaymentModal(l)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold hover:opacity-90 cursor-pointer"
                              >
                                Pay EMI
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditTermLoan(l)}
                              aria-label="Edit loan"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {l.id && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteTermLoan(l.id!);
                                  onToast?.('Deleted term loan record.', 'info');
                                  await onRefresh();
                                }}
                                aria-label="Delete loan"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: CC / OD LOANS, INTEREST CALCULATOR & RENEWAL ALERTS            */}
      {/* ===================================================================== */}
      {tab === 'cc-loans' && (
        <div className={`${cardClass} overflow-hidden`}>
          <div className="px-5 py-4 border-b border-[var(--app-border)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cash Credit (CC) &amp; Overdraft Facilities ({data.ccLoans.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily-product interest calculation, overlimit penal interest monitoring, and renewal expiry alerts
              </p>
            </div>
            <button type="button" onClick={openAddCcLoan} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              Add CC / OD Facility
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)] text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-3 font-semibold">Bank &amp; CC Account</th>
                  <th className="px-4 py-3 font-semibold text-right">Sanctioned / DP</th>
                  <th className="px-4 py-3 font-semibold text-right">Utilized / Available</th>
                  <th className="px-4 py-3 font-semibold">Utilization</th>
                  <th className="px-4 py-3 font-semibold text-right">Interest Rate</th>
                  <th className="px-4 py-3 font-semibold text-right">Daily / Monthly Int.</th>
                  <th className="px-4 py-3 font-semibold">Renewal Alert</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--app-border)]/70 text-xs">
                {data.ccLoans.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                      No Cash Credit (CC) or Overdraft facilities added yet. Add a CC limit to calculate daily/monthly interest and track renewal dates automatically.
                    </td>
                  </tr>
                ) : (
                  data.ccLoans.map((c) => {
                    const calc = computeCcInterest({
                      sanctionedLimit: c.sanctionedLimit,
                      drawingPower: c.drawingPower,
                      utilizedAmount: c.utilizedAmount,
                      interestRatePa: c.interestRatePa,
                      penalInterestRatePa: c.penalInterestRatePa,
                      days: 30,
                      compoundingBasis: c.compoundingBasis,
                    });
                    const renewal = computeCcRenewalAlert(c);
                    const overdrawn = calc.overdrawnAmount > 0;
                    return (
                      <tr key={c.id} className="hover:bg-[var(--app-surface-muted)]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">{c.bankName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {c.accountNo} · {c.facilityType}
                          </div>
                          {c.linkedEntityOrProject && (
                            <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                              {c.linkedEntityOrProject}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className="text-slate-900 dark:text-slate-100 font-medium">
                            {formatINR(c.sanctionedLimit, true)}
                          </div>
                          <div className="text-[11px] text-slate-500">DP {formatINR(c.drawingPower, true)}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className={`font-semibold ${overdrawn ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                            {formatINR(c.utilizedAmount, true)}
                          </div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            {overdrawn
                              ? `Overdrawn ${formatINR(calc.overdrawnAmount, true)}`
                              : `Avail ${formatINR(calc.availableLimit, true)}`}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full ${
                                  overdrawn
                                    ? 'bg-rose-600'
                                    : calc.utilizationPercent >= 85
                                    ? 'bg-amber-500'
                                    : 'bg-[var(--accent)]'
                                }`}
                                style={{ width: `${Math.min(100, calc.utilizationPercent)}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-[11px] font-semibold">
                              {calc.utilizationPercent}%
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          <div>{c.interestRatePa}% p.a.</div>
                          {c.penalInterestRatePa ? (
                            <div className="text-[11px] text-slate-400">+{c.penalInterestRatePa}% penal</div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatINR(calc.monthlyProjectedInterest)}/mo
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatINR(calc.dailyTotalInterest)}/day
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-mono text-slate-700 dark:text-slate-300">{c.renewalDueDate}</div>
                          <div className={`text-[11px] font-semibold ${renewal.textClass}`}>
                            {renewal.label}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openCcCalculator(c, 'interest_debit')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] text-[11px] font-semibold hover:opacity-90 cursor-pointer"
                            >
                              <Calculator className="w-3 h-3" />
                              Interest &amp; Txn
                            </button>
                            {(renewal.level === 'expired' || renewal.level === 'critical' || renewal.level === 'soon') && (
                              <button
                                type="button"
                                onClick={() => openCcCalculator(c, 'renew')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-800 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                Renew
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditCcLoan(c)}
                              aria-label="Edit CC facility"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {c.id && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteCcLoan(c.id!);
                                  onToast?.('Deleted CC facility.', 'info');
                                  await onRefresh();
                                }}
                                aria-label="Delete CC facility"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: REVIEW & IMPORT AUTO-FETCHED BANK STATEMENT                    */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(parseResult)}
        onClose={() => {
          setParseResult(null);
          setParsedRows([]);
        }}
        title="Review Auto-Fetched Bank Statement Entries"
        subtitle={
          parseResult
            ? `${parseResult.fileName} · ${parseResult.detectedFormat}${
                parseResult.detectedBankHint ? ` · Detected ${parseResult.detectedBankHint}` : ''
              }`
            : undefined
        }
        wide
      >
        {parseResult && (
          <div className="space-y-4">
            {parseResult.warnings.length > 0 && (
              <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300">
                {parseResult.warnings.join(' ')}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                <div className="text-slate-500">Target Account</div>
                <select
                  value={stmtTargetAccountId}
                  onChange={(e) => setStmtTargetAccountId(e.target.value)}
                  className="mt-1 w-full px-2 py-1 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] font-medium text-slate-900 dark:text-slate-100"
                >
                  {data.bankAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.bankName} (••••{a.accountNumber.slice(-4)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                <div className="text-slate-500">Entries Selected</div>
                <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                  {parsedRows.filter((r) => r.selected).length} / {parsedRows.length}
                </div>
                {parseResult.duplicateCount > 0 && (
                  <div className="text-[11px] text-amber-600">
                    {parseResult.duplicateCount} duplicates auto-unchecked
                  </div>
                )}
              </div>
              <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                <div className="text-slate-500">Total Credits</div>
                <div className="mt-1 font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {formatINR(parsedRows.filter((r) => r.selected).reduce((s, r) => s + r.credit, 0))}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                <div className="text-slate-500">Total Debits</div>
                <div className="mt-1 font-mono text-base font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                  {formatINR(parsedRows.filter((r) => r.selected).reduce((s, r) => s + r.debit, 0))}
                </div>
              </div>
            </div>

            {parsedRows.length > 0 && (
              <div className="max-h-80 overflow-auto rounded-xl border border-[var(--app-border)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-[var(--app-surface-muted)] border-b border-[var(--app-border)] text-slate-500">
                    <tr>
                      <th className="px-3 py-2 w-8">
                        <input
                          type="checkbox"
                          checked={parsedRows.every((r) => r.selected)}
                          onChange={(e) =>
                            setParsedRows((prev) => prev.map((r) => ({ ...r, selected: e.target.checked })))
                          }
                        />
                      </th>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Description / Ref</th>
                      <th className="px-3 py-2 font-semibold">Category</th>
                      <th className="px-3 py-2 font-semibold text-right">Debit</th>
                      <th className="px-3 py-2 font-semibold text-right">Credit</th>
                      <th className="px-3 py-2 font-semibold text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]/70">
                    {parsedRows.map((row) => (
                      <tr
                        key={row.tempId}
                        className={row.isDuplicate ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              setParsedRows((prev) =>
                                prev.map((r) =>
                                  r.tempId === row.tempId ? { ...r, selected: e.target.checked } : r
                                )
                              )
                            }
                          />
                        </td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{row.txnDate}</td>
                        <td className="px-3 py-2 max-w-[240px]">
                          <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {row.description}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {row.chequeOrRefNo || '—'}
                            {row.isDuplicate && (
                              <span className="ml-2 text-amber-600 font-semibold">Duplicate</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={row.category}
                            onChange={(e) =>
                              setParsedRows((prev) =>
                                prev.map((r) =>
                                  r.tempId === row.tempId
                                    ? { ...r, category: e.target.value as BankTxnCategory }
                                    : r
                                )
                              )
                            }
                            className="px-2 py-1 text-[11px] rounded border border-[var(--app-border)] bg-[var(--app-surface)]"
                          >
                            {BANK_TXN_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-600">
                          {row.debit > 0 ? formatINR(row.debit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                          {row.credit > 0 ? formatINR(row.credit) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                          {row.balance !== undefined ? formatINR(row.balance) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
              <button
                type="button"
                onClick={() => {
                  setParseResult(null);
                  setParsedRows([]);
                }}
                className={btnSecondaryClass}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || parsedRows.filter((r) => r.selected).length === 0}
                onClick={handleConfirmStatementImport}
                className={btnPrimaryClass}
              >
                <CheckCircle2 className="w-4 h-4" />
                {busy
                  ? 'Importing Entries…'
                  : `Auto-Import ${parsedRows.filter((r) => r.selected).length} Entries`}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: ADD / EDIT BANK ACCOUNT                                        */}
      {/* ===================================================================== */}
      <Modal
        open={accModalOpen}
        onClose={() => setAccModalOpen(false)}
        title={editingAccId ? 'Edit Corporate Bank Account' : 'Add Corporate Bank Account'}
      >
        <form onSubmit={submitAccount} className="grid sm:grid-cols-2 gap-4">
          <Field label="Bank Name" required>
            <input
              required
              value={accForm.bankName}
              onChange={(e) => setAccForm({ ...accForm, bankName: e.target.value })}
              placeholder="e.g. State Bank of India"
              className={inputClass}
            />
          </Field>
          <Field label="Branch Name">
            <input
              value={accForm.branchName}
              onChange={(e) => setAccForm({ ...accForm, branchName: e.target.value })}
              placeholder="e.g. Guwahati Dispur Branch"
              className={inputClass}
            />
          </Field>
          <Field label="Account Number" required>
            <input
              required
              minLength={4}
              value={accForm.accountNumber}
              onChange={(e) => setAccForm({ ...accForm, accountNumber: e.target.value })}
              placeholder="39481022984"
              className={inputClass}
            />
          </Field>
          <Field label="IFSC Code">
            <input
              value={accForm.ifscCode}
              onChange={(e) => setAccForm({ ...accForm, ifscCode: e.target.value.toUpperCase() })}
              placeholder="SBIN0000078"
              className={inputClass}
            />
          </Field>
          <Field label="Account Type" required>
            <select
              value={accForm.accountType}
              onChange={(e) => setAccForm({ ...accForm, accountType: e.target.value as BankAccountType })}
              className={inputClass}
            >
              <option>Current</option>
              <option>Escrow</option>
              <option>Savings</option>
              <option>OD / CC Linked</option>
            </select>
          </Field>
          <Field label="Company / Entity Code">
            <input
              value={accForm.companyCode}
              onChange={(e) => setAccForm({ ...accForm, companyCode: e.target.value })}
              placeholder="SEIPL-HQ"
              className={inputClass}
            />
          </Field>
          <Field label="Opening Balance (₹)" required>
            <input
              type="number"
              step="0.01"
              required
              value={accForm.openingBalance}
              onChange={(e) => {
                const v = Number(e.target.value);
                setAccForm((f) => ({
                  ...f,
                  openingBalance: v,
                  currentBalance: editingAccId ? f.currentBalance : v,
                }));
              }}
              className={inputClass}
            />
          </Field>
          <Field label="Current Balance (₹)" required>
            <input
              type="number"
              step="0.01"
              required
              value={accForm.currentBalance}
              onChange={(e) => setAccForm({ ...accForm, currentBalance: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <Field label="Account Status" required className="sm:col-span-2">
            <select
              value={accForm.status}
              onChange={(e) =>
                setAccForm({ ...accForm, status: e.target.value as BankAccountRecord['status'] })
              }
              className={inputClass}
            >
              <option>Active</option>
              <option>Dormant</option>
              <option>Closed</option>
            </select>
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAccModalOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : 'Save Bank Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: MANUAL BANK TRANSACTION                                        */}
      {/* ===================================================================== */}
      <Modal
        open={txnModalOpen}
        onClose={() => setTxnModalOpen(false)}
        title="Record Manual Bank Entry"
      >
        <form onSubmit={submitManualTxn} className="grid sm:grid-cols-2 gap-4">
          <Field label="Bank Account" required className="sm:col-span-2">
            <select
              required
              value={txnForm.bankAccountId}
              onChange={(e) => setTxnForm({ ...txnForm, bankAccountId: e.target.value })}
              className={inputClass}
            >
              {data.bankAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.bankName} · {a.accountNumber} ({formatINR(a.currentBalance)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Transaction Type" required>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTxnForm({ ...txnForm, entryType: 'credit' })}
                className={`h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  txnForm.entryType === 'credit'
                    ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-[var(--app-border)] text-slate-600'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                Credit (In)
              </button>
              <button
                type="button"
                onClick={() => setTxnForm({ ...txnForm, entryType: 'debit' })}
                className={`h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  txnForm.entryType === 'debit'
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
                    : 'border-[var(--app-border)] text-slate-600'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Debit (Out)
              </button>
            </div>
          </Field>
          <Field label="Transaction Date" required>
            <input
              type="date"
              required
              value={txnForm.txnDate}
              onChange={(e) => setTxnForm({ ...txnForm, txnDate: e.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Amount (₹)" required>
            <input
              type="number"
              min={0.01}
              step="0.01"
              required
              value={txnForm.amount || ''}
              onChange={(e) => setTxnForm({ ...txnForm, amount: Number(e.target.value) })}
              className={inputClass}
            />
          </Field>
          <Field label="UTR / Cheque / Ref No.">
            <input
              value={txnForm.chequeOrRefNo}
              onChange={(e) => setTxnForm({ ...txnForm, chequeOrRefNo: e.target.value })}
              placeholder="SBINR2601157741"
              className={inputClass}
            />
          </Field>
          <Field label="Category" required>
            <select
              value={txnForm.category}
              onChange={(e) => setTxnForm({ ...txnForm, category: e.target.value as BankTxnCategory })}
              className={inputClass}
            >
              {BANK_TXN_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Project Code">
            <input
              value={txnForm.projectCode}
              onChange={(e) => setTxnForm({ ...txnForm, projectCode: e.target.value })}
              placeholder="PRJ-PWD-01"
              className={inputClass}
            />
          </Field>
          <Field label="Narration / Description" required className="sm:col-span-2">
            <input
              required
              value={txnForm.description}
              onChange={(e) => setTxnForm({ ...txnForm, description: e.target.value })}
              placeholder="NEFT receipt / supplier payment description"
              className={inputClass}
            />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTxnModalOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : 'Save Bank Entry'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: ADD / EDIT TERM LOAN (WITH LIVE EMI CALCULATOR)                */}
      {/* ===================================================================== */}
      <Modal
        open={loanModalOpen}
        onClose={() => setLoanModalOpen(false)}
        title={editingLoanId ? 'Edit Term Loan' : 'Add Term Loan & Auto-Calculate EMI'}
        wide
      >
        <form onSubmit={submitTermLoan} className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Bank / NBFC Lender" required>
              <input
                required
                value={loanForm.lenderName}
                onChange={(e) => setLoanForm({ ...loanForm, lenderName: e.target.value })}
                placeholder="e.g. HDFC Bank / Tata Capital"
                className={inputClass}
              />
            </Field>
            <Field label="Loan Account No." required>
              <input
                required
                value={loanForm.loanAccountNo}
                onChange={(e) => setLoanForm({ ...loanForm, loanAccountNo: e.target.value })}
                placeholder="TL-2026-88412"
                className={inputClass}
              />
            </Field>
            <Field label="Loan Category" required>
              <select
                value={loanForm.loanType}
                onChange={(e) => setLoanForm({ ...loanForm, loanType: e.target.value as TermLoanType })}
                className={inputClass}
              >
                {TERM_LOAN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sanctioned Principal (₹)" required>
              <input
                type="number"
                min={1000}
                step="1"
                required
                value={loanForm.sanctionedAmount}
                onChange={(e) => setLoanForm({ ...loanForm, sanctionedAmount: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Annual Interest Rate (% p.a.)" required>
              <input
                type="number"
                min={0}
                max={60}
                step="0.05"
                required
                value={loanForm.interestRatePa}
                onChange={(e) => setLoanForm({ ...loanForm, interestRatePa: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Tenure (Months)" required>
              <input
                type="number"
                min={1}
                max={360}
                required
                value={loanForm.tenureMonths}
                onChange={(e) => setLoanForm({ ...loanForm, tenureMonths: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Disbursement / Start Date" required>
              <input
                type="date"
                required
                value={loanForm.startDate}
                onChange={(e) => setLoanForm({ ...loanForm, startDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Monthly EMI Due Day (1–28)" required>
              <input
                type="number"
                min={1}
                max={28}
                required
                value={loanForm.emiDueDay}
                onChange={(e) => setLoanForm({ ...loanForm, emiDueDay: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="EMIs Already Paid">
              <input
                type="number"
                min={0}
                max={loanForm.tenureMonths}
                value={loanForm.emisPaid}
                onChange={(e) => setLoanForm({ ...loanForm, emisPaid: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Linked Equipment / Project" className="sm:col-span-2">
              <input
                value={loanForm.linkedAssetOrProject}
                onChange={(e) => setLoanForm({ ...loanForm, linkedAssetOrProject: e.target.value })}
                placeholder="e.g. Kobelco SK210 Excavator / Batching Plant"
                className={inputClass}
              />
            </Field>
            <Field label="Status" required>
              <select
                value={loanForm.status}
                onChange={(e) =>
                  setLoanForm({ ...loanForm, status: e.target.value as TermLoanRecord['status'] })
                }
                className={inputClass}
              >
                <option>Active</option>
                <option>Overdue</option>
                <option>Closed</option>
                <option>Foreclosed</option>
              </select>
            </Field>
          </div>

          {/* Live Reducing-Balance EMI Preview */}
          <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Calculated Monthly EMI</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] tabular-nums">
                {formatINR(loanFormPreview.emiAmount)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Total Interest Payable</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {formatINR(loanFormPreview.totalInterest)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Principal Outstanding</div>
              <div className="mt-1 font-mono text-base font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {formatINR(loanFormPreview.principalOutstanding)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Next EMI Due Date</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-50">
                {loanFormPreview.nextEmiDate || 'Closed'}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLoanModalOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : 'Save Term Loan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: TERM LOAN AMORTIZATION SCHEDULE                                */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(scheduleLoan)}
        onClose={() => setScheduleLoan(null)}
        title={scheduleLoan ? `EMI Amortization Schedule · ${scheduleLoan.lenderName}` : 'EMI Schedule'}
        subtitle={
          scheduleLoan
            ? `A/c ${scheduleLoan.loanAccountNo} · ${formatINR(scheduleLoan.sanctionedAmount)} @ ${scheduleLoan.interestRatePa}% for ${scheduleLoan.tenureMonths} months`
            : undefined
        }
        wide
      >
        {scheduleLoan && (() => {
          const details = computeTermLoanDetails({
            principal: scheduleLoan.sanctionedAmount,
            interestRatePa: scheduleLoan.interestRatePa,
            tenureMonths: scheduleLoan.tenureMonths,
            startDate: scheduleLoan.startDate,
            emiDueDay: scheduleLoan.emiDueDay,
            emisPaid: scheduleLoan.emisPaid,
          });
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                  <div className="text-slate-500">Monthly EMI</div>
                  <div className="mt-1 font-mono font-bold text-sm">{formatINR(details.emiAmount)}</div>
                </div>
                <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                  <div className="text-slate-500">Total Interest</div>
                  <div className="mt-1 font-mono font-bold text-sm">{formatINR(details.totalInterest)}</div>
                </div>
                <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                  <div className="text-slate-500">Total Payable</div>
                  <div className="mt-1 font-mono font-bold text-sm">{formatINR(details.totalPayable)}</div>
                </div>
                <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
                  <div className="text-slate-500">Remaining Balance</div>
                  <div className="mt-1 font-mono font-bold text-sm text-rose-600 dark:text-rose-400">
                    {formatINR(details.principalOutstanding)}
                  </div>
                </div>
              </div>

              <div className="max-h-96 overflow-auto rounded-xl border border-[var(--app-border)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="sticky top-0 bg-[var(--app-surface-muted)] border-b border-[var(--app-border)] text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-semibold">#</th>
                      <th className="px-3 py-2 font-semibold">Due Date</th>
                      <th className="px-3 py-2 font-semibold text-right">Opening Bal.</th>
                      <th className="px-3 py-2 font-semibold text-right">EMI</th>
                      <th className="px-3 py-2 font-semibold text-right">Principal</th>
                      <th className="px-3 py-2 font-semibold text-right">Interest</th>
                      <th className="px-3 py-2 font-semibold text-right">Closing Bal.</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--app-border)]/70">
                    {details.schedule.map((r) => (
                      <tr key={r.installmentNo}>
                        <td className="px-3 py-2 font-mono">{r.installmentNo}</td>
                        <td className="px-3 py-2 font-mono whitespace-nowrap">{r.dueDate}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(r.openingPrincipal)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">{formatINR(r.emi)}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatINR(r.principalComponent)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                          {formatINR(r.interestComponent)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">{formatINR(r.closingPrincipal)}</td>
                        <td className="px-3 py-2 whitespace-nowrap font-semibold">
                          <span
                            className={
                              r.status === 'Paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : r.status === 'Due / Overdue'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-500'
                            }
                          >
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => printAmortizationSchedule(scheduleLoan)}
                  className={btnSecondaryClass}
                >
                  <Printer className="w-4 h-4" />
                  Print / Save PDF
                </button>
                <button type="button" onClick={() => setScheduleLoan(null)} className={btnPrimaryClass}>
                  Done
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: RECORD TERM LOAN EMI PAYMENT (RECEIPT + REF REQUIRED)          */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(emiPayLoan)}
        onClose={() => setEmiPayLoan(null)}
        title={emiPayLoan ? `Record EMI #${emiPayLoan.emisPaid + 1} · ${emiPayLoan.lenderName}` : 'Record EMI'}
        subtitle={emiPayLoan ? `EMI Amount: ${formatINR(emiPayLoan.emiAmount)} · Ref No. & Receipt required` : undefined}
      >
        {emiPayLoan && (
          <form onSubmit={submitEmiPayment} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Payment Date" required>
                <input
                  type="date"
                  required
                  value={emiPayForm.paymentDate}
                  onChange={(e) => setEmiPayForm({ ...emiPayForm, paymentDate: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="Payment Ref / UTR / NACH No." required>
                <input
                  required
                  value={emiPayForm.paymentRefNo}
                  onChange={(e) => setEmiPayForm({ ...emiPayForm, paymentRefNo: e.target.value })}
                  placeholder="NACH2601188421"
                  className={inputClass}
                />
              </Field>
              <Field label="Payment Receipt (Mandatory)" required className="sm:col-span-2">
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] hover:border-[var(--accent)] cursor-pointer">
                    <Paperclip className="w-3.5 h-3.5" />
                    Upload Receipt PDF / Image
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      className="hidden"
                      onChange={(e) => handleUploadEmiReceipt(e.target.files?.[0])}
                    />
                  </label>
                  <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate">
                    {emiPayForm.paymentReceiptName || 'No receipt attached yet'}
                  </span>
                </div>
              </Field>
              {data.bankAccounts.length > 0 && (
                <Field label="Also Debit Bank Account (Optional)" className="sm:col-span-2">
                  <select
                    value={emiPayForm.postToBankAccountId}
                    onChange={(e) => setEmiPayForm({ ...emiPayForm, postToBankAccountId: e.target.value })}
                    className={inputClass}
                  >
                    <option value="">Do not post to bank ledger</option>
                    {data.bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.bankName} · ••••{a.accountNumber.slice(-4)} ({formatINR(a.currentBalance)})
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
              <button type="button" onClick={() => setEmiPayLoan(null)} className={btnSecondaryClass}>
                Cancel
              </button>
              <button type="submit" disabled={busy} className={btnPrimaryClass}>
                <CheckCircle2 className="w-4 h-4" />
                {busy ? 'Recording…' : `Confirm EMI (${formatINR(emiPayLoan.emiAmount)})`}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: ADD / EDIT CC / OD FACILITY                                    */}
      {/* ===================================================================== */}
      <Modal
        open={ccModalOpen}
        onClose={() => setCcModalOpen(false)}
        title={editingCcId ? 'Edit CC / Overdraft Facility' : 'Add Cash Credit (CC) / Overdraft Facility'}
        wide
      >
        <form onSubmit={submitCcLoan} className="space-y-4">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Field label="Bank Name" required>
              <input
                required
                value={ccForm.bankName}
                onChange={(e) => setCcForm({ ...ccForm, bankName: e.target.value })}
                placeholder="e.g. State Bank of India"
                className={inputClass}
              />
            </Field>
            <Field label="CC / OD Account No." required>
              <input
                required
                value={ccForm.accountNo}
                onChange={(e) => setCcForm({ ...ccForm, accountNo: e.target.value })}
                placeholder="CC-39481099201"
                className={inputClass}
              />
            </Field>
            <Field label="Facility Type" required>
              <select
                value={ccForm.facilityType}
                onChange={(e) => setCcForm({ ...ccForm, facilityType: e.target.value as CcFacilityType })}
                className={inputClass}
              >
                {CC_FACILITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sanctioned Limit (₹)" required>
              <input
                type="number"
                min={0}
                required
                value={ccForm.sanctionedLimit}
                onChange={(e) => setCcForm({ ...ccForm, sanctionedLimit: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Drawing Power — DP (₹)" required>
              <input
                type="number"
                min={0}
                required
                value={ccForm.drawingPower}
                onChange={(e) => setCcForm({ ...ccForm, drawingPower: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Current Utilized Balance (₹)" required>
              <input
                type="number"
                min={0}
                required
                value={ccForm.utilizedAmount}
                onChange={(e) => setCcForm({ ...ccForm, utilizedAmount: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Interest Rate (% p.a.)" required>
              <input
                type="number"
                min={0}
                max={60}
                step="0.05"
                required
                value={ccForm.interestRatePa}
                onChange={(e) => setCcForm({ ...ccForm, interestRatePa: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Overlimit Penal Rate (% p.a.)">
              <input
                type="number"
                min={0}
                max={24}
                step="0.25"
                value={ccForm.penalInterestRatePa}
                onChange={(e) => setCcForm({ ...ccForm, penalInterestRatePa: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Interest Basis" required>
              <select
                value={ccForm.compoundingBasis}
                onChange={(e) =>
                  setCcForm({ ...ccForm, compoundingBasis: e.target.value as CcCompoundingBasis })
                }
                className={inputClass}
              >
                {CC_COMPOUNDING_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sanction Date" required>
              <input
                type="date"
                required
                value={ccForm.sanctionDate}
                onChange={(e) => setCcForm({ ...ccForm, sanctionDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Renewal Due Date" required>
              <input
                type="date"
                required
                value={ccForm.renewalDueDate}
                onChange={(e) => setCcForm({ ...ccForm, renewalDueDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Renewal Alert Window (Days)" required>
              <input
                type="number"
                min={7}
                max={180}
                required
                value={ccForm.alertDaysBefore}
                onChange={(e) => setCcForm({ ...ccForm, alertDaysBefore: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Entity / Working Capital Purpose" className="sm:col-span-2">
              <input
                value={ccForm.linkedEntityOrProject}
                onChange={(e) => setCcForm({ ...ccForm, linkedEntityOrProject: e.target.value })}
                placeholder="SEIPL-HQ Working Capital / Project Pool"
                className={inputClass}
              />
            </Field>
            <Field label="Stock Statement Due Day">
              <input
                type="number"
                min={1}
                max={28}
                value={ccForm.stockStatementDueDay}
                onChange={(e) => setCcForm({ ...ccForm, stockStatementDueDay: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
          </div>

          {/* Live CC Interest & Utilization Preview */}
          <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <div className="text-slate-500">Daily Interest</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {formatINR(ccFormPreview.dailyTotalInterest)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Monthly Interest (30d)</div>
              <div className="mt-1 font-mono text-base font-bold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] tabular-nums">
                {formatINR(ccFormPreview.monthlyProjectedInterest)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Utilization</div>
              <div className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-slate-50 tabular-nums">
                {ccFormPreview.utilizationPercent}%
              </div>
            </div>
            <div>
              <div className="text-slate-500">Available Limit</div>
              <div className="mt-1 font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatINR(ccFormPreview.availableLimit, true)}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCcModalOpen(false)} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : 'Save CC Facility'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: CC INTEREST CALCULATOR, REPAYMENT / DRAWDOWN & RENEWAL         */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(calcCc)}
        onClose={() => setCalcCc(null)}
        title={calcCc ? `CC Interest Calculator & Ledger · ${calcCc.bankName}` : 'CC Interest Calculator'}
        subtitle={
          calcCc
            ? `A/c ${calcCc.accountNo} · ${calcCc.interestRatePa}% p.a. (${calcCc.compoundingBasis}) · Renewal ${calcCc.renewalDueDate}`
            : undefined
        }
        wide
      >
        {calcCc && activeCalcPreview && (
          <div className="space-y-5">
            {/* Interactive Interest Calculator Panel */}
            <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Interactive CC / OD Interest Calculator
                </h4>
                <span className={`text-xs font-semibold ${computeCcRenewalAlert(calcCc).textClass}`}>
                  {computeCcRenewalAlert(calcCc).label}
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Simulated / Current Utilized Balance (₹)">
                  <input
                    type="number"
                    min={0}
                    value={calcSimUtilized}
                    onChange={(e) => setCalcSimUtilized(Number(e.target.value))}
                    className={inputClass}
                  />
                </Field>
                <Field label="Calculation Period (Days)">
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={366}
                      value={calcDays}
                      onChange={(e) => setCalcDays(Number(e.target.value))}
                      className={inputClass}
                    />
                    {[15, 30, 31, 90].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setCalcDays(d)}
                        className={`px-2.5 py-2 text-xs font-mono rounded-lg border cursor-pointer ${
                          calcDays === d
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold'
                            : 'border-[var(--app-border)] bg-[var(--app-surface)] text-slate-600'
                        }`}
                      >
                        {d}d
                      </button>
                    ))}
                  </div>
                </Field>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-[var(--app-border)]">
                <div>
                  <div className="text-slate-500">Base Interest ({calcDays}d)</div>
                  <div className="mt-1 font-mono font-bold text-sm text-slate-900 dark:text-slate-50">
                    {formatINR(activeCalcPreview.periodBaseInterest)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Penal Overlimit Int.</div>
                  <div className="mt-1 font-mono font-bold text-sm text-rose-600 dark:text-rose-400">
                    {formatINR(activeCalcPreview.periodPenalInterest)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total Period Interest</div>
                  <div className="mt-1 font-mono font-bold text-sm text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]">
                    {formatINR(activeCalcPreview.periodTotalInterest)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Annualized Run-Rate</div>
                  <div className="mt-1 font-mono font-bold text-sm text-slate-700 dark:text-slate-300">
                    {formatINR(activeCalcPreview.annualProjectedInterest, true)}
                  </div>
                </div>
              </div>
            </div>

            {/* Post CC Repayment / Drawdown / Interest Debit / Renewal */}
            <form onSubmit={submitCcActivity} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Action" required>
                  <select
                    value={ccActionType}
                    onChange={(e) => {
                      const next = e.target.value as typeof ccActionType;
                      setCcActionType(next);
                      if (next === 'interest_debit') {
                        setCcActionAmount(activeCalcPreview.periodTotalInterest);
                      }
                    }}
                    className={inputClass}
                  >
                    <option value="repayment">Record CC Repayment (Reduce Utilized)</option>
                    <option value="drawdown">Record CC Drawdown (Increase Utilized)</option>
                    <option value="interest_debit">Capitalize / Debit Accrued Interest</option>
                    <option value="renew">Mark CC Facility Renewed (Extend Due Date)</option>
                  </select>
                </Field>

                {ccActionType === 'renew' ? (
                  <Field label="New Renewal Due Date" required>
                    <input
                      type="date"
                      required
                      value={ccNewRenewalDate}
                      onChange={(e) => setCcNewRenewalDate(e.target.value)}
                      className={inputClass}
                    />
                  </Field>
                ) : (
                  <Field label="Amount (₹)" required>
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={ccActionAmount || ''}
                      onChange={(e) => setCcActionAmount(Number(e.target.value))}
                      className={inputClass}
                    />
                  </Field>
                )}

                {ccActionType !== 'renew' && (
                  <>
                    <Field
                      label="Payment / Bank Ref No."
                      required={ccActionType === 'repayment'}
                    >
                      <input
                        required={ccActionType === 'repayment'}
                        value={ccActionRefNo}
                        onChange={(e) => setCcActionRefNo(e.target.value)}
                        placeholder="UTR / Bank Advice Ref No."
                        className={inputClass}
                      />
                    </Field>
                    <Field
                      label={ccActionType === 'repayment' ? 'Payment Receipt (Mandatory)' : 'Supporting Advice (Optional)'}
                      required={ccActionType === 'repayment'}
                    >
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)] hover:border-[var(--accent)] cursor-pointer shrink-0">
                          <FileText className="w-3.5 h-3.5" />
                          Attach Receipt
                          <input
                            type="file"
                            accept=".pdf,image/*"
                            className="hidden"
                            onChange={(e) => handleUploadCcReceipt(e.target.files?.[0])}
                          />
                        </label>
                        <span className="text-xs font-mono text-slate-500 truncate">
                          {ccActionReceiptName || 'No file selected'}
                        </span>
                      </div>
                    </Field>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
                <button type="button" onClick={() => setCalcCc(null)} className={btnSecondaryClass}>
                  Close
                </button>
                <button type="submit" disabled={busy} className={btnPrimaryClass}>
                  <CheckCircle2 className="w-4 h-4" />
                  {busy ? 'Updating…' : ccActionType === 'renew' ? 'Save Renewal Date' : 'Apply to CC Account'}
                </button>
              </div>
            </form>
          </div>
        )}
      </Modal>
    </div>
  );
}
