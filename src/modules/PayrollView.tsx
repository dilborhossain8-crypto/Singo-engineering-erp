import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  Eye,
  Lock,
  Mail,
  Palette,
  Paperclip,
  Pencil,
  Plus,
  Receipt,
  Save,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  EmployeeRecord,
  ErpDataState,
  PayslipHeaderStyle,
  PayslipTemplate,
  SalaryPaymentMode,
  SalarySlipRecord,
  SectorFilter,
} from '../lib/types';
import {
  deleteRecord,
  loadSamplePayrollData,
  markSalarySlipEmailed,
  saveEmployee,
  savePayslipTemplate,
  saveSalarySlip,
} from '../lib/erpService';
import { formatFileSize, getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { formatDate, formatINR, slugId, statusTextClass, todayIso } from '../lib/format';
import { buildPayslipEmailHtml, getDefaultPayslipTemplate } from '../lib/gmailService';
import { ModuleWorkbench } from '../components/ModuleWorkbench';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { PayslipPreview } from '../components/PayslipPreview';
import { EmailComposeDraft, EmailComposeModal } from '../components/EmailComposeModal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';

interface PayrollViewProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  userEmail: string;
  isSuperAdmin: boolean;
  canHoApprove: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type PayrollTab = 'slips' | 'employees' | 'designer' | 'nmr';

const ACCENT_PRESETS = ['#1d4ed8', '#0f766e', '#7c3aed', '#be123c', '#0f172a', '#b45309'];
const SALARY_PAY_MODES: SalaryPaymentMode[] = ['NEFT/RTGS', 'Bank Transfer', 'UPI', 'Cheque', 'Cash'];

function currentPayMonth(): string {
  return todayIso().slice(0, 7);
}

export function PayrollView({
  data,
  uid,
  makerName,
  userEmail,
  isSuperAdmin,
  canHoApprove,
  sectorFilter,
  onRefresh,
  onToast,
}: PayrollViewProps) {
  const [tab, setTab] = useState<PayrollTab>('slips');
  const [busy, setBusy] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Email modal & Payslip preview state
  const [emailDraft, setEmailDraft] = useState<EmailComposeDraft | null>(null);
  const [previewSlip, setPreviewSlip] = useState<SalarySlipRecord | null>(null);

  // Active Payslip Template (from Firestore or default)
  const activeTemplate: PayslipTemplate = useMemo(
    () => data.payslipTemplates[0] || getDefaultPayslipTemplate(),
    [data.payslipTemplates]
  );

  // Super Admin Payslip Designer draft state
  const [tplDraft, setTplDraft] = useState<PayslipTemplate>(() => activeTemplate);
  useEffect(() => {
    setTplDraft(activeTemplate);
  }, [activeTemplate]);

  // --- Employee CRUD Modal State ---
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRecord | null>(null);
  const [empForm, setEmpForm] = useState({
    empCode: '',
    fullName: '',
    email: '',
    phone: '',
    designation: '',
    department: 'Civil Execution',
    siteLocation: 'Head Office · Guwahati',
    joiningDate: todayIso(),
    bankName: '',
    accountNo: '',
    ifscCode: '',
    panNo: '',
    uanNo: '',
    esicNo: '',
    basicSalary: 25000,
    hra: 10000,
    conveyanceAllowance: 2400,
    specialAllowance: 5600,
    pfDeduction: 1800,
    esicDeduction: 0,
    professionalTax: 208,
    tdsDeduction: 500,
    status: 'Active' as EmployeeRecord['status'],
  });

  // --- Salary Entry Modal State ---
  const [salaryModalOpen, setSalaryModalOpen] = useState(false);
  const [salaryError, setSalaryError] = useState<string | null>(null);
  const [salaryReceiptFile, setSalaryReceiptFile] = useState<File | null>(null);
  const [autoEmailAfterSave, setAutoEmailAfterSave] = useState(true);
  const [salForm, setSalForm] = useState({
    employeeId: '',
    payMonth: currentPayMonth(),
    payDate: todayIso(),
    workingDays: 30,
    paidDays: 30,
    lopDays: 0,
    basicSalary: 0,
    hra: 0,
    conveyanceAllowance: 0,
    specialAllowance: 0,
    overtimeAmount: 0,
    bonusAmount: 0,
    pfDeduction: 0,
    esicDeduction: 0,
    professionalTax: 0,
    tdsDeduction: 0,
    advanceRecovery: 0,
    otherDeduction: 0,
    paymentStatus: 'Paid' as 'Paid' | 'Pending',
    paymentMode: 'NEFT/RTGS' as SalaryPaymentMode,
    paymentRefNo: '',
    paymentReceiptUrl: '',
    notes: '',
  });

  // NMR Muster Calculator State (preserved for Site Labor tab)
  const [mandays, setMandays] = useState(504);
  const [dailyRate, setDailyRate] = useState(650);
  const [overtime, setOvertime] = useState(18500);
  const [khorakiAdvance, setKhorakiAdvance] = useState(42000);
  const [messCharges, setMessCharges] = useState(26500);
  const [pfEsicPct, setPfEsicPct] = useState(12.75);

  const nmrPay = useMemo(() => {
    const basic = mandays * dailyRate;
    const gross = basic + overtime;
    const statutory = (basic * pfEsicPct) / 100;
    const totalDeductions = khorakiAdvance + messCharges + statutory;
    return { basic, gross, statutory, totalDeductions, net: Math.max(0, gross - totalDeductions) };
  }, [mandays, dailyRate, overtime, khorakiAdvance, messCharges, pfEsicPct]);

  // Payroll KPIs
  const kpis = useMemo(() => {
    const activeEmps = data.employees.filter((e) => e.status === 'Active').length;
    const totalDisbursed = data.salarySlips
      .filter((s) => s.paymentStatus === 'Paid')
      .reduce((sum, s) => sum + (s.netPay || 0), 0);
    const emailedCount = data.salarySlips.filter((s) => s.emailSent).length;
    const pendingCount = data.salarySlips.filter((s) => s.paymentStatus !== 'Paid').length;
    return { activeEmps, totalDisbursed, emailedCount, pendingCount };
  }, [data.employees, data.salarySlips]);

  // Live salary entry math
  const salTotals = useMemo(() => {
    const grossEarnings =
      Number(salForm.basicSalary || 0) +
      Number(salForm.hra || 0) +
      Number(salForm.conveyanceAllowance || 0) +
      Number(salForm.specialAllowance || 0) +
      Number(salForm.overtimeAmount || 0) +
      Number(salForm.bonusAmount || 0);
    const totalDeductions =
      Number(salForm.pfDeduction || 0) +
      Number(salForm.esicDeduction || 0) +
      Number(salForm.professionalTax || 0) +
      Number(salForm.tdsDeduction || 0) +
      Number(salForm.advanceRecovery || 0) +
      Number(salForm.otherDeduction || 0);
    const netPay = Math.max(0, grossEarnings - totalDeductions);
    return { grossEarnings, totalDeductions, netPay };
  }, [salForm]);

  const openEmailForSalarySlip = (slip: SalarySlipRecord) => {
    setEmailDraft({
      to: slip.employeeEmail || '',
      subject: `Salary Slip — ${slip.payMonth} (${slip.empCode} · ${slip.employeeName})`,
      note: `Dear ${slip.employeeName},\n\nPlease find your official salary slip for ${slip.payMonth} below. Net salary of ${formatINR(slip.netPay)} has been processed${slip.paymentRefNo ? ` (Ref: ${slip.paymentRefNo})` : ''}.`,
      contextLabel: `Salary Slip ${slip.slipNo} (${slip.payMonth})`,
      previewSummary: `${slip.employeeName} (${slip.empCode}) · Net Pay ${formatINR(slip.netPay)} · Template: ${activeTemplate.templateName}`,
      buildHtml: (personalNote) => buildPayslipEmailHtml(slip, activeTemplate, personalNote),
      onSent: async ({ from, sentAt }) => {
        if (slip.id) {
          await markSalarySlipEmailed(slip.id, from, sentAt);
          await onRefresh();
        }
      },
    });
  };

  const handleLoadSampleEmployees = async () => {
    setSeeding(true);
    try {
      const count = await loadSamplePayrollData(uid);
      await onRefresh();
      onToast?.(`Loaded ${count} sample Singo Engineering employees.`, 'success');
    } finally {
      setSeeding(false);
    }
  };

  const openNewEmployeeModal = () => {
    setEditingEmp(null);
    setEmpForm({
      empCode: `SEIPL-EMP-${String(data.employees.length + 1).padStart(3, '0')}`,
      fullName: '',
      email: '',
      phone: '',
      designation: '',
      department: 'Civil Execution',
      siteLocation: 'Head Office · Guwahati',
      joiningDate: todayIso(),
      bankName: '',
      accountNo: '',
      ifscCode: '',
      panNo: '',
      uanNo: '',
      esicNo: '',
      basicSalary: 25000,
      hra: 10000,
      conveyanceAllowance: 2400,
      specialAllowance: 5600,
      pfDeduction: 1800,
      esicDeduction: 0,
      professionalTax: 208,
      tdsDeduction: 500,
      status: 'Active',
    });
    setEmpModalOpen(true);
  };

  const openEditEmployeeModal = (emp: EmployeeRecord) => {
    setEditingEmp(emp);
    setEmpForm({
      empCode: emp.empCode,
      fullName: emp.fullName,
      email: emp.email,
      phone: emp.phone || '',
      designation: emp.designation,
      department: emp.department || 'Civil Execution',
      siteLocation: emp.siteLocation || '',
      joiningDate: emp.joiningDate || todayIso(),
      bankName: emp.bankName || '',
      accountNo: emp.accountNo || '',
      ifscCode: emp.ifscCode || '',
      panNo: emp.panNo || '',
      uanNo: emp.uanNo || '',
      esicNo: emp.esicNo || '',
      basicSalary: emp.basicSalary || 0,
      hra: emp.hra || 0,
      conveyanceAllowance: emp.conveyanceAllowance || 0,
      specialAllowance: emp.specialAllowance || 0,
      pfDeduction: emp.pfDeduction || 0,
      esicDeduction: emp.esicDeduction || 0,
      professionalTax: emp.professionalTax || 0,
      tdsDeduction: emp.tdsDeduction || 0,
      status: emp.status,
    });
    setEmpModalOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.empCode.trim() || !empForm.fullName.trim() || !empForm.email.trim()) return;
    setBusy(true);
    try {
      await saveEmployee(uid, empForm, editingEmp?.id);
      setEmpModalOpen(false);
      setEditingEmp(null);
      await onRefresh();
      onToast?.(
        editingEmp
          ? `Updated employee ${empForm.fullName}.`
          : `Added employee ${empForm.fullName} (${empForm.empCode}).`,
        'success'
      );
    } finally {
      setBusy(false);
    }
  };

  const applyEmployeeToSalaryForm = (empId: string) => {
    const emp = data.employees.find((e) => e.id === empId);
    if (!emp) {
      setSalForm((f) => ({ ...f, employeeId: empId }));
      return;
    }
    setSalForm((f) => ({
      ...f,
      employeeId: emp.id || '',
      basicSalary: emp.basicSalary || 0,
      hra: emp.hra || 0,
      conveyanceAllowance: emp.conveyanceAllowance || 0,
      specialAllowance: emp.specialAllowance || 0,
      pfDeduction: emp.pfDeduction || 0,
      esicDeduction: emp.esicDeduction || 0,
      professionalTax: emp.professionalTax || 0,
      tdsDeduction: emp.tdsDeduction || 0,
    }));
  };

  const openNewSalaryModal = () => {
    const firstEmp = data.employees.find((e) => e.status === 'Active') || data.employees[0];
    setSalaryError(null);
    setSalaryReceiptFile(null);
    setAutoEmailAfterSave(true);
    setSalForm({
      employeeId: firstEmp?.id || '',
      payMonth: currentPayMonth(),
      payDate: todayIso(),
      workingDays: 30,
      paidDays: 30,
      lopDays: 0,
      basicSalary: firstEmp?.basicSalary || 0,
      hra: firstEmp?.hra || 0,
      conveyanceAllowance: firstEmp?.conveyanceAllowance || 0,
      specialAllowance: firstEmp?.specialAllowance || 0,
      overtimeAmount: 0,
      bonusAmount: 0,
      pfDeduction: firstEmp?.pfDeduction || 0,
      esicDeduction: firstEmp?.esicDeduction || 0,
      professionalTax: firstEmp?.professionalTax || 0,
      tdsDeduction: firstEmp?.tdsDeduction || 0,
      advanceRecovery: 0,
      otherDeduction: 0,
      paymentStatus: 'Paid',
      paymentMode: 'NEFT/RTGS',
      paymentRefNo: '',
      paymentReceiptUrl: '',
      notes: '',
    });
    setSalaryModalOpen(true);
  };

  const handleSaveSalaryEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalaryError(null);
    const emp = data.employees.find((item) => item.id === salForm.employeeId);
    if (!emp?.id) {
      setSalaryError('Please select an employee first (add an employee in the Employees tab if none exist).');
      return;
    }

    // Mandatory Payment Receipt & Payment Reference No. for all Paid salary entries
    if (salForm.paymentStatus === 'Paid') {
      if (!salForm.paymentRefNo.trim()) {
        setSalaryError('Payment Reference No. (UTR / NEFT / Bank Ref / Cheque) is mandatory for Paid salary disbursements.');
        return;
      }
      if (!salaryReceiptFile && !salForm.paymentReceiptUrl.trim()) {
        setSalaryError('Payment Receipt upload or receipt link is mandatory for Paid salary disbursements.');
        return;
      }
    }

    if (salaryReceiptFile && salaryReceiptFile.size > 15 * 1024 * 1024) {
      setSalaryError('Payment receipt file must be 15 MB or smaller.');
      return;
    }

    setBusy(true);
    try {
      let paymentReceiptLocalKey: string | undefined;
      let paymentReceiptName: string | undefined;
      if (salaryReceiptFile) {
        paymentReceiptLocalKey = slugId('salrcpt');
        await saveLocalDocFile(paymentReceiptLocalKey, salaryReceiptFile);
        paymentReceiptName = salaryReceiptFile.name;
      }

      const slipNo = `SLIP/${salForm.payMonth.replace('-', '')}/${emp.empCode.slice(-4)}-${String(
        data.salarySlips.length + 1
      ).padStart(2, '0')}`;

      const bankSummary = [emp.bankName, emp.accountNo ? `A/C ****${emp.accountNo.slice(-4)}` : '', emp.ifscCode]
        .filter(Boolean)
        .join(' · ');

      const savedSlip = await saveSalarySlip(uid, {
        slipNo,
        employeeId: emp.id,
        empCode: emp.empCode,
        employeeName: emp.fullName,
        employeeEmail: emp.email,
        designation: emp.designation,
        department: emp.department,
        siteLocation: emp.siteLocation,
        bankSummary: bankSummary || undefined,
        panNo: emp.panNo,
        uanNo: emp.uanNo,
        payMonth: salForm.payMonth,
        payDate: salForm.payDate,
        workingDays: salForm.workingDays,
        paidDays: salForm.paidDays,
        lopDays: salForm.lopDays,
        basicSalary: salForm.basicSalary,
        hra: salForm.hra,
        conveyanceAllowance: salForm.conveyanceAllowance,
        specialAllowance: salForm.specialAllowance,
        overtimeAmount: salForm.overtimeAmount,
        bonusAmount: salForm.bonusAmount,
        grossEarnings: salTotals.grossEarnings,
        pfDeduction: salForm.pfDeduction,
        esicDeduction: salForm.esicDeduction,
        professionalTax: salForm.professionalTax,
        tdsDeduction: salForm.tdsDeduction,
        advanceRecovery: salForm.advanceRecovery,
        otherDeduction: salForm.otherDeduction,
        totalDeductions: salTotals.totalDeductions,
        netPay: salTotals.netPay,
        paymentStatus: salForm.paymentStatus,
        paymentMode: salForm.paymentMode,
        paymentRefNo: salForm.paymentRefNo.trim() || undefined,
        paymentReceiptName,
        paymentReceiptLocalKey,
        paymentReceiptUrl: salForm.paymentReceiptUrl.trim() || undefined,
        emailSent: false,
        notes: salForm.notes.trim() || undefined,
      });

      setSalaryModalOpen(false);
      setSalaryReceiptFile(null);
      await onRefresh();
      onToast?.(`Salary slip ${savedSlip.slipNo} generated for ${emp.fullName}.`, 'success');

      // Automatically open pre-filled Salary Slip Email confirmation modal on salary entry!
      if (autoEmailAfterSave && savedSlip.employeeEmail) {
        openEmailForSalarySlip(savedSlip);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSlipReceipt = async (s: SalarySlipRecord) => {
    if (s.paymentReceiptLocalKey) {
      const stored = await getLocalDocFile(s.paymentReceiptLocalKey);
      if (stored) {
        const url = URL.createObjectURL(stored.blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = stored.name || s.paymentReceiptName || `salary-receipt-${s.slipNo}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        return;
      }
    }
    if (s.paymentReceiptUrl) {
      const a = document.createElement('a');
      a.href = s.paymentReceiptUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    setBusy(true);
    try {
      await savePayslipTemplate({
        ...tplDraft,
        updatedBy: makerName || 'Super Admin',
      });
      await onRefresh();
      onToast?.('Payslip design saved and applied to all employee salary slips.', 'success');
    } finally {
      setBusy(false);
    }
  };

  // Sample slip for Live Payslip Designer preview
  const designerPreviewSlip: SalarySlipRecord = useMemo(() => {
    if (data.salarySlips[0]) return data.salarySlips[0];
    return {
      ownerId: uid,
      workspaceId: 'singo-india',
      slipNo: `SLIP/${currentPayMonth().replace('-', '')}/001`,
      employeeId: 'sample',
      empCode: 'SEIPL-EMP-001',
      employeeName: 'Anupam Das',
      employeeEmail: 'anupam.das@singoengineering.in',
      designation: 'Senior Project Engineer',
      department: 'Civil Execution',
      siteLocation: 'PRJ-PWD-01 · NH-37 Guwahati',
      bankSummary: 'State Bank of India · A/C ****1890 · SBIN0003030',
      panNo: 'BRXPD4412K',
      uanNo: '101482910441',
      payMonth: currentPayMonth(),
      payDate: todayIso(),
      workingDays: 30,
      paidDays: 30,
      lopDays: 0,
      basicSalary: 32000,
      hra: 12800,
      conveyanceAllowance: 3200,
      specialAllowance: 10000,
      overtimeAmount: 0,
      bonusAmount: 0,
      grossEarnings: 58000,
      pfDeduction: 1800,
      esicDeduction: 0,
      professionalTax: 208,
      tdsDeduction: 1500,
      advanceRecovery: 0,
      otherDeduction: 0,
      totalDeductions: 3508,
      netPay: 54492,
      paymentStatus: 'Paid',
      paymentMode: 'NEFT/RTGS',
      paymentRefNo: 'UTR260418992341',
      emailSent: false,
    };
  }, [data.salarySlips, uid]);

  // --- DataTable Columns for Salary Slips ---
  const slipColumns: Column<SalarySlipRecord>[] = [
    {
      key: 'slip',
      label: 'Slip No. & Month',
      sortValue: (s) => `${s.payMonth}-${s.slipNo}`,
      csvValue: (s) => `${s.slipNo} (${s.payMonth})`,
      render: (s) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {s.slipNo}
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            {s.payMonth} · Paid {formatDate(s.payDate)}
          </div>
        </div>
      ),
    },
    {
      key: 'emp',
      label: 'Employee',
      sortValue: (s) => s.employeeName,
      csvValue: (s) => `${s.empCode} — ${s.employeeName} (${s.employeeEmail})`,
      render: (s) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{s.employeeName}</div>
          <div className="text-[11px] text-slate-500 font-mono">
            {s.empCode} · {s.designation} · {s.employeeEmail}
          </div>
        </div>
      ),
    },
    {
      key: 'gross',
      label: 'Gross / Ded.',
      align: 'right',
      sortValue: (s) => s.grossEarnings,
      csvValue: (s) => `Gross ${s.grossEarnings} / Ded ${s.totalDeductions}`,
      render: (s) => (
        <div className="font-mono text-xs tabular-nums">
          <div>{formatINR(s.grossEarnings)}</div>
          <div className="text-[11px] text-rose-600 dark:text-rose-400">
            −{formatINR(s.totalDeductions)}
          </div>
        </div>
      ),
    },
    {
      key: 'net',
      label: 'Net Pay',
      align: 'right',
      sortValue: (s) => s.netPay,
      csvValue: (s) => s.netPay,
      render: (s) => (
        <span className="font-mono text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
          {formatINR(s.netPay)}
        </span>
      ),
    },
    {
      key: 'payref',
      label: 'Payment Ref & Receipt',
      sortValue: (s) => s.paymentRefNo || '',
      csvValue: (s) =>
        `${s.paymentStatus}${s.paymentRefNo ? ` · ${s.paymentMode || ''} ${s.paymentRefNo}` : ''}`,
      render: (s) => (
        <div className="space-y-0.5 text-[11px]">
          <div className={`font-semibold ${statusTextClass(s.paymentStatus)}`}>
            {s.paymentStatus}
          </div>
          {s.paymentRefNo && (
            <div className="font-mono text-slate-600 dark:text-slate-400">
              {s.paymentMode}: {s.paymentRefNo}
            </div>
          )}
          {(s.paymentReceiptLocalKey || s.paymentReceiptUrl) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleDownloadSlipReceipt(s);
              }}
              className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Receipt
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'mailStatus',
      label: 'Email Slip',
      sortValue: (s) => (s.emailSent ? '1' : '0'),
      csvValue: (s) => (s.emailSent ? `Sent (${s.emailedAt || ''})` : 'Pending'),
      render: (s) =>
        s.emailSent ? (
          <div className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Emailed
          </div>
        ) : (
          <span className="text-xs text-amber-600 dark:text-amber-400 font-medium">Not Sent</span>
        ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Preview & Print Payslip PDF"
            onClick={() => setPreviewSlip(s)}
            className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Email Salary Slip via Gmail"
            onClick={() => openEmailForSalarySlip(s)}
            className="p-1.5 rounded-lg text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:bg-[var(--accent-soft)] cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
          </button>
          {s.id && (canHoApprove || isSuperAdmin) && (
            <button
              type="button"
              title="Delete salary slip"
              onClick={async () => {
                await deleteRecord('salarySlips', s.id!);
                await onRefresh();
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  // --- DataTable Columns for Employees ---
  const empColumns: Column<EmployeeRecord>[] = [
    {
      key: 'code',
      label: 'Emp Code',
      sortValue: (e) => e.empCode,
      csvValue: (e) => e.empCode,
      render: (e) => <span className="font-mono text-xs font-semibold">{e.empCode}</span>,
    },
    {
      key: 'name',
      label: 'Employee & Contact',
      sortValue: (e) => e.fullName,
      csvValue: (e) => `${e.fullName} (${e.email})`,
      render: (e) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{e.fullName}</div>
          <div className="text-[11px] font-mono text-slate-500">
            {e.email} {e.phone ? `· ${e.phone}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Designation / Site',
      sortValue: (e) => e.designation,
      csvValue: (e) => `${e.designation} — ${e.department}`,
      render: (e) => (
        <div>
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">{e.designation}</div>
          <div className="text-[11px] text-slate-500">
            {e.department} {e.siteLocation ? `· ${e.siteLocation}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'ctc',
      label: 'Monthly Gross',
      align: 'right',
      sortValue: (e) => (e.basicSalary || 0) + (e.hra || 0) + (e.conveyanceAllowance || 0) + (e.specialAllowance || 0),
      csvValue: (e) => (e.basicSalary || 0) + (e.hra || 0) + (e.conveyanceAllowance || 0) + (e.specialAllowance || 0),
      render: (e) => {
        const gross =
          (e.basicSalary || 0) +
          (e.hra || 0) +
          (e.conveyanceAllowance || 0) +
          (e.specialAllowance || 0);
        return <span className="font-mono text-xs font-semibold tabular-nums">{formatINR(gross)}</span>;
      },
    },
    {
      key: 'status',
      label: 'Status',
      sortValue: (e) => e.status,
      csvValue: (e) => e.status,
      render: (e) => <span className={`text-xs font-semibold ${statusTextClass(e.status)}`}>{e.status}</span>,
    },
    {
      key: 'act',
      label: 'Actions',
      align: 'right',
      render: (e) => (
        <div className="inline-flex items-center gap-1" onClick={(ev) => ev.stopPropagation()}>
          <button
            type="button"
            title="Edit employee"
            onClick={() => openEditEmployeeModal(e)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-[var(--accent)] cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {e.id && (canHoApprove || isSuperAdmin) && (
            <button
              type="button"
              title="Delete employee"
              onClick={async () => {
                await deleteRecord('employees', e.id!);
                await onRefresh();
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const nmrPanel = (
    <div className={`${cardClass} p-5 space-y-4`}>
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          NMR Muster Roll, Khoraki &amp; Statutory Deduction Calculator
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Auto-deduct weekly cash advances, mess charges, and PF/ESIC employee share from fortnightly/monthly payout
        </p>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <Field label="Mandays">
          <input type="number" min={0} value={mandays} onChange={(e) => setMandays(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Avg Rate (₹)">
          <input type="number" min={0} value={dailyRate} onChange={(e) => setDailyRate(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Overtime (₹)">
          <input type="number" min={0} value={overtime} onChange={(e) => setOvertime(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Khoraki Adv (₹)">
          <input type="number" min={0} value={khorakiAdvance} onChange={(e) => setKhorakiAdvance(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="Mess Ded. (₹)">
          <input type="number" min={0} value={messCharges} onChange={(e) => setMessCharges(Number(e.target.value))} className={inputClass} />
        </Field>
        <Field label="PF/ESIC %">
          <input type="number" step="0.25" min={0} value={pfEsicPct} onChange={(e) => setPfEsicPct(Number(e.target.value))} className={inputClass} />
        </Field>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div>
          <div className="text-slate-500">Gross Wage + OT</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(nmrPay.gross)}</div>
        </div>
        <div>
          <div className="text-slate-500">PF / ESIC Share</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums">{formatINR(nmrPay.statutory)}</div>
        </div>
        <div>
          <div className="text-slate-500">Total Recoveries</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">{formatINR(nmrPay.totalDeductions)}</div>
        </div>
        <div>
          <div className="text-slate-500">Net Disbursement</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatINR(nmrPay.net)}</div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Employee Payroll, Payslip Designer &amp; Site Labor
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Manage employee salary structures, process monthly disbursements with mandatory payment receipts &amp; UTR references, customize corporate payslips (Super Admin), and email salary slips directly via Gmail.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.employees.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleLoadSampleEmployees}
              className={btnSecondaryClass}
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading…' : 'Load Sample Staff'}
            </button>
          )}
          <button type="button" onClick={openNewEmployeeModal} className={btnSecondaryClass}>
            <Users className="w-4 h-4" />
            Add Employee
          </button>
          <button type="button" onClick={openNewSalaryModal} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            New Salary Entry
          </button>
        </div>
      </div>

      {/* Payroll KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Employees</div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpis.activeEmps}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{data.employees.length} total on master</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Salary Disbursed</div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(kpis.totalDisbursed, true)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">{data.salarySlips.length} slips issued</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Salary Slips Emailed</div>
          <div className="mt-1.5 font-display text-2xl font-bold tabular-nums text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]">
            {kpis.emailedCount}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">Sent via user Gmail</div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Payslip Design</div>
          <div className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-white truncate">
            {activeTemplate.templateName}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {isSuperAdmin ? 'Super Admin editable' : 'Controlled by Super Admin'}
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/80">
        {(
          [
            { id: 'slips', label: `Salary Entries & Slips (${data.salarySlips.length})`, icon: Wallet },
            { id: 'employees', label: `Employees Directory (${data.employees.length})`, icon: Users },
            { id: 'designer', label: 'Payslip Designer (Super Admin)', icon: Palette },
            { id: 'nmr', label: 'Site NMR & Labor Muster', icon: Receipt },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                active
                  ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SALARY ENTRIES & PAYSLIPS */}
      {tab === 'slips' && (
        <DataTable
          rows={data.salarySlips}
          columns={slipColumns}
          loading={data.loading}
          exportName="singo-employee-salary-slips"
          searchPlaceholder="Search slip no., employee name, code, pay month, UTR ref…"
          searchText={(s) =>
            `${s.slipNo} ${s.empCode} ${s.employeeName} ${s.employeeEmail} ${s.payMonth} ${s.paymentRefNo || ''}`
          }
          onRowClick={(s) => setPreviewSlip(s)}
          emptyTitle="No monthly salary entries yet"
          emptyDescription="Click 'New Salary Entry' to generate a payslip with mandatory payment receipt & UTR reference, and automatically launch the email slip confirmation."
          emptyAction={
            <button type="button" onClick={openNewSalaryModal} className={btnPrimaryClass}>
              <Plus className="w-4 h-4" />
              Create First Salary Entry
            </button>
          }
        />
      )}

      {/* TAB 2: EMPLOYEES DIRECTORY */}
      {tab === 'employees' && (
        <DataTable
          rows={data.employees}
          columns={empColumns}
          loading={data.loading}
          exportName="singo-employees-directory"
          searchPlaceholder="Search employee code, name, email, designation, department…"
          searchText={(e) =>
            `${e.empCode} ${e.fullName} ${e.email} ${e.designation} ${e.department} ${e.siteLocation || ''}`
          }
          onRowClick={(e) => openEditEmployeeModal(e)}
          emptyTitle="No employees registered yet"
          emptyDescription="Add employees with their email IDs, bank details, and monthly salary structures to generate payslips and email them automatically."
          emptyAction={
            <div className="flex items-center gap-2">
              <button type="button" onClick={openNewEmployeeModal} className={btnPrimaryClass}>
                <Plus className="w-4 h-4" />
                Add Employee
              </button>
              <button type="button" onClick={handleLoadSampleEmployees} className={btnSecondaryClass}>
                <Database className="w-4 h-4" />
                Load Sample Staff
              </button>
            </div>
          }
        />
      )}

      {/* TAB 3: PAYSLIP DESIGNER (SUPER ADMIN ONLY) */}
      {tab === 'designer' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleSaveTemplate} className={`${cardClass} p-5 xl:col-span-5 space-y-4`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Corporate Payslip Template Designer
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSuperAdmin
                    ? 'Customize header layout, brand color, statutory codes, and visible sections. Applied to all printable and emailed salary slips.'
                    : 'Only Super Admin (dilborhossain8@gmail.com) can modify the master payslip design.'}
                </p>
              </div>
              {!isSuperAdmin && <Lock className="w-4 h-4 text-amber-600 shrink-0" />}
            </div>

            <Field label="Template Name">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.templateName}
                onChange={(e) => setTplDraft({ ...tplDraft, templateName: e.target.value })}
                className={inputClass}
              />
            </Field>

            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Header Style">
                <select
                  disabled={!isSuperAdmin}
                  value={tplDraft.headerStyle}
                  onChange={(e) =>
                    setTplDraft({ ...tplDraft, headerStyle: e.target.value as PayslipHeaderStyle })
                  }
                  className={inputClass}
                >
                  <option value="modern-band">Modern Colored Band</option>
                  <option value="classic">Classic Centered Letterhead</option>
                  <option value="minimal-border">Minimal Accent Border</option>
                </select>
              </Field>
              <Field label="Accent Color">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!isSuperAdmin}
                    value={tplDraft.accentColor}
                    onChange={(e) => setTplDraft({ ...tplDraft, accentColor: e.target.value })}
                    className="w-9 h-9 rounded-lg border border-[var(--app-border)] cursor-pointer p-0.5 bg-transparent"
                  />
                  <div className="flex items-center gap-1 flex-wrap">
                    {ACCENT_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() => setTplDraft({ ...tplDraft, accentColor: hex })}
                        className="w-5 h-5 rounded-full border border-white shadow-xs cursor-pointer"
                        style={{ backgroundColor: hex }}
                        aria-label={`Set payslip color ${hex}`}
                      />
                    ))}
                  </div>
                </div>
              </Field>
            </div>

            <Field label="Company Name">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.companyName}
                onChange={(e) => setTplDraft({ ...tplDraft, companyName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Company Subtitle">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.companySubtitle || ''}
                onChange={(e) => setTplDraft({ ...tplDraft, companySubtitle: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Head Office Address">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.companyAddress || ''}
                onChange={(e) => setTplDraft({ ...tplDraft, companyAddress: e.target.value })}
                className={inputClass}
              />
            </Field>

            <div className="grid grid-cols-3 gap-2.5">
              <Field label="CIN No.">
                <input
                  disabled={!isSuperAdmin}
                  value={tplDraft.cinNo || ''}
                  onChange={(e) => setTplDraft({ ...tplDraft, cinNo: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="PF Est. Code">
                <input
                  disabled={!isSuperAdmin}
                  value={tplDraft.pfEstCode || ''}
                  onChange={(e) => setTplDraft({ ...tplDraft, pfEstCode: e.target.value })}
                  className={inputClass}
                />
              </Field>
              <Field label="ESIC Code">
                <input
                  disabled={!isSuperAdmin}
                  value={tplDraft.esicCode || ''}
                  onChange={(e) => setTplDraft({ ...tplDraft, esicCode: e.target.value })}
                  className={inputClass}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--app-border)] text-xs">
              {(
                [
                  ['showLogo', 'Company Monogram'],
                  ['showBankDetails', 'Bank Account Details'],
                  ['showStatutoryIds', 'PAN / UAN / CIN'],
                  ['showAttendanceSummary', 'Paid & LOP Days'],
                  ['showPaymentRef', 'Payment Ref / UTR'],
                  ['showAuthorizedSignatory', 'Signatory Block'],
                  ['showCompanySeal', 'Official Seal Stamp'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={Boolean(tplDraft[key])}
                    onChange={(e) => setTplDraft({ ...tplDraft, [key]: e.target.checked })}
                    className="w-4 h-4 accent-[var(--accent)] rounded"
                  />
                  <span className="text-slate-700 dark:text-slate-300">{label}</span>
                </label>
              ))}
            </div>

            <Field label="Authorized Signatory Label">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.authorizedSignatoryLabel || ''}
                onChange={(e) => setTplDraft({ ...tplDraft, authorizedSignatoryLabel: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Footer Note">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.footerNote || ''}
                onChange={(e) => setTplDraft({ ...tplDraft, footerNote: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Confidentiality Banner">
              <input
                disabled={!isSuperAdmin}
                value={tplDraft.confidentialityText || ''}
                onChange={(e) => setTplDraft({ ...tplDraft, confidentialityText: e.target.value })}
                className={inputClass}
              />
            </Field>

            {isSuperAdmin && (
              <div className="flex justify-end pt-2">
                <button type="submit" disabled={busy} className={btnPrimaryClass}>
                  <Save className="w-4 h-4" />
                  {busy ? 'Saving Design…' : 'Save Payslip Design'}
                </button>
              </div>
            )}
          </form>

          <div className="xl:col-span-7">
            <PayslipPreview slip={designerPreviewSlip} template={tplDraft} showActions />
          </div>
        </div>
      )}

      {/* TAB 4: SITE NMR & LABOR MUSTER */}
      {tab === 'nmr' && (
        <ModuleWorkbench
          module="payroll"
          heading="Site Labor, Muster Roll & Khoraki Advances"
          description="Biometric/geo-fenced attendance, PF/ESIC/BOCW/CLRA statutory registers, and khoraki advances (payment receipt & ref required)"
          subTypes={['Muster Roll', 'Staff Attendance', 'Compliance Register', 'Khoraki / Advance', 'Subcontractor Gang']}
          data={data}
          uid={uid}
          makerName={makerName}
          canHoApprove={canHoApprove}
          sectorFilter={sectorFilter}
          onRefresh={onRefresh}
          exportName="singo-payroll-muster"
          partyLabel="Gang / Contractor / Employee"
          unitPlaceholder="Manday / Workers"
          topContent={nmrPanel}
        />
      )}

      {/* MODAL: ADD / EDIT EMPLOYEE */}
      <Modal
        open={empModalOpen}
        onClose={() => setEmpModalOpen(false)}
        title={editingEmp ? `Edit Employee · ${editingEmp.empCode}` : 'Add Employee to Payroll Master'}
        subtitle="Email ID is used for automatic salary slip delivery whenever a monthly salary entry is saved."
        wide
      >
        <form onSubmit={handleSaveEmployee} className="grid sm:grid-cols-2 gap-3.5">
          <Field label="Employee Code" required>
            <input required value={empForm.empCode} onChange={(e) => setEmpForm({ ...empForm, empCode: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Full Name" required>
            <input required value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Employee Email ID (for Salary Slip)" required>
            <input type="email" required value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} placeholder="employee@singoengineering.in" className={inputClass} />
          </Field>
          <Field label="Phone">
            <input value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Designation" required>
            <input required value={empForm.designation} onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Department" required>
            <input required value={empForm.department} onChange={(e) => setEmpForm({ ...empForm, department: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Site / Work Location">
            <input value={empForm.siteLocation} onChange={(e) => setEmpForm({ ...empForm, siteLocation: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Joining Date">
            <input type="date" value={empForm.joiningDate} onChange={(e) => setEmpForm({ ...empForm, joiningDate: e.target.value })} className={inputClass} />
          </Field>

          <Field label="Bank Name">
            <input value={empForm.bankName} onChange={(e) => setEmpForm({ ...empForm, bankName: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Account No. & IFSC">
            <div className="grid grid-cols-2 gap-2">
              <input value={empForm.accountNo} onChange={(e) => setEmpForm({ ...empForm, accountNo: e.target.value })} placeholder="Account No" className={inputClass} />
              <input value={empForm.ifscCode} onChange={(e) => setEmpForm({ ...empForm, ifscCode: e.target.value })} placeholder="IFSC" className={inputClass} />
            </div>
          </Field>
          <Field label="PAN No.">
            <input value={empForm.panNo} onChange={(e) => setEmpForm({ ...empForm, panNo: e.target.value })} className={inputClass} />
          </Field>
          <Field label="UAN / ESIC No.">
            <div className="grid grid-cols-2 gap-2">
              <input value={empForm.uanNo} onChange={(e) => setEmpForm({ ...empForm, uanNo: e.target.value })} placeholder="UAN" className={inputClass} />
              <input value={empForm.esicNo} onChange={(e) => setEmpForm({ ...empForm, esicNo: e.target.value })} placeholder="ESIC" className={inputClass} />
            </div>
          </Field>

          <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50">
            <Field label="Basic Salary (₹)">
              <input type="number" min={0} value={empForm.basicSalary} onChange={(e) => setEmpForm({ ...empForm, basicSalary: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="HRA (₹)">
              <input type="number" min={0} value={empForm.hra} onChange={(e) => setEmpForm({ ...empForm, hra: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Conveyance (₹)">
              <input type="number" min={0} value={empForm.conveyanceAllowance} onChange={(e) => setEmpForm({ ...empForm, conveyanceAllowance: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Special Allow. (₹)">
              <input type="number" min={0} value={empForm.specialAllowance} onChange={(e) => setEmpForm({ ...empForm, specialAllowance: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="PF Ded. (₹)">
              <input type="number" min={0} value={empForm.pfDeduction} onChange={(e) => setEmpForm({ ...empForm, pfDeduction: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="ESIC Ded. (₹)">
              <input type="number" min={0} value={empForm.esicDeduction} onChange={(e) => setEmpForm({ ...empForm, esicDeduction: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Prof. Tax (₹)">
              <input type="number" min={0} value={empForm.professionalTax} onChange={(e) => setEmpForm({ ...empForm, professionalTax: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="TDS (₹)">
              <input type="number" min={0} value={empForm.tdsDeduction} onChange={(e) => setEmpForm({ ...empForm, tdsDeduction: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button type="button" onClick={() => setEmpModalOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : editingEmp ? 'Update Employee' : 'Save Employee'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: NEW SALARY ENTRY (WITH MANDATORY PAYMENT RECEIPT + REF NO. + AUTO-EMAIL SLIP) */}
      <Modal
        open={salaryModalOpen}
        onClose={() => setSalaryModalOpen(false)}
        title="New Monthly Salary Entry & Payslip"
        subtitle="Generates the corporate payslip designed by Super Admin and automatically opens the email confirmation to send the salary slip to the employee."
        wide
      >
        <form onSubmit={handleSaveSalaryEntry} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Select Employee" required className="sm:col-span-2">
              <select
                required
                value={salForm.employeeId}
                onChange={(e) => applyEmployeeToSalaryForm(e.target.value)}
                className={inputClass}
              >
                {data.employees.length === 0 && <option value="">Add an employee first…</option>}
                {data.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.empCode} — {emp.fullName} ({emp.email})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Pay Month" required>
              <input
                type="month"
                required
                value={salForm.payMonth}
                onChange={(e) => setSalForm({ ...salForm, payMonth: e.target.value })}
                className={inputClass}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Pay Date" required>
              <input type="date" required value={salForm.payDate} onChange={(e) => setSalForm({ ...salForm, payDate: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Working Days">
              <input type="number" min={1} max={31} value={salForm.workingDays} onChange={(e) => setSalForm({ ...salForm, workingDays: Number(e.target.value) })} className={inputClass} />
            </Field>
            <Field label="Paid Days">
              <input
                type="number"
                min={0}
                max={31}
                value={salForm.paidDays}
                onChange={(e) => {
                  const paid = Number(e.target.value);
                  setSalForm({ ...salForm, paidDays: paid, lopDays: Math.max(0, salForm.workingDays - paid) });
                }}
                className={inputClass}
              />
            </Field>
            <Field label="LOP Days">
              <input type="number" min={0} max={31} value={salForm.lopDays} onChange={(e) => setSalForm({ ...salForm, lopDays: Number(e.target.value) })} className={inputClass} />
            </Field>
          </div>

          <div className="grid sm:grid-cols-2 gap-3.5">
            <div className="p-3.5 rounded-xl border border-[var(--app-border)] space-y-2.5">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Earnings (₹)</div>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Basic"><input type="number" min={0} value={salForm.basicSalary} onChange={(e) => setSalForm({ ...salForm, basicSalary: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="HRA"><input type="number" min={0} value={salForm.hra} onChange={(e) => setSalForm({ ...salForm, hra: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Conveyance"><input type="number" min={0} value={salForm.conveyanceAllowance} onChange={(e) => setSalForm({ ...salForm, conveyanceAllowance: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Special Allow."><input type="number" min={0} value={salForm.specialAllowance} onChange={(e) => setSalForm({ ...salForm, specialAllowance: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Overtime"><input type="number" min={0} value={salForm.overtimeAmount} onChange={(e) => setSalForm({ ...salForm, overtimeAmount: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Bonus / Incentive"><input type="number" min={0} value={salForm.bonusAmount} onChange={(e) => setSalForm({ ...salForm, bonusAmount: Number(e.target.value) })} className={inputClass} /></Field>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--app-border)] space-y-2.5">
              <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">Deductions (₹)</div>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="EPF"><input type="number" min={0} value={salForm.pfDeduction} onChange={(e) => setSalForm({ ...salForm, pfDeduction: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="ESIC"><input type="number" min={0} value={salForm.esicDeduction} onChange={(e) => setSalForm({ ...salForm, esicDeduction: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Prof. Tax"><input type="number" min={0} value={salForm.professionalTax} onChange={(e) => setSalForm({ ...salForm, professionalTax: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="TDS"><input type="number" min={0} value={salForm.tdsDeduction} onChange={(e) => setSalForm({ ...salForm, tdsDeduction: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Advance Rec."><input type="number" min={0} value={salForm.advanceRecovery} onChange={(e) => setSalForm({ ...salForm, advanceRecovery: Number(e.target.value) })} className={inputClass} /></Field>
                <Field label="Other Ded."><input type="number" min={0} value={salForm.otherDeduction} onChange={(e) => setSalForm({ ...salForm, otherDeduction: Number(e.target.value) })} className={inputClass} /></Field>
              </div>
            </div>
          </div>

          {/* Live Summary Bar */}
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-[var(--app-surface-muted)] border border-[var(--app-border)] font-mono tabular-nums text-xs">
            <div>
              <div className="font-sans text-slate-500">Gross Earnings</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{formatINR(salTotals.grossEarnings)}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Total Deductions</div>
              <div className="text-sm font-bold text-rose-600 dark:text-rose-400 mt-0.5">−{formatINR(salTotals.totalDeductions)}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Net Payable</div>
              <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">{formatINR(salTotals.netPay)}</div>
            </div>
          </div>

          {/* Payment Receipt & Ref No. Compliance */}
          <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span className="flex items-center gap-1.5">
                <Receipt className="w-4 h-4 text-[var(--accent)]" />
                Salary Disbursement Proof (Receipt &amp; Payment Ref Mandatory when Paid)
              </span>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Payment Status">
                <select
                  value={salForm.paymentStatus}
                  onChange={(e) => {
                    setSalaryError(null);
                    setSalForm({ ...salForm, paymentStatus: e.target.value as 'Paid' | 'Pending' });
                  }}
                  className={inputClass}
                >
                  <option value="Paid">Paid</option>
                  <option value="Pending">Pending Disbursement</option>
                </select>
              </Field>
              <Field label="Payment Mode">
                <select
                  value={salForm.paymentMode}
                  onChange={(e) => setSalForm({ ...salForm, paymentMode: e.target.value as SalaryPaymentMode })}
                  className={inputClass}
                >
                  {SALARY_PAY_MODES.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </Field>
              <Field label="Payment Ref No. (UTR / NEFT / Cheque)" required={salForm.paymentStatus === 'Paid'}>
                <input
                  required={salForm.paymentStatus === 'Paid'}
                  value={salForm.paymentRefNo}
                  onChange={(e) => {
                    setSalaryError(null);
                    setSalForm({ ...salForm, paymentRefNo: e.target.value });
                  }}
                  placeholder="UTR260418992341"
                  className={inputClass}
                />
              </Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field
                label="Upload Payment Receipt (Bank Advice / PDF / Image)"
                required={salForm.paymentStatus === 'Paid' && !salForm.paymentReceiptUrl.trim()}
              >
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => {
                    setSalaryError(null);
                    setSalaryReceiptFile(e.target.files?.[0] || null);
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[var(--accent-soft)] file:text-[var(--accent-text)] cursor-pointer"
                />
                {salaryReceiptFile && (
                  <p className="mt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <Paperclip className="w-3 h-3" />
                    {salaryReceiptFile.name} ({formatFileSize(salaryReceiptFile.size)})
                  </p>
                )}
              </Field>
              <Field label="Or Payment Receipt Link (URL)">
                <input
                  type="url"
                  value={salForm.paymentReceiptUrl}
                  onChange={(e) => {
                    setSalaryError(null);
                    setSalForm({ ...salForm, paymentReceiptUrl: e.target.value });
                  }}
                  placeholder="https://…"
                  className={inputClass}
                />
              </Field>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoEmailAfterSave}
              onChange={(e) => setAutoEmailAfterSave(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)] rounded"
            />
            <span>
              <strong>Automatic Salary Slip Email:</strong> Immediately open pre-filled Gmail confirmation to email this payslip to the employee upon saving
            </span>
          </label>

          {salaryError && (
            <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{salaryError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button type="button" onClick={() => setSalaryModalOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy || data.employees.length === 0} className={btnPrimaryClass}>
              <Wallet className="w-4 h-4" />
              {busy ? 'Generating Slip…' : 'Save Salary Entry & Email Slip'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: PAYSLIP PREVIEW & PDF PRINT */}
      <Modal
        open={Boolean(previewSlip)}
        onClose={() => setPreviewSlip(null)}
        title={previewSlip ? `Payslip · ${previewSlip.slipNo}` : 'Payslip'}
        subtitle={
          previewSlip
            ? `${previewSlip.employeeName} (${previewSlip.empCode}) · ${previewSlip.payMonth}`
            : undefined
        }
        extraWide
      >
        {previewSlip && (
          <PayslipPreview
            slip={previewSlip}
            template={activeTemplate}
            onEmailClick={() => {
              const target = previewSlip;
              setPreviewSlip(null);
              openEmailForSalarySlip(target);
            }}
          />
        )}
      </Modal>

      {/* DIRECT GMAIL SALARY SLIP MODAL */}
      <EmailComposeModal
        open={Boolean(emailDraft)}
        onClose={() => setEmailDraft(null)}
        userEmail={userEmail}
        draft={emailDraft}
        onToast={onToast}
      />
    </div>
  );
}
