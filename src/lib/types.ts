import { Timestamp } from 'firebase/firestore';

export type Sector = 'GOV' | 'PRIVATE';
export type SectorFilter = 'ALL' | 'GOV' | 'PRIVATE';
export type HoStatus = 'Pending' | 'Approved' | 'Rejected';
export type AppThemeId = 'electric' | 'violet' | 'emerald' | 'rose' | 'carbon';

export type UserRole =
  | 'Director'
  | 'Head Office Approver'
  | 'Accountant'
  | 'Project Manager'
  | 'Site Engineer'
  | 'Billing Engineer'
  | 'Procurement Manager'
  | 'Finance / Accounts'
  | 'Storekeeper'
  | 'Auditor'
  | 'Vendor Portal'
  | 'Viewer';

export type OperationalModule =
  | 'contract'
  | 'planning'
  | 'procurement'
  | 'inventory'
  | 'fleet'
  | 'payroll'
  | 'billing'
  | 'qaqc'
  | 'finance'
  | 'dlp';

export type OpStatus =
  | 'Draft'
  | 'Pending'
  | 'Verified'
  | 'Approved'
  | 'Rejected'
  | 'Completed'
  | 'Flagged';

export type RouteId =
  | 'dashboard'
  | 'records'
  | 'documents'
  | 'admin'
  | 'tenders'
  | 'contracts'
  | 'vendors'
  | 'planning'
  | 'procurement'
  | 'inventory'
  | 'fleet'
  | 'payroll'
  | 'billing'
  | 'sales-gst'
  | 'banking'
  | 'qaqc'
  | 'finance'
  | 'dlp'
  | 'letters'
  | 'gov-private';

export interface UserProfile {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  department?: string;
  workspaceId: string;
  companyId?: string;
  status: 'active' | 'pending' | 'suspended';
  passwordResetRequestedAt?: string;
  passwordResetBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CompanyEntity {
  id?: string;
  ownerId: string;
  workspaceId: string;
  code: string;
  name: string;
  entityType: 'Parent' | 'Sister Concern' | 'Joint Venture' | 'Consortium' | 'Division';
  gstin?: string;
  pan?: string;
  sharePercent?: number;
  leadPartner?: string;
  status: 'active' | 'inactive';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MasterItem {
  id?: string;
  ownerId: string;
  workspaceId: string;
  category: 'Material' | 'Labor Trade' | 'Equipment' | 'SOR/DSR';
  code: string;
  name: string;
  hsnOrRef?: string;
  unit: string;
  standardRate: number;
  gstRate?: number;
  sector?: 'BOTH' | 'GOV' | 'PRIVATE';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TenderRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  tenderNo: string;
  title: string;
  portal: 'GeM' | 'CPPP' | 'State e-Proc' | 'Private RFP';
  sector: Sector;
  authority?: string;
  dueDate?: string;
  estimatedValue: number;
  emdAmount?: number;
  bgType?: 'None' | 'Bid Security' | 'Performance BG' | 'APS' | 'Advance BG' | 'Retention BG';
  bgExpiry?: string;
  overheadPercent?: number;
  profitPercent?: number;
  jvPartner?: string;
  jvSharePercent?: number;
  status: 'Tracking' | 'Pre-Bid' | 'Submitted' | 'Won' | 'Lost' | 'Archived';
  hoStatus?: HoStatus;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  projectCode: string;
  name: string;
  client: string;
  sector: Sector;
  departmentType?: string;
  companyCode?: string;
  contractValue: number;
  budgetCost?: number;
  committedCost?: number;
  actualCost?: number;
  progressPercent: number;
  startDate?: string;
  endDate?: string;
  ldClause?: string;
  escalationRule?: string;
  loaRef?: string;
  dlpMonths?: number;
  retentionPercent?: number;
  status: 'Planning' | 'Active' | 'DLP' | 'Handed Over' | 'Closed';
  hoStatus?: HoStatus;
  location?: string;
  // Mandatory DPR attachment & BOQ Revision tracking
  dprFileName?: string;
  dprFileMimeType?: string;
  dprLocalFileKey?: string;
  dprFileUrl?: string;
  dprUploadedAt?: string;
  boqRevisionNo?: number;
  boqLastRevisedAt?: string;
  boqRevisionRef?: string;
  boqRevisionNotes?: string;
  originalBoqValue?: number;
  revisedBoqValue?: number;
  boqItemCount?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type WoBoqItemStatus = 'Original' | 'Revised' | 'Extra Item' | 'Omitted';

export interface WoBoqItem {
  id?: string;
  ownerId: string;
  workspaceId: string;
  projectId: string;
  projectCode: string;
  itemNo: string;
  description: string;
  category?: string;
  hsnSac?: string;
  unit: string;
  originalQty: number;
  originalRate: number;
  originalAmount: number;
  revisedQty: number;
  revisedRate: number;
  revisedAmount: number;
  revisionNo: number;
  status: WoBoqItemStatus;
  remarks?: string;
  sortOrder?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WoBoqRevisionRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  projectId: string;
  projectCode: string;
  revisionNo: number;
  revisionRef: string;
  revisionDate: string;
  reason: string;
  previousValue: number;
  revisedValue: number;
  deltaValue: number;
  itemCount: number;
  sourceFileName?: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WoRaBillLineItem {
  boqItemId: string;
  itemNo: string;
  description: string;
  hsnSac?: string;
  unit: string;
  boqQty: number;
  boqRate: number;
  prevQty: number;
  currentQty: number;
  cumQty: number;
  balanceQty: number;
  prevAmount: number;
  currentAmount: number;
  cumAmount: number;
}

export interface WoRaBillRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  raBillNo: string;
  billDate: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  workOrderRef?: string;
  clientName: string;
  sector: Sector;
  boqRevisionNo: number;
  mbRefNo?: string;
  periodFrom?: string;
  periodTo?: string;
  items: WoRaBillLineItem[];
  previousGrossAmount: number;
  currentGrossAmount: number;
  cumulativeGrossAmount: number;
  escalationPercent?: number;
  escalationAmount: number;
  subTotal: number;
  gstPercent: number;
  gstAmount: number;
  gstTds: number;
  labourCess: number;
  itTdsPercent: number;
  itTds: number;
  retentionPercent: number;
  retention: number;
  royaltyAmount?: number;
  mobAdvanceRecovery?: number;
  contraCharges?: number;
  totalDeductions: number;
  netPayable: number;
  hoStatus: HoStatus;
  gstBillId?: string;
  gstBillNo?: string;
  createdByName: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PaymentMode = 'NEFT/RTGS' | 'UPI' | 'Cheque' | 'Cash' | 'Card' | 'Bank Transfer';

export interface OperationalRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  module: OperationalModule;
  subType: string;
  refNo: string;
  projectCode?: string;
  sector?: 'GOV' | 'PRIVATE' | 'BOTH';
  title: string;
  partyName?: string;
  date?: string;
  amount?: number;
  quantity?: number;
  unit?: string;
  status: OpStatus;
  notes?: string;
  metrics?: Record<string, string | number | boolean>;
  paymentRefNo?: string;
  paymentMode?: PaymentMode;
  paymentReceiptName?: string;
  paymentReceiptMimeType?: string;
  paymentReceiptLocalKey?: string;
  paymentReceiptUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ApprovalDocType =
  | 'Indent'
  | 'Purchase Order'
  | 'Work Order'
  | 'RA Bill'
  | 'Petty Cash'
  | 'Variation Order'
  | 'Tender'
  | 'Contract'
  | 'DPR'
  | 'Inventory'
  | 'Fleet'
  | 'Payroll'
  | 'QA/QC'
  | 'Finance'
  | 'DLP'
  | 'Official Letter'
  | 'Board Resolution'
  | 'Custom Document'
  | 'Company'
  | 'Master Item'
  | 'Vendor Onboarding'
  | 'Subcontract WO'
  | 'Vendor RA Bill'
  | 'Sales Entry'
  | 'GST Bill'
  | 'Site Expense'
  | 'Fixed Asset';

export type ApprovalSourceCollection =
  | 'tenders'
  | 'projects'
  | 'operations'
  | 'letters'
  | 'companies'
  | 'masterItems'
  | 'vendors'
  | 'vendorWorkOrders'
  | 'vendorBills'
  | 'salesEntries'
  | 'gstBills'
  | 'woRaBills'
  | 'siteExpenses'
  | 'fixedAssets';

export interface ApprovalItem {
  id?: string;
  ownerId: string;
  workspaceId: string;
  docType: ApprovalDocType;
  refNo: string;
  projectCode?: string;
  title: string;
  amount: number;
  makerName: string;
  requiredRole:
    | 'Head Office Approver'
    | 'Director'
    | 'Accountant'
    | 'Project Manager'
    | 'Billing Engineer'
    | 'Auditor';
  stage: 'Maker' | 'Checker' | 'Approved' | 'Rejected';
  checkerNotes?: string;
  sourceCollection?: ApprovalSourceCollection;
  sourceId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type LetterDocumentKind = 'Official Letter' | 'Board Resolution' | 'Custom Document';
export type LetterSignatureStyle = 'none' | 'script' | 'drawn' | 'uploaded' | 'esigned';

export interface LetterRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  refNo: string;
  letterDate: string;
  documentKind?: LetterDocumentKind;
  category: string;
  projectCode?: string;
  financialYear?: string;
  workOrderRef?: string;
  createdByName?: string;
  signatoryUserId?: string;
  jointSignatoryUserId?: string;
  meetingDate?: string;
  meetingTime?: string;
  meetingVenue?: string;
  customTitle?: string;
  fontFamily?: 'serif' | 'sans' | 'mono';
  bodyAlign?: 'justify' | 'left' | 'center';
  fontSize?: 'compact' | 'standard' | 'large';
  showRefDate?: boolean;
  showRecipientBlock?: boolean;
  showSubjectBlock?: boolean;
  pinHeaderFooter?: boolean;
  customHeaderName?: string;
  customHeaderAddress?: string;
  customHeaderContact?: string;
  customFooterCin?: string;
  customFooterAddress?: string;
  recipientName?: string;
  recipientOrg: string;
  recipientAddress?: string;
  subject: string;
  referenceLine?: string;
  salutation?: string;
  body: string;
  closing?: string;
  signatoryName: string;
  signatoryDesignation: string;
  signatoryDin?: string;
  signatureStyle?: LetterSignatureStyle;
  signatureText?: string;
  esignedDate?: string;
  jointSignEnabled?: boolean;
  jointSignatoryName?: string;
  jointSignatoryDesignation?: string;
  jointSignatoryDin?: string;
  jointSignatureStyle?: LetterSignatureStyle;
  jointSignatureText?: string;
  jointEsignedDate?: string;
  sealApplied: boolean;
  sealStyle?: 'default' | 'uploaded';
  qrEnabled?: boolean;
  qrCustomPayload?: string;
  aiGenerated?: boolean;
  hoStatus: HoStatus;
  hoApprovedBy?: string;
  hoNotes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// --- Vendor & Subcontractor Management Types ---

export type VendorCategory =
  | 'Material Supplier'
  | 'Equipment Rental'
  | 'Service Provider'
  | 'Labor / Work Subcontractor';

export type VendorOnboardingStage =
  | 'Draft'
  | 'Pending Procurement Review'
  | 'Pending Finance Verification'
  | 'Approved'
  | 'Blacklisted';

export type MsmeStatus = 'Not Registered' | 'Micro' | 'Small' | 'Medium';

export interface VendorRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  vendorCode: string;
  name: string;
  category: VendorCategory;
  gstin?: string;
  pan?: string;
  msmeStatus?: MsmeStatus;
  msmeRegNo?: string;
  tradeLicenseNo?: string;
  bankName?: string;
  accountNo?: string;
  ifscCode?: string;
  cancelledChequeRef?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  onboardingStage: VendorOnboardingStage;
  ratingScore?: number;
  ratingCount?: number;
  flaggedForReview?: boolean;
  blacklistReason?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type VendorDocType =
  | 'WC Policy'
  | 'CAR Policy'
  | 'Safety Certification'
  | 'NDA'
  | 'Trade License'
  | 'GST Certificate'
  | 'Cancelled Cheque'
  | 'Performance BG'
  | 'Advance BG'
  | 'Retention BG'
  | 'Statutory Compliance';

export interface VendorDocument {
  id?: string;
  ownerId: string;
  workspaceId: string;
  vendorId: string;
  vendorName: string;
  docType: VendorDocType;
  documentNo: string;
  issuer?: string;
  amount?: number;
  issueDate?: string;
  expiryDate?: string;
  status: 'Valid' | 'Expiring Soon' | 'Expired' | 'Released';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type VendorOrderType = 'Subcontract WO' | 'Purchase Order' | 'RFQ Quote';

export type VendorWoStatus =
  | 'Draft'
  | 'Pending'
  | 'Approved'
  | 'In Progress'
  | 'Completed'
  | 'Closed'
  | 'Rejected';

export interface VendorWorkOrder {
  id?: string;
  ownerId: string;
  workspaceId: string;
  woNo: string;
  orderType: VendorOrderType;
  vendorId: string;
  vendorName: string;
  projectCode: string;
  boqItemRef?: string;
  scopeSummary: string;
  baseValue: number;
  amendmentValue?: number;
  totalValue: number;
  paymentTerms?: string;
  ldClause?: string;
  retentionPercent?: number;
  mobAdvanceAmount?: number;
  tdsPercent?: number;
  milestoneSummary?: string;
  revisionNo: number;
  amendmentNotes?: string;
  quoteRank?: 'L1' | 'L2' | 'L3' | 'Direct';
  status: VendorWoStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type VendorBillType = 'Subcontractor RA Bill' | 'Material 3-Way Invoice';
export type VendorPaymentStatus =
  | 'Pending Approval'
  | 'Approved (AP)'
  | 'Partially Paid'
  | 'Paid'
  | 'Rejected';

export interface VendorRaBill {
  id?: string;
  ownerId: string;
  workspaceId: string;
  billType: VendorBillType;
  billNo: string;
  woId: string;
  woNo: string;
  vendorId: string;
  vendorName: string;
  projectCode: string;
  billDate: string;
  dueDate?: string;
  mbRefNo?: string;
  grnRefNo?: string;
  poQty?: number;
  grnQty?: number;
  invoiceQty?: number;
  threeWayMatched?: boolean;
  cumulativeCertifiedAmount?: number;
  previousBilledAmount?: number;
  currentGrossAmount: number;
  gstPercent?: number;
  gstAmount?: number;
  retentionPercent?: number;
  retentionAmount?: number;
  mobAdvanceRecovery?: number;
  tdsPercent?: number;
  tdsAmount?: number;
  freeIssuePenalty?: number;
  safetyHoldback?: number;
  totalDeductions?: number;
  netPayable: number;
  retentionReleasePcStatus?: 'Held' | 'Released';
  retentionReleaseDlpStatus?: 'Held' | 'Released';
  paymentStatus: VendorPaymentStatus;
  paidAmount?: number;
  paidDate?: string;
  paymentRefNo?: string;
  paymentMode?: PaymentMode;
  paymentReceiptName?: string;
  paymentReceiptLocalKey?: string;
  paymentReceiptUrl?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface VendorEvaluation {
  id?: string;
  ownerId: string;
  workspaceId: string;
  vendorId: string;
  vendorName: string;
  projectCode?: string;
  refNo?: string;
  evalDate: string;
  deliveryScore: number;
  qualityScore: number;
  safetyScore: number;
  pricingScore: number;
  weightedTotal: number;
  evaluatorName: string;
  remarks?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

// --- Documents Store & Super-Admin Signatory Governance Types ---

export type DocumentVaultType = 'Financial Year' | 'Work Order' | 'Enlistment';
export type DocumentStatus = 'Active' | 'Expiring Soon' | 'Expired' | 'Renewed' | 'Archived';

export interface DocumentStoreRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  vaultType: DocumentVaultType;
  financialYear?: string;
  workOrderRef?: string;
  projectCode?: string;
  enlistmentDepartment?: string;
  enlistmentClass?: string;
  tenderingLimit?: number;
  category: string;
  docNo: string;
  title: string;
  issuingAuthority?: string;
  issueDate?: string;
  expiryDate?: string;
  alertDaysBefore?: number;
  fileName?: string;
  fileMimeType?: string;
  fileSizeBytes?: number;
  fileUrl?: string;
  localFileKey?: string;
  uploadedByName?: string;
  notes?: string;
  status: DocumentStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SignatorySignatureMode = 'uploaded' | 'esigned' | 'script' | 'none';
export type SignatorySealMode = 'default' | 'uploaded' | 'none';

export interface UserSignatoryProfile {
  id?: string;
  userId: string;
  workspaceId: string;
  signatoryName: string;
  signatoryDesignation: string;
  signatoryDin?: string;
  signatureMode: SignatorySignatureMode;
  signatureDataUrl?: string;
  sealMode: SignatorySealMode;
  sealDataUrl?: string;
  signingEnabled: boolean;
  updatedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ActiveUserPresence {
  id?: string;
  uid: string;
  workspaceId: string;
  displayName: string;
  role: UserRole;
  department?: string;
  status: 'active' | 'pending' | 'suspended';
  isSuperAdmin: boolean;
  lastLoginAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface EmployeeRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  empCode: string;
  fullName: string;
  email: string;
  phone?: string;
  designation: string;
  department?: string;
  siteLocation?: string;
  joiningDate?: string;
  bankName?: string;
  accountNo?: string;
  ifscCode?: string;
  panNo?: string;
  uanNo?: string;
  esicNo?: string;
  basicSalary: number;
  hra?: number;
  conveyanceAllowance?: number;
  specialAllowance?: number;
  pfDeduction?: number;
  esicDeduction?: number;
  professionalTax?: number;
  tdsDeduction?: number;
  status: 'Active' | 'On Leave' | 'Exited';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SalaryPaymentMode = 'NEFT/RTGS' | 'UPI' | 'Cheque' | 'Cash' | 'Bank Transfer';

export interface SalarySlipRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  slipNo: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  employeeEmail: string;
  designation?: string;
  department?: string;
  siteLocation?: string;
  bankSummary?: string;
  panNo?: string;
  uanNo?: string;
  payMonth: string;
  payDate: string;
  workingDays?: number;
  paidDays?: number;
  lopDays?: number;
  basicSalary?: number;
  hra?: number;
  conveyanceAllowance?: number;
  specialAllowance?: number;
  overtimeAmount?: number;
  bonusAmount?: number;
  grossEarnings: number;
  pfDeduction?: number;
  esicDeduction?: number;
  professionalTax?: number;
  tdsDeduction?: number;
  advanceRecovery?: number;
  otherDeduction?: number;
  totalDeductions: number;
  netPay: number;
  paymentStatus: 'Pending' | 'Paid';
  paymentMode?: SalaryPaymentMode;
  paymentRefNo?: string;
  paymentReceiptName?: string;
  paymentReceiptLocalKey?: string;
  paymentReceiptUrl?: string;
  emailSent?: boolean;
  emailedAt?: string;
  emailedBy?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PayslipHeaderStyle = 'classic' | 'modern-band' | 'minimal-border';

export interface PayslipTemplate {
  id?: string;
  workspaceId: string;
  templateName: string;
  companyName: string;
  companySubtitle?: string;
  companyAddress?: string;
  companyContact?: string;
  cinNo?: string;
  pfEstCode?: string;
  esicCode?: string;
  accentColor: string;
  headerStyle: PayslipHeaderStyle;
  showLogo: boolean;
  showBankDetails?: boolean;
  showStatutoryIds?: boolean;
  showAttendanceSummary?: boolean;
  showPaymentRef?: boolean;
  showAuthorizedSignatory?: boolean;
  showCompanySeal?: boolean;
  authorizedSignatoryLabel?: string;
  footerNote?: string;
  confidentialityText?: string;
  updatedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RbacRoleRule {
  id?: string;
  workspaceId: string;
  roleKey: string;
  role: UserRole;
  tendersBoq: string;
  hoApprovals: string;
  lettersSeal: string;
  salesGst: string;
  embDpr: string;
  userAdmin: string;
  canHoApprove: boolean;
  canApproveLetters: boolean;
  canCreateSales: boolean;
  canCreateGstBill: boolean;
  canSignGstBill: boolean;
  canManageUsers: boolean;
  updatedBy?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SaleCategory =
  | 'Contract Billing'
  | 'Material Supply'
  | 'Equipment Hire'
  | 'Scrap / Misc Sale'
  | 'Consultancy / Service';

export type GstSupplyType = 'Intra-State (CGST + SGST)' | 'Inter-State (IGST)';

export interface SalesEntryRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  salesNo: string;
  entryDate: string;
  financialYear?: string;
  saleType: SaleCategory;
  projectCode?: string;
  workOrderRef?: string;
  sector: Sector;
  customerName: string;
  customerGstin?: string;
  customerState?: string;
  customerAddress?: string;
  customerEmail?: string;
  description: string;
  hsnSacCode?: string;
  quantity: number;
  unit: string;
  rate: number;
  taxableAmount: number;
  supplyType: GstSupplyType;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalGstAmount: number;
  grandTotal: number;
  paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid';
  paymentMode?: PaymentMode;
  paymentRefNo?: string;
  paymentReceiptName?: string;
  paymentReceiptLocalKey?: string;
  paymentReceiptUrl?: string;
  hoStatus: HoStatus;
  gstBillId?: string;
  gstBillNo?: string;
  createdByName?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface GstBillLineItem {
  description: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  rate: number;
  gstRate: number;
  taxableValue: number;
  taxAmount: number;
  lineTotal: number;
}

export type GstSigningMethod = 'none' | 'esign' | 'seal_and_sign' | 'both';
export type AccountantSigMode = 'uploaded' | 'drawn' | 'script' | 'esigned' | 'none';

export interface GstBillRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate?: string;
  financialYear?: string;
  salesEntryId?: string;
  salesNo?: string;
  projectId?: string;
  projectCode?: string;
  workOrderRef?: string;
  raBillId?: string;
  raBillNo?: string;
  boqRevisionNo?: number;
  sector: Sector;
  sellerName: string;
  sellerGstin: string;
  sellerAddress?: string;
  sellerStateCode?: string;
  buyerName: string;
  buyerGstin?: string;
  buyerState?: string;
  buyerAddress?: string;
  buyerEmail?: string;
  placeOfSupply?: string;
  reverseCharge: boolean;
  ewayBillNo?: string;
  irnNo?: string;
  supplyType: GstSupplyType;
  items: GstBillLineItem[];
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalGstAmount: number;
  roundOff: number;
  grandTotal: number;
  paymentStatus: 'Unpaid' | 'Partially Paid' | 'Paid';
  paymentMode?: PaymentMode;
  paymentRefNo?: string;
  paymentReceiptName?: string;
  paymentReceiptLocalKey?: string;
  paymentReceiptUrl?: string;
  createdByAccountantName: string;
  createdByAccountantRole: string;
  signingStatus: 'Unsigned' | 'Signed';
  signingMethod: GstSigningMethod;
  signedByUid?: string;
  signedByName?: string;
  signedByDesignation?: string;
  signedByEmail?: string;
  signedAt?: string;
  eSignCertId?: string;
  signatureMode?: AccountantSigMode;
  signatureDataUrl?: string;
  sealMode?: SignatorySealMode;
  sealDataUrl?: string;
  hoStatus: HoStatus;
  emailSent?: boolean;
  emailedAt?: string;
  emailedBy?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AccountantSignatoryProfile {
  id?: string;
  userId: string;
  workspaceId: string;
  accountantName: string;
  designation: string;
  membershipOrEmpId?: string;
  defaultSigningMethod: 'esign' | 'seal_and_sign' | 'both';
  signatureMode: 'uploaded' | 'drawn' | 'script' | 'none';
  signatureDataUrl?: string;
  sealMode: SignatorySealMode;
  sealDataUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type BankAccountType = 'Current' | 'Escrow' | 'Savings' | 'OD / CC Linked';

export interface BankAccountRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  bankName: string;
  branchName?: string;
  accountNumber: string;
  ifscCode?: string;
  accountType: BankAccountType;
  companyCode?: string;
  openingBalance: number;
  currentBalance: number;
  status: 'Active' | 'Dormant' | 'Closed';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type BankTxnCategory =
  | 'Client Receipt / RA Bill'
  | 'Vendor Payment'
  | 'Payroll / Salary'
  | 'Tax / GST / TDS'
  | 'Loan EMI'
  | 'CC Interest / Charges'
  | 'Bank Charges'
  | 'Site Imprest'
  | 'Transfer'
  | 'Other';

export interface BankTransactionRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  bankAccountId: string;
  bankAccountLabel: string;
  txnDate: string;
  valueDate?: string;
  description: string;
  chequeOrRefNo?: string;
  debit: number;
  credit: number;
  balance?: number;
  category: BankTxnCategory;
  projectCode?: string;
  source: 'Statement Import' | 'Manual Entry';
  importBatchName?: string;
  reconciliationStatus: 'Unreconciled' | 'Matched' | 'Flagged';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TermLoanType =
  | 'Equipment Finance'
  | 'Vehicle / Fleet Loan'
  | 'Machinery Loan'
  | 'Working Capital Term Loan'
  | 'Project Term Loan'
  | 'Property / Office Loan';

export interface TermLoanRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  lenderName: string;
  loanAccountNo: string;
  loanType: TermLoanType;
  linkedAssetOrProject?: string;
  sanctionedAmount: number;
  interestRatePa: number;
  tenureMonths: number;
  startDate: string;
  emiDueDay: number;
  emiAmount: number;
  totalInterest: number;
  totalPayable: number;
  emisPaid: number;
  principalOutstanding: number;
  nextEmiDate?: string;
  processingFee?: number;
  collateralDetails?: string;
  lastPaymentDate?: string;
  lastPaymentRefNo?: string;
  lastPaymentReceiptName?: string;
  lastPaymentReceiptLocalKey?: string;
  lastPaymentReceiptUrl?: string;
  status: 'Active' | 'Closed' | 'Foreclosed' | 'Overdue';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CcFacilityType =
  | 'Cash Credit (CC)'
  | 'Overdraft (OD)'
  | 'Dropline OD'
  | 'BG / LC Composite';

export type CcCompoundingBasis =
  | 'Daily Product - Monthly Rest'
  | 'Monthly Compounding'
  | 'Quarterly Rest';

export interface CcLoanRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  bankName: string;
  accountNo: string;
  facilityType: CcFacilityType;
  linkedEntityOrProject?: string;
  sanctionedLimit: number;
  drawingPower: number;
  utilizedAmount: number;
  interestRatePa: number;
  penalInterestRatePa?: number;
  compoundingBasis: CcCompoundingBasis;
  sanctionDate: string;
  renewalDueDate: string;
  alertDaysBefore: number;
  stockStatementDueDay?: number;
  securityMarginPercent?: number;
  accruedInterestMonth?: number;
  lastReviewDate?: string;
  lastTxnRefNo?: string;
  lastTxnReceiptName?: string;
  lastTxnReceiptLocalKey?: string;
  status: 'Active' | 'Renewal Due' | 'Expired' | 'Closed';
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type SiteExpenseCategory =
  | 'Labor & Muster Roll'
  | 'Local Material'
  | 'Fuel & HSD'
  | 'Machinery Hire'
  | 'Site Camp & Utilities'
  | 'Freight & Transport'
  | 'Petty Subcontract'
  | 'Statutory & Permits'
  | 'Site Staff & Misc';

export type SiteExpensePaymentStatus = 'Paid' | 'Pending' | 'Partially Paid';

export interface SiteExpenseRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  voucherNo: string;
  expenseDate: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  workOrderRef?: string;
  sector: Sector;
  category: SiteExpenseCategory;
  payeeName: string;
  description: string;
  billOrInvoiceNo?: string;
  baseAmount: number;
  gstAmount: number;
  totalAmount: number;
  paymentStatus: SiteExpensePaymentStatus;
  paymentMode?: PaymentMode;
  paymentRefNo?: string;
  receiptFileName?: string;
  receiptMimeType?: string;
  receiptLocalKey?: string;
  receiptUrl?: string;
  hoStatus: HoStatus;
  createdByName: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type FixedAssetCategory =
  | 'Land'
  | 'Building'
  | 'Land & Building'
  | 'Plant & Machinery'
  | 'Heavy Vehicle'
  | 'Site Camp / Shed'
  | 'Office & IT Equipment'
  | 'Furniture & Fixtures';

export type FixedAssetOwnership =
  | 'Owned'
  | 'Mortgaged / Pledged'
  | 'Leased'
  | 'Under Construction'
  | 'Disposed';

export type FixedAssetAreaUnit =
  | 'Sq.Ft'
  | 'Sq.M'
  | 'Bigha'
  | 'Katha'
  | 'Acre'
  | 'Hectare'
  | 'Nos';

export interface FixedAssetRecord {
  id?: string;
  ownerId: string;
  workspaceId: string;
  assetCode: string;
  assetCategory: FixedAssetCategory;
  assetName: string;
  companyCode?: string;
  projectId?: string;
  projectCode?: string;
  location: string;
  registrationNo?: string;
  plotOrKhataNo?: string;
  areaQuantity?: number;
  areaUnit?: FixedAssetAreaUnit;
  sellerOrVendor?: string;
  purchaseDate: string;
  purchaseCost: number;
  stampAndRegCost: number;
  totalAcquisitionCost: number;
  currentMarketValue: number;
  depreciationRatePa: number;
  ownershipStatus: FixedAssetOwnership;
  mortgageOrLoanRef?: string;
  insurancePolicyNo?: string;
  insuranceExpiry?: string;
  deedFileName?: string;
  deedMimeType?: string;
  deedLocalKey?: string;
  deedUrl?: string;
  hoStatus: HoStatus;
  createdByName: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ErpDataState {
  companies: CompanyEntity[];
  masterItems: MasterItem[];
  tenders: TenderRecord[];
  projects: ProjectRecord[];
  operations: OperationalRecord[];
  approvals: ApprovalItem[];
  letters: LetterRecord[];
  documents: DocumentStoreRecord[];
  userSignatories: UserSignatoryProfile[];
  vendors: VendorRecord[];
  vendorDocuments: VendorDocument[];
  vendorWorkOrders: VendorWorkOrder[];
  vendorBills: VendorRaBill[];
  vendorEvaluations: VendorEvaluation[];
  activeUsers: ActiveUserPresence[];
  employees: EmployeeRecord[];
  salarySlips: SalarySlipRecord[];
  payslipTemplates: PayslipTemplate[];
  rbacMatrix: RbacRoleRule[];
  salesEntries: SalesEntryRecord[];
  gstBills: GstBillRecord[];
  accountantSignatories: AccountantSignatoryProfile[];
  bankAccounts: BankAccountRecord[];
  bankTransactions: BankTransactionRecord[];
  termLoans: TermLoanRecord[];
  ccLoans: CcLoanRecord[];
  woBoqItems: WoBoqItem[];
  woBoqRevisions: WoBoqRevisionRecord[];
  woRaBills: WoRaBillRecord[];
  siteExpenses: SiteExpenseRecord[];
  fixedAssets: FixedAssetRecord[];
  users: UserProfile[];
  loading: boolean;
  error: string | null;
}

// Validation limits synced verbatim with firebase-blueprint.json
export const LIMITS = {
  idMax: 128,
  idPattern: /^[a-zA-Z0-9_-]+$/,
  workspaceMax: 64,
  codeMax: 32,
  refMax: 64,
  nameMax: 160,
  titleMax: 200,
  partyMax: 140,
  notesMax: 600,
  checkerNotesMax: 400,
  unitMax: 24,
  dateMax: 20,
} as const;
