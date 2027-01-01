export interface SubcontractorRaBillInput {
  cumulativeCertifiedAmount: number;
  previousBilledAmount: number;
  gstPercent: number;
  retentionPercent: number;
  mobAdvanceRecovery: number;
  tdsPercent: number;
  freeIssuePenalty: number;
  safetyHoldback: number;
}

export interface SubcontractorRaBillBreakdown {
  currentGrossAmount: number;
  gstAmount: number;
  grossWithGst: number;
  retentionAmount: number;
  mobAdvanceRecovery: number;
  tdsAmount: number;
  freeIssuePenalty: number;
  safetyHoldback: number;
  totalDeductions: number;
  netPayable: number;
}

export function calculateSubcontractorRaBill(
  input: SubcontractorRaBillInput
): SubcontractorRaBillBreakdown {
  const currentGrossAmount = Math.max(
    0,
    (Number(input.cumulativeCertifiedAmount) || 0) - (Number(input.previousBilledAmount) || 0)
  );
  const gstAmount = (currentGrossAmount * (Number(input.gstPercent) || 0)) / 100;
  const grossWithGst = currentGrossAmount + gstAmount;

  const retentionAmount = (currentGrossAmount * (Number(input.retentionPercent) || 0)) / 100;
  const mobAdvanceRecovery = Math.max(0, Number(input.mobAdvanceRecovery) || 0);
  const tdsAmount = (currentGrossAmount * (Number(input.tdsPercent) || 0)) / 100;
  const freeIssuePenalty = Math.max(0, Number(input.freeIssuePenalty) || 0);
  const safetyHoldback = Math.max(0, Number(input.safetyHoldback) || 0);

  const totalDeductions =
    retentionAmount + mobAdvanceRecovery + tdsAmount + freeIssuePenalty + safetyHoldback;
  const netPayable = Math.max(0, grossWithGst - totalDeductions);

  return {
    currentGrossAmount: Math.round(currentGrossAmount),
    gstAmount: Math.round(gstAmount),
    grossWithGst: Math.round(grossWithGst),
    retentionAmount: Math.round(retentionAmount),
    mobAdvanceRecovery: Math.round(mobAdvanceRecovery),
    tdsAmount: Math.round(tdsAmount),
    freeIssuePenalty: Math.round(freeIssuePenalty),
    safetyHoldback: Math.round(safetyHoldback),
    totalDeductions: Math.round(totalDeductions),
    netPayable: Math.round(netPayable),
  };
}

export function evaluateThreeWayMatch(poQty: number, grnQty: number, invoiceQty: number): {
  matched: boolean;
  reason: string;
} {
  if (poQty <= 0 || grnQty <= 0 || invoiceQty <= 0) {
    return { matched: false, reason: 'PO, GRN, and Invoice quantities must all be positive.' };
  }
  if (grnQty > poQty * 1.02) {
    return { matched: false, reason: 'GRN quantity exceeds PO quantity (>2% tolerance).' };
  }
  if (invoiceQty > grnQty) {
    return { matched: false, reason: 'Invoice quantity exceeds physical GRN receipt.' };
  }
  return { matched: true, reason: '3-Way Match Verified (PO ≥ GRN ≥ Invoice).' };
}

export function calculateVendorScore(scores: {
  deliveryScore: number;
  qualityScore: number;
  safetyScore: number;
  pricingScore: number;
}): {
  weightedTotal: number;
  tier: 'Preferred' | 'Satisfactory' | 'Review Required';
  flagged: boolean;
} {
  const clamp = (v: number) => Math.min(100, Math.max(0, Number(v) || 0));
  const weightedTotal = Math.round(
    clamp(scores.deliveryScore) * 0.3 +
      clamp(scores.qualityScore) * 0.3 +
      clamp(scores.safetyScore) * 0.2 +
      clamp(scores.pricingScore) * 0.2
  );
  if (weightedTotal >= 80) {
    return { weightedTotal, tier: 'Preferred', flagged: false };
  }
  if (weightedTotal >= 60) {
    return { weightedTotal, tier: 'Satisfactory', flagged: false };
  }
  return { weightedTotal, tier: 'Review Required', flagged: true };
}

export function getExpiryAlertMeta(expiryDate?: string): {
  daysLeft: number | null;
  level: 'expired' | '7d' | '15d' | '30d' | 'ok' | 'none';
  label: string;
} {
  if (!expiryDate) return { daysLeft: null, level: 'none', label: 'No expiry set' };
  const target = new Date(expiryDate);
  if (Number.isNaN(target.getTime())) return { daysLeft: null, level: 'none', label: 'Invalid date' };
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  const daysLeft = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));

  if (daysLeft < 0) return { daysLeft, level: 'expired', label: `Expired (${Math.abs(daysLeft)}d ago)` };
  if (daysLeft <= 7) return { daysLeft, level: '7d', label: `Critical · ${daysLeft}d left` };
  if (daysLeft <= 15) return { daysLeft, level: '15d', label: `Urgent · ${daysLeft}d left` };
  if (daysLeft <= 30) return { daysLeft, level: '30d', label: `Renew soon · ${daysLeft}d left` };
  return { daysLeft, level: 'ok', label: `Valid · ${daysLeft}d left` };
}

export type AgingBucket = '0-30 Days' | '31-60 Days' | '61-90 Days' | '90+ Days';

export function getApAgingBucket(billDate: string): { daysOld: number; bucket: AgingBucket } {
  const dt = new Date(billDate);
  if (Number.isNaN(dt.getTime())) return { daysOld: 0, bucket: '0-30 Days' };
  const now = new Date();
  const daysOld = Math.max(0, Math.floor((now.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24)));
  if (daysOld <= 30) return { daysOld, bucket: '0-30 Days' };
  if (daysOld <= 60) return { daysOld, bucket: '31-60 Days' };
  if (daysOld <= 90) return { daysOld, bucket: '61-90 Days' };
  return { daysOld, bucket: '90+ Days' };
}

// --- Architectural Blueprint Constants (Sections 2, 3, 4 & 5 Deliverables) ---

export const VENDOR_WORKFLOW_DIAGRAM = `
┌─────────────────────────────────────────────────────────────────────────────────────┐
│                 SINGO ENGINEERING ERP — VENDOR & SUBCONTRACTOR LIFECYCLE            │
└─────────────────────────────────────────────────────────────────────────────────────┘

[1. ONBOARDING & KYC]
   Draft ─▶ Pending Procurement Review ─▶ Pending Finance Verification ─▶ Approved / Blacklisted
             │                               │
             ▼                               ▼
   Document Vault (WC/CAR, Safety,    Tax & Bank KYC (GST, PAN, MSME,
   NDA, Trade License, BGs)           IFSC/SWIFT, Cancelled Cheque)
   └─ Automated 30 / 15 / 7-Day Renewal Alerts

[2. TENDERING, RFQ & CONTRACTING]
   Project BOQ/WBS ─▶ Issue RFQ (Shortlisted Approved Vendors, Flags Score < 60)
                    ─▶ Automated L1 / L2 / L3 Landed Rate Comparison Sheet
                    ─▶ Issue Subcontract Work Order (WO) or Material Purchase Order (PO)
                       • Payment Terms, Milestones, LD Clauses, Retention % (5–10%)
                       • Variation Orders (VO) & Amendments (Full Revision History)

[3. SITE EXECUTION, MEASUREMENT & BILLING]
   ├── Subcontractor Path: Site Engineer Joint MB ─▶ QS/Billing RA Bill
   │     Cumulative Certified − Previous Billed = Current Gross + GST
   │     − Retention (5–10%) − Mob. Adv. Recovery − TDS − Free-Issue Penalty − Safety Holdback
   │     = Net Payable ─▶ Project Manager Certification ─▶ Head Office Approval
   │
   └── Material Supplier Path: PO ─▶ Site Store GRN ─▶ Vendor Invoice
         └─ Mandatory 3-Way Match Gate (PO Qty ≥ GRN Qty ≥ Invoice Qty)

[4. FINANCE, RETENTION & PERFORMANCE ENGINE]
   Approved Bill ─▶ Accounts Payable (AP) Ledger & 30/60/90+ Day Aging Dashboard
                 ─▶ Retention Schedule (50% Practical Completion / 50% Post-DLP Release)
                 ─▶ Bank Guarantee Expiry Register
                 ─▶ Post-GRN / RA Bill Weighted Scorecard (Delivery 30% · Quality 30% · Safety 20% · Pricing 20%)
                    └─ Score < 60 Auto-Flags Vendor for Review / Blacklisting in Future RFQs
`.trim();

export const PRISMA_SQL_SCHEMA = `// Normalized Relational Schema (Prisma / PostgreSQL Blueprint)
enum VendorCategory { MATERIAL_SUPPLIER EQUIPMENT_RENTAL SERVICE_PROVIDER LABOR_SUBCONTRACTOR }
enum OnboardingStage { DRAFT PENDING_PROCUREMENT PENDING_FINANCE APPROVED BLACKLISTED }
enum OrderType { SUBCONTRACT_WO PURCHASE_ORDER }
enum WoStatus { DRAFT PENDING APPROVED IN_PROGRESS COMPLETED CLOSED REJECTED }
enum BillStatus { PENDING_APPROVAL APPROVED_AP PARTIALLY_PAID PAID REJECTED }

model Vendor {
  id                 String            @id @default(cuid())
  vendorCode         String            @unique
  name               String
  category           VendorCategory
  gstin              String?
  pan                String?
  msmeStatus         String            @default("NOT_REGISTERED")
  msmeRegNo          String?
  tradeLicenseNo     String?
  bankName           String?
  accountNo          String?
  ifscSwift          String?
  cancelledChequeUrl String?
  onboardingStage    OnboardingStage   @default(DRAFT)
  ratingScore        Decimal           @default(0)
  flaggedForReview   Boolean           @default(false)
  documents          VendorDocument[]
  quotes             VendorQuote[]
  workOrders         WorkOrder[]
  raBills            RaBill[]
  ledgers            VendorLedger[]
  evaluations        VendorEvaluation[]
  createdAt          DateTime          @default(now())
}

model VendorDocument {
  id          String   @id @default(cuid())
  vendorId    String
  vendor      Vendor   @relation(fields: [vendorId], references: [id])
  docType     String   // WC_POLICY, CAR_POLICY, SAFETY_CERT, NDA, PERFORMANCE_BG
  documentNo  String
  issuer      String?
  amount      Decimal?
  issueDate   DateTime?
  expiryDate  DateTime?
  status      String   @default("VALID")
}

model Rfq {
  id          String        @id @default(cuid())
  rfqNo       String        @unique
  projectId   String
  dueDate     DateTime
  status      String        @default("OPEN")
  items       RfqItem[]
  quotes      VendorQuote[]
}

model RfqItem {
  id          String   @id @default(cuid())
  rfqId       String
  rfq         Rfq      @relation(fields: [rfqId], references: [id])
  boqItemRef  String
  description String
  unit        String
  quantity    Decimal
}

model VendorQuote {
  id          String   @id @default(cuid())
  rfqId       String
  rfq         Rfq      @relation(fields: [rfqId], references: [id])
  vendorId    String
  vendor      Vendor   @relation(fields: [vendorId], references: [id])
  quotedTotal Decimal
  freightCost Decimal  @default(0)
  gstPercent  Decimal  @default(18)
  rank        String?  // L1, L2, L3
  isAwarded   Boolean  @default(false)
}

model WorkOrder {
  id               String          @id @default(cuid())
  woNo             String          @unique
  orderType        OrderType
  vendorId         String
  vendor           Vendor          @relation(fields: [vendorId], references: [id])
  projectCode      String
  baseValue        Decimal
  amendmentValue   Decimal         @default(0)
  totalValue       Decimal
  retentionPercent Decimal         @default(5)
  mobAdvanceAmount Decimal         @default(0)
  tdsPercent       Decimal         @default(2)
  ldClause         String?
  paymentTerms     String?
  revisionNo       Int             @default(0)
  status           WoStatus        @default(PENDING)
  lineItems        WoLineItem[]
  amendments       WoAmendment[]
  measurementBooks MeasurementBook[]
  raBills          RaBill[]
}

model WoLineItem {
  id          String    @id @default(cuid())
  workOrderId String
  workOrder   WorkOrder @relation(fields: [workOrderId], references: [id])
  boqRef      String
  description String
  unit        String
  qty         Decimal
  unitRate    Decimal
  lineTotal   Decimal
}

model WoAmendment {
  id          String    @id @default(cuid())
  workOrderId String
  workOrder   WorkOrder @relation(fields: [workOrderId], references: [id])
  revisionNo  Int
  deltaAmount Decimal
  reason      String
  approvedBy  String?
  createdAt   DateTime  @default(now())
}

model MeasurementBook {
  id              String    @id @default(cuid())
  mbNo            String    @unique
  workOrderId     String
  workOrder       WorkOrder @relation(fields: [workOrderId], references: [id])
  recordedBy      String
  certifiedByQs   String?
  cumulativeValue Decimal
  recordedAt      DateTime  @default(now())
}

model RaBill {
  id                    String             @id @default(cuid())
  billNo                String             @unique
  workOrderId           String
  workOrder             WorkOrder          @relation(fields: [workOrderId], references: [id])
  vendorId              String
  vendor                Vendor             @relation(fields: [vendorId], references: [id])
  mbRefNo               String?
  grnRefNo              String?
  threeWayMatched       Boolean            @default(false)
  cumulativeCertified   Decimal
  previousBilled        Decimal
  currentGross          Decimal
  gstAmount             Decimal
  totalDeductions       Decimal
  netPayable            Decimal
  paymentStatus         BillStatus         @default(PENDING_APPROVAL)
  deductions            BillDeduction[]
  retentionSchedules    RetentionSchedule[]
  billDate              DateTime
  dueDate               DateTime
}

model BillDeduction {
  id            String   @id @default(cuid())
  raBillId      String
  raBill        RaBill   @relation(fields: [raBillId], references: [id])
  deductionType String   // RETENTION, MOB_ADVANCE, TDS, FREE_ISSUE_WASTAGE, SAFETY_HOLDBACK
  amount        Decimal
  remarks       String?
}

model VendorLedger {
  id          String   @id @default(cuid())
  vendorId    String
  vendor      Vendor   @relation(fields: [vendorId], references: [id])
  projectCode String
  entryType   String   // BILL_BOOKED, PAYMENT_RELEASED, RETENTION_RELEASED, DEBIT_NOTE
  refNo       String
  debit       Decimal  @default(0)
  credit      Decimal  @default(0)
  entryDate   DateTime @default(now())
}

model RetentionSchedule {
  id            String   @id @default(cuid())
  raBillId      String
  raBill        RaBill   @relation(fields: [raBillId], references: [id])
  milestoneType String   // PRACTICAL_COMPLETION_50, POST_DLP_50
  amount        Decimal
  releaseStatus String   @default("HELD") // HELD, RELEASED
  releasedAt    DateTime?
}

model VendorEvaluation {
  id            String   @id @default(cuid())
  vendorId      String
  vendor        Vendor   @relation(fields: [vendorId], references: [id])
  projectCode   String
  refNo         String
  deliveryScore Int      // Weight 30%
  qualityScore  Int      // Weight 30%
  safetyScore   Int      // Weight 20%
  pricingScore  Int      // Weight 20%
  weightedTotal Int
  evaluatorName String
  evaluatedAt   DateTime @default(now())
}`;

export const RBAC_MATRIX = [
  {
    role: 'Site Engineer',
    onboarding: 'Read',
    rfqWo: 'Read Assigned',
    mbGrn: 'Create / Enter',
    raBilling: 'No Rate/Bill Approval',
    financeRetention: 'No Access',
    portalExport: 'Export Site MB/GRN',
  },
  {
    role: 'Billing Engineer / QS',
    onboarding: 'Read',
    rfqWo: 'Read + Verify BOQ',
    mbGrn: 'Verify & Certify MB',
    raBilling: 'Create / Prepare RA Bills',
    financeRetention: 'Read Ledger',
    portalExport: 'Export RA Abstract',
  },
  {
    role: 'Procurement Manager',
    onboarding: 'Create + Procurement Review',
    rfqWo: 'Create RFQs, CS, PO & WOs',
    mbGrn: 'Read GRN Variance',
    raBilling: 'Read Only',
    financeRetention: 'Read',
    portalExport: 'Export CS & POs',
  },
  {
    role: 'Project Manager',
    onboarding: 'Read + Rate Vendor',
    rfqWo: 'Approve WOs & Variation Orders',
    mbGrn: 'Approve Site Progress',
    raBilling: 'Approve Certified RA Bills',
    financeRetention: 'Approve PC Release',
    portalExport: 'Export Project P&L',
  },
  {
    role: 'Head Office Approver',
    onboarding: 'Final HO Approval',
    rfqWo: 'Final WO / VO Approval',
    mbGrn: 'Audit & Approve Progress',
    raBilling: 'Approve Certified Bills & Sales',
    financeRetention: 'Approve Release & Exceptions',
    portalExport: 'Export Governance Reports',
  },
  {
    role: 'Accountant',
    onboarding: 'Verify GSTIN & Bank KYC',
    rfqWo: 'Review Tax & Payment Terms',
    mbGrn: 'Execute 3-Way Match Gate',
    raBilling: 'Create & E-Sign / Seal GST Bills',
    financeRetention: 'Post GL, TDS & Release Payments',
    portalExport: 'Export GSTR-1, GST Bills & AP',
  },
  {
    role: 'Finance / Accounts',
    onboarding: 'Verify Tax/Bank KYC & Approve',
    rfqWo: 'Read Financial Terms',
    mbGrn: 'Execute 3-Way Match Gate',
    raBilling: 'Approve AP, Create & E-Sign GST Bills',
    financeRetention: 'Release Payments & Retention',
    portalExport: 'Export AP Aging & TDS',
  },
  {
    role: 'Vendor Portal (External)',
    onboarding: 'Upload KYC & Compliance Docs',
    rfqWo: 'Read-Only Assigned PO/WOs',
    mbGrn: 'Read Certified Progress',
    raBilling: 'Submit Invoice & Track Status',
    financeRetention: 'Read Payment & Retention Status',
    portalExport: 'Download Payment Advice',
  },
];

export const REST_INTEGRATION_ENDPOINTS = [
  {
    method: 'POST',
    path: '/api/v1/accounting/gl-journals/ra-bill',
    system: 'Finance / General Ledger',
    purpose: 'Posts approved RA Bill expense, GST input credit, TDS payable, Retention liability, and Vendor AP sub-ledger credit.',
  },
  {
    method: 'POST',
    path: '/api/v1/inventory/grn/three-way-match',
    system: 'Inventory & Site Store',
    purpose: 'Validates PO qty vs. Site GRN receipt vs. Vendor Tax Invoice and checks free-issue cement/steel reconciliation penalties.',
  },
  {
    method: 'GET',
    path: '/api/v1/projects/:projectCode/boq-commitments',
    system: 'Project Management (BOQ/WBS)',
    purpose: 'Syncs BOQ budgets against awarded Subcontract WO + VO commitments to prevent budget overrun before PO/WO release.',
  },
  {
    method: 'POST',
    path: '/api/v1/notifications/compliance-alerts',
    system: 'Email / WhatsApp / SMS Gateway',
    purpose: 'Dispatches automated 30 / 15 / 7-day expiry reminders for WC/CAR policies, Safety Certificates, and Performance Bank Guarantees.',
  },
  {
    method: 'POST',
    path: '/api/v1/vendors/:vendorId/scorecard-sync',
    system: 'Procurement RFQ Engine',
    purpose: 'Recomputes 0–100 weighted rating after every GRN/RA Bill and raises RFQ warning/blacklist gate when score drops below 60.',
  },
];
