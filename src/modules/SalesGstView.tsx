import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  Lock,
  Mail,
  PenTool,
  Plus,
  Printer,
  ReceiptText,
  Save,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  AccountantSignatoryProfile,
  ErpDataState,
  GstBillLineItem,
  GstBillRecord,
  GstSigningMethod,
  GstSupplyType,
  PaymentMode,
  SaleCategory,
  SalesEntryRecord,
  Sector,
  SectorFilter,
  SignatorySealMode,
  UserProfile,
  WoRaBillRecord,
} from '../lib/types';
import {
  deleteAccountantSignatoryProfile,
  deleteRecord,
  linkSalesEntryToGstBill,
  linkWoRaBillToGstBill,
  markGstBillEmailed,
  saveAccountantSignatoryProfile,
  saveGstBill,
  saveSalesEntry,
  signGstBill,
  updateGstBillHoStatus,
  updateSalesEntryHoStatus,
} from '../lib/erpService';
import { getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { formatINR, slugId, statusTextClass, todayIso } from '../lib/format';
import { processUploadedStampOrSignature } from '../lib/imageUtils';
import { printHtmlToPdf } from '../lib/pdfExport';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';
import { buildGstBillHtml, GstInvoicePreview } from '../components/GstInvoicePreview';
import { EmailComposeDraft, EmailComposeModal } from '../components/EmailComposeModal';

interface SalesGstViewProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  userEmail: string;
  financialYear: string;
  canHoApprove: boolean;
  canCreateSales: boolean;
  canCreateGstBill: boolean;
  canSignGstBill: boolean;
  isAccountant: boolean;
  sectorFilter: SectorFilter;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
  preselectedRaBill?: WoRaBillRecord | null;
  onClearPreselectedRaBill?: () => void;
}

type Tab = 'sales' | 'gst-bills' | 'accountant-seal';

const SALE_CATEGORIES: SaleCategory[] = [
  'Contract Billing',
  'Material Supply',
  'Equipment Hire',
  'Scrap / Misc Sale',
  'Consultancy / Service',
];

const PAYMENT_MODES: PaymentMode[] = [
  'NEFT/RTGS',
  'Bank Transfer',
  'UPI',
  'Cheque',
  'Card',
  'Cash',
];

const GST_RATES = [0, 5, 12, 18, 28];

const INDIAN_STATES = [
  '18 - Assam',
  '19 - West Bengal',
  '17 - Meghalaya',
  '12 - Arunachal Pradesh',
  '14 - Manipur',
  '15 - Mizoram',
  '13 - Nagaland',
  '16 - Tripura',
  '07 - Delhi',
  '27 - Maharashtra',
  '29 - Karnataka',
  '09 - Uttar Pradesh',
  '10 - Bihar',
  '21 - Odisha',
];

function createEmptyLineItem(): GstBillLineItem {
  return {
    description: '',
    hsnSac: '9954',
    quantity: 1,
    unit: 'Job',
    rate: 0,
    gstRate: 18,
    taxableValue: 0,
    taxAmount: 0,
    lineTotal: 0,
  };
}

function recalcLineItem(item: GstBillLineItem): GstBillLineItem {
  const qty = Math.max(0, Number(item.quantity) || 0);
  const rate = Math.max(0, Number(item.rate) || 0);
  const gstRate = Math.min(28, Math.max(0, Number(item.gstRate) || 0));
  const taxableValue = Number((qty * rate).toFixed(2));
  const taxAmount = Number(((taxableValue * gstRate) / 100).toFixed(2));
  const lineTotal = Number((taxableValue + taxAmount).toFixed(2));
  return { ...item, quantity: qty, rate, gstRate, taxableValue, taxAmount, lineTotal };
}

function generateESignCertId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `ESIGN-SEIPL-${new Date().getFullYear()}-${suffix}`;
}

function formatIstNow(): string {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function SalesGstView({
  data,
  uid,
  profile,
  userEmail,
  financialYear,
  canHoApprove,
  canCreateSales,
  canCreateGstBill,
  canSignGstBill,
  isAccountant,
  sectorFilter,
  onRefresh,
  onToast,
  preselectedRaBill,
  onClearPreselectedRaBill,
}: SalesGstViewProps) {
  const [tab, setTab] = useState<Tab>('sales');
  const [busy, setBusy] = useState(false);

  const defaultCompany = useMemo(
    () => data.companies.find((c) => c.entityType === 'Parent') || data.companies[0],
    [data.companies]
  );

  // Saved accountant personal seal & sign (falls back to Super Admin userSignatories if present)
  const myAccountantSig = useMemo(
    () => data.accountantSignatories.find((s) => s.userId === uid) || null,
    [data.accountantSignatories, uid]
  );
  const myAdminSig = useMemo(
    () => data.userSignatories.find((s) => s.userId === uid) || null,
    [data.userSignatories, uid]
  );

  // Filtered datasets
  const filteredSales = useMemo(
    () => data.salesEntries.filter((s) => sectorFilter === 'ALL' || s.sector === sectorFilter),
    [data.salesEntries, sectorFilter]
  );
  const filteredGstBills = useMemo(
    () => data.gstBills.filter((b) => sectorFilter === 'ALL' || b.sector === sectorFilter),
    [data.gstBills, sectorFilter]
  );

  // KPIs
  const kpis = useMemo(() => {
    const totalSalesVal = filteredSales.reduce((acc, s) => acc + (s.grandTotal || 0), 0);
    const totalGstBilled = filteredGstBills.reduce((acc, b) => acc + (b.grandTotal || 0), 0);
    const totalOutputGst = filteredGstBills.reduce((acc, b) => acc + (b.totalGstAmount || 0), 0);
    const signedBills = filteredGstBills.filter((b) => b.signingStatus === 'Signed').length;
    const unsignedBills = filteredGstBills.length - signedBills;
    return { totalSalesVal, totalGstBilled, totalOutputGst, signedBills, unsignedBills };
  }, [filteredSales, filteredGstBills]);

  // ============================================================================
  // TAB 1: SALES ENTRY MODAL STATE
  // ============================================================================
  const [salesModalOpen, setSalesModalOpen] = useState(false);
  const [editingSaleId, setEditingSaleId] = useState<string | null>(null);
  const [salesError, setSalesError] = useState<string | null>(null);
  const [salesReceiptFile, setSalesReceiptFile] = useState<File | null>(null);
  const [salesForm, setSalesForm] = useState({
    salesNo: '',
    entryDate: todayIso(),
    saleType: 'Contract Billing' as SaleCategory,
    projectCode: '',
    workOrderRef: '',
    sector: 'GOV' as Sector,
    customerName: '',
    customerGstin: '',
    customerState: '18 - Assam',
    customerAddress: '',
    customerEmail: '',
    description: '',
    hsnSacCode: '9954',
    quantity: 1,
    unit: 'Job',
    rate: 0,
    supplyType: 'Intra-State (CGST + SGST)' as GstSupplyType,
    gstRate: 18,
    paymentStatus: 'Unpaid' as SalesEntryRecord['paymentStatus'],
    paymentMode: 'NEFT/RTGS' as PaymentMode,
    paymentRefNo: '',
    paymentReceiptUrl: '',
    notes: '',
  });

  const salesCalc = useMemo(() => {
    const taxableAmount = Number((Math.max(0, salesForm.quantity) * Math.max(0, salesForm.rate)).toFixed(2));
    const totalGstAmount = Number(((taxableAmount * Math.max(0, salesForm.gstRate)) / 100).toFixed(2));
    const isInter = salesForm.supplyType === 'Inter-State (IGST)';
    const cgstAmount = isInter ? 0 : Number((totalGstAmount / 2).toFixed(2));
    const sgstAmount = isInter ? 0 : Number((totalGstAmount - cgstAmount).toFixed(2));
    const igstAmount = isInter ? totalGstAmount : 0;
    const grandTotal = Number((taxableAmount + totalGstAmount).toFixed(2));
    return { taxableAmount, cgstAmount, sgstAmount, igstAmount, totalGstAmount, grandTotal };
  }, [salesForm.quantity, salesForm.rate, salesForm.gstRate, salesForm.supplyType]);

  const openNewSalesModal = () => {
    setEditingSaleId(null);
    setSalesError(null);
    setSalesReceiptFile(null);
    setSalesForm({
      salesNo: `SEIPL/SAL/${String(data.salesEntries.length + 1).padStart(3, '0')}`,
      entryDate: todayIso(),
      saleType: 'Contract Billing',
      projectCode: data.projects[0]?.projectCode || '',
      workOrderRef: '',
      sector: 'GOV',
      customerName: '',
      customerGstin: '',
      customerState: '18 - Assam',
      customerAddress: '',
      customerEmail: '',
      description: '',
      hsnSacCode: '9954',
      quantity: 1,
      unit: 'Job',
      rate: 0,
      supplyType: 'Intra-State (CGST + SGST)',
      gstRate: 18,
      paymentStatus: 'Unpaid',
      paymentMode: 'NEFT/RTGS',
      paymentRefNo: '',
      paymentReceiptUrl: '',
      notes: '',
    });
    setSalesModalOpen(true);
  };

  const openEditSalesModal = (s: SalesEntryRecord) => {
    setEditingSaleId(s.id || null);
    setSalesError(null);
    setSalesReceiptFile(null);
    setSalesForm({
      salesNo: s.salesNo,
      entryDate: s.entryDate,
      saleType: s.saleType,
      projectCode: s.projectCode || '',
      workOrderRef: s.workOrderRef || '',
      sector: s.sector,
      customerName: s.customerName,
      customerGstin: s.customerGstin || '',
      customerState: s.customerState || '18 - Assam',
      customerAddress: s.customerAddress || '',
      customerEmail: s.customerEmail || '',
      description: s.description,
      hsnSacCode: s.hsnSacCode || '9954',
      quantity: s.quantity,
      unit: s.unit,
      rate: s.rate,
      supplyType: s.supplyType,
      gstRate: s.gstRate,
      paymentStatus: s.paymentStatus,
      paymentMode: s.paymentMode || 'NEFT/RTGS',
      paymentRefNo: s.paymentRefNo || '',
      paymentReceiptUrl: s.paymentReceiptUrl || '',
      notes: s.notes || '',
    });
    setSalesModalOpen(true);
  };

  const submitSalesEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalesError(null);
    const requiresPaymentProof = salesForm.paymentStatus !== 'Unpaid';
    const existingRecord = editingSaleId
      ? data.salesEntries.find((x) => x.id === editingSaleId)
      : undefined;

    if (requiresPaymentProof && !salesForm.paymentRefNo.trim()) {
      setSalesError('Payment Reference No. (UTR / NEFT / Cheque / UPI) is mandatory when Paid or Partially Paid.');
      return;
    }
    if (
      requiresPaymentProof &&
      !salesReceiptFile &&
      !salesForm.paymentReceiptUrl.trim() &&
      !existingRecord?.paymentReceiptLocalKey
    ) {
      setSalesError('Payment Receipt upload or link is mandatory when payment is recorded.');
      return;
    }

    setBusy(true);
    try {
      let paymentReceiptLocalKey = existingRecord?.paymentReceiptLocalKey;
      let paymentReceiptName = existingRecord?.paymentReceiptName;
      if (salesReceiptFile) {
        paymentReceiptLocalKey = slugId('salrcpt');
        await saveLocalDocFile(paymentReceiptLocalKey, salesReceiptFile);
        paymentReceiptName = salesReceiptFile.name;
      }

      await saveSalesEntry(
        uid,
        profile.displayName,
        {
          salesNo: salesForm.salesNo.trim(),
          entryDate: salesForm.entryDate,
          financialYear,
          saleType: salesForm.saleType,
          projectCode: salesForm.projectCode.trim() || undefined,
          workOrderRef: salesForm.workOrderRef.trim() || undefined,
          sector: salesForm.sector,
          customerName: salesForm.customerName.trim(),
          customerGstin: salesForm.customerGstin.trim().toUpperCase() || undefined,
          customerState: salesForm.customerState,
          customerAddress: salesForm.customerAddress.trim() || undefined,
          customerEmail: salesForm.customerEmail.trim() || undefined,
          description: salesForm.description.trim(),
          hsnSacCode: salesForm.hsnSacCode.trim() || '9954',
          quantity: Number(salesForm.quantity) || 0,
          unit: salesForm.unit.trim() || 'Job',
          rate: Number(salesForm.rate) || 0,
          taxableAmount: salesCalc.taxableAmount,
          supplyType: salesForm.supplyType,
          gstRate: Number(salesForm.gstRate) || 0,
          cgstAmount: salesCalc.cgstAmount,
          sgstAmount: salesCalc.sgstAmount,
          igstAmount: salesCalc.igstAmount,
          totalGstAmount: salesCalc.totalGstAmount,
          grandTotal: salesCalc.grandTotal,
          paymentStatus: salesForm.paymentStatus,
          paymentMode: requiresPaymentProof ? salesForm.paymentMode : undefined,
          paymentRefNo: salesForm.paymentRefNo.trim() || undefined,
          paymentReceiptName,
          paymentReceiptLocalKey,
          paymentReceiptUrl: salesForm.paymentReceiptUrl.trim() || undefined,
          hoStatus: existingRecord?.hoStatus || 'Pending',
          gstBillId: existingRecord?.gstBillId,
          gstBillNo: existingRecord?.gstBillNo,
          createdByName: existingRecord?.createdByName || profile.displayName,
          notes: salesForm.notes.trim() || undefined,
        },
        editingSaleId || undefined
      );

      setSalesModalOpen(false);
      await onRefresh();
      onToast?.(
        editingSaleId
          ? `Sales Entry ${salesForm.salesNo} updated.`
          : `Sales Entry ${salesForm.salesNo} saved and sent to Head Office Approver.`,
        'success'
      );
    } catch (err) {
      setSalesError(err instanceof Error ? err.message : 'Failed to save Sales Entry.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // TAB 2: ACCOUNTANT GST BILL CREATION & E-SIGN / OWN SEAL & SIGN
  // ============================================================================
  const [gstModalOpen, setGstModalOpen] = useState(false);
  const [editingBillId, setEditingBillId] = useState<string | null>(null);
  const [gstError, setGstError] = useState<string | null>(null);
  const [gstReceiptFile, setGstReceiptFile] = useState<File | null>(null);
  const [gstForm, setGstForm] = useState({
    invoiceNo: '',
    invoiceDate: todayIso(),
    dueDate: '',
    salesEntryId: '',
    salesNo: '',
    projectId: '',
    projectCode: '',
    workOrderRef: '',
    raBillId: '',
    raBillNo: '',
    boqRevisionNo: undefined as number | undefined,
    sector: 'GOV' as Sector,
    sellerName: 'Singo Engineering India Pvt Ltd',
    sellerGstin: '18AABCS1429B1Z5',
    sellerAddress: 'Head Office: GS Road, Guwahati, Assam - 781005',
    sellerStateCode: '18 - Assam',
    buyerName: '',
    buyerGstin: '',
    buyerState: '18 - Assam',
    buyerAddress: '',
    buyerEmail: '',
    placeOfSupply: '18 - Assam',
    reverseCharge: false,
    ewayBillNo: '',
    irnNo: '',
    supplyType: 'Intra-State (CGST + SGST)' as GstSupplyType,
    items: [createEmptyLineItem()] as GstBillLineItem[],
    paymentStatus: 'Unpaid' as GstBillRecord['paymentStatus'],
    paymentMode: 'NEFT/RTGS' as PaymentMode,
    paymentRefNo: '',
    paymentReceiptUrl: '',
    signNowOnSave: true,
    signMethodOnSave: 'both' as 'esign' | 'seal_and_sign' | 'both',
    notes: '',
  });

  const gstTotals = useMemo(() => {
    const computedItems = gstForm.items.map(recalcLineItem);
    const taxableAmount = Number(
      computedItems.reduce((s, it) => s + it.taxableValue, 0).toFixed(2)
    );
    const totalGstAmount = Number(
      computedItems.reduce((s, it) => s + it.taxAmount, 0).toFixed(2)
    );
    const isInter = gstForm.supplyType === 'Inter-State (IGST)';
    const cgstAmount = isInter ? 0 : Number((totalGstAmount / 2).toFixed(2));
    const sgstAmount = isInter ? 0 : Number((totalGstAmount - cgstAmount).toFixed(2));
    const igstAmount = isInter ? totalGstAmount : 0;
    const rawTotal = taxableAmount + totalGstAmount;
    const grandTotal = Math.round(rawTotal);
    const roundOff = Number((grandTotal - rawTotal).toFixed(2));
    return {
      computedItems,
      taxableAmount,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalGstAmount,
      roundOff,
      grandTotal,
    };
  }, [gstForm.items, gstForm.supplyType]);

  const openNewGstBillModal = (fromSale?: SalesEntryRecord, fromRaBill?: WoRaBillRecord) => {
    setEditingBillId(null);
    setGstError(null);
    setGstReceiptFile(null);
    const nextNo = `SEIPL/GST/${String(data.gstBills.length + 1).padStart(3, '0')}`;

    let items: GstBillLineItem[] = [createEmptyLineItem()];
    if (fromRaBill && fromRaBill.items?.length) {
      items = fromRaBill.items.slice(0, 40).map((it) =>
        recalcLineItem({
          description: `[${it.itemNo}] ${it.description}`,
          hsnSac: it.hsnSac || '9954',
          quantity: it.currentQty,
          unit: it.unit,
          rate: it.boqRate,
          gstRate: fromRaBill.gstPercent ?? 18,
          taxableValue: it.currentAmount,
          taxAmount: 0,
          lineTotal: 0,
        })
      );
    } else if (fromSale) {
      items = [
        recalcLineItem({
          description: fromSale.description,
          hsnSac: fromSale.hsnSacCode || '9954',
          quantity: fromSale.quantity,
          unit: fromSale.unit,
          rate: fromSale.rate,
          gstRate: fromSale.gstRate,
          taxableValue: fromSale.taxableAmount,
          taxAmount: fromSale.totalGstAmount,
          lineTotal: fromSale.grandTotal,
        }),
      ];
    }

    const matchedProject = fromRaBill
      ? data.projects.find((p) => p.id === fromRaBill.projectId)
      : fromSale?.projectCode
      ? data.projects.find((p) => p.projectCode === fromSale.projectCode)
      : undefined;

    setGstForm({
      invoiceNo: nextNo,
      invoiceDate: todayIso(),
      dueDate: '',
      salesEntryId: fromSale?.id || '',
      salesNo: fromSale?.salesNo || '',
      projectId: fromRaBill?.projectId || matchedProject?.id || '',
      projectCode: fromRaBill?.projectCode || fromSale?.projectCode || '',
      workOrderRef:
        fromRaBill?.workOrderRef || fromSale?.workOrderRef || matchedProject?.loaRef || '',
      raBillId: fromRaBill?.id || '',
      raBillNo: fromRaBill?.raBillNo || '',
      boqRevisionNo: fromRaBill?.boqRevisionNo ?? matchedProject?.boqRevisionNo,
      sector: fromRaBill?.sector || fromSale?.sector || 'GOV',
      sellerName: defaultCompany?.name || 'Singo Engineering India Pvt Ltd',
      sellerGstin: defaultCompany?.gstin || '18AABCS1429B1Z5',
      sellerAddress: 'Head Office: GS Road, Guwahati, Assam - 781005',
      sellerStateCode: '18 - Assam',
      buyerName: fromRaBill?.clientName || fromSale?.customerName || '',
      buyerGstin: fromSale?.customerGstin || '',
      buyerState: fromSale?.customerState || '18 - Assam',
      buyerAddress: fromSale?.customerAddress || '',
      buyerEmail: fromSale?.customerEmail || '',
      placeOfSupply: fromSale?.customerState || '18 - Assam',
      reverseCharge: false,
      ewayBillNo: '',
      irnNo: '',
      supplyType: fromSale?.supplyType || 'Intra-State (CGST + SGST)',
      items,
      paymentStatus: fromSale?.paymentStatus || 'Unpaid',
      paymentMode: fromSale?.paymentMode || 'NEFT/RTGS',
      paymentRefNo: fromSale?.paymentRefNo || '',
      paymentReceiptUrl: fromSale?.paymentReceiptUrl || '',
      signNowOnSave: canSignGstBill,
      signMethodOnSave: myAccountantSig?.defaultSigningMethod || 'both',
      notes: fromRaBill
        ? `Raised against WO ${fromRaBill.workOrderRef || fromRaBill.projectCode} · ${fromRaBill.raBillNo} (BOQ Rev ${fromRaBill.boqRevisionNo})`
        : fromSale?.notes || '',
    });
    setGstModalOpen(true);
  };

  // Auto-open GST Invoice builder when Accountant clicks "Create GST Bill" from a WO RA Bill
  useEffect(() => {
    if (!preselectedRaBill) return;
    setTab('gst-bills');
    if (canCreateGstBill) {
      openNewGstBillModal(undefined, preselectedRaBill);
    } else {
      onToast?.(
        'Only Accountants / Finance & Accounts can create GST Invoices from WO RA Bills.',
        'warning'
      );
    }
    onClearPreselectedRaBill?.();
  }, [preselectedRaBill]);

  const handleSelectOptionalWo = (projectId: string) => {
    if (!projectId) {
      setGstForm((f) => ({
        ...f,
        projectId: '',
        projectCode: '',
        workOrderRef: '',
        raBillId: '',
        raBillNo: '',
        boqRevisionNo: undefined,
      }));
      return;
    }
    const proj = data.projects.find((p) => p.id === projectId);
    if (!proj) return;
    setGstForm((f) => ({
      ...f,
      projectId: proj.id || '',
      projectCode: proj.projectCode,
      workOrderRef: proj.loaRef || proj.projectCode,
      sector: proj.sector,
      buyerName: proj.client || f.buyerName,
      raBillId: '',
      raBillNo: '',
      boqRevisionNo: proj.boqRevisionNo,
    }));
  };

  const handleLoadItemsFromWoRaBill = (raBillId: string) => {
    const rb = data.woRaBills.find((b) => b.id === raBillId);
    if (!rb) return;
    const loaded = (rb.items || []).slice(0, 40).map((it) =>
      recalcLineItem({
        description: `[${it.itemNo}] ${it.description}`,
        hsnSac: it.hsnSac || '9954',
        quantity: it.currentQty,
        unit: it.unit,
        rate: it.boqRate,
        gstRate: rb.gstPercent ?? 18,
        taxableValue: it.currentAmount,
        taxAmount: 0,
        lineTotal: 0,
      })
    );
    if (loaded.length === 0) {
      onToast?.('Selected RA Bill has no line items.', 'warning');
      return;
    }
    setGstForm((f) => ({
      ...f,
      raBillId: rb.id || '',
      raBillNo: rb.raBillNo,
      boqRevisionNo: rb.boqRevisionNo,
      items: loaded,
      notes: `Raised against WO ${rb.workOrderRef || rb.projectCode} · ${rb.raBillNo} (BOQ Rev ${rb.boqRevisionNo})`,
    }));
    onToast?.(`Loaded ${loaded.length} verified line items from ${rb.raBillNo}.`, 'success');
  };

  const handleLoadItemsFromWoBoq = () => {
    if (!gstForm.projectId) return;
    const proj = data.projects.find((p) => p.id === gstForm.projectId);
    const boqList = data.woBoqItems
      .filter((it) => it.projectId === gstForm.projectId && it.status !== 'Omitted')
      .sort((a, b) => (a.sortOrder ?? 9999) - (b.sortOrder ?? 9999))
      .slice(0, 40);
    if (boqList.length === 0) {
      onToast?.('No active BOQ items found for this Work Order.', 'warning');
      return;
    }
    const loaded = boqList.map((it) =>
      recalcLineItem({
        description: `[${it.itemNo}] ${it.description}`,
        hsnSac: it.hsnSac || '9954',
        quantity: it.revisedQty,
        unit: it.unit,
        rate: it.revisedRate,
        gstRate: 18,
        taxableValue: it.revisedAmount,
        taxAmount: 0,
        lineTotal: 0,
      })
    );
    setGstForm((f) => ({
      ...f,
      raBillId: '',
      raBillNo: '',
      boqRevisionNo: proj?.boqRevisionNo ?? 0,
      items: loaded,
      notes: `Raised per registered WO ${proj?.loaRef || proj?.projectCode || ''} BOQ (Rev ${proj?.boqRevisionNo ?? 0})`,
    }));
    onToast?.(
      `Loaded ${loaded.length} BOQ line items from ${proj?.projectCode || 'WO'} at registered BOQ rates.`,
      'success'
    );
  };

  const openEditGstBillModal = (b: GstBillRecord) => {
    setEditingBillId(b.id || null);
    setGstError(null);
    setGstReceiptFile(null);
    setGstForm({
      invoiceNo: b.invoiceNo,
      invoiceDate: b.invoiceDate,
      dueDate: b.dueDate || '',
      salesEntryId: b.salesEntryId || '',
      salesNo: b.salesNo || '',
      projectId: b.projectId || '',
      projectCode: b.projectCode || '',
      workOrderRef: b.workOrderRef || '',
      raBillId: b.raBillId || '',
      raBillNo: b.raBillNo || '',
      boqRevisionNo: b.boqRevisionNo,
      sector: b.sector,
      sellerName: b.sellerName,
      sellerGstin: b.sellerGstin,
      sellerAddress: b.sellerAddress || '',
      sellerStateCode: b.sellerStateCode || '18 - Assam',
      buyerName: b.buyerName,
      buyerGstin: b.buyerGstin || '',
      buyerState: b.buyerState || '18 - Assam',
      buyerAddress: b.buyerAddress || '',
      buyerEmail: b.buyerEmail || '',
      placeOfSupply: b.placeOfSupply || b.buyerState || '18 - Assam',
      reverseCharge: Boolean(b.reverseCharge),
      ewayBillNo: b.ewayBillNo || '',
      irnNo: b.irnNo || '',
      supplyType: b.supplyType,
      items: b.items.length > 0 ? b.items : [createEmptyLineItem()],
      paymentStatus: b.paymentStatus,
      paymentMode: b.paymentMode || 'NEFT/RTGS',
      paymentRefNo: b.paymentRefNo || '',
      paymentReceiptUrl: b.paymentReceiptUrl || '',
      signNowOnSave: false,
      signMethodOnSave: myAccountantSig?.defaultSigningMethod || 'both',
      notes: b.notes || '',
    });
    setGstModalOpen(true);
  };

  const buildAccountantSignFields = (
    method: 'esign' | 'seal_and_sign' | 'both',
    override?: {
      name?: string;
      designation?: string;
      signatureMode?: 'uploaded' | 'drawn' | 'script' | 'esigned' | 'none';
      signatureDataUrl?: string;
      sealMode?: SignatorySealMode;
      sealDataUrl?: string;
    }
  ) => {
    const signerName =
      override?.name ||
      myAccountantSig?.accountantName ||
      myAdminSig?.signatoryName ||
      profile.displayName;
    const signerDesig =
      override?.designation ||
      myAccountantSig?.designation ||
      myAdminSig?.signatoryDesignation ||
      (profile.role === 'Director' ? 'Director / Chief Accountant' : profile.role);
    const sigMode =
      override?.signatureMode ||
      myAccountantSig?.signatureMode ||
      (myAdminSig?.signatureMode === 'uploaded' ? 'uploaded' : 'script');
    const sigUrl =
      override?.signatureDataUrl ??
      myAccountantSig?.signatureDataUrl ??
      myAdminSig?.signatureDataUrl;
    const sealMode =
      override?.sealMode ||
      myAccountantSig?.sealMode ||
      myAdminSig?.sealMode ||
      'default';
    const sealUrl =
      override?.sealDataUrl ?? myAccountantSig?.sealDataUrl ?? myAdminSig?.sealDataUrl;

    return {
      signingStatus: 'Signed' as const,
      signingMethod: method,
      signedByUid: uid,
      signedByName: signerName,
      signedByDesignation: signerDesig,
      signedByEmail: userEmail,
      signedAt: formatIstNow(),
      eSignCertId: method === 'esign' || method === 'both' ? generateESignCertId() : undefined,
      signatureMode: method === 'esign' ? ('esigned' as const) : sigMode,
      signatureDataUrl: method === 'esign' ? undefined : sigUrl || undefined,
      sealMode: method === 'esign' ? ('none' as const) : sealMode,
      sealDataUrl: method === 'esign' ? undefined : sealUrl || undefined,
    };
  };

  const submitGstBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setGstError(null);
    if (!canCreateGstBill) {
      setGstError('Only Accountants / Finance & Accounts can create or edit GST Tax Bills.');
      return;
    }
    const validItems = gstTotals.computedItems.filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      setGstError('Add at least one line item with a description.');
      return;
    }
    const existingBill = editingBillId
      ? data.gstBills.find((x) => x.id === editingBillId)
      : undefined;
    const requiresPaymentProof = gstForm.paymentStatus !== 'Unpaid';
    if (requiresPaymentProof && !gstForm.paymentRefNo.trim()) {
      setGstError('Payment Reference No. is mandatory when payment is recorded.');
      return;
    }
    if (
      requiresPaymentProof &&
      !gstReceiptFile &&
      !gstForm.paymentReceiptUrl.trim() &&
      !existingBill?.paymentReceiptLocalKey
    ) {
      setGstError('Payment Receipt upload or link is mandatory when payment is recorded.');
      return;
    }

    setBusy(true);
    try {
      let paymentReceiptLocalKey = existingBill?.paymentReceiptLocalKey;
      let paymentReceiptName = existingBill?.paymentReceiptName;
      if (gstReceiptFile) {
        paymentReceiptLocalKey = slugId('gstrcpt');
        await saveLocalDocFile(paymentReceiptLocalKey, gstReceiptFile);
        paymentReceiptName = gstReceiptFile.name;
      }

      const signBlock =
        !editingBillId && gstForm.signNowOnSave && canSignGstBill
          ? buildAccountantSignFields(gstForm.signMethodOnSave)
          : existingBill
          ? {
              signingStatus: existingBill.signingStatus,
              signingMethod: existingBill.signingMethod,
              signedByUid: existingBill.signedByUid,
              signedByName: existingBill.signedByName,
              signedByDesignation: existingBill.signedByDesignation,
              signedByEmail: existingBill.signedByEmail,
              signedAt: existingBill.signedAt,
              eSignCertId: existingBill.eSignCertId,
              signatureMode: existingBill.signatureMode,
              signatureDataUrl: existingBill.signatureDataUrl,
              sealMode: existingBill.sealMode,
              sealDataUrl: existingBill.sealDataUrl,
            }
          : {
              signingStatus: 'Unsigned' as const,
              signingMethod: 'none' as const,
            };

      const savedId = await saveGstBill(
        uid,
        profile.displayName,
        {
          invoiceNo: gstForm.invoiceNo.trim(),
          invoiceDate: gstForm.invoiceDate,
          dueDate: gstForm.dueDate || undefined,
          financialYear,
          salesEntryId: gstForm.salesEntryId || undefined,
          salesNo: gstForm.salesNo || undefined,
          projectId: gstForm.projectId || undefined,
          projectCode: gstForm.projectCode.trim() || undefined,
          workOrderRef: gstForm.workOrderRef.trim() || undefined,
          raBillId: gstForm.raBillId || undefined,
          raBillNo: gstForm.raBillNo || undefined,
          boqRevisionNo: gstForm.boqRevisionNo,
          sector: gstForm.sector,
          sellerName: gstForm.sellerName.trim(),
          sellerGstin: gstForm.sellerGstin.trim().toUpperCase(),
          sellerAddress: gstForm.sellerAddress.trim() || undefined,
          sellerStateCode: gstForm.sellerStateCode.trim() || undefined,
          buyerName: gstForm.buyerName.trim(),
          buyerGstin: gstForm.buyerGstin.trim().toUpperCase() || undefined,
          buyerState: gstForm.buyerState,
          buyerAddress: gstForm.buyerAddress.trim() || undefined,
          buyerEmail: gstForm.buyerEmail.trim() || undefined,
          placeOfSupply: gstForm.placeOfSupply.trim() || gstForm.buyerState,
          reverseCharge: gstForm.reverseCharge,
          ewayBillNo: gstForm.ewayBillNo.trim() || undefined,
          irnNo: gstForm.irnNo.trim() || undefined,
          supplyType: gstForm.supplyType,
          items: validItems,
          taxableAmount: gstTotals.taxableAmount,
          cgstAmount: gstTotals.cgstAmount,
          sgstAmount: gstTotals.sgstAmount,
          igstAmount: gstTotals.igstAmount,
          totalGstAmount: gstTotals.totalGstAmount,
          roundOff: gstTotals.roundOff,
          grandTotal: gstTotals.grandTotal,
          paymentStatus: gstForm.paymentStatus,
          paymentMode: requiresPaymentProof ? gstForm.paymentMode : undefined,
          paymentRefNo: gstForm.paymentRefNo.trim() || undefined,
          paymentReceiptName,
          paymentReceiptLocalKey,
          paymentReceiptUrl: gstForm.paymentReceiptUrl.trim() || undefined,
          createdByAccountantName: existingBill?.createdByAccountantName || profile.displayName,
          createdByAccountantRole: existingBill?.createdByAccountantRole || profile.role,
          ...signBlock,
          hoStatus: existingBill?.hoStatus || 'Pending',
          emailSent: existingBill?.emailSent,
          emailedAt: existingBill?.emailedAt,
          emailedBy: existingBill?.emailedBy,
          notes: gstForm.notes.trim() || undefined,
        },
        editingBillId || undefined
      );

      if (!editingBillId && gstForm.salesEntryId) {
        await linkSalesEntryToGstBill(gstForm.salesEntryId, savedId, gstForm.invoiceNo.trim());
      }
      if (!editingBillId && gstForm.raBillId) {
        await linkWoRaBillToGstBill(gstForm.raBillId, savedId, gstForm.invoiceNo.trim());
      }

      setGstModalOpen(false);
      setTab('gst-bills');
      await onRefresh();
      onToast?.(
        editingBillId
          ? `GST Bill ${gstForm.invoiceNo} updated.`
          : `GST Bill ${gstForm.invoiceNo} created${
              signBlock.signingStatus === 'Signed' ? ' & signed by Accountant' : ''
            }.`,
        'success'
      );
    } catch (err) {
      setGstError(err instanceof Error ? err.message : 'Failed to save GST Tax Bill.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // SIGN GST BILL MODAL (Accountant E-Sign OR Own Seal & Sign OR Both)
  // ============================================================================
  const [signingBill, setSigningBill] = useState<GstBillRecord | null>(null);
  const [signMethod, setSignMethod] = useState<'esign' | 'seal_and_sign' | 'both'>('both');
  const [signName, setSignName] = useState('');
  const [signDesig, setSignDesig] = useState('');
  const [signSigMode, setSignSigMode] = useState<'uploaded' | 'drawn' | 'script' | 'none'>('script');
  const [signSigUrl, setSignSigUrl] = useState('');
  const [signSealMode, setSignSealMode] = useState<SignatorySealMode>('default');
  const [signSealUrl, setSignSealUrl] = useState('');
  const [signModalError, setSignModalError] = useState<string | null>(null);

  const openSignBillModal = (bill: GstBillRecord) => {
    setSigningBill(bill);
    setSignModalError(null);
    setSignMethod(myAccountantSig?.defaultSigningMethod || 'both');
    setSignName(myAccountantSig?.accountantName || myAdminSig?.signatoryName || profile.displayName);
    setSignDesig(
      myAccountantSig?.designation ||
        myAdminSig?.signatoryDesignation ||
        (profile.role === 'Director' ? 'Director / Chief Accountant' : profile.role)
    );
    setSignSigMode(
      myAccountantSig?.signatureMode ||
        (myAdminSig?.signatureMode === 'uploaded' ? 'uploaded' : 'script')
    );
    setSignSigUrl(myAccountantSig?.signatureDataUrl || myAdminSig?.signatureDataUrl || '');
    setSignSealMode(myAccountantSig?.sealMode || myAdminSig?.sealMode || 'default');
    setSignSealUrl(myAccountantSig?.sealDataUrl || myAdminSig?.sealDataUrl || '');
  };

  const handleConfirmSignBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signingBill?.id) return;
    setSignModalError(null);
    if (!signName.trim() || !signDesig.trim()) {
      setSignModalError('Signatory name and designation are required.');
      return;
    }
    setBusy(true);
    try {
      const payload = buildAccountantSignFields(signMethod, {
        name: signName.trim(),
        designation: signDesig.trim(),
        signatureMode: signSigMode,
        signatureDataUrl: signSigUrl,
        sealMode: signSealMode,
        sealDataUrl: signSealUrl,
      });
      await signGstBill(signingBill.id, payload);
      setSigningBill(null);
      await onRefresh();
      onToast?.(
        `GST Bill ${signingBill.invoiceNo} signed (${
          signMethod === 'esign'
            ? 'Accountant Digital e-Sign'
            : signMethod === 'seal_and_sign'
            ? 'Accountant Own Seal & Sign'
            : 'Digital e-Sign + Own Seal & Sign'
        }).`,
        'success'
      );
    } catch (err) {
      setSignModalError(err instanceof Error ? err.message : 'Failed to sign GST bill.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // TAB 3: MY ACCOUNTANT SEAL & SIGNATURE STUDIO
  // ============================================================================
  const [accSigForm, setAccSigForm] = useState({
    accountantName: profile.displayName,
    designation: profile.role === 'Director' ? 'Director / Chief Accountant' : 'Accountant',
    membershipOrEmpId: '',
    defaultSigningMethod: 'both' as 'esign' | 'seal_and_sign' | 'both',
    signatureMode: 'script' as 'uploaded' | 'drawn' | 'script' | 'none',
    signatureDataUrl: '',
    sealMode: 'default' as SignatorySealMode,
    sealDataUrl: '',
  });
  const [removeBg, setRemoveBg] = useState(true);
  const [accSigError, setAccSigError] = useState<string | null>(null);
  const padRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    if (myAccountantSig) {
      setAccSigForm({
        accountantName: myAccountantSig.accountantName,
        designation: myAccountantSig.designation,
        membershipOrEmpId: myAccountantSig.membershipOrEmpId || '',
        defaultSigningMethod: myAccountantSig.defaultSigningMethod,
        signatureMode: myAccountantSig.signatureMode,
        signatureDataUrl: myAccountantSig.signatureDataUrl || '',
        sealMode: myAccountantSig.sealMode,
        sealDataUrl: myAccountantSig.sealDataUrl || '',
      });
    }
  }, [myAccountantSig]);

  const handleUploadAccImage = async (
    kind: 'signature' | 'seal',
    file?: File | null,
    target: 'studio' | 'modal' = 'studio'
  ) => {
    if (!file) return;
    try {
      const processed = await processUploadedStampOrSignature(file, {
        maxWidth: kind === 'seal' ? 320 : 420,
        maxHeight: kind === 'seal' ? 320 : 180,
        removeWhiteBg: removeBg,
      });
      if (target === 'studio') {
        if (kind === 'signature') {
          setAccSigForm((f) => ({ ...f, signatureMode: 'uploaded', signatureDataUrl: processed }));
        } else {
          setAccSigForm((f) => ({ ...f, sealMode: 'uploaded', sealDataUrl: processed }));
        }
      } else {
        if (kind === 'signature') {
          setSignSigMode('uploaded');
          setSignSigUrl(processed);
        } else {
          setSignSealMode('uploaded');
          setSignSealUrl(processed);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process uploaded image.';
      if (target === 'studio') setAccSigError(msg);
      else setSignModalError(msg);
    }
  };

  const startPadDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
  };

  const movePadDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = padRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const endPadDraw = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = padRef.current;
    if (!canvas) return;
    setAccSigForm((f) => ({
      ...f,
      signatureMode: 'drawn',
      signatureDataUrl: canvas.toDataURL('image/png'),
    }));
  };

  const clearPad = () => {
    const canvas = padRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setAccSigForm((f) => ({ ...f, signatureDataUrl: '' }));
  };

  const handleSaveAccountantSignatory = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccSigError(null);
    if (!accSigForm.accountantName.trim() || !accSigForm.designation.trim()) {
      setAccSigError('Accountant name and designation are required.');
      return;
    }
    setBusy(true);
    try {
      await saveAccountantSignatoryProfile(uid, {
        accountantName: accSigForm.accountantName.trim(),
        designation: accSigForm.designation.trim(),
        membershipOrEmpId: accSigForm.membershipOrEmpId.trim() || undefined,
        defaultSigningMethod: accSigForm.defaultSigningMethod,
        signatureMode: accSigForm.signatureMode,
        signatureDataUrl: accSigForm.signatureDataUrl || undefined,
        sealMode: accSigForm.sealMode,
        sealDataUrl: accSigForm.sealDataUrl || undefined,
      });
      await onRefresh();
      onToast?.('Saved your personal Accountant Seal & Signature for GST Bills.', 'success');
    } catch (err) {
      setAccSigError(err instanceof Error ? err.message : 'Failed to save Accountant Seal & Sign.');
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // PREVIEW, PRINT PDF & DIRECT GMAIL EMAIL
  // ============================================================================
  const [previewBill, setPreviewBill] = useState<GstBillRecord | null>(null);
  const [emailDraft, setEmailDraft] = useState<EmailComposeDraft | null>(null);

  const handlePrintGstBill = (bill: GstBillRecord) => {
    const html = `<!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${bill.invoiceNo} - GST Tax Invoice</title>
          <style>@page { size: A4 portrait; margin: 10mm; } body { margin: 0; background: #fff; }</style>
        </head>
        <body>${buildGstBillHtml(bill)}</body>
      </html>`;
    printHtmlToPdf(html, `${bill.invoiceNo} - GST Tax Invoice`);
  };

  const openEmailGstBill = (bill: GstBillRecord) => {
    setEmailDraft({
      to: bill.buyerEmail || '',
      subject: `GST Tax Invoice ${bill.invoiceNo} — ${bill.sellerName} (${formatINR(bill.grandTotal)})`,
      note: `Dear ${bill.buyerName},\n\nPlease find attached/below GST Tax Invoice ${bill.invoiceNo} dated ${bill.invoiceDate} for ${formatINR(bill.grandTotal)}.${
        bill.signingStatus === 'Signed'
          ? `\nThis invoice has been verified and signed by ${bill.signedByName} (${bill.signedByDesignation}).`
          : ''
      }`,
      contextLabel: `GST Tax Invoice ${bill.invoiceNo}`,
      previewSummary: `${bill.buyerName} · Grand Total ${formatINR(bill.grandTotal)} · ${
        bill.signingStatus === 'Signed' ? `Signed (${bill.signingMethod})` : 'Unsigned'
      }`,
      buildHtml: (personalNote) => buildGstBillHtml(bill, personalNote),
      onSent: async ({ from, sentAt }) => {
        if (bill.id) {
          await markGstBillEmailed(bill.id, from, sentAt);
          await onRefresh();
        }
      },
    });
  };

  const handleDownloadReceipt = async (localKey?: string, url?: string, fileName?: string) => {
    if (localKey) {
      const stored = await getLocalDocFile(localKey);
      if (stored) {
        const objUrl = URL.createObjectURL(stored.blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = stored.name || fileName || 'payment-receipt.pdf';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(objUrl);
        return;
      }
    }
    if (url) {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  // ============================================================================
  // TABLE COLUMNS
  // ============================================================================
  const salesCols: Column<SalesEntryRecord>[] = [
    {
      key: 'salesNo',
      label: 'Sales No / Date',
      sortValue: (r) => r.salesNo,
      csvValue: (r) => `${r.salesNo} (${r.entryDate})`,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.salesNo}
          </div>
          <div className="text-[11px] text-slate-500">
            {r.entryDate} · {r.saleType}
          </div>
        </div>
      ),
    },
    {
      key: 'customer',
      label: 'Customer & Particulars',
      sortValue: (r) => r.customerName,
      csvValue: (r) => `${r.customerName} — ${r.description}`,
      render: (r) => (
        <div className="max-w-xs">
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.customerName}</div>
          <div className="text-xs text-slate-500 truncate">
            {r.description}
            {r.customerGstin ? ` · GSTIN ${r.customerGstin}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'taxable',
      label: 'Taxable / GST',
      align: 'right',
      sortValue: (r) => r.taxableAmount,
      csvValue: (r) => r.taxableAmount,
      render: (r) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <div>{formatINR(r.taxableAmount)}</div>
          <div className="text-[11px] text-slate-500">
            GST {r.gstRate}% ({formatINR(r.totalGstAmount)})
          </div>
        </div>
      ),
    },
    {
      key: 'grandTotal',
      label: 'Grand Total',
      align: 'right',
      sortValue: (r) => r.grandTotal,
      csvValue: (r) => r.grandTotal,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          {formatINR(r.grandTotal)}
        </span>
      ),
    },
    {
      key: 'payment',
      label: 'Payment / Receipt',
      csvValue: (r) => `${r.paymentStatus}${r.paymentRefNo ? ` (${r.paymentRefNo})` : ''}`,
      render: (r) => (
        <div className="text-xs space-y-0.5">
          <div className={`font-medium ${statusTextClass(r.paymentStatus)}`}>{r.paymentStatus}</div>
          {r.paymentRefNo && <div className="font-mono text-[11px] text-slate-500">{r.paymentRefNo}</div>}
          {(r.paymentReceiptLocalKey || r.paymentReceiptUrl) && (
            <button
              type="button"
              onClick={() =>
                handleDownloadReceipt(
                  r.paymentReceiptLocalKey,
                  r.paymentReceiptUrl,
                  r.paymentReceiptName
                )
              }
              className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:underline cursor-pointer"
            >
              <Download className="w-3 h-3" />
              Receipt
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'hoStatus',
      label: 'HO Approval',
      sortValue: (r) => r.hoStatus,
      csvValue: (r) => r.hoStatus,
      render: (r) => (
        <div className="space-y-1">
          <div className={`text-xs font-medium ${statusTextClass(r.hoStatus)}`}>
            {r.hoStatus === 'Pending' ? 'Pending HO' : r.hoStatus}
          </div>
          {r.id && canHoApprove && r.hoStatus === 'Pending' && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  await updateSalesEntryHoStatus(r.id!, 'Approved');
                  await onRefresh();
                  onToast?.(`Approved Sales Entry ${r.salesNo}.`, 'success');
                }}
                className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Approve
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={async () => {
                  await updateSalesEntryHoStatus(r.id!, 'Rejected');
                  await onRefresh();
                  onToast?.(`Returned Sales Entry ${r.salesNo}.`, 'warning');
                }}
                className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Reject
              </button>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'gstLink',
      label: 'GST Bill',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          {r.gstBillNo ? (
            <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {r.gstBillNo}
            </span>
          ) : canCreateGstBill ? (
            <button
              type="button"
              onClick={() => openNewGstBillModal(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--accent-text)] hover:border-[var(--accent)] cursor-pointer whitespace-nowrap"
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Create GST Bill
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">Accountant only</span>
          )}
          {r.hoStatus !== 'Approved' && (
            <button
              type="button"
              onClick={() => openEditSalesModal(r)}
              className="px-2 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Edit
            </button>
          )}
          {r.id && (canHoApprove || r.ownerId === uid) && r.hoStatus !== 'Approved' && (
            <button
              type="button"
              aria-label="Delete sales entry"
              onClick={async () => {
                await deleteRecord('salesEntries', r.id!);
                await onRefresh();
              }}
              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const gstCols: Column<GstBillRecord>[] = [
    {
      key: 'invoiceNo',
      label: 'GST Invoice No / Date',
      sortValue: (r) => r.invoiceNo,
      csvValue: (r) => `${r.invoiceNo} (${r.invoiceDate})`,
      render: (r) => (
        <div>
          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
            {r.invoiceNo}
          </div>
          <div className="text-[11px] text-slate-500">
            {r.invoiceDate}
            {r.raBillNo ? ` · ${r.raBillNo}` : ''}
            {r.workOrderRef ? ` · WO ${r.workOrderRef}` : r.projectCode ? ` · ${r.projectCode}` : ''}
            {r.salesNo ? ` · Ref ${r.salesNo}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'buyer',
      label: 'Buyer & GSTIN',
      sortValue: (r) => r.buyerName,
      csvValue: (r) => `${r.buyerName} (${r.buyerGstin || 'Unregistered'})`,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.buyerName}</div>
          <div className="text-[11px] font-mono text-slate-500">
            {r.buyerGstin || 'Unregistered'} · {r.supplyType === 'Inter-State (IGST)' ? 'IGST' : 'CGST+SGST'}
          </div>
        </div>
      ),
    },
    {
      key: 'tax',
      label: 'Taxable / GST',
      align: 'right',
      sortValue: (r) => r.taxableAmount,
      csvValue: (r) => `${r.taxableAmount} + GST ${r.totalGstAmount}`,
      render: (r) => (
        <div className="text-right font-mono text-xs tabular-nums">
          <div>{formatINR(r.taxableAmount)}</div>
          <div className="text-[11px] text-slate-500">GST {formatINR(r.totalGstAmount)}</div>
        </div>
      ),
    },
    {
      key: 'total',
      label: 'Invoice Total',
      align: 'right',
      sortValue: (r) => r.grandTotal,
      csvValue: (r) => r.grandTotal,
      render: (r) => (
        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
          {formatINR(r.grandTotal)}
        </span>
      ),
    },
    {
      key: 'accountantSign',
      label: 'Accountant E-Sign / Seal',
      sortValue: (r) => r.signingStatus,
      csvValue: (r) =>
        r.signingStatus === 'Signed'
          ? `Signed by ${r.signedByName} (${r.signingMethod})`
          : 'Unsigned',
      render: (r) =>
        r.signingStatus === 'Signed' ? (
          <div className="text-xs space-y-0.5">
            <div className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              {r.signingMethod === 'esign'
                ? 'Digital e-Signed'
                : r.signingMethod === 'seal_and_sign'
                ? 'Own Seal & Sign'
                : 'e-Sign + Seal & Sign'}
            </div>
            <div className="text-[11px] text-slate-500">
              {r.signedByName}
              {r.eSignCertId ? ` · ${r.eSignCertId.slice(-8)}` : ''}
            </div>
          </div>
        ) : (
          <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Unsigned</span>
        ),
    },
    {
      key: 'ho',
      label: 'HO Approval',
      sortValue: (r) => r.hoStatus,
      csvValue: (r) => r.hoStatus,
      render: (r) => (
        <div className="space-y-1">
          <div className={`text-xs font-medium ${statusTextClass(r.hoStatus)}`}>
            {r.hoStatus === 'Pending' ? 'Pending HO' : r.hoStatus}
          </div>
          {r.id && canHoApprove && r.hoStatus === 'Pending' && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={async () => {
                  await updateGstBillHoStatus(r.id!, 'Approved');
                  await onRefresh();
                  onToast?.(`HO Approved GST Bill ${r.invoiceNo}.`, 'success');
                }}
                className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Approve
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={async () => {
                  await updateGstBillHoStatus(r.id!, 'Rejected');
                  await onRefresh();
                }}
                className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Reject
              </button>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          {canSignGstBill && (
            <button
              type="button"
              onClick={() => openSignBillModal(r)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap"
            >
              <Stamp className="w-3.5 h-3.5" />
              {r.signingStatus === 'Signed' ? 'Re-Sign' : 'E-Sign / Seal'}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPreviewBill(r)}
            title="Preview GST Tax Invoice"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handlePrintGstBill(r)}
            title="Export PDF / Print GST Bill"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openEmailGstBill(r)}
            title="Email GST Bill via My Gmail"
            className="p-1.5 rounded-lg text-[var(--accent-text)] hover:bg-[var(--accent-soft)] dark:hover:bg-[var(--accent-soft-dark)] cursor-pointer"
          >
            <Mail className="w-3.5 h-3.5" />
          </button>
          {canCreateGstBill && (
            <button
              type="button"
              onClick={() => openEditGstBillModal(r)}
              className="px-2 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              Edit
            </button>
          )}
          {r.id && canCreateGstBill && r.signingStatus === 'Unsigned' && (
            <button
              type="button"
              aria-label="Delete GST bill"
              onClick={async () => {
                await deleteRecord('gstBills', r.id!);
                await onRefresh();
              }}
              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & KPI Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Sales Entry &amp; Accountant GST Billing
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Record sales entries, generate GST Tax Invoices exclusively via Accountants, and authenticate with Digital e-Sign or Accountant&apos;s own Seal &amp; Signature.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreateSales && (
            <button type="button" onClick={openNewSalesModal} className={btnSecondaryClass}>
              <Plus className="w-4 h-4" />
              New Sales Entry
            </button>
          )}
          {canCreateGstBill ? (
            <button type="button" onClick={() => openNewGstBillModal()} className={btnPrimaryClass}>
              <ReceiptText className="w-4 h-4" />
              Create GST Bill
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
              <Lock className="w-3.5 h-3.5" />
              GST Bill creation restricted to Accountant role
            </span>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Total Sales Entries ({filteredSales.length})</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums">
            {formatINR(kpis.totalSalesVal, true)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">GST Tax Bills ({filteredGstBills.length})</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]">
            {formatINR(kpis.totalGstBilled, true)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Output GST Liability</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums">
            {formatINR(kpis.totalOutputGst, true)}
          </div>
        </div>
        <div className={`${cardClass} p-4`}>
          <div className="text-xs text-slate-500">Accountant E-Signed / Sealed</div>
          <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {kpis.signedBills}
            <span className="text-xs font-normal text-slate-500 ml-1.5">
              / {filteredGstBills.length} ({kpis.unsignedBills} pending)
            </span>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--app-border)] pb-2">
        {(
          [
            ['sales', `Sales Entry Register (${filteredSales.length})`, FileSpreadsheet],
            ['gst-bills', `GST Tax Bills — Accountant (${filteredGstBills.length})`, ReceiptText],
            ['accountant-seal', 'My Accountant Seal & Sign', Stamp],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              tab === id
                ? 'bg-[var(--accent)] text-[var(--accent-contrast)] shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[var(--app-surface-muted)]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: SALES ENTRY REGISTER */}
      {tab === 'sales' && (
        <DataTable
          rows={filteredSales}
          columns={salesCols}
          loading={data.loading}
          searchPlaceholder="Search sales no., customer, GSTIN, project, WO…"
          searchText={(r) =>
            `${r.salesNo} ${r.customerName} ${r.customerGstin || ''} ${r.description} ${r.projectCode || ''} ${r.saleType}`
          }
          exportName="singo-sales-entries"
          emptyTitle="No sales entries recorded yet"
          emptyDescription="Log contract sales, material supply, equipment hire, or services. Accountants can convert any Sales Entry into a signed GST Tax Invoice."
        />
      )}

      {/* TAB 2: ACCOUNTANT GST TAX BILLS */}
      {tab === 'gst-bills' && (
        <div className="space-y-4">
          <div className={`${cardClass} px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300`}>
            <span className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
              <span>
                <strong className="text-slate-900 dark:text-slate-100">Accountant GST Governance:</strong>{' '}
                GST Tax Invoices can only be created and signed by users assigned the <strong>Accountant</strong> or <strong>Finance / Accounts</strong> role (or authorized via the RBAC Matrix). Sign using Digital e-Sign, your own Seal &amp; Signature, or both.
              </span>
            </span>
            {canSignGstBill && (
              <button
                type="button"
                onClick={() => setTab('accountant-seal')}
                className="text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
              >
                Configure My Seal &amp; Sign →
              </button>
            )}
          </div>

          <DataTable
            rows={filteredGstBills}
            columns={gstCols}
            loading={data.loading}
            searchPlaceholder="Search GST invoice no., buyer, GSTIN, project, cert ID…"
            searchText={(r) =>
              `${r.invoiceNo} ${r.buyerName} ${r.buyerGstin || ''} ${r.projectCode || ''} ${r.signedByName || ''} ${r.eSignCertId || ''}`
            }
            exportName="singo-gst-tax-bills"
            emptyTitle="No GST Tax Bills created yet"
            emptyDescription="Accountants can create fresh GST bills or convert approved Sales Entries into e-Signed / Sealed GST Tax Invoices."
          />
        </div>
      )}

      {/* TAB 3: MY ACCOUNTANT SEAL & SIGNATURE STUDIO */}
      {tab === 'accountant-seal' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className={`${cardClass} p-5 xl:col-span-7 space-y-4`}>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Accountant Personal Seal &amp; Signature Setup
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configure your own signature (upload, draw on pad, or script) and personal/accounts seal to authenticate GST Tax Bills alongside or instead of Digital e-Sign.
              </p>
            </div>

            {!isAccountant && !canSignGstBill ? (
              <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                Only users with the Accountant / Finance &amp; Accounts role (or GST Sign permission in RBAC Matrix) can save an Accountant GST Seal &amp; Signature.
              </div>
            ) : (
              <form onSubmit={handleSaveAccountantSignatory} className="space-y-4">
                {accSigError && (
                  <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {accSigError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label="Accountant Name" required>
                    <input
                      required
                      value={accSigForm.accountantName}
                      onChange={(e) =>
                        setAccSigForm((f) => ({ ...f, accountantName: e.target.value }))
                      }
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Designation" required>
                    <input
                      required
                      value={accSigForm.designation}
                      onChange={(e) =>
                        setAccSigForm((f) => ({ ...f, designation: e.target.value }))
                      }
                      placeholder="Senior Accountant / Accounts Officer"
                      className={inputClass}
                    />
                  </Field>
                  <Field label="Emp / Reg / ICAI ID">
                    <input
                      value={accSigForm.membershipOrEmpId}
                      onChange={(e) =>
                        setAccSigForm((f) => ({ ...f, membershipOrEmpId: e.target.value }))
                      }
                      placeholder="Optional"
                      className={inputClass}
                    />
                  </Field>
                </div>

                <Field label="Default GST Bill Signing Method">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        ['esign', 'Digital e-Sign Only', 'Verified certificate & IST timestamp'],
                        ['seal_and_sign', 'Own Seal & Signature', 'Uses your uploaded/drawn sign & seal'],
                        ['both', 'e-Sign + Own Seal & Sign', 'Full dual authentication on GST bills'],
                      ] as const
                    ).map(([mode, title, desc]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          setAccSigForm((f) => ({ ...f, defaultSigningMethod: mode }))
                        }
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          accSigForm.defaultSigningMethod === mode
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 dark:bg-[var(--accent-soft-dark)]/40'
                            : 'border-[var(--app-border)] hover:border-slate-400'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {title}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{desc}</div>
                      </button>
                    ))}
                  </div>
                </Field>

                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--app-surface-muted)]/60 border border-[var(--app-border)]">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Auto-remove white paper background on uploaded signature/seal
                  </span>
                  <input
                    type="checkbox"
                    checked={removeBg}
                    onChange={(e) => setRemoveBg(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                </div>

                {/* Personal Signature Section */}
                <div className="p-4 rounded-xl border border-[var(--app-border)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      1. Accountant&apos;s Own Signature
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['uploaded', 'drawn', 'script', 'none'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setAccSigForm((f) => ({ ...f, signatureMode: m }))}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border cursor-pointer capitalize ${
                            accSigForm.signatureMode === m
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'border-[var(--app-border)] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {m === 'drawn' ? 'Draw Pad' : m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {accSigForm.signatureMode === 'uploaded' && (
                    <label className="flex items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[var(--accent)] cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                      <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                      Upload Signature Image (PNG / JPG)
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleUploadAccImage('signature', e.target.files?.[0], 'studio')
                        }
                      />
                    </label>
                  )}

                  {accSigForm.signatureMode === 'drawn' && (
                    <div className="space-y-2">
                      <div className="relative rounded-xl border border-slate-300 dark:border-slate-700 bg-white overflow-hidden">
                        <canvas
                          ref={padRef}
                          width={460}
                          height={130}
                          onPointerDown={startPadDraw}
                          onPointerMove={movePadDraw}
                          onPointerUp={endPadDraw}
                          onPointerLeave={endPadDraw}
                          className="w-full h-32 touch-none cursor-crosshair"
                        />
                        <button
                          type="button"
                          onClick={clearPad}
                          className="absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <Eraser className="w-3 h-3" />
                          Clear
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Draw your signature above with mouse, stylus, or finger.
                      </p>
                    </div>
                  )}
                </div>

                {/* Personal / Accounts Seal Section */}
                <div className="p-4 rounded-xl border border-[var(--app-border)] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      2. Accountant&apos;s Seal / Rubber Stamp
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['default', 'uploaded', 'none'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setAccSigForm((f) => ({ ...f, sealMode: m }))}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border cursor-pointer capitalize ${
                            accSigForm.sealMode === m
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                              : 'border-[var(--app-border)] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {m === 'default' ? 'Default Accounts Seal' : m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {accSigForm.sealMode === 'uploaded' && (
                    <label className="flex items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[var(--accent)] cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                      <Upload className="w-4 h-4 text-[var(--accent-text)]" />
                      Upload Personal / Accounts Seal Image (PNG / JPG)
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadAccImage('seal', e.target.files?.[0], 'studio')}
                      />
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {myAccountantSig ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await deleteAccountantSignatoryProfile(uid);
                          await onRefresh();
                          onToast?.('Cleared saved Accountant Seal & Sign preset.', 'info');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="text-xs text-rose-600 hover:underline cursor-pointer"
                    >
                      Remove saved preset
                    </button>
                  ) : (
                    <span />
                  )}
                  <button type="submit" disabled={busy} className={btnPrimaryClass}>
                    <Save className="w-4 h-4" />
                    {busy ? 'Saving…' : 'Save My Seal & Sign'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Live Preview Card */}
          <div className={`${cardClass} p-5 xl:col-span-5 space-y-4`}>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Live GST Bill Signatory Stamp Preview
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preview of how your E-Sign and/or Seal &amp; Signature will appear on every signed GST Tax Invoice.
              </p>
            </div>

            <div className="p-5 rounded-xl bg-white text-slate-900 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-end justify-end gap-4">
                {(accSigForm.defaultSigningMethod === 'seal_and_sign' ||
                  accSigForm.defaultSigningMethod === 'both') &&
                  accSigForm.sealMode === 'uploaded' &&
                  accSigForm.sealDataUrl && (
                    <img
                      src={accSigForm.sealDataUrl}
                      alt="Uploaded Seal"
                      className="w-20 h-20 object-contain"
                    />
                  )}
                {(accSigForm.defaultSigningMethod === 'seal_and_sign' ||
                  accSigForm.defaultSigningMethod === 'both') &&
                  accSigForm.sealMode === 'default' && (
                    <div className="w-20 h-20 rounded-full border-2 border-indigo-800 flex flex-col items-center justify-center text-center text-[9px] font-bold text-indigo-800 p-1">
                      <span>SINGO ERP</span>
                      <span>ACCOUNTS</span>
                      <span className="text-[7px] font-semibold">GST SEAL</span>
                    </div>
                  )}

                <div className="text-right space-y-1.5">
                  {(accSigForm.defaultSigningMethod === 'seal_and_sign' ||
                    accSigForm.defaultSigningMethod === 'both') &&
                    (accSigForm.signatureMode === 'uploaded' ||
                      accSigForm.signatureMode === 'drawn') &&
                    accSigForm.signatureDataUrl && (
                      <img
                        src={accSigForm.signatureDataUrl}
                        alt="Signature"
                        className="h-12 max-w-[160px] object-contain ml-auto"
                      />
                    )}
                  {(accSigForm.defaultSigningMethod === 'seal_and_sign' ||
                    accSigForm.defaultSigningMethod === 'both') &&
                    accSigForm.signatureMode === 'script' && (
                      <div className="font-serif italic text-xl text-indigo-900">
                        {accSigForm.accountantName}
                      </div>
                    )}

                  {(accSigForm.defaultSigningMethod === 'esign' ||
                    accSigForm.defaultSigningMethod === 'both') && (
                    <div className="inline-block text-left rounded-lg border border-emerald-600 bg-emerald-50 px-3 py-2 text-[10px] text-emerald-900">
                      <div className="flex items-center gap-1 font-bold text-emerald-800">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        DIGITALLY e-SIGNED BY ACCOUNTANT
                      </div>
                      <div className="mt-0.5">
                        Signer: <strong>{accSigForm.accountantName}</strong>
                      </div>
                      <div className="font-mono">Cert: ESIGN-SEIPL-PREVIEW</div>
                      <div>{formatIstNow()}</div>
                    </div>
                  )}

                  <div>
                    <div className="text-xs font-bold text-slate-900">{accSigForm.accountantName}</div>
                    <div className="text-[11px] text-slate-600">
                      {accSigForm.designation}
                      {accSigForm.membershipOrEmpId ? ` · ${accSigForm.membershipOrEmpId}` : ''}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      For {defaultCompany?.name || 'Singo Engineering India Pvt Ltd'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          MODAL 1: CREATE / EDIT SALES ENTRY
      ======================================================================== */}
      <Modal
        open={salesModalOpen}
        onClose={() => setSalesModalOpen(false)}
        title={editingSaleId ? 'Edit Sales Entry' : 'New Sales Entry'}
        subtitle="Record client sales with automatic GST breakup and mandatory payment receipt when paid."
        wide
      >
        <form onSubmit={submitSalesEntry} className="space-y-4">
          {salesError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {salesError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Sales Entry No." required>
              <input
                required
                value={salesForm.salesNo}
                onChange={(e) => setSalesForm({ ...salesForm, salesNo: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Entry Date" required>
              <input
                type="date"
                required
                value={salesForm.entryDate}
                onChange={(e) => setSalesForm({ ...salesForm, entryDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Sale Category" required>
              <select
                value={salesForm.saleType}
                onChange={(e) =>
                  setSalesForm({ ...salesForm, saleType: e.target.value as SaleCategory })
                }
                className={inputClass}
              >
                {SALE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Customer / Client Name" required className="sm:col-span-2">
              <input
                required
                value={salesForm.customerName}
                onChange={(e) => setSalesForm({ ...salesForm, customerName: e.target.value })}
                placeholder="e.g., Executive Engineer, PWD Assam / Private Client Ltd"
                className={inputClass}
              />
            </Field>
            <Field label="Sector" required>
              <select
                value={salesForm.sector}
                onChange={(e) => setSalesForm({ ...salesForm, sector: e.target.value as Sector })}
                className={inputClass}
              >
                <option value="GOV">Government (GOV)</option>
                <option value="PRIVATE">Private (PRIVATE)</option>
              </select>
            </Field>

            <Field label="Customer GSTIN">
              <input
                value={salesForm.customerGstin}
                onChange={(e) =>
                  setSalesForm({ ...salesForm, customerGstin: e.target.value.toUpperCase() })
                }
                placeholder="18AAAAA0000A1Z5"
                className={inputClass}
              />
            </Field>
            <Field label="Customer State">
              <select
                value={salesForm.customerState}
                onChange={(e) => setSalesForm({ ...salesForm, customerState: e.target.value })}
                className={inputClass}
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Customer Email">
              <input
                type="email"
                value={salesForm.customerEmail}
                onChange={(e) => setSalesForm({ ...salesForm, customerEmail: e.target.value })}
                placeholder="billing@client.com"
                className={inputClass}
              />
            </Field>

            <Field label="Project Code">
              <input
                list="sales-project-list"
                value={salesForm.projectCode}
                onChange={(e) => setSalesForm({ ...salesForm, projectCode: e.target.value })}
                className={inputClass}
              />
              <datalist id="sales-project-list">
                {data.projects.map((p) => (
                  <option key={p.projectCode} value={p.projectCode}>
                    {p.name}
                  </option>
                ))}
              </datalist>
            </Field>
            <Field label="Work Order / PO Ref">
              <input
                value={salesForm.workOrderRef}
                onChange={(e) => setSalesForm({ ...salesForm, workOrderRef: e.target.value })}
                placeholder="WO/2026/045"
                className={inputClass}
              />
            </Field>
            <Field label="HSN / SAC Code">
              <input
                value={salesForm.hsnSacCode}
                onChange={(e) => setSalesForm({ ...salesForm, hsnSacCode: e.target.value })}
                placeholder="9954"
                className={inputClass}
              />
            </Field>

            <Field label="Item / Work Description" required className="sm:col-span-3">
              <input
                required
                value={salesForm.description}
                onChange={(e) => setSalesForm({ ...salesForm, description: e.target.value })}
                placeholder="e.g., Construction of RCC Building / Supply of Aggregates"
                className={inputClass}
              />
            </Field>

            <Field label="Quantity" required>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={salesForm.quantity}
                onChange={(e) => setSalesForm({ ...salesForm, quantity: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>
            <Field label="Unit" required>
              <input
                required
                value={salesForm.unit}
                onChange={(e) => setSalesForm({ ...salesForm, unit: e.target.value })}
                placeholder="Job / Cum / MT / Nos"
                className={inputClass}
              />
            </Field>
            <Field label="Rate (₹)" required>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={salesForm.rate}
                onChange={(e) => setSalesForm({ ...salesForm, rate: Number(e.target.value) })}
                className={inputClass}
              />
            </Field>

            <Field label="GST Supply Type" required className="sm:col-span-2">
              <select
                value={salesForm.supplyType}
                onChange={(e) =>
                  setSalesForm({ ...salesForm, supplyType: e.target.value as GstSupplyType })
                }
                className={inputClass}
              >
                <option value="Intra-State (CGST + SGST)">Intra-State (CGST + SGST)</option>
                <option value="Inter-State (IGST)">Inter-State (IGST)</option>
              </select>
            </Field>
            <Field label="GST Rate (%)" required>
              <select
                value={salesForm.gstRate}
                onChange={(e) => setSalesForm({ ...salesForm, gstRate: Number(e.target.value) })}
                className={inputClass}
              >
                {GST_RATES.map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {/* Live Tax Summary */}
          <div className="p-3.5 rounded-xl bg-[var(--app-surface-muted)]/60 border border-[var(--app-border)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <div className="font-sans text-slate-500">Taxable Value</div>
              <div className="font-semibold">{formatINR(salesCalc.taxableAmount)}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">
                {salesForm.supplyType === 'Inter-State (IGST)' ? 'IGST' : 'CGST + SGST'}
              </div>
              <div className="font-semibold">
                {salesForm.supplyType === 'Inter-State (IGST)'
                  ? formatINR(salesCalc.igstAmount)
                  : `${formatINR(salesCalc.cgstAmount)} + ${formatINR(salesCalc.sgstAmount)}`}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Total GST</div>
              <div className="font-semibold">{formatINR(salesCalc.totalGstAmount)}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Grand Total</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400">
                {formatINR(salesCalc.grandTotal)}
              </div>
            </div>
          </div>

          {/* Payment Proof Section */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Payment Status">
              <select
                value={salesForm.paymentStatus}
                onChange={(e) =>
                  setSalesForm({
                    ...salesForm,
                    paymentStatus: e.target.value as SalesEntryRecord['paymentStatus'],
                  })
                }
                className={inputClass}
              >
                <option value="Unpaid">Unpaid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Paid">Paid</option>
              </select>
            </Field>
            {salesForm.paymentStatus !== 'Unpaid' && (
              <>
                <Field label="Payment Mode" required>
                  <select
                    value={salesForm.paymentMode}
                    onChange={(e) =>
                      setSalesForm({ ...salesForm, paymentMode: e.target.value as PaymentMode })
                    }
                    className={inputClass}
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Payment Ref / UTR No." required>
                  <input
                    required
                    value={salesForm.paymentRefNo}
                    onChange={(e) => setSalesForm({ ...salesForm, paymentRefNo: e.target.value })}
                    placeholder="UTR / Cheque / UPI Ref"
                    className={inputClass}
                  />
                </Field>
                <Field label="Upload Payment Receipt" required className="sm:col-span-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setSalesReceiptFile(e.target.files?.[0] || null)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Or Receipt Link">
                  <input
                    value={salesForm.paymentReceiptUrl}
                    onChange={(e) =>
                      setSalesForm({ ...salesForm, paymentReceiptUrl: e.target.value })
                    }
                    placeholder="https://…"
                    className={inputClass}
                  />
                </Field>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSalesModalOpen(false)}
              className={btnSecondaryClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : editingSaleId ? 'Update Sales Entry' : 'Save Sales Entry'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================
          MODAL 2: ACCOUNTANT GST TAX INVOICE BUILDER
      ======================================================================== */}
      <Modal
        open={gstModalOpen}
        onClose={() => setGstModalOpen(false)}
        title={editingBillId ? 'Edit GST Tax Invoice (Accountant)' : 'Create GST Tax Invoice (Accountant)'}
        subtitle="Authorized Accountant GST billing — optionally link a Registered Work Order / BOQ / RA Bill or create a standalone tax invoice."
        extraWide
      >
        <form onSubmit={submitGstBill} className="space-y-4">
          {gstError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {gstError}
            </div>
          )}

          {/* Optional Registered Work Order / BOQ / RA Bill Loader */}
          <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/55 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-[var(--accent)]" />
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Link Registered Work Order / Contract <span className="font-normal text-slate-500">(Optional)</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Leave blank for a standalone GST invoice, or pick a registered WO to pull client details, WO BOQ lines, or a verified RA Bill.
                  </div>
                </div>
              </div>
              {gstForm.projectId && (
                <button
                  type="button"
                  onClick={() => handleSelectOptionalWo('')}
                  className="text-[11px] font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Clear WO Link
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Registered Work Order (Optional)
                </label>
                <select
                  value={gstForm.projectId}
                  onChange={(e) => handleSelectOptionalWo(e.target.value)}
                  className={inputClass}
                >
                  <option value="">— Standalone GST Invoice (No WO linked) —</option>
                  {data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectCode} · {p.name} ({p.loaRef || p.client})
                    </option>
                  ))}
                </select>
              </div>

              {gstForm.projectId && (
                <>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Load from WO RA Bill (Optional)
                    </label>
                    <select
                      value={gstForm.raBillId}
                      onChange={(e) => {
                        if (e.target.value) {
                          handleLoadItemsFromWoRaBill(e.target.value);
                        } else {
                          setGstForm((f) => ({ ...f, raBillId: '', raBillNo: '' }));
                        }
                      }}
                      className={inputClass}
                    >
                      <option value="">— Pick RA Bill to import lines —</option>
                      {data.woRaBills
                        .filter((b) => b.projectId === gstForm.projectId && b.hoStatus !== 'Rejected')
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.raBillNo} ({b.billDate} · {formatINR(b.currentGrossAmount, true)})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleLoadItemsFromWoBoq}
                      className={`${btnSecondaryClass} w-full justify-center !py-2 text-xs`}
                    >
                      Load WO BOQ
                    </button>
                  </div>
                </>
              )}
            </div>

            {gstForm.projectId && (
              <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                Linked WO: <strong>{gstForm.workOrderRef || gstForm.projectCode}</strong>
                {gstForm.boqRevisionNo !== undefined ? ` · BOQ Rev ${gstForm.boqRevisionNo}` : ''}
                {gstForm.raBillNo ? ` · RA Bill ${gstForm.raBillNo}` : ''}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="GST Invoice No." required>
              <input
                required
                value={gstForm.invoiceNo}
                onChange={(e) => setGstForm({ ...gstForm, invoiceNo: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Invoice Date" required>
              <input
                type="date"
                required
                value={gstForm.invoiceDate}
                onChange={(e) => setGstForm({ ...gstForm, invoiceDate: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Due Date">
              <input
                type="date"
                value={gstForm.dueDate}
                onChange={(e) => setGstForm({ ...gstForm, dueDate: e.target.value })}
                className={inputClass}
              />
            </Field>

            <Field label="Seller Entity Name" required className="sm:col-span-2">
              <input
                required
                value={gstForm.sellerName}
                onChange={(e) => setGstForm({ ...gstForm, sellerName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Seller GSTIN" required>
              <input
                required
                value={gstForm.sellerGstin}
                onChange={(e) =>
                  setGstForm({ ...gstForm, sellerGstin: e.target.value.toUpperCase() })
                }
                className={inputClass}
              />
            </Field>

            <Field label="Buyer / Recipient Name" required className="sm:col-span-2">
              <input
                required
                value={gstForm.buyerName}
                onChange={(e) => setGstForm({ ...gstForm, buyerName: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Buyer GSTIN">
              <input
                value={gstForm.buyerGstin}
                onChange={(e) =>
                  setGstForm({ ...gstForm, buyerGstin: e.target.value.toUpperCase() })
                }
                placeholder="18AAAAA0000A1Z5"
                className={inputClass}
              />
            </Field>

            <Field label="Buyer Email (for Gmail delivery)">
              <input
                type="email"
                value={gstForm.buyerEmail}
                onChange={(e) => setGstForm({ ...gstForm, buyerEmail: e.target.value })}
                placeholder="accounts@client.in"
                className={inputClass}
              />
            </Field>
            <Field label="Place of Supply / Buyer State">
              <select
                value={gstForm.buyerState}
                onChange={(e) =>
                  setGstForm({
                    ...gstForm,
                    buyerState: e.target.value,
                    placeOfSupply: e.target.value,
                  })
                }
                className={inputClass}
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Supply Tax Type" required>
              <select
                value={gstForm.supplyType}
                onChange={(e) =>
                  setGstForm({ ...gstForm, supplyType: e.target.value as GstSupplyType })
                }
                className={inputClass}
              >
                <option value="Intra-State (CGST + SGST)">Intra-State (CGST + SGST)</option>
                <option value="Inter-State (IGST)">Inter-State (IGST)</option>
              </select>
            </Field>

            <Field label="Buyer Billing Address" className="sm:col-span-2">
              <input
                value={gstForm.buyerAddress}
                onChange={(e) => setGstForm({ ...gstForm, buyerAddress: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="e-Way Bill No.">
              <input
                value={gstForm.ewayBillNo}
                onChange={(e) => setGstForm({ ...gstForm, ewayBillNo: e.target.value })}
                placeholder="Optional"
                className={inputClass}
              />
            </Field>
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Invoice Line Items ({gstForm.items.length}/40)
              </span>
              {gstForm.items.length < 40 && (
                <button
                  type="button"
                  onClick={() =>
                    setGstForm((f) => ({ ...f, items: [...f.items, createEmptyLineItem()] }))
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Line Item
                </button>
              )}
            </div>

            <div className="space-y-2">
              {gstForm.items.map((item, idx) => {
                const calc = recalcLineItem(item);
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 p-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40 items-end"
                  >
                    <div className="col-span-12 sm:col-span-4">
                      <label className="text-[10px] text-slate-500">Description</label>
                      <input
                        required
                        value={item.description}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        placeholder="Goods / Service description"
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="text-[10px] text-slate-500">HSN/SAC</label>
                      <input
                        value={item.hsnSac}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], hsnSac: e.target.value };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-1">
                      <label className="text-[10px] text-slate-500">Qty</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={item.quantity}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-1">
                      <label className="text-[10px] text-slate-500">Unit</label>
                      <input
                        value={item.unit}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], unit: e.target.value };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-5 sm:col-span-2">
                      <label className="text-[10px] text-slate-500">Rate (₹)</label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={item.rate}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], rate: Number(e.target.value) };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        className={inputClass}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-1">
                      <label className="text-[10px] text-slate-500">GST%</label>
                      <select
                        value={item.gstRate}
                        onChange={(e) => {
                          const next = [...gstForm.items];
                          next[idx] = { ...next[idx], gstRate: Number(e.target.value) };
                          setGstForm({ ...gstForm, items: next });
                        }}
                        className={inputClass}
                      >
                        {GST_RATES.map((r) => (
                          <option key={r} value={r}>
                            {r}%
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-3 sm:col-span-1 flex items-center justify-end gap-1 pb-1.5">
                      <span className="font-mono text-[11px] font-semibold truncate">
                        {formatINR(calc.lineTotal, true)}
                      </span>
                      {gstForm.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setGstForm((f) => ({
                              ...f,
                              items: f.items.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Totals Box */}
          <div className="p-3.5 rounded-xl bg-[var(--app-surface-muted)]/60 border border-[var(--app-border)] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
            <div>
              <div className="font-sans text-slate-500">Taxable Value</div>
              <div className="font-semibold">{formatINR(gstTotals.taxableAmount)}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">
                {gstForm.supplyType === 'Inter-State (IGST)' ? 'IGST' : 'CGST + SGST'}
              </div>
              <div className="font-semibold">
                {gstForm.supplyType === 'Inter-State (IGST)'
                  ? formatINR(gstTotals.igstAmount)
                  : `${formatINR(gstTotals.cgstAmount)} + ${formatINR(gstTotals.sgstAmount)}`}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Round Off</div>
              <div className="font-semibold">
                {gstTotals.roundOff >= 0 ? '+' : ''}
                {gstTotals.roundOff.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Grand Total</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-400">
                {formatINR(gstTotals.grandTotal)}
              </div>
            </div>
          </div>

          {/* Instant Accountant E-Sign / Seal & Sign Option on Creation */}
          {!editingBillId && canSignGstBill && (
            <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/25 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={gstForm.signNowOnSave}
                  onChange={(e) => setGstForm({ ...gstForm, signNowOnSave: e.target.checked })}
                  className="rounded border-emerald-400"
                />
                Sign this GST Bill immediately as Accountant ({profile.displayName})
              </label>
              {gstForm.signNowOnSave && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['esign', 'Digital e-Sign Only'],
                      ['seal_and_sign', 'Own Seal & Signature'],
                      ['both', 'Digital e-Sign + Own Seal & Sign'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setGstForm({ ...gstForm, signMethodOnSave: m })}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                        gstForm.signMethodOnSave === m
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Payment Receipt Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Payment Status">
              <select
                value={gstForm.paymentStatus}
                onChange={(e) =>
                  setGstForm({
                    ...gstForm,
                    paymentStatus: e.target.value as GstBillRecord['paymentStatus'],
                  })
                }
                className={inputClass}
              >
                <option value="Unpaid">Unpaid</option>
                <option value="Partially Paid">Partially Paid</option>
                <option value="Paid">Paid</option>
              </select>
            </Field>
            {gstForm.paymentStatus !== 'Unpaid' && (
              <>
                <Field label="Payment Mode" required>
                  <select
                    value={gstForm.paymentMode}
                    onChange={(e) =>
                      setGstForm({ ...gstForm, paymentMode: e.target.value as PaymentMode })
                    }
                    className={inputClass}
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Payment Ref / UTR No." required>
                  <input
                    required
                    value={gstForm.paymentRefNo}
                    onChange={(e) => setGstForm({ ...gstForm, paymentRefNo: e.target.value })}
                    className={inputClass}
                  />
                </Field>
                <Field label="Upload Payment Receipt" required className="sm:col-span-2">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => setGstReceiptFile(e.target.files?.[0] || null)}
                    className={inputClass}
                  />
                </Field>
                <Field label="Or Receipt Link">
                  <input
                    value={gstForm.paymentReceiptUrl}
                    onChange={(e) => setGstForm({ ...gstForm, paymentReceiptUrl: e.target.value })}
                    className={inputClass}
                  />
                </Field>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setGstModalOpen(false)}
              className={btnSecondaryClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy ? 'Saving…' : editingBillId ? 'Update GST Bill' : 'Create GST Tax Bill'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================
          MODAL 3: ACCOUNTANT E-SIGN / OWN SEAL & SIGNATURE MODAL
      ======================================================================== */}
      <Modal
        open={Boolean(signingBill)}
        onClose={() => setSigningBill(null)}
        title={signingBill ? `Sign GST Bill · ${signingBill.invoiceNo}` : 'Sign GST Bill'}
        subtitle="Authenticate this GST Tax Invoice with Accountant Digital e-Sign, your own Seal & Signature, or both."
        wide
      >
        {signingBill && (
          <form onSubmit={handleConfirmSignBill} className="space-y-4">
            {signModalError && (
              <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                {signModalError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  ['esign', 'Accountant Digital e-Sign', 'Applies digital e-Sign certificate & IST timestamp'],
                  ['seal_and_sign', 'Own Seal & Signature', 'Applies your own uploaded/script signature & seal'],
                  ['both', 'e-Sign + Own Seal & Sign', 'Combines Digital e-Sign badge with your own Seal & Sign'],
                ] as const
              ).map(([mode, title, desc]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSignMethod(mode)}
                  className={`p-3 rounded-xl border text-left cursor-pointer ${
                    signMethod === mode
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 dark:bg-[var(--accent-soft-dark)]/40'
                      : 'border-[var(--app-border)]'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {title}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{desc}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Accountant Signatory Name" required>
                <input
                  required
                  value={signName}
                  onChange={(e) => setSignName(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Designation" required>
                <input
                  required
                  value={signDesig}
                  onChange={(e) => setSignDesig(e.target.value)}
                  className={inputClass}
                />
              </Field>
            </div>

            {(signMethod === 'seal_and_sign' || signMethod === 'both') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/40">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Accountant Signature
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['uploaded', 'script', 'none'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSignSigMode(m)}
                        className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer capitalize ${
                          signSigMode === m
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'border-[var(--app-border)] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  {signSigMode === 'uploaded' && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-dashed border-slate-400 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {signSigUrl ? 'Change Signature PNG/JPG' : 'Upload Signature PNG/JPG'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) =>
                          handleUploadAccImage('signature', e.target.files?.[0], 'modal')
                        }
                      />
                    </label>
                  )}
                  {signSigUrl && signSigMode !== 'none' && signSigMode !== 'script' && (
                    <img
                      src={signSigUrl}
                      alt="Signature preview"
                      className="h-12 object-contain bg-white p-1 rounded border"
                    />
                  )}
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Accountant / Accounts Seal
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['default', 'uploaded', 'none'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSignSealMode(m)}
                        className={`px-2.5 py-1 text-[11px] rounded-lg border cursor-pointer capitalize ${
                          signSealMode === m
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
                            : 'border-[var(--app-border)] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m === 'default' ? 'Default Accounts Seal' : m}
                      </button>
                    ))}
                  </div>
                  {signSealMode === 'uploaded' && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-dashed border-slate-400 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {signSealUrl ? 'Change Seal PNG/JPG' : 'Upload Own Seal PNG/JPG'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleUploadAccImage('seal', e.target.files?.[0], 'modal')}
                      />
                    </label>
                  )}
                  {signSealUrl && signSealMode === 'uploaded' && (
                    <img
                      src={signSealUrl}
                      alt="Seal preview"
                      className="h-16 w-16 object-contain bg-white p-1 rounded border"
                    />
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSigningBill(null)}
                className={btnSecondaryClass}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className={btnPrimaryClass}>
                <PenTool className="w-4 h-4" />
                {busy ? 'Signing…' : 'Apply Signature to GST Bill'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* ========================================================================
          MODAL 4: GST TAX INVOICE PREVIEW + PDF PRINT + GMAIL EMAIL
      ======================================================================== */}
      <Modal
        open={Boolean(previewBill)}
        onClose={() => setPreviewBill(null)}
        title={previewBill ? `GST Tax Invoice · ${previewBill.invoiceNo}` : 'GST Tax Invoice'}
        subtitle={
          previewBill
            ? `${previewBill.buyerName} · Grand Total ${formatINR(previewBill.grandTotal)}`
            : undefined
        }
        wide
      >
        {previewBill && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-2">
              {canSignGstBill && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previewBill;
                    setPreviewBill(null);
                    openSignBillModal(target);
                  }}
                  className={btnSecondaryClass}
                >
                  <Stamp className="w-4 h-4" />
                  {previewBill.signingStatus === 'Signed' ? 'Update E-Sign / Seal' : 'E-Sign / Seal Now'}
                </button>
              )}
              <button
                type="button"
                onClick={() => openEmailGstBill(previewBill)}
                className={btnSecondaryClass}
              >
                <Mail className="w-4 h-4" />
                Email via My Gmail
              </button>
              <button
                type="button"
                onClick={() => handlePrintGstBill(previewBill)}
                className={btnPrimaryClass}
              >
                <Printer className="w-4 h-4" />
                Export PDF / Print
              </button>
            </div>
            <GstInvoicePreview bill={previewBill} />
          </div>
        )}
      </Modal>

      {/* Direct Gmail Compose Modal */}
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
