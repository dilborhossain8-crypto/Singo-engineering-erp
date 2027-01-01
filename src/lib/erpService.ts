import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  WORKSPACE_ID,
} from './firebase';
import {
  DuplicateAlertPayload,
  DuplicateEntryError,
  normKey,
  normStrictCode,
  runGuardedAction,
  showDuplicateBlockedDialog,
} from './actionGuard';
import {
  AccountantSignatoryProfile,
  ActiveUserPresence,
  ApprovalDocType,
  ApprovalItem,
  ApprovalSourceCollection,
  BankAccountRecord,
  BankTransactionRecord,
  CcLoanRecord,
  CompanyEntity,
  DocumentStatus,
  DocumentStoreRecord,
  EmployeeRecord,
  FixedAssetRecord,
  GstBillRecord,
  HoStatus,
  LetterRecord,
  LIMITS,
  MasterItem,
  OperationalModule,
  OperationalRecord,
  PaymentMode,
  PayslipTemplate,
  ProjectRecord,
  RbacRoleRule,
  SalarySlipRecord,
  SalesEntryRecord,
  SiteExpenseRecord,
  TenderRecord,
  TermLoanRecord,
  UserProfile,
  UserSignatoryProfile,
  VendorDocument,
  VendorEvaluation,
  VendorOnboardingStage,
  VendorPaymentStatus,
  VendorRaBill,
  VendorRecord,
  VendorWorkOrder,
  WoBoqItem,
  WoBoqItemStatus,
  WoBoqRevisionRecord,
  WoRaBillLineItem,
  WoRaBillRecord,
} from './types';
import { clampStr, sanitizeCode, slugId } from './format';
import { computeExpiryAlert, deriveFinancialYear } from './docFileStore';
import { computeTermLoanDetails } from './loanCalculations';
import { DEFAULT_RBAC_MATRIX, roleToKey } from './rbac';
import { buildSeedBatch } from './seedData';

export interface MakerContext {
  uid: string;
  makerName: string;
}

function moduleToDocType(module: OperationalModule, subType: string): ApprovalDocType {
  const lower = subType.toLowerCase();
  if (lower.includes('indent')) return 'Indent';
  if (lower.includes('purchase order')) return 'Purchase Order';
  if (lower.includes('variation') || lower.includes('extra')) return 'Variation Order';
  if (lower.includes('ra bill')) return 'RA Bill';
  if (lower.includes('subcontractor') || lower.includes('work order')) return 'Work Order';
  switch (module) {
    case 'contract':
      return 'Contract';
    case 'planning':
      return 'DPR';
    case 'procurement':
      return 'Purchase Order';
    case 'inventory':
      return 'Inventory';
    case 'fleet':
      return 'Fleet';
    case 'payroll':
      return 'Payroll';
    case 'billing':
      return 'RA Bill';
    case 'qaqc':
      return 'QA/QC';
    case 'finance':
      return 'Finance';
    case 'dlp':
      return 'DLP';
    default:
      return 'Indent';
  }
}

async function syncActiveUserPresence(params: {
  uid: string;
  displayName: string;
  role: UserProfile['role'];
  department?: string;
  status: UserProfile['status'];
  isSuperAdmin: boolean;
  touchLogin?: boolean;
}): Promise<void> {
  try {
    const ref = doc(db, 'activeUsers', params.uid);
    const snap = await getDoc(ref);
    const payload = cleanOptional({
      uid: params.uid,
      workspaceId: WORKSPACE_ID,
      displayName: clampStr(params.displayName, 120),
      role: params.role,
      department: clampStr(params.department || 'Operations', 80),
      status: params.status,
      isSuperAdmin: Boolean(params.isSuperAdmin),
      ...(params.touchLogin ? { lastLoginAt: serverTimestamp() } : {}),
      updatedAt: serverTimestamp(),
    });
    if (snap.exists()) {
      await setDoc(ref, {
        ...payload,
        ...(snap.data()?.lastLoginAt && !params.touchLogin
          ? { lastLoginAt: snap.data()?.lastLoginAt }
          : {}),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        lastLoginAt: serverTimestamp(),
      });
    }
  } catch (err) {
    // Non-blocking presence sync so login never breaks
    console.warn('Active user presence sync skipped:', err);
  }
}

export type UserAccessDeniedReason = 'not_provisioned' | 'suspended' | 'pending';

export class UserAccessDeniedError extends Error {
  readonly reason: UserAccessDeniedReason;
  constructor(reason: UserAccessDeniedReason, message: string) {
    super(message);
    this.name = 'UserAccessDeniedError';
    this.reason = reason;
  }
}

export async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const isAdminEmail = (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
    if (snap.exists()) {
      const existingProfile = { id: snap.id, ...(snap.data() as UserProfile) };
      if (!isAdminEmail && existingProfile.status === 'suspended') {
        throw new UserAccessDeniedError(
          'suspended',
          'Your ERP account has been suspended by an Administrator. Contact Head Office to restore access.'
        );
      }
      if (!isAdminEmail && existingProfile.status === 'pending') {
        throw new UserAccessDeniedError(
          'pending',
          'Your ERP account is awaiting Administrator activation. Please contact your Admin.'
        );
      }
      await syncActiveUserPresence({
        uid: existingProfile.uid,
        displayName: existingProfile.displayName,
        role: existingProfile.role,
        department: existingProfile.department,
        status: existingProfile.status,
        isSuperAdmin: isAdminEmail,
        touchLogin: true,
      });
      return existingProfile;
    }

    // Only the bootstrapped Super Admin can auto-initialize their own profile.
    // All other ERP users must be explicitly created by an Admin.
    if (!isAdminEmail) {
      throw new UserAccessDeniedError(
        'not_provisioned',
        'No ERP user account was found for this login. Only an Administrator can create new ERP users.'
      );
    }

    const profile: Record<string, unknown> = {
      uid: user.uid,
      email: clampStr(user.email || 'user@singoengineering.in', 180),
      displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Super Admin', 120),
      role: 'Director',
      department: 'Head Office — Executive',
      workspaceId: WORKSPACE_ID,
      companyId: 'SEIPL-HQ',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    const fresh = await getDoc(ref);
    const createdProfile = { id: fresh.id, ...(fresh.data() as UserProfile) };
    await syncActiveUserPresence({
      uid: createdProfile.uid,
      displayName: createdProfile.displayName,
      role: createdProfile.role,
      department: createdProfile.department,
      status: createdProfile.status,
      isSuperAdmin: true,
      touchLogin: true,
    });
    return createdProfile;
  } catch (err) {
    if (err instanceof UserAccessDeniedError) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchAllErpData(isAdmin: boolean) {
  const loadCol = async <T,>(name: string, maxRows = 150): Promise<T[]> => {
    try {
      const q = query(
        collection(db, name),
        where('workspaceId', '==', WORKSPACE_ID),
        limit(maxRows)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, name);
    }
  };

  const [
    companies,
    masterItems,
    tenders,
    projects,
    operations,
    approvals,
    letters,
    documents,
    userSignatories,
    vendors,
    vendorDocuments,
    vendorWorkOrders,
    vendorBills,
    vendorEvaluations,
    activeUsers,
    employees,
    salarySlips,
    payslipTemplates,
    rbacMatrix,
    salesEntries,
    gstBills,
    accountantSignatories,
    bankAccounts,
    bankTransactions,
    termLoans,
    ccLoans,
    woBoqItems,
    woBoqRevisions,
    woRaBills,
    siteExpenses,
    fixedAssets,
  ] = await Promise.all([
    loadCol<CompanyEntity>('companies'),
    loadCol<MasterItem>('masterItems'),
    loadCol<TenderRecord>('tenders'),
    loadCol<ProjectRecord>('projects'),
    loadCol<OperationalRecord>('operations'),
    loadCol<ApprovalItem>('approvals'),
    loadCol<LetterRecord>('letters', 300),
    loadCol<DocumentStoreRecord>('documents', 250),
    loadCol<UserSignatoryProfile>('userSignatories', 150),
    loadCol<VendorRecord>('vendors'),
    loadCol<VendorDocument>('vendorDocuments'),
    loadCol<VendorWorkOrder>('vendorWorkOrders'),
    loadCol<VendorRaBill>('vendorBills'),
    loadCol<VendorEvaluation>('vendorEvaluations'),
    loadCol<ActiveUserPresence>('activeUsers', 120),
    loadCol<EmployeeRecord>('employees', 200),
    loadCol<SalarySlipRecord>('salarySlips', 250),
    loadCol<PayslipTemplate>('payslipTemplates', 20),
    loadCol<RbacRoleRule>('rbacMatrix', 30),
    loadCol<SalesEntryRecord>('salesEntries', 250),
    loadCol<GstBillRecord>('gstBills', 250),
    loadCol<AccountantSignatoryProfile>('accountantSignatories', 100),
    loadCol<BankAccountRecord>('bankAccounts', 100),
    loadCol<BankTransactionRecord>('bankTransactions', 400),
    loadCol<TermLoanRecord>('termLoans', 150),
    loadCol<CcLoanRecord>('ccLoans', 100),
    loadCol<WoBoqItem>('woBoqItems', 500),
    loadCol<WoBoqRevisionRecord>('woBoqRevisions', 200),
    loadCol<WoRaBillRecord>('woRaBills', 250),
    loadCol<SiteExpenseRecord>('siteExpenses', 500),
    loadCol<FixedAssetRecord>('fixedAssets', 300),
  ]);

  let users: UserProfile[] = [];
  if (isAdmin) {
    try {
      const uSnap = await getDocs(query(collection(db, 'users'), limit(100)));
      users = uSnap.docs.map((d) => ({ id: d.id, ...(d.data() as UserProfile) }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  }

  const result = {
    companies,
    masterItems,
    tenders,
    projects,
    operations,
    approvals,
    letters,
    documents,
    userSignatories,
    vendors,
    vendorDocuments,
    vendorWorkOrders,
    vendorBills,
    vendorEvaluations,
    activeUsers,
    employees,
    salarySlips,
    payslipTemplates,
    rbacMatrix,
    salesEntries,
    gstBills,
    accountantSignatories,
    bankAccounts,
    bankTransactions,
    termLoans,
    ccLoans,
    woBoqItems,
    woBoqRevisions,
    woRaBills,
    siteExpenses,
    fixedAssets,
    users,
  };

  Object.entries(result).forEach(([col, rows]) => {
    latestWorkspaceCache.set(col, rows as unknown as Array<Record<string, unknown>>);
  });

  return result;
}

// ============================================================================
// Centralized In-Memory Workspace Cache for Zero-Index Duplicate Prevention
// ============================================================================
const latestWorkspaceCache = new Map<string, Array<Record<string, unknown>>>();

async function getCollectionSnapshot<T extends object = Record<string, unknown>>(
  collectionName: string
): Promise<T[]> {
  const cached = latestWorkspaceCache.get(collectionName);
  if (cached) {
    return cached as unknown as T[];
  }
  try {
    const q =
      collectionName === 'users'
        ? query(collection(db, 'users'), limit(200))
        : query(collection(db, collectionName), where('workspaceId', '==', WORKSPACE_ID), limit(500));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
    latestWorkspaceCache.set(collectionName, rows);
    return rows as unknown as T[];
  } catch {
    return [];
  }
}

function upsertCacheRow(
  collectionName: string,
  idOrRow: string | object,
  data?: object
): void {
  const existing = latestWorkspaceCache.get(collectionName);
  if (!existing) return;
  const rowData = (typeof idOrRow === 'string' ? data || {} : idOrRow) as Record<string, unknown>;
  const id = typeof idOrRow === 'string' ? idOrRow : String(rowData.id || rowData.uid || '');
  if (!id) return;
  const idx = existing.findIndex((r) => r.id === id || r.uid === id);
  const nextRow = idx >= 0 ? { ...existing[idx], ...rowData, id } : { ...rowData, id };
  if (idx >= 0) {
    const copy = existing.slice();
    copy[idx] = nextRow;
    latestWorkspaceCache.set(collectionName, copy);
  } else {
    latestWorkspaceCache.set(collectionName, [nextRow, ...existing]);
  }
}

function removeCacheRow(collectionName: string, id: string): void {
  const existing = latestWorkspaceCache.get(collectionName);
  if (!existing) return;
  latestWorkspaceCache.set(
    collectionName,
    existing.filter((r) => r.id !== id && r.uid !== id)
  );
}

function fmtAmt(val: number | undefined | null): string {
  const n = Number(val) || 0;
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function humanizeCollection(name: string): string {
  const map: Record<string, string> = {
    users: 'ERP User',
    companies: 'Company / JV Entity',
    masterItems: 'Master Library Item',
    tenders: 'Tender Record',
    projects: 'Work Order / Project',
    operations: 'Operational Entry',
    approvals: 'HO Approval Record',
    letters: 'Official Letter / Document',
    documents: 'Document Vault Record',
    vendors: 'Vendor / Subcontractor',
    vendorDocuments: 'Vendor Compliance Document',
    vendorWorkOrders: 'Vendor Work Order / PO',
    vendorBills: 'Vendor RA Bill / Invoice',
    vendorEvaluations: 'Vendor Evaluation',
    employees: 'Employee Record',
    salarySlips: 'Salary Slip',
    salesEntries: 'Sales Entry',
    gstBills: 'GST Tax Bill',
    bankAccounts: 'Bank Account',
    bankTransactions: 'Bank Transaction',
    termLoans: 'Term Loan',
    ccLoans: 'CC / OD Facility',
    woRaBills: 'WO RA Bill',
    woBoqItems: 'WO BOQ Item',
    siteExpenses: 'WO Site Expense',
    fixedAssets: 'Fixed Asset',
  };
  return map[name] || name;
}

function cleanOptional<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') {
      out[k] = v;
    }
  }
  return out;
}

// --- Admin User CRUD (Add / Edit / Remove) ---
export async function createAdminUser(data: {
  authUid?: string;
  displayName: string;
  email: string;
  role: UserProfile['role'];
  department?: string;
  companyId?: string;
  status: UserProfile['status'];
  passwordSetBy?: string;
}): Promise<string> {
  const lowerEmail = data.email.trim().toLowerCase();
  return runGuardedAction(
    {
      lockKey: `users:create:${normKey(lowerEmail)}`,
      checkDuplicate: async () => {
        const users = await getCollectionSnapshot<UserProfile & Record<string, unknown>>('users');
        const hit = users.find((u) => normKey(u.email) === normKey(lowerEmail));
        if (hit) {
          return {
            title: 'Duplicate User Not Accepted',
            message: 'An ERP user with this corporate email address already exists.',
            fieldLabel: 'Corporate Email',
            duplicateValue: lowerEmail,
            existingSummary: `${hit.displayName} (${hit.role})`,
          };
        }
        return null;
      },
      confirm: {
        title: 'Confirm Add ERP User',
        message: 'Create this user profile in the Singo Engineering ERP directory?',
        confirmLabel: 'Create User',
        details: [
          { label: 'Full Name', value: data.displayName },
          { label: 'Email', value: lowerEmail },
          { label: 'Role', value: data.role },
          { label: 'Department', value: data.department || 'Operations' },
        ],
      },
    },
    async () => {
      const uid =
        data.authUid && /^[a-zA-Z0-9_-]{1,128}$/.test(data.authUid) ? data.authUid : slugId('usr');
      const path = `users/${uid}`;
      try {
        const record = cleanOptional({
          uid,
          displayName: clampStr(data.displayName, 120),
          email: clampStr(lowerEmail, 180),
          role: data.role,
          department: clampStr(data.department || 'Operations', 80),
          workspaceId: WORKSPACE_ID,
          companyId: clampStr(data.companyId || 'SEIPL-HQ', 64),
          status: data.status,
          passwordResetRequestedAt: data.passwordSetBy ? new Date().toISOString() : undefined,
          passwordResetBy: data.passwordSetBy ? clampStr(data.passwordSetBy, 120) : undefined,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'users', uid), record);
        upsertCacheRow('users', uid, { ...record, uid, email: lowerEmail });
        await syncActiveUserPresence({
          uid,
          displayName: data.displayName,
          role: data.role,
          department: data.department,
          status: data.status,
          isSuperAdmin: lowerEmail === BOOTSTRAPPED_ADMIN_EMAIL,
        });
        return uid;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function linkProvisionedAuthUidForUser(
  existingUser: UserProfile,
  realAuthUid: string,
  setByName: string
): Promise<void> {
  const path = `users/${realAuthUid}`;
  const lowerEmail = (existingUser.email || '').trim().toLowerCase();
  const nowIso = new Date().toISOString();
  try {
    const targetRef = doc(db, 'users', realAuthUid);
    const existingSnap = await getDoc(targetRef);

    if (existingSnap.exists()) {
      await updateDoc(
        targetRef,
        cleanOptional({
          displayName: clampStr(existingUser.displayName, 120),
          email: clampStr(lowerEmail, 180),
          department: clampStr(existingUser.department || 'Operations', 80),
          companyId: clampStr(existingUser.companyId || 'SEIPL-HQ', 64),
          status: existingUser.status || 'active',
          passwordResetRequestedAt: nowIso,
          passwordResetBy: clampStr(setByName, 120),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(
        targetRef,
        cleanOptional({
          uid: realAuthUid,
          displayName: clampStr(existingUser.displayName, 120),
          email: clampStr(lowerEmail, 180),
          role: existingUser.role,
          department: clampStr(existingUser.department || 'Operations', 80),
          workspaceId: existingUser.workspaceId || WORKSPACE_ID,
          companyId: clampStr(existingUser.companyId || 'SEIPL-HQ', 64),
          status: existingUser.status || 'active',
          passwordResetRequestedAt: nowIso,
          passwordResetBy: clampStr(setByName, 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    await syncActiveUserPresence({
      uid: realAuthUid,
      displayName: existingUser.displayName,
      role: existingUser.role,
      department: existingUser.department,
      status: existingUser.status || 'active',
      isSuperAdmin: lowerEmail === BOOTSTRAPPED_ADMIN_EMAIL,
    });

    // Clean up old pre-provisioned synthetic directory doc so the user isn't duplicated
    if (existingUser.uid && existingUser.uid !== realAuthUid) {
      await deleteDoc(doc(db, 'users', existingUser.uid)).catch(() => {});
      await deleteDoc(doc(db, 'activeUsers', existingUser.uid)).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateAdminUser(
  targetUid: string,
  data: {
    displayName: string;
    email: string;
    role: UserProfile['role'];
    department?: string;
    companyId?: string;
    status: UserProfile['status'];
  },
  allowRoleChange = false
): Promise<void> {
  const lowerEmail = data.email.trim().toLowerCase();
  return runGuardedAction(
    {
      lockKey: `users:update:${targetUid}`,
      checkDuplicate: async () => {
        const users = await getCollectionSnapshot<UserProfile & Record<string, unknown>>('users');
        const hit = users.find(
          (u) => u.uid !== targetUid && u.id !== targetUid && normKey(u.email) === normKey(lowerEmail)
        );
        if (hit) {
          return {
            title: 'Duplicate Email Not Accepted',
            message: 'Another ERP user already uses this email address.',
            fieldLabel: 'Corporate Email',
            duplicateValue: lowerEmail,
            existingSummary: `${hit.displayName} (${hit.role})`,
          };
        }
        return null;
      },
      confirm: {
        title: 'Confirm Update ERP User',
        message: 'Save these profile changes to the ERP user directory?',
        confirmLabel: 'Save Changes',
        details: [
          { label: 'Full Name', value: data.displayName },
          { label: 'Email', value: lowerEmail },
          { label: 'Role', value: data.role },
          { label: 'Status', value: data.status },
        ],
      },
    },
    async () => {
      const path = `users/${targetUid}`;
      try {
        const updatePayload: Record<string, unknown> = {
          displayName: clampStr(data.displayName, 120),
          email: clampStr(lowerEmail, 180),
          department: clampStr(data.department || 'Operations', 80),
          companyId: clampStr(data.companyId || 'SEIPL-HQ', 64),
          status: data.status,
          updatedAt: serverTimestamp(),
        };
        if (allowRoleChange) {
          updatePayload.role = data.role;
        }
        await updateDoc(doc(db, 'users', targetUid), cleanOptional(updatePayload));
        upsertCacheRow('users', targetUid, { ...updatePayload, uid: targetUid, email: lowerEmail });
        await syncActiveUserPresence({
          uid: targetUid,
          displayName: data.displayName,
          role: data.role,
          department: data.department,
          status: data.status,
          isSuperAdmin: lowerEmail === BOOTSTRAPPED_ADMIN_EMAIL,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function recordUserPasswordResetAudit(
  targetUid: string,
  requestedByName: string
): Promise<void> {
  const path = `users/${targetUid}`;
  try {
    await updateDoc(doc(db, 'users', targetUid), {
      passwordResetRequestedAt: new Date().toISOString(),
      passwordResetBy: clampStr(requestedByName, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserRole(
  targetUid: string,
  role: UserProfile['role'],
  status: UserProfile['status']
): Promise<void> {
  const cachedUsers = await getCollectionSnapshot<UserProfile & Record<string, unknown>>('users');
  const existing = cachedUsers.find((u) => u.uid === targetUid || u.id === targetUid);
  return runGuardedAction(
    {
      lockKey: `users:role:${targetUid}`,
      confirm: {
        title: 'Confirm User Role / Status Change',
        message: 'Apply this RBAC role and account status update?',
        confirmLabel: 'Update Access',
        details: [
          { label: 'User', value: existing?.displayName || targetUid },
          { label: 'New Role', value: role },
          { label: 'Status', value: status },
        ],
      },
    },
    async () => {
      const path = `users/${targetUid}`;
      try {
        await updateDoc(doc(db, 'users', targetUid), {
          role,
          status,
          updatedAt: serverTimestamp(),
        });
        upsertCacheRow('users', targetUid, { role, status });
        const userSnap = await getDoc(doc(db, 'users', targetUid));
        if (userSnap.exists()) {
          const u = userSnap.data() as UserProfile;
          await syncActiveUserPresence({
            uid: targetUid,
            displayName: u.displayName,
            role,
            department: u.department,
            status,
            isSuperAdmin: (u.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL,
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

// --- Helper: Auto-enqueue mandatory Head Office approval for every new entry ---
async function enqueueHoApproval(params: {
  uid: string;
  makerName: string;
  docType: ApprovalDocType;
  refNo: string;
  projectCode?: string;
  title: string;
  amount?: number;
  requiredRole?: ApprovalItem['requiredRole'];
  sourceCollection: ApprovalSourceCollection;
  sourceId: string;
}): Promise<string> {
  const id = slugId('ho');
  const path = `approvals/${id}`;
  try {
    await setDoc(
      doc(db, 'approvals', id),
      cleanOptional({
        ownerId: params.uid,
        workspaceId: WORKSPACE_ID,
        docType: params.docType,
        refNo: clampStr(params.refNo, LIMITS.refMax),
        projectCode: clampStr(params.projectCode, 40),
        title: clampStr(params.title, 180),
        amount: Math.max(0, Number(params.amount) || 0),
        makerName: clampStr(params.makerName || 'Site User', 120),
        requiredRole: params.requiredRole || 'Head Office Approver',
        stage: 'Checker',
        sourceCollection: params.sourceCollection,
        sourceId: params.sourceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Companies ---
export async function saveCompany(
  uid: string,
  data: Omit<CompanyEntity, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  makerName = 'ERP User'
): Promise<string> {
  const code = sanitizeCode(data.code, LIMITS.codeMax);
  return runGuardedAction(
    {
      lockKey: `companies:${existingId || normStrictCode(code)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<CompanyEntity & Record<string, unknown>>('companies');
        const byCode = rows.find((r) => r.id !== existingId && normStrictCode(r.code) === normStrictCode(code));
        if (byCode) {
          return {
            title: 'Duplicate Company Code Not Accepted',
            message: 'A company or JV entity with this Entity Code is already registered.',
            fieldLabel: 'Entity Code',
            duplicateValue: code,
            existingSummary: `${byCode.name} (${byCode.entityType})`,
          };
        }
        if (data.gstin && normStrictCode(data.gstin)) {
          const byGstin = rows.find(
            (r) => r.id !== existingId && normStrictCode(r.gstin) === normStrictCode(data.gstin)
          );
          if (byGstin) {
            return {
              title: 'Duplicate GSTIN Not Accepted',
              message: 'This GSTIN is already registered to another company entity.',
              fieldLabel: 'GSTIN',
              duplicateValue: data.gstin.trim(),
              existingSummary: `${byGstin.code} · ${byGstin.name}`,
            };
          }
        }
        const byName = rows.find((r) => r.id !== existingId && normKey(r.name) === normKey(data.name));
        if (byName) {
          return {
            title: 'Duplicate Company Name Not Accepted',
            message: 'A company with this exact legal name already exists.',
            fieldLabel: 'Legal Name',
            duplicateValue: data.name.trim(),
            existingSummary: `${byName.code} (${byName.entityType})`,
          };
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Company / JV' : 'Confirm Register Company / JV',
        message: existingId
          ? 'Save updates to this company / JV entity?'
          : 'Register this company / JV entity and submit to Head Office?',
        confirmLabel: existingId ? 'Save Changes' : 'Register Company',
        details: [
          { label: 'Entity Code', value: code },
          { label: 'Legal Name', value: data.name },
          { label: 'Type', value: data.entityType },
          ...(data.gstin ? [{ label: 'GSTIN', value: data.gstin }] : []),
        ],
      },
    },
    async () => {
      const id = existingId || slugId('cmp');
      const path = `companies/${id}`;
      try {
        const ref = doc(db, 'companies', id);
        if (existingId) {
          const upd = cleanOptional({
            name: clampStr(data.name, LIMITS.nameMax),
            entityType: data.entityType,
            gstin: clampStr(data.gstin, 20),
            pan: clampStr(data.pan, 16),
            sharePercent: Number(data.sharePercent) || 100,
            leadPartner: clampStr(data.leadPartner, 120),
            status: data.status,
            updatedAt: serverTimestamp(),
          });
          await updateDoc(ref, upd);
          upsertCacheRow('companies', id, upd);
        } else {
          const docData = cleanOptional({
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            code,
            name: clampStr(data.name, LIMITS.nameMax),
            entityType: data.entityType,
            gstin: clampStr(data.gstin, 20),
            pan: clampStr(data.pan, 16),
            sharePercent: Number(data.sharePercent) || 100,
            leadPartner: clampStr(data.leadPartner, 120),
            status: data.status,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(ref, docData);
          upsertCacheRow('companies', id, docData);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Company',
            refNo: code,
            title: `New Company / JV: ${data.name}`,
            sourceCollection: 'companies',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

// --- Master Items ---
export async function saveMasterItem(
  uid: string,
  data: Omit<MasterItem, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  makerName = 'ERP User'
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `masterItems:${existingId || normStrictCode(data.code)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<MasterItem & Record<string, unknown>>('masterItems');
        const byCode = rows.find(
          (r) => r.id !== existingId && normStrictCode(r.code) === normStrictCode(data.code)
        );
        if (byCode) {
          return {
            title: 'Duplicate Master Item Code Not Accepted',
            message: 'A master library item with this Item Code already exists.',
            fieldLabel: 'Item Code',
            duplicateValue: data.code.trim(),
            existingSummary: `${byCode.category} · ${byCode.name}`,
          };
        }
        const byName = rows.find(
          (r) =>
            r.id !== existingId &&
            normKey(r.category) === normKey(data.category) &&
            normKey(r.name) === normKey(data.name)
        );
        if (byName) {
          return {
            title: 'Duplicate Master Item Not Accepted',
            message: 'An item with the same Category and Name already exists in the Master Library.',
            fieldLabel: `${data.category} Name`,
            duplicateValue: data.name.trim(),
            existingSummary: `Code: ${byName.code}`,
          };
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Master Item' : 'Confirm Add Master Item',
        message: existingId
          ? 'Save updates to this Master Library item?'
          : 'Add this item to the Master Library and queue for Head Office approval?',
        confirmLabel: existingId ? 'Save Changes' : 'Add Master Item',
        details: [
          { label: 'Code', value: data.code },
          { label: 'Item Name', value: data.name },
          { label: 'Category', value: data.category },
          { label: 'Standard Rate', value: `${fmtAmt(data.standardRate)} / ${data.unit}` },
        ],
      },
    },
    async () => {
      const id = existingId || slugId('mst');
      const path = `masterItems/${id}`;
      try {
        const ref = doc(db, 'masterItems', id);
        const payload = cleanOptional({
          category: data.category,
          code: clampStr(data.code, 40),
          name: clampStr(data.name, LIMITS.nameMax),
          hsnOrRef: clampStr(data.hsnOrRef, 40),
          unit: clampStr(data.unit, LIMITS.unitMax),
          standardRate: Math.max(0, Number(data.standardRate) || 0),
          gstRate: Number(data.gstRate) || 0,
          sector: data.sector || 'BOTH',
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, payload);
          upsertCacheRow('masterItems', id, payload);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...payload,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('masterItems', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Master Item',
            refNo: clampStr(data.code, 40),
            title: `${data.category}: ${data.name}`,
            amount: data.standardRate,
            sourceCollection: 'masterItems',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

// --- Tenders ---
export async function saveTender(
  uid: string,
  data: Omit<TenderRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  makerName = 'ERP User'
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `tenders:${existingId || normStrictCode(data.tenderNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<TenderRecord & Record<string, unknown>>('tenders');
        const hit = rows.find(
          (r) => r.id !== existingId && normStrictCode(r.tenderNo) === normStrictCode(data.tenderNo)
        );
        if (hit) {
          return {
            title: 'Duplicate Tender No. Not Accepted',
            message: 'A tender with this Tender / NIT Number is already registered.',
            fieldLabel: 'Tender / NIT No.',
            duplicateValue: data.tenderNo.trim(),
            existingSummary: `${hit.title} (${hit.authority})`,
          };
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Tender' : 'Confirm Save Tender',
        message: existingId
          ? 'Save changes to this tender record?'
          : 'Create this tender entry and submit to Head Office for approval?',
        confirmLabel: existingId ? 'Save Changes' : 'Create Tender',
        details: [
          { label: 'Tender No.', value: data.tenderNo },
          { label: 'Title', value: data.title },
          { label: 'Authority', value: data.authority || '—' },
          { label: 'Estimated Value', value: fmtAmt(data.estimatedValue) },
        ],
      },
    },
    async () => {
      const id = existingId || slugId('tnd');
      const path = `tenders/${id}`;
      try {
        const ref = doc(db, 'tenders', id);
        const mutable = cleanOptional({
          title: clampStr(data.title, LIMITS.titleMax),
          portal: data.portal,
          sector: data.sector,
          authority: clampStr(data.authority, LIMITS.partyMax),
          dueDate: clampStr(data.dueDate, LIMITS.dateMax),
          estimatedValue: Math.max(0, Number(data.estimatedValue) || 0),
          emdAmount: Math.max(0, Number(data.emdAmount) || 0),
          bgType: data.bgType || 'None',
          bgExpiry: clampStr(data.bgExpiry, LIMITS.dateMax),
          overheadPercent: Number(data.overheadPercent) || 0,
          profitPercent: Number(data.profitPercent) || 0,
          jvPartner: clampStr(data.jvPartner, 120),
          jvSharePercent: Number(data.jvSharePercent) || 0,
          status: data.status,
          notes: clampStr(data.notes, LIMITS.notesMax),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
          upsertCacheRow('tenders', id, mutable);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            tenderNo: clampStr(data.tenderNo, LIMITS.refMax),
            hoStatus: 'Pending',
            ...mutable,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('tenders', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Tender',
            refNo: data.tenderNo,
            title: `Tender: ${data.title}`,
            amount: data.estimatedValue,
            sourceCollection: 'tenders',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

// --- Projects ---
export async function saveProject(
  uid: string,
  data: Omit<ProjectRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  makerName = 'ERP User'
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `projects:${existingId || normStrictCode(data.projectCode)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<ProjectRecord & Record<string, unknown>>('projects');
        const byCode = rows.find(
          (r) => r.id !== existingId && normStrictCode(r.projectCode) === normStrictCode(data.projectCode)
        );
        if (byCode) {
          return {
            title: 'Duplicate Project / WO Code Not Accepted',
            message: 'A Work Order / Project with this Project Code already exists.',
            fieldLabel: 'Project / WO Code',
            duplicateValue: data.projectCode.trim(),
            existingSummary: `${byCode.name} (${byCode.client})`,
          };
        }
        if (data.loaRef && normStrictCode(data.loaRef)) {
          const byLoa = rows.find(
            (r) => r.id !== existingId && normStrictCode(r.loaRef) === normStrictCode(data.loaRef)
          );
          if (byLoa) {
            return {
              title: 'Duplicate LoA / WO Reference Not Accepted',
              message: 'This LoA / Work Order reference number is already linked to another project.',
              fieldLabel: 'LoA / WO Ref',
              duplicateValue: data.loaRef.trim(),
              existingSummary: `${byLoa.projectCode} · ${byLoa.name}`,
            };
          }
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Work Order / Project' : 'Confirm Register Work Order / Project',
        message: existingId
          ? 'Save updates to this Work Order / Project?'
          : 'Register this Work Order / Project and submit to Head Office?',
        confirmLabel: existingId ? 'Save Changes' : 'Register Work Order',
        details: [
          { label: 'Project Code', value: data.projectCode },
          { label: 'Work Name', value: data.name },
          { label: 'Client', value: data.client },
          { label: 'Contract Value', value: fmtAmt(data.contractValue) },
        ],
      },
    },
    async () => {
      const id = existingId || slugId('prj');
      const path = `projects/${id}`;
      try {
        const ref = doc(db, 'projects', id);
        const mutable = cleanOptional({
          name: clampStr(data.name, 180),
          client: clampStr(data.client, LIMITS.partyMax),
          sector: data.sector,
          departmentType: clampStr(data.departmentType, 60),
          companyCode: clampStr(data.companyCode, LIMITS.codeMax),
          contractValue: Math.max(0, Number(data.contractValue) || 0),
          budgetCost: Math.max(0, Number(data.budgetCost) || 0),
          committedCost: Math.max(0, Number(data.committedCost) || 0),
          actualCost: Math.max(0, Number(data.actualCost) || 0),
          progressPercent: Math.min(100, Math.max(0, Number(data.progressPercent) || 0)),
          startDate: clampStr(data.startDate, LIMITS.dateMax),
          endDate: clampStr(data.endDate, LIMITS.dateMax),
          ldClause: clampStr(data.ldClause, 160),
          escalationRule: clampStr(data.escalationRule, 160),
          loaRef: clampStr(data.loaRef, 80),
          dlpMonths: Math.max(0, Number(data.dlpMonths) || 12),
          retentionPercent: Math.max(0, Number(data.retentionPercent) || 5),
          status: data.status,
          location: clampStr(data.location, 120),
          dprFileName: clampStr(data.dprFileName, 200),
          dprFileMimeType: clampStr(data.dprFileMimeType, 100),
          dprLocalFileKey: data.dprLocalFileKey ? clampStr(data.dprLocalFileKey, 128) : undefined,
          dprFileUrl: clampStr(data.dprFileUrl, 500),
          dprUploadedAt: clampStr(data.dprUploadedAt, 40),
          boqRevisionNo:
            data.boqRevisionNo !== undefined ? Math.max(0, Math.round(Number(data.boqRevisionNo) || 0)) : undefined,
          boqLastRevisedAt: clampStr(data.boqLastRevisedAt, 40),
          boqRevisionRef: clampStr(data.boqRevisionRef, 80),
          boqRevisionNotes: clampStr(data.boqRevisionNotes, 400),
          originalBoqValue:
            data.originalBoqValue !== undefined ? Math.max(0, Number(data.originalBoqValue) || 0) : undefined,
          revisedBoqValue:
            data.revisedBoqValue !== undefined ? Math.max(0, Number(data.revisedBoqValue) || 0) : undefined,
          boqItemCount:
            data.boqItemCount !== undefined ? Math.max(0, Math.round(Number(data.boqItemCount) || 0)) : undefined,
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
          upsertCacheRow('projects', id, mutable);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            projectCode: clampStr(data.projectCode, 40),
            hoStatus: 'Pending',
            ...mutable,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('projects', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Contract',
            refNo: data.loaRef || data.projectCode,
            projectCode: data.projectCode,
            title: `Client Contract: ${data.name}`,
            amount: data.contractValue,
            sourceCollection: 'projects',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

// --- Operational Records (Modules C-L) — Always Enqueues Mandatory HO Approval on Create ---
export async function saveOperation(
  uid: string,
  data: Omit<OperationalRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  makerName = 'ERP User'
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `operations:${existingId || `${data.module}:${normStrictCode(data.refNo)}`}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<OperationalRecord & Record<string, unknown>>('operations');
        const byRef = rows.find(
          (r) =>
            r.id !== existingId &&
            normKey(r.module) === normKey(data.module) &&
            normStrictCode(r.refNo) === normStrictCode(data.refNo)
        );
        if (byRef) {
          return {
            title: 'Duplicate Entry Ref No. Not Accepted',
            message: `A ${data.subType} / ${data.module} entry with this Reference No. already exists.`,
            fieldLabel: 'Reference No.',
            duplicateValue: data.refNo.trim(),
            existingSummary: `${byRef.subType} · ${byRef.title}${byRef.date ? ` (${byRef.date})` : ''}`,
          };
        }
        if (data.paymentRefNo && normStrictCode(data.paymentRefNo)) {
          const byPayRef = rows.find(
            (r) =>
              r.id !== existingId &&
              normStrictCode(r.paymentRefNo) === normStrictCode(data.paymentRefNo)
          );
          if (byPayRef) {
            return {
              title: 'Duplicate Payment Ref / UTR Not Accepted',
              message: 'This Payment Reference / UTR / Cheque No. has already been recorded on another entry.',
              fieldLabel: 'Payment Ref / UTR No.',
              duplicateValue: data.paymentRefNo.trim(),
              existingSummary: `${byPayRef.refNo} · ${byPayRef.title}`,
            };
          }
        }
        return null;
      },
      confirm: {
        title: existingId ? `Confirm Update ${data.subType}` : `Confirm Save ${data.subType}`,
        message: existingId
          ? 'Save updates to this operational record?'
          : 'Save this entry and submit to Head Office for approval?',
        confirmLabel: existingId ? 'Save Changes' : 'Save & Submit',
        details: [
          { label: 'Ref No.', value: data.refNo },
          { label: 'Title', value: data.title },
          ...(data.projectCode ? [{ label: 'Project', value: data.projectCode }] : []),
          ...(data.amount ? [{ label: 'Amount', value: fmtAmt(data.amount) }] : []),
          ...(data.paymentRefNo ? [{ label: 'Payment Ref', value: data.paymentRefNo }] : []),
        ],
      },
    },
    async () => {
      const id = existingId || slugId(data.module.slice(0, 6));
      const path = `operations/${id}`;
      try {
        const ref = doc(db, 'operations', id);
        const sanitizedMetrics = data.metrics
          ? Object.fromEntries(Object.entries(data.metrics).slice(0, 18))
          : undefined;
        const mutable = cleanOptional({
          subType: clampStr(data.subType, 60),
          projectCode: clampStr(data.projectCode, 40),
          sector: data.sector || 'BOTH',
          title: clampStr(data.title, LIMITS.titleMax),
          partyName: clampStr(data.partyName, LIMITS.partyMax),
          date: clampStr(data.date, LIMITS.dateMax),
          amount: data.amount !== undefined ? Number(data.amount) : undefined,
          quantity: data.quantity !== undefined ? Number(data.quantity) : undefined,
          unit: clampStr(data.unit, LIMITS.unitMax),
          status: existingId ? data.status : 'Pending',
          notes: clampStr(data.notes, LIMITS.notesMax),
          metrics: sanitizedMetrics,
          paymentRefNo: clampStr(data.paymentRefNo, 80),
          paymentMode: data.paymentMode,
          paymentReceiptName: clampStr(data.paymentReceiptName, 200),
          paymentReceiptMimeType: clampStr(data.paymentReceiptMimeType, 100),
          paymentReceiptLocalKey: data.paymentReceiptLocalKey
            ? clampStr(data.paymentReceiptLocalKey, 128)
            : undefined,
          paymentReceiptUrl: clampStr(data.paymentReceiptUrl, 500),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
          upsertCacheRow('operations', id, mutable);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            module: data.module,
            refNo: clampStr(data.refNo, LIMITS.refMax),
            ...mutable,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('operations', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: moduleToDocType(data.module, data.subType),
            refNo: data.refNo,
            projectCode: data.projectCode,
            title: `${data.subType}: ${data.title}`,
            amount: data.amount || 0,
            sourceCollection: 'operations',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

// --- Batch Import DPR Rows (Auto-Fetched Project-Wise + Queued for HO Approval) ---
export interface ImportedDprRow {
  projectCode: string;
  sector: 'GOV' | 'PRIVATE' | 'BOTH';
  refNo: string;
  date: string;
  title: string;
  quantity: number;
  unit: string;
  partyName?: string;
  notes?: string;
}

export async function importDprBatch(
  uid: string,
  makerName: string,
  rows: ImportedDprRow[]
): Promise<number> {
  if (rows.length === 0) return 0;
  const existingOps = await getCollectionSnapshot<OperationalRecord & Record<string, unknown>>('operations');
  const existingKeys = new Set(
    existingOps
      .filter((o) => o.module === 'planning')
      .map((o) => normStrictCode(o.refNo))
      .filter(Boolean)
  );
  const seenInBatch = new Set<string>();
  const uniqueRows: ImportedDprRow[] = [];
  let skippedDup = 0;

  for (const r of rows) {
    const k = normStrictCode(r.refNo);
    if (k && (existingKeys.has(k) || seenInBatch.has(k))) {
      skippedDup++;
      continue;
    }
    if (k) seenInBatch.add(k);
    uniqueRows.push(r);
  }

  if (uniqueRows.length === 0) {
    const payload: DuplicateAlertPayload = {
      title: 'Duplicate DPR Entries Not Accepted',
      message: `All ${rows.length} DPR rows are already recorded in the workspace.`,
      fieldLabel: 'DPR Batch',
      duplicateValue: `${rows.length} duplicate row(s)`,
    };
    await showDuplicateBlockedDialog(payload);
    throw new DuplicateEntryError(payload);
  }

  return runGuardedAction(
    {
      lockKey: `operations:importDpr:${rows.length}`,
      confirm: {
        title: 'Confirm Import DPR Entries',
        message:
          skippedDup > 0
            ? `Import ${uniqueRows.length} unique DPR row(s) and automatically skip ${skippedDup} duplicate row(s)?`
            : `Import ${uniqueRows.length} DPR log row(s) and queue them for Head Office approval?`,
        confirmLabel: `Import ${uniqueRows.length} Row(s)`,
        details: [
          { label: 'Unique New Rows', value: String(uniqueRows.length) },
          ...(skippedDup > 0 ? [{ label: 'Duplicates Skipped', value: String(skippedDup) }] : []),
          { label: 'Project', value: uniqueRows[0]?.projectCode || 'Multiple' },
        ],
      },
    },
    async () => {
      try {
        const chunkSize = 18; // 2 writes per row (operation + approval) <= 36 ops per batch
        let imported = 0;
        for (let i = 0; i < uniqueRows.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = uniqueRows.slice(i, i + chunkSize);
          for (const row of chunk) {
            const opId = slugId('dpr');
            const aprId = slugId('ho');
            const refNo = clampStr(row.refNo, LIMITS.refMax);
            const title = clampStr(row.title, LIMITS.titleMax);

            const opDoc = cleanOptional({
              ownerId: uid,
              workspaceId: WORKSPACE_ID,
              module: 'planning',
              subType: 'DPR Log',
              refNo,
              projectCode: clampStr(row.projectCode, 40),
              sector: row.sector,
              title,
              partyName: clampStr(row.partyName || makerName, LIMITS.partyMax),
              date: clampStr(row.date, LIMITS.dateMax),
              quantity: Number(row.quantity) || 0,
              unit: clampStr(row.unit || 'Unit', LIMITS.unitMax),
              status: 'Pending',
              notes: clampStr(row.notes, LIMITS.notesMax),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'operations', opId), opDoc);
            upsertCacheRow('operations', opId, opDoc);

            batch.set(
              doc(db, 'approvals', aprId),
              cleanOptional({
                ownerId: uid,
                workspaceId: WORKSPACE_ID,
                docType: 'DPR',
                refNo,
                projectCode: clampStr(row.projectCode, 40),
                title: `DPR Import (${row.projectCode}): ${title}`,
                amount: 0,
                makerName: clampStr(makerName, 120),
                requiredRole: 'Director',
                stage: 'Checker',
                sourceCollection: 'operations',
                sourceId: opId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
            imported++;
          }
          await batch.commit();
        }
        return imported;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'operations/dpr-import');
      }
    }
  );
}

// --- Batch Import Auto-Fetched e-MB PDF Rows (Queued for HO Approval) ---
export interface ImportedEmbRow {
  projectCode: string;
  sector: 'GOV' | 'PRIVATE' | 'BOTH';
  refNo: string;
  date: string;
  title: string;
  quantity: number;
  unit: string;
  partyName?: string;
  boqItemNo?: string;
  mbPage?: string;
  nos?: number;
  length?: number;
  breadth?: number;
  height?: number;
  deduction?: number;
  notes?: string;
}

export async function importEmbBatch(
  uid: string,
  makerName: string,
  rows: ImportedEmbRow[]
): Promise<number> {
  if (rows.length === 0) return 0;
  const existingOps = await getCollectionSnapshot<OperationalRecord & Record<string, unknown>>('operations');
  const existingKeys = new Set(
    existingOps
      .filter((o) => o.module === 'billing')
      .map((o) => normStrictCode(o.refNo))
      .filter(Boolean)
  );
  const seenInBatch = new Set<string>();
  const uniqueRows: ImportedEmbRow[] = [];
  let skippedDup = 0;

  for (const r of rows) {
    const k = normStrictCode(r.refNo);
    if (k && (existingKeys.has(k) || seenInBatch.has(k))) {
      skippedDup++;
      continue;
    }
    if (k) seenInBatch.add(k);
    uniqueRows.push(r);
  }

  if (uniqueRows.length === 0) {
    const payload: DuplicateAlertPayload = {
      title: 'Duplicate e-MB Entries Not Accepted',
      message: `All ${rows.length} e-MB rows already exist in the billing register.`,
      fieldLabel: 'e-MB Batch',
      duplicateValue: `${rows.length} duplicate row(s)`,
    };
    await showDuplicateBlockedDialog(payload);
    throw new DuplicateEntryError(payload);
  }

  return runGuardedAction(
    {
      lockKey: `operations:importEmb:${rows.length}`,
      confirm: {
        title: 'Confirm Import e-MB Entries',
        message:
          skippedDup > 0
            ? `Import ${uniqueRows.length} unique e-MB measurement row(s) and automatically skip ${skippedDup} duplicate row(s)?`
            : `Import ${uniqueRows.length} e-MB measurement row(s) and queue for Head Office approval?`,
        confirmLabel: `Import ${uniqueRows.length} Entry(s)`,
        details: [
          { label: 'Unique New Rows', value: String(uniqueRows.length) },
          ...(skippedDup > 0 ? [{ label: 'Duplicates Skipped', value: String(skippedDup) }] : []),
          { label: 'Project', value: uniqueRows[0]?.projectCode || 'Multiple' },
        ],
      },
    },
    async () => {
      try {
        const chunkSize = 18;
        let imported = 0;
        for (let i = 0; i < uniqueRows.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = uniqueRows.slice(i, i + chunkSize);
          for (const row of chunk) {
            const opId = slugId('emb');
            const aprId = slugId('ho');
            const refNo = clampStr(row.refNo, LIMITS.refMax);
            const title = clampStr(row.title, LIMITS.titleMax);

            const metrics = cleanOptional({
              boqItemNo: clampStr(row.boqItemNo, 32),
              mbPage: clampStr(row.mbPage, 24),
              nos: row.nos ? Number(row.nos) : undefined,
              length: row.length ? Number(row.length) : undefined,
              breadth: row.breadth ? Number(row.breadth) : undefined,
              height: row.height ? Number(row.height) : undefined,
              deduction: row.deduction ? Number(row.deduction) : undefined,
            });

            const opDoc = cleanOptional({
              ownerId: uid,
              workspaceId: WORKSPACE_ID,
              module: 'billing',
              subType: 'e-MB Entry',
              refNo,
              projectCode: clampStr(row.projectCode, 40),
              sector: row.sector,
              title,
              partyName: clampStr(row.partyName || makerName, LIMITS.partyMax),
              date: clampStr(row.date, LIMITS.dateMax),
              quantity: Math.max(0, Number(row.quantity) || 0),
              unit: clampStr(row.unit || 'Cum', LIMITS.unitMax),
              status: 'Pending',
              metrics: Object.keys(metrics).length > 0 ? metrics : undefined,
              notes: clampStr(row.notes, LIMITS.notesMax),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'operations', opId), opDoc);
            upsertCacheRow('operations', opId, opDoc);

            batch.set(
              doc(db, 'approvals', aprId),
              cleanOptional({
                ownerId: uid,
                workspaceId: WORKSPACE_ID,
                docType: 'RA Bill',
                refNo,
                projectCode: clampStr(row.projectCode, 40),
                title: `e-MB Entry (${row.projectCode}): ${title}`,
                amount: 0,
                makerName: clampStr(makerName, 120),
                requiredRole: 'Head Office Approver',
                stage: 'Checker',
                sourceCollection: 'operations',
                sourceId: opId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
            imported++;
          }
          await batch.commit();
        }
        return imported;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'operations/emb-import');
      }
    }
  );
}

// --- Official Letters & Documents (Mandatory HO Approval for Final Sign & Seal) ---
export async function saveLetter(
  uid: string,
  makerName: string,
  data: Omit<LetterRecord, 'id' | 'ownerId' | 'workspaceId' | 'hoStatus' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const docKind: LetterRecord['documentKind'] =
    data.documentKind === 'Board Resolution'
      ? 'Board Resolution'
      : data.documentKind === 'Custom Document'
      ? 'Custom Document'
      : 'Official Letter';

  return runGuardedAction(
    {
      lockKey: `letters:${existingId || normStrictCode(data.refNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<LetterRecord & Record<string, unknown>>('letters');
        const hit = rows.find(
          (r) => r.id !== existingId && normStrictCode(r.refNo) === normStrictCode(data.refNo)
        );
        if (hit) {
          return {
            title: 'Duplicate Letter Ref No. Not Accepted',
            message: 'An official letter or document with this Reference No. already exists.',
            fieldLabel: 'Letter Ref No.',
            duplicateValue: data.refNo.trim(),
            existingSummary: `${hit.subject} (${hit.letterDate})`,
          };
        }
        return null;
      },
      confirm: {
        title: existingId ? `Confirm Update ${docKind}` : `Confirm Save ${docKind}`,
        message: existingId
          ? 'Save changes to this official document?'
          : 'Save this document and submit to Head Office for approval?',
        confirmLabel: existingId ? 'Save Changes' : 'Save & Submit',
        details: [
          { label: 'Ref No.', value: data.refNo },
          { label: 'Document Kind', value: docKind },
          { label: 'Subject', value: data.subject },
          ...(data.recipientOrg ? [{ label: 'Recipient', value: data.recipientOrg }] : []),
        ],
      },
    },
    async () => {
      const id = existingId || slugId('ltr');
      const path = `letters/${id}`;
      const jointOn = Boolean(data.jointSignEnabled);
      try {
        const ref = doc(db, 'letters', id);
        const common = cleanOptional({
          refNo: clampStr(data.refNo, 80),
          letterDate: clampStr(data.letterDate, 20),
          documentKind: docKind,
          category: clampStr(data.category, 60),
          projectCode: clampStr(data.projectCode, 40),
          financialYear: clampStr(data.financialYear || deriveFinancialYear(data.letterDate), 20),
          workOrderRef: clampStr(data.workOrderRef, 80),
          createdByName: clampStr(data.createdByName || makerName, 120),
          signatoryUserId: data.signatoryUserId ? clampStr(data.signatoryUserId, 128) : undefined,
          jointSignatoryUserId:
            jointOn && data.jointSignatoryUserId ? clampStr(data.jointSignatoryUserId, 128) : undefined,
          meetingDate: docKind === 'Board Resolution' ? clampStr(data.meetingDate, 20) : undefined,
          meetingTime: docKind === 'Board Resolution' ? clampStr(data.meetingTime, 30) : undefined,
          meetingVenue: docKind === 'Board Resolution' ? clampStr(data.meetingVenue, 260) : undefined,
          customTitle: clampStr(data.customTitle, 160),
          fontFamily: data.fontFamily || 'serif',
          bodyAlign: data.bodyAlign || 'justify',
          fontSize: data.fontSize || 'standard',
          showRefDate: data.showRefDate ?? true,
          showRecipientBlock: data.showRecipientBlock ?? docKind === 'Official Letter',
          showSubjectBlock: data.showSubjectBlock ?? true,
          pinHeaderFooter: data.pinHeaderFooter ?? true,
          customHeaderName: clampStr(data.customHeaderName, 140),
          customHeaderAddress: clampStr(data.customHeaderAddress, 300),
          customHeaderContact: clampStr(data.customHeaderContact, 200),
          customFooterCin: clampStr(data.customFooterCin, 80),
          customFooterAddress: clampStr(data.customFooterAddress, 260),
          recipientName: clampStr(data.recipientName, 160),
          recipientOrg: clampStr(
            data.recipientOrg ||
              (docKind === 'Board Resolution'
                ? 'Board of Directors / Concerned Authority'
                : docKind === 'Custom Document'
                ? 'To Whomsoever It May Concern'
                : ''),
            200
          ),
          recipientAddress: clampStr(data.recipientAddress, 300),
          subject: clampStr(data.subject, 240),
          referenceLine: clampStr(data.referenceLine, 240),
          salutation: clampStr(data.salutation, 80),
          body: clampStr(data.body, 8000),
          closing: clampStr(data.closing, 120),
          signatoryName: clampStr(data.signatoryName, 120),
          signatoryDesignation: clampStr(data.signatoryDesignation, 120),
          signatoryDin: clampStr(data.signatoryDin, 40),
          signatureStyle: data.signatureStyle || 'script',
          signatureText: clampStr(data.signatureText, 120),
          esignedDate: clampStr(data.esignedDate, 20),
          jointSignEnabled: jointOn,
          jointSignatoryName: jointOn ? clampStr(data.jointSignatoryName, 120) : undefined,
          jointSignatoryDesignation: jointOn ? clampStr(data.jointSignatoryDesignation, 120) : undefined,
          jointSignatoryDin: jointOn ? clampStr(data.jointSignatoryDin, 40) : undefined,
          jointSignatureStyle: jointOn ? data.jointSignatureStyle || 'script' : undefined,
          jointSignatureText: jointOn ? clampStr(data.jointSignatureText, 120) : undefined,
          jointEsignedDate: jointOn ? clampStr(data.jointEsignedDate, 20) : undefined,
          sealApplied: Boolean(data.sealApplied),
          sealStyle: data.sealStyle === 'uploaded' ? 'uploaded' : 'default',
          qrEnabled: Boolean(data.qrEnabled),
          qrCustomPayload: data.qrEnabled ? clampStr(data.qrCustomPayload, 300) : undefined,
          aiGenerated: Boolean(data.aiGenerated),
          hoStatus: 'Pending',
          updatedAt: serverTimestamp(),
        });

        if (existingId) {
          await updateDoc(ref, common);
          upsertCacheRow('letters', id, common);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...common,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('letters', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: docKind,
            refNo: data.refNo,
            projectCode: data.projectCode,
            title: `${docKind === 'Official Letter' ? `Letter (${data.category})` : docKind}: ${data.subject}`,
            amount: 0,
            sourceCollection: 'letters',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function decideLetterHoApproval(
  letterId: string,
  decision: HoStatus,
  _approverName?: string,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `letters:decide:${letterId}:${decision}`,
      confirm: {
        title: decision === 'Approved' ? 'Confirm Approve Official Letter' : `Confirm ${decision} Official Letter`,
        message:
          decision === 'Approved'
            ? 'Approve this official letter and unlock seal & signature?'
            : 'Return / reject this official letter for revision?',
        confirmLabel: decision === 'Approved' ? 'Approve & Apply Seal' : `Confirm ${decision}`,
        tone: decision === 'Approved' ? 'approve' : 'danger',
        details: [
          { label: 'Decision', value: decision },
          ...(notes ? [{ label: 'Notes', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `letters/${letterId}`;
      try {
        await updateDoc(
          doc(db, 'letters', letterId),
          cleanOptional({
            hoStatus: decision,
            hoNotes: clampStr(
              notes ||
                (decision === 'Approved'
                  ? 'Head Office approval granted'
                  : 'Returned by Head Office for revision'),
              400
            ),
            sealApplied: decision === 'Approved',
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('letters', letterId, { hoStatus: decision, sealApplied: decision === 'Approved' });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

// --- Maker-Checker HO Approvals (Synced with Underlying ERP Entries) ---
export async function createApproval(
  uid: string,
  data: Omit<ApprovalItem, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `approvals:create:${normKey(data.docType)}:${normStrictCode(data.refNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<ApprovalItem & Record<string, unknown>>('approvals');
        const hit = rows.find(
          (r) =>
            r.stage !== 'Rejected' &&
            normKey(r.docType) === normKey(data.docType) &&
            normStrictCode(r.refNo) === normStrictCode(data.refNo)
        );
        if (hit) {
          return {
            title: 'Duplicate Approval Submission Not Accepted',
            message: 'An active Head Office approval request already exists for this Document Type and Ref No.',
            fieldLabel: `${data.docType} Ref No.`,
            duplicateValue: data.refNo.trim(),
            existingSummary: `${hit.title} (Stage: ${hit.stage})`,
          };
        }
        return null;
      },
      confirm: {
        title: 'Confirm Submit for Head Office Approval',
        message: 'Submit this entry into the Head Office Maker-Checker approval queue?',
        confirmLabel: 'Submit to HO',
        details: [
          { label: 'Document Type', value: data.docType },
          { label: 'Ref No.', value: data.refNo },
          { label: 'Title', value: data.title },
          ...(data.amount ? [{ label: 'Amount', value: fmtAmt(data.amount) }] : []),
        ],
      },
    },
    async () => {
      const id = slugId('apr');
      const path = `approvals/${id}`;
      try {
        const docData = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          docType: data.docType,
          refNo: clampStr(data.refNo, LIMITS.refMax),
          projectCode: clampStr(data.projectCode, 40),
          title: clampStr(data.title, 180),
          amount: Math.max(0, Number(data.amount) || 0),
          makerName: clampStr(data.makerName, 120),
          requiredRole: data.requiredRole,
          stage: data.stage === 'Approved' || data.stage === 'Rejected' ? 'Checker' : data.stage,
          checkerNotes: clampStr(data.checkerNotes, LIMITS.checkerNotesMax),
          sourceCollection: data.sourceCollection,
          sourceId: data.sourceId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'approvals', id), docData);
        upsertCacheRow('approvals', id, docData);
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function updateApprovalStage(
  item: ApprovalItem,
  stage: ApprovalItem['stage'],
  approverName: string,
  checkerNotes?: string
): Promise<void> {
  if (!item.id) return;
  return runGuardedAction(
    {
      lockKey: `approvals:stage:${item.id}:${stage}`,
      confirm: {
        title:
          stage === 'Approved'
            ? 'Confirm Head Office Approval'
            : stage === 'Rejected'
            ? 'Confirm Reject Entry'
            : `Confirm Move to ${stage}`,
        message:
          stage === 'Approved'
            ? 'Approve this entry? The linked ERP record will be marked Approved.'
            : stage === 'Rejected'
            ? 'Reject this entry? The linked ERP record will be marked Rejected.'
            : `Move this approval item to ${stage} stage?`,
        confirmLabel:
          stage === 'Approved' ? 'Approve Entry' : stage === 'Rejected' ? 'Reject Entry' : `Set ${stage}`,
        tone: stage === 'Approved' ? 'approve' : stage === 'Rejected' ? 'danger' : 'default',
        details: [
          { label: 'Document', value: `${item.docType} · ${item.refNo}` },
          { label: 'Title', value: item.title },
          ...(item.amount ? [{ label: 'Amount', value: fmtAmt(item.amount) }] : []),
          { label: 'Approver', value: approverName },
        ],
      },
    },
    async () => {
      const path = `approvals/${item.id}`;
      try {
        await updateDoc(
          doc(db, 'approvals', item.id!),
          cleanOptional({
            stage,
            checkerNotes: clampStr(checkerNotes || `${stage} by HO (${approverName})`, LIMITS.checkerNotesMax),
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('approvals', item.id!, { stage });

        // Synchronize HO decision to linked ERP source document
        if (item.sourceCollection && item.sourceId && (stage === 'Approved' || stage === 'Rejected')) {
          const targetRef = doc(db, item.sourceCollection, item.sourceId);
          try {
            if (item.sourceCollection === 'operations') {
              await updateDoc(targetRef, {
                status: stage,
                updatedAt: serverTimestamp(),
              });
            } else if (item.sourceCollection === 'letters') {
              await updateDoc(
                targetRef,
                cleanOptional({
                  hoStatus: stage,
                  hoNotes: clampStr(
                    checkerNotes ||
                      (stage === 'Approved'
                        ? 'Head Office approval granted'
                        : 'Returned by Head Office for revision'),
                    400
                  ),
                  sealApplied: stage === 'Approved',
                  updatedAt: serverTimestamp(),
                })
              );
            } else if (
              item.sourceCollection === 'tenders' ||
              item.sourceCollection === 'projects' ||
              item.sourceCollection === 'salesEntries' ||
              item.sourceCollection === 'gstBills' ||
              item.sourceCollection === 'woRaBills' ||
              item.sourceCollection === 'siteExpenses' ||
              item.sourceCollection === 'fixedAssets'
            ) {
              await updateDoc(targetRef, {
                hoStatus: stage,
                updatedAt: serverTimestamp(),
              });
            } else if (item.sourceCollection === 'vendors') {
              await updateDoc(targetRef, {
                onboardingStage: stage === 'Approved' ? 'Approved' : 'Draft',
                updatedAt: serverTimestamp(),
              });
            } else if (item.sourceCollection === 'vendorWorkOrders') {
              await updateDoc(targetRef, {
                status: stage === 'Approved' ? 'Approved' : 'Rejected',
                updatedAt: serverTimestamp(),
              });
            } else if (item.sourceCollection === 'vendorBills') {
              await updateDoc(targetRef, {
                paymentStatus: stage === 'Approved' ? 'Approved (AP)' : 'Rejected',
                updatedAt: serverTimestamp(),
              });
            }
          } catch (syncErr) {
            console.warn('Linked source sync skipped (may have been deleted):', syncErr);
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteRecord(collectionName: string, id: string): Promise<void> {
  const label = humanizeCollection(collectionName);
  return runGuardedAction(
    {
      lockKey: `delete:${collectionName}:${id}`,
      confirm: {
        title: `Confirm Delete ${label}`,
        message: `Are you sure you want to permanently delete this ${label.toLowerCase()}?`,
        confirmLabel: 'Delete Permanently',
        tone: 'danger',
        details: [
          { label: 'Record Type', value: label },
          { label: 'Record ID', value: id },
        ],
      },
    },
    async () => {
      const path = `${collectionName}/${id}`;
      try {
        await deleteDoc(doc(db, collectionName, id));
        removeCacheRow(collectionName, id);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// Explicit user-initiated sample dataset load (never called automatically on mount)
export async function loadSampleSingoData(uid: string): Promise<number> {
  return runGuardedAction(
    {
      lockKey: 'seed:singo',
      confirm: {
        title: 'Confirm Load Sample Singo ERP Data',
        message: 'Load sample Singo Engineering projects, tenders, companies, and operational entries into this workspace?',
        confirmLabel: 'Load Sample Data',
      },
    },
    async () => {
      const items = buildSeedBatch(uid, WORKSPACE_ID);
      const chunkSize = 40;
      let count = 0;
      try {
        for (let i = 0; i < items.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = items.slice(i, i + chunkSize);
          for (const item of chunk) {
            const ref = doc(db, item.collection, item.id);
            batch.set(ref, {
              ...item.data,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            count++;
          }
          await batch.commit();
        }
        return count;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'batch-seed');
      }
    }
  );
}

// --- Vendor & Subcontractor Management Services ---

export async function saveVendor(
  uid: string,
  makerName: string,
  data: Omit<VendorRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const code = sanitizeCode(data.vendorCode, 40);
  return runGuardedAction(
    {
      lockKey: `vendors:${existingId || normStrictCode(code)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<VendorRecord & Record<string, unknown>>('vendors');
        const byCode = rows.find(
          (r) => r.id !== existingId && normStrictCode(r.vendorCode) === normStrictCode(code)
        );
        if (byCode) {
          return {
            title: 'Duplicate Vendor Code Not Accepted',
            message: 'A vendor or subcontractor with this Vendor Code already exists.',
            fieldLabel: 'Vendor Code',
            duplicateValue: code,
            existingSummary: `${byCode.name} (${byCode.category})`,
          };
        }
        if (data.gstin && normStrictCode(data.gstin)) {
          const byGstin = rows.find(
            (r) => r.id !== existingId && normStrictCode(r.gstin) === normStrictCode(data.gstin)
          );
          if (byGstin) {
            return {
              title: 'Duplicate Vendor GSTIN Not Accepted',
              message: 'This GSTIN is already registered under another vendor.',
              fieldLabel: 'Vendor GSTIN',
              duplicateValue: data.gstin.trim(),
              existingSummary: `${byGstin.vendorCode} · ${byGstin.name}`,
            };
          }
        }
        if (data.pan && normStrictCode(data.pan)) {
          const byPan = rows.find(
            (r) => r.id !== existingId && normStrictCode(r.pan) === normStrictCode(data.pan)
          );
          if (byPan) {
            return {
              title: 'Duplicate Vendor PAN Not Accepted',
              message: 'This PAN is already registered under another vendor.',
              fieldLabel: 'Vendor PAN',
              duplicateValue: data.pan.trim(),
              existingSummary: `${byPan.vendorCode} · ${byPan.name}`,
            };
          }
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Vendor' : 'Confirm Onboard Vendor',
        message: existingId
          ? 'Save updates to this vendor profile?'
          : 'Register this vendor / subcontractor and submit for Procurement & HO review?',
        confirmLabel: existingId ? 'Save Changes' : 'Onboard Vendor',
        details: [
          { label: 'Vendor Code', value: code },
          { label: 'Name', value: data.name },
          { label: 'Category', value: data.category },
          ...(data.gstin ? [{ label: 'GSTIN', value: data.gstin }] : []),
        ],
      },
    },
    async () => {
      const id = existingId || slugId('vnd');
      const path = `vendors/${id}`;
      try {
        const ref = doc(db, 'vendors', id);
        const mutable = cleanOptional({
          name: clampStr(data.name, 160),
          category: data.category,
          gstin: clampStr(data.gstin, 20),
          pan: clampStr(data.pan, 16),
          msmeStatus: data.msmeStatus || 'Not Registered',
          msmeRegNo: clampStr(data.msmeRegNo, 40),
          tradeLicenseNo: clampStr(data.tradeLicenseNo, 60),
          bankName: clampStr(data.bankName, 100),
          accountNo: clampStr(data.accountNo, 40),
          ifscCode: clampStr(data.ifscCode, 20),
          cancelledChequeRef: clampStr(data.cancelledChequeRef, 120),
          contactPerson: clampStr(data.contactPerson, 120),
          phone: clampStr(data.phone, 30),
          email: clampStr(data.email, 180),
          address: clampStr(data.address, 260),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
          upsertCacheRow('vendors', id, mutable);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            vendorCode: code,
            onboardingStage: 'Pending Procurement Review',
            ratingScore: 0,
            ratingCount: 0,
            flaggedForReview: false,
            ...mutable,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('vendors', id, full);
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Vendor Onboarding',
            refNo: code,
            title: `Vendor Onboarding (${data.category}): ${data.name}`,
            amount: 0,
            sourceCollection: 'vendors',
            sourceId: id,
          });
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function advanceVendorStage(
  vendorId: string,
  stage: VendorOnboardingStage,
  blacklistReason?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `vendors:stage:${vendorId}:${stage}`,
      confirm: {
        title: stage === 'Blacklisted' ? 'Confirm Blacklist Vendor' : `Confirm Vendor Stage: ${stage}`,
        message:
          stage === 'Blacklisted'
            ? 'Blacklist this vendor and flag for review?'
            : `Move this vendor's onboarding stage to "${stage}"?`,
        confirmLabel: stage === 'Blacklisted' ? 'Blacklist Vendor' : 'Update Stage',
        tone: stage === 'Blacklisted' ? 'danger' : stage === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'Target Stage', value: stage },
          ...(blacklistReason ? [{ label: 'Reason', value: blacklistReason }] : []),
        ],
      },
    },
    async () => {
      const path = `vendors/${vendorId}`;
      try {
        await updateDoc(
          doc(db, 'vendors', vendorId),
          cleanOptional({
            onboardingStage: stage,
            blacklistReason: stage === 'Blacklisted' ? clampStr(blacklistReason || 'Blacklisted by Head Office', 300) : undefined,
            flaggedForReview: stage === 'Blacklisted' ? true : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('vendors', vendorId, { onboardingStage: stage });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function saveVendorDocument(
  uid: string,
  data: Omit<VendorDocument, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `vendorDocuments:${existingId || `${data.vendorId}:${normStrictCode(data.documentNo)}`}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<VendorDocument & Record<string, unknown>>('vendorDocuments');
        const hit = rows.find(
          (r) =>
            r.id !== existingId &&
            r.vendorId === data.vendorId &&
            normKey(r.docType) === normKey(data.docType) &&
            normStrictCode(r.documentNo) === normStrictCode(data.documentNo)
        );
        if (hit) {
          return {
            title: 'Duplicate Vendor Document Not Accepted',
            message: 'This compliance document / Bank Guarantee number is already logged for this vendor.',
            fieldLabel: `${data.docType} No.`,
            duplicateValue: data.documentNo.trim(),
            existingSummary: `${hit.vendorName} · ${hit.docType}`,
          };
        }
        return null;
      },
      confirm: {
        title: existingId ? 'Confirm Update Vendor Document' : 'Confirm Log Vendor Document',
        message: 'Save this vendor compliance document / Bank Guarantee record?',
        confirmLabel: existingId ? 'Save Changes' : 'Save Document',
        details: [
          { label: 'Vendor', value: data.vendorName },
          { label: 'Document Type', value: data.docType },
          { label: 'Document No.', value: data.documentNo },
          ...(data.expiryDate ? [{ label: 'Expiry Date', value: data.expiryDate }] : []),
        ],
      },
    },
    async () => {
      const id = existingId || slugId('vdoc');
      const path = `vendorDocuments/${id}`;
      try {
        const ref = doc(db, 'vendorDocuments', id);
        const common = cleanOptional({
          docType: data.docType,
          documentNo: clampStr(data.documentNo, 80),
          issuer: clampStr(data.issuer, 140),
          amount: data.amount !== undefined && data.amount > 0 ? Number(data.amount) : undefined,
          issueDate: clampStr(data.issueDate, 20),
          expiryDate: clampStr(data.expiryDate, 20),
          status: data.status,
          notes: clampStr(data.notes, 400),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, common);
          upsertCacheRow('vendorDocuments', id, common);
        } else {
          const full = {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            vendorId: data.vendorId,
            vendorName: clampStr(data.vendorName, 160),
            ...common,
            createdAt: serverTimestamp(),
          };
          await setDoc(ref, full);
          upsertCacheRow('vendorDocuments', id, full);
        }
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function saveVendorWorkOrder(
  uid: string,
  makerName: string,
  data: Omit<VendorWorkOrder, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const baseValue = Math.max(0, Number(data.baseValue) || 0);
  const amendmentValue = Number(data.amendmentValue) || 0;
  const totalValue = Math.max(0, baseValue + amendmentValue);

  return runGuardedAction(
    {
      lockKey: `vendorWorkOrders:${normStrictCode(data.woNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<VendorWorkOrder & Record<string, unknown>>('vendorWorkOrders');
        const hit = rows.find((r) => normStrictCode(r.woNo) === normStrictCode(data.woNo));
        if (hit) {
          return {
            title: 'Duplicate Vendor WO / PO No. Not Accepted',
            message: 'A Vendor Work Order or Purchase Order with this number already exists.',
            fieldLabel: 'WO / PO No.',
            duplicateValue: data.woNo.trim(),
            existingSummary: `${hit.vendorName} (${hit.projectCode})`,
          };
        }
        return null;
      },
      confirm: {
        title: `Confirm Issue ${data.orderType}`,
        message: 'Create this vendor order and submit to Head Office for approval?',
        confirmLabel: 'Issue & Submit',
        details: [
          { label: 'Order No.', value: data.woNo },
          { label: 'Vendor', value: data.vendorName },
          { label: 'Project', value: data.projectCode },
          { label: 'Total Value', value: fmtAmt(totalValue) },
        ],
      },
    },
    async () => {
      const id = slugId('vwo');
      const path = `vendorWorkOrders/${id}`;
      try {
        const docData = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          woNo: clampStr(data.woNo, 64),
          orderType: data.orderType,
          vendorId: data.vendorId,
          vendorName: clampStr(data.vendorName, 160),
          projectCode: clampStr(data.projectCode, 40),
          boqItemRef: clampStr(data.boqItemRef, 80),
          scopeSummary: clampStr(data.scopeSummary, 300),
          baseValue,
          amendmentValue,
          totalValue,
          paymentTerms: clampStr(data.paymentTerms, 180),
          ldClause: clampStr(data.ldClause, 180),
          retentionPercent: Math.min(50, Math.max(0, Number(data.retentionPercent) || 5)),
          mobAdvanceAmount: Math.max(0, Number(data.mobAdvanceAmount) || 0),
          tdsPercent: Math.min(30, Math.max(0, Number(data.tdsPercent) || 2)),
          milestoneSummary: clampStr(data.milestoneSummary, 300),
          revisionNo: Number(data.revisionNo) || 0,
          amendmentNotes: clampStr(data.amendmentNotes, 400),
          quoteRank: data.quoteRank || 'Direct',
          status: 'Pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'vendorWorkOrders', id), docData);
        upsertCacheRow('vendorWorkOrders', id, docData);
        await enqueueHoApproval({
          uid,
          makerName,
          docType: data.orderType === 'Purchase Order' ? 'Purchase Order' : 'Subcontract WO',
          refNo: data.woNo,
          projectCode: data.projectCode,
          title: `${data.orderType} (${data.vendorName}): ${data.scopeSummary}`,
          amount: totalValue,
          sourceCollection: 'vendorWorkOrders',
          sourceId: id,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function amendVendorWorkOrder(
  uid: string,
  makerName: string,
  wo: VendorWorkOrder,
  deltaAmount: number,
  reason: string
): Promise<void> {
  if (!wo.id) return;
  const nextRev = (wo.revisionNo || 0) + 1;
  return runGuardedAction(
    {
      lockKey: `vendorWorkOrders:amend:${wo.id}:${nextRev}`,
      confirm: {
        title: `Confirm Variation Order (Rev ${nextRev})`,
        message: 'Issue this Variation Order amendment and queue for Head Office approval?',
        confirmLabel: 'Issue Amendment',
        details: [
          { label: 'Work Order', value: `${wo.woNo} · ${wo.vendorName}` },
          { label: 'Delta Amount', value: `${deltaAmount >= 0 ? '+' : '-'}${fmtAmt(Math.abs(deltaAmount))}` },
          { label: 'Reason', value: reason },
        ],
      },
    },
    async () => {
      const path = `vendorWorkOrders/${wo.id}`;
      try {
        const nextAmendment = (wo.amendmentValue || 0) + Number(deltaAmount);
        const nextTotal = Math.max(0, (wo.baseValue || 0) + nextAmendment);
        const noteLine = `Rev ${nextRev} (${deltaAmount >= 0 ? '+' : ''}₹${deltaAmount}): ${reason}`;
        const combinedNotes = clampStr(
          wo.amendmentNotes ? `${wo.amendmentNotes} | ${noteLine}` : noteLine,
          400
        );
        await updateDoc(doc(db, 'vendorWorkOrders', wo.id!), {
          amendmentValue: nextAmendment,
          totalValue: nextTotal,
          revisionNo: nextRev,
          amendmentNotes: combinedNotes,
          status: 'Pending',
          updatedAt: serverTimestamp(),
        });
        upsertCacheRow('vendorWorkOrders', wo.id!, {
          amendmentValue: nextAmendment,
          totalValue: nextTotal,
          revisionNo: nextRev,
          status: 'Pending',
        });
        await enqueueHoApproval({
          uid,
          makerName,
          docType: 'Variation Order',
          refNo: `${wo.woNo}-R${nextRev}`,
          projectCode: wo.projectCode,
          title: `VO Rev ${nextRev} on ${wo.woNo} (${wo.vendorName})`,
          amount: Math.abs(deltaAmount),
          sourceCollection: 'vendorWorkOrders',
          sourceId: wo.id!,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function saveVendorRaBill(
  uid: string,
  makerName: string,
  data: Omit<VendorRaBill, 'id' | 'ownerId' | 'workspaceId' | 'paymentStatus' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `vendorBills:${normStrictCode(data.billNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<VendorRaBill & Record<string, unknown>>('vendorBills');
        const hit = rows.find((r) => normStrictCode(r.billNo) === normStrictCode(data.billNo));
        if (hit) {
          return {
            title: 'Duplicate Vendor Bill No. Not Accepted',
            message: 'A Vendor RA Bill / Invoice with this Bill No. already exists.',
            fieldLabel: 'Bill / Invoice No.',
            duplicateValue: data.billNo.trim(),
            existingSummary: `${hit.vendorName} · ${hit.woNo} (${fmtAmt(hit.netPayable)})`,
          };
        }
        return null;
      },
      confirm: {
        title: `Confirm Save ${data.billType}`,
        message: 'Submit this vendor bill for Head Office approval and Accounts Payable?',
        confirmLabel: 'Submit Vendor Bill',
        details: [
          { label: 'Bill No.', value: data.billNo },
          { label: 'Vendor', value: data.vendorName },
          { label: 'Work Order', value: data.woNo },
          { label: 'Net Payable', value: fmtAmt(data.netPayable) },
        ],
      },
    },
    async () => {
      const id = slugId('vbill');
      const path = `vendorBills/${id}`;
      try {
        const docData = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          billType: data.billType,
          billNo: clampStr(data.billNo, 64),
          woId: data.woId,
          woNo: clampStr(data.woNo, 64),
          vendorId: data.vendorId,
          vendorName: clampStr(data.vendorName, 160),
          projectCode: clampStr(data.projectCode, 40),
          billDate: clampStr(data.billDate, 20),
          dueDate: clampStr(data.dueDate, 20),
          mbRefNo: clampStr(data.mbRefNo, 64),
          grnRefNo: clampStr(data.grnRefNo, 64),
          poQty: data.poQty !== undefined ? Number(data.poQty) : undefined,
          grnQty: data.grnQty !== undefined ? Number(data.grnQty) : undefined,
          invoiceQty: data.invoiceQty !== undefined ? Number(data.invoiceQty) : undefined,
          threeWayMatched: Boolean(data.threeWayMatched),
          cumulativeCertifiedAmount: Number(data.cumulativeCertifiedAmount) || 0,
          previousBilledAmount: Number(data.previousBilledAmount) || 0,
          currentGrossAmount: Math.max(0, Number(data.currentGrossAmount) || 0),
          gstPercent: Number(data.gstPercent) || 0,
          gstAmount: Number(data.gstAmount) || 0,
          retentionPercent: Number(data.retentionPercent) || 0,
          retentionAmount: Number(data.retentionAmount) || 0,
          mobAdvanceRecovery: Number(data.mobAdvanceRecovery) || 0,
          tdsPercent: Number(data.tdsPercent) || 0,
          tdsAmount: Number(data.tdsAmount) || 0,
          freeIssuePenalty: Number(data.freeIssuePenalty) || 0,
          safetyHoldback: Number(data.safetyHoldback) || 0,
          totalDeductions: Number(data.totalDeductions) || 0,
          netPayable: Math.max(0, Number(data.netPayable) || 0),
          retentionReleasePcStatus: 'Held',
          retentionReleaseDlpStatus: 'Held',
          paymentStatus: 'Pending Approval',
          paidAmount: 0,
          notes: clampStr(data.notes, 600),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'vendorBills', id), docData);
        upsertCacheRow('vendorBills', id, docData);
        await enqueueHoApproval({
          uid,
          makerName,
          docType: 'Vendor RA Bill',
          refNo: data.billNo,
          projectCode: data.projectCode,
          title: `${data.billType} (${data.vendorName} · ${data.woNo})`,
          amount: Math.max(0, Number(data.netPayable) || 0),
          sourceCollection: 'vendorBills',
          sourceId: id,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function updateVendorBillFinance(
  billId: string,
  updates: {
    paymentStatus?: VendorPaymentStatus;
    paidAmount?: number;
    paidDate?: string;
    paymentRefNo?: string;
    paymentMode?: PaymentMode;
    paymentReceiptName?: string;
    paymentReceiptLocalKey?: string;
    paymentReceiptUrl?: string;
    retentionReleasePcStatus?: 'Held' | 'Released';
    retentionReleaseDlpStatus?: 'Held' | 'Released';
    threeWayMatched?: boolean;
    notes?: string;
  }
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `vendorBills:finance:${billId}`,
      checkDuplicate: async () => {
        if (updates.paymentRefNo && normStrictCode(updates.paymentRefNo)) {
          const rows = await getCollectionSnapshot<VendorRaBill & Record<string, unknown>>('vendorBills');
          const hit = rows.find(
            (r) =>
              r.id !== billId &&
              normStrictCode(r.paymentRefNo) === normStrictCode(updates.paymentRefNo)
          );
          if (hit) {
            return {
              title: 'Duplicate Payment Ref / UTR Not Accepted',
              message: 'This Payment Reference / UTR No. is already recorded on another vendor bill.',
              fieldLabel: 'Payment Ref No.',
              duplicateValue: updates.paymentRefNo.trim(),
              existingSummary: `${hit.billNo} · ${hit.vendorName}`,
            };
          }
        }
        return null;
      },
      confirm: {
        title: updates.paidAmount ? 'Confirm Vendor Payment Update' : 'Confirm Vendor Bill Finance Update',
        message: 'Apply this finance / payment status update to the vendor bill?',
        confirmLabel: 'Confirm Update',
        tone: updates.paymentStatus === 'Paid' ? 'approve' : 'default',
        details: [
          ...(updates.paymentStatus ? [{ label: 'Payment Status', value: updates.paymentStatus }] : []),
          ...(updates.paidAmount ? [{ label: 'Paid Amount', value: fmtAmt(updates.paidAmount) }] : []),
          ...(updates.paymentRefNo ? [{ label: 'Payment Ref', value: updates.paymentRefNo }] : []),
          ...(updates.retentionReleasePcStatus ? [{ label: 'PC Retention', value: updates.retentionReleasePcStatus }] : []),
          ...(updates.retentionReleaseDlpStatus ? [{ label: 'DLP Retention', value: updates.retentionReleaseDlpStatus }] : []),
        ],
      },
    },
    async () => {
      const path = `vendorBills/${billId}`;
      try {
        const payload = cleanOptional({
          ...updates,
          paymentRefNo: updates.paymentRefNo ? clampStr(updates.paymentRefNo, 80) : undefined,
          paymentReceiptName: updates.paymentReceiptName
            ? clampStr(updates.paymentReceiptName, 200)
            : undefined,
          paymentReceiptLocalKey: updates.paymentReceiptLocalKey
            ? clampStr(updates.paymentReceiptLocalKey, 128)
            : undefined,
          paymentReceiptUrl: updates.paymentReceiptUrl
            ? clampStr(updates.paymentReceiptUrl, 500)
            : undefined,
          notes: updates.notes !== undefined ? clampStr(updates.notes, 600) : undefined,
          updatedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'vendorBills', billId), payload);
        upsertCacheRow('vendorBills', billId, payload);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function saveVendorEvaluation(
  uid: string,
  data: Omit<VendorEvaluation, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingEvalsForVendor: VendorEvaluation[]
): Promise<string> {
  return runGuardedAction(
    {
      lockKey: `vendorEvaluations:${data.vendorId}:${normStrictCode(data.refNo)}`,
      checkDuplicate: async () => {
        const rows = await getCollectionSnapshot<VendorEvaluation & Record<string, unknown>>('vendorEvaluations');
        const hit = rows.find(
          (r) =>
            r.vendorId === data.vendorId &&
            normStrictCode(r.projectCode) === normStrictCode(data.projectCode) &&
            normStrictCode(r.refNo) === normStrictCode(data.refNo)
        );
        if (hit) {
          return {
            title: 'Duplicate Vendor Evaluation Not Accepted',
            message: 'This vendor has already been evaluated for this Reference No. and Project.',
            fieldLabel: 'Evaluation Ref No.',
            duplicateValue: (data.refNo || '').trim(),
            existingSummary: `${hit.vendorName} · Score ${hit.weightedTotal}/100 (${hit.evalDate})`,
          };
        }
        return null;
      },
      confirm: {
        title: 'Confirm Save Vendor Scorecard',
        message: 'Record this vendor performance evaluation and recalculate overall vendor rating?',
        confirmLabel: 'Save Scorecard',
        details: [
          { label: 'Vendor', value: data.vendorName },
          { label: 'Project', value: data.projectCode || '—' },
          { label: 'Weighted Score', value: `${data.weightedTotal} / 100` },
        ],
      },
    },
    async () => {
      const id = slugId('vevl');
      const path = `vendorEvaluations/${id}`;
      try {
        const docData = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          vendorId: data.vendorId,
          vendorName: clampStr(data.vendorName, 160),
          projectCode: clampStr(data.projectCode, 40),
          refNo: clampStr(data.refNo, 64),
          evalDate: clampStr(data.evalDate, 20),
          deliveryScore: Math.min(100, Math.max(0, Number(data.deliveryScore) || 0)),
          qualityScore: Math.min(100, Math.max(0, Number(data.qualityScore) || 0)),
          safetyScore: Math.min(100, Math.max(0, Number(data.safetyScore) || 0)),
          pricingScore: Math.min(100, Math.max(0, Number(data.pricingScore) || 0)),
          weightedTotal: Math.min(100, Math.max(0, Number(data.weightedTotal) || 0)),
          evaluatorName: clampStr(data.evaluatorName, 120),
          remarks: clampStr(data.remarks, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'vendorEvaluations', id), docData);
        upsertCacheRow('vendorEvaluations', id, docData);

        // Recalculate aggregate vendor rating and auto-flag low performers (< 60)
        const allScores = [...existingEvalsForVendor.map((e) => e.weightedTotal), data.weightedTotal];
        const avg = Math.round(allScores.reduce((s, n) => s + n, 0) / allScores.length);
        await updateDoc(doc(db, 'vendors', data.vendorId), {
          ratingScore: avg,
          ratingCount: allScores.length,
          flaggedForReview: avg < 60,
          updatedAt: serverTimestamp(),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function loadSampleVendorData(uid: string): Promise<number> {
  return runGuardedAction(
    {
      lockKey: 'seed:vendors',
      confirm: {
        title: 'Confirm Load Sample Vendor Data',
        message: 'Load sample vendors, compliance certificates, work orders, and bills into this workspace?',
        confirmLabel: 'Load Sample Vendors',
      },
    },
    async () => {
      return _loadSampleVendorDataImpl(uid);
    }
  );
}

async function _loadSampleVendorDataImpl(uid: string): Promise<number> {
  const base = { ownerId: uid, workspaceId: WORKSPACE_ID };
  const addDays = (d: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  };
  const batch = writeBatch(db);

  const entries: { col: string; id: string; data: Record<string, unknown> }[] = [
    {
      col: 'vendors',
      id: 'seed-vnd-bharat-steel',
      data: {
        ...base,
        vendorCode: 'VND-MAT-001',
        name: 'Brahmaputra TMT & Aggregates Pvt Ltd',
        category: 'Material Supplier',
        gstin: '18AABCB4412K1Z4',
        pan: 'AABCB4412K',
        msmeStatus: 'Medium',
        msmeRegNo: 'UDYAM-AS-03-0041920',
        tradeLicenseNo: 'GMC/TL/2025/88412',
        bankName: 'State Bank of India — Dispur',
        accountNo: '39104829104',
        ifscCode: 'SBIN0003030',
        cancelledChequeRef: 'CHQ-SBI-88412.pdf',
        contactPerson: 'Rajesh Agarwala',
        phone: '+91-98640-22190',
        email: 'sales@brahmaputratmt.in',
        address: 'Beltola Industrial Estate, Guwahati, Assam 781028',
        onboardingStage: 'Approved',
        ratingScore: 88,
        ratingCount: 1,
        flaggedForReview: false,
      },
    },
    {
      col: 'vendors',
      id: 'seed-vnd-eastern-infra',
      data: {
        ...base,
        vendorCode: 'VND-SUB-002',
        name: 'Eastern Civil & Piling Subcontractors',
        category: 'Labor / Work Subcontractor',
        gstin: '18AAECE9910P1Z8',
        pan: 'AAECE9910P',
        msmeStatus: 'Small',
        msmeRegNo: 'UDYAM-AS-03-0082114',
        tradeLicenseNo: 'GMC/CLRA/2026/1044',
        bankName: 'HDFC Bank — GS Road Guwahati',
        accountNo: '50200044198201',
        ifscCode: 'HDFC0000412',
        cancelledChequeRef: 'CHQ-HDFC-44198.pdf',
        contactPerson: 'Pranab Kalita',
        phone: '+91-94350-71822',
        email: 'billing@easternpiling.in',
        address: 'Six Mile, Khanapara Road, Guwahati, Assam 781022',
        onboardingStage: 'Approved',
        ratingScore: 82,
        ratingCount: 1,
        flaggedForReview: false,
      },
    },
    {
      col: 'vendors',
      id: 'seed-vnd-kamrup-equip',
      data: {
        ...base,
        vendorCode: 'VND-EQP-003',
        name: 'Kamrup Earthmovers & Crane Hire',
        category: 'Equipment Rental',
        gstin: '18AAKCK3319M1Z1',
        pan: 'AAKCK3319M',
        msmeStatus: 'Micro',
        msmeRegNo: 'UDYAM-AS-04-0011298',
        bankName: 'ICICI Bank — Zoo Road',
        accountNo: '018205009120',
        ifscCode: 'ICIC0000182',
        contactPerson: 'Dipankar Das',
        phone: '+91-98540-90411',
        email: 'fleet@kamrupearthmovers.in',
        address: 'Jalukbari Bypass, Kamrup, Assam 781014',
        onboardingStage: 'Pending Finance Verification',
        ratingScore: 54,
        ratingCount: 1,
        flaggedForReview: true,
      },
    },
    {
      col: 'vendorDocuments',
      id: 'seed-vdoc-wc1',
      data: {
        ...base,
        vendorId: 'seed-vnd-eastern-infra',
        vendorName: 'Eastern Civil & Piling Subcontractors',
        docType: 'WC Policy',
        documentNo: 'NIC/WC/2026/44182',
        issuer: 'National Insurance Co. Ltd.',
        amount: 5000000,
        issueDate: addDays(-355),
        expiryDate: addDays(6),
        status: 'Expiring Soon',
        notes: 'Covers 85 site gang workers at SH-14 culvert package.',
      },
    },
    {
      col: 'vendorDocuments',
      id: 'seed-vdoc-pbg1',
      data: {
        ...base,
        vendorId: 'seed-vnd-eastern-infra',
        vendorName: 'Eastern Civil & Piling Subcontractors',
        docType: 'Performance BG',
        documentNo: 'HDFC/BG/2026/00914',
        issuer: 'HDFC Bank Guwahati',
        amount: 1250000,
        issueDate: addDays(-340),
        expiryDate: addDays(14),
        status: 'Expiring Soon',
        notes: '5% Performance Bond for Subcontract WO-2026-041.',
      },
    },
    {
      col: 'vendorDocuments',
      id: 'seed-vdoc-safety',
      data: {
        ...base,
        vendorId: 'seed-vnd-bharat-steel',
        vendorName: 'Brahmaputra TMT & Aggregates Pvt Ltd',
        docType: 'Safety Certification',
        documentNo: 'ISO-45001-2026-881',
        issuer: 'TUV India',
        issueDate: addDays(-330),
        expiryDate: addDays(26),
        status: 'Valid',
        notes: 'Renewal audit scheduled next month.',
      },
    },
    {
      col: 'vendorWorkOrders',
      id: 'seed-vwo-041',
      data: {
        ...base,
        woNo: 'SEIPL/WO/2026-27/041',
        orderType: 'Subcontract WO',
        vendorId: 'seed-vnd-eastern-infra',
        vendorName: 'Eastern Civil & Piling Subcontractors',
        projectCode: 'PRJ-PWD-01',
        boqItemRef: 'BOQ-4.2 · Box Culvert & Pier RCC',
        scopeSummary: 'Reinforcement fixing, shuttering, and M30 concreting for 4 minor culverts',
        baseValue: 24000000,
        amendmentValue: 1850000,
        totalValue: 25850000,
        paymentTerms: '15 days from certified RA Bill; 10% mobilization advance against BG',
        ldClause: '0.5% per week of delayed milestone, capped at 5%',
        retentionPercent: 5,
        mobAdvanceAmount: 2400000,
        tdsPercent: 2,
        milestoneSummary: 'M1 Foundation (30%), M2 Wall & Deck (50%), M3 Approach (20%)',
        revisionNo: 1,
        amendmentNotes: 'Rev 1 (+₹1850000): Extra wing wall apron & dewatering scope',
        quoteRank: 'L1',
        status: 'In Progress',
      },
    },
    {
      col: 'vendorWorkOrders',
      id: 'seed-vpo-118',
      data: {
        ...base,
        woNo: 'SEIPL/PO/2026-27/118',
        orderType: 'Purchase Order',
        vendorId: 'seed-vnd-bharat-steel',
        vendorName: 'Brahmaputra TMT & Aggregates Pvt Ltd',
        projectCode: 'PRJ-PWD-01',
        boqItemRef: 'MAT-TMT-FE550D · 250 MT',
        scopeSummary: 'Supply of Fe-550D TMT Steel Bars (12mm-25mm) delivered at Bardhaman Yard',
        baseValue: 14500000,
        amendmentValue: 0,
        totalValue: 14500000,
        paymentTerms: '30 days credit post GRN 3-way match & MTC verification',
        ldClause: '₹2,500/day beyond 7-day dispatch schedule',
        retentionPercent: 0,
        mobAdvanceAmount: 0,
        tdsPercent: 0.1,
        milestoneSummary: 'Lot 1: 120 MT · Lot 2: 130 MT',
        revisionNo: 0,
        quoteRank: 'L1',
        status: 'Approved',
      },
    },
    {
      col: 'vendorBills',
      id: 'seed-vbill-ra03',
      data: {
        ...base,
        billType: 'Subcontractor RA Bill',
        billNo: 'RA-03/WO-041',
        woId: 'seed-vwo-041',
        woNo: 'SEIPL/WO/2026-27/041',
        vendorId: 'seed-vnd-eastern-infra',
        vendorName: 'Eastern Civil & Piling Subcontractors',
        projectCode: 'PRJ-PWD-01',
        billDate: addDays(-42),
        dueDate: addDays(-12),
        mbRefNo: 'JMB-PWD01-019',
        threeWayMatched: true,
        cumulativeCertifiedAmount: 14500000,
        previousBilledAmount: 9500000,
        currentGrossAmount: 5000000,
        gstPercent: 18,
        gstAmount: 900000,
        retentionPercent: 5,
        retentionAmount: 250000,
        mobAdvanceRecovery: 500000,
        tdsPercent: 2,
        tdsAmount: 100000,
        freeIssuePenalty: 45000,
        safetyHoldback: 25000,
        totalDeductions: 920000,
        netPayable: 4980000,
        retentionReleasePcStatus: 'Held',
        retentionReleaseDlpStatus: 'Held',
        paymentStatus: 'Approved (AP)',
        paidAmount: 2000000,
        notes: 'Certified by QS; excess free-issue cement wastage penalty (112 bags) applied.',
      },
    },
    {
      col: 'vendorBills',
      id: 'seed-vbill-inv77',
      data: {
        ...base,
        billType: 'Material 3-Way Invoice',
        billNo: 'BTMT/26-27/0774',
        woId: 'seed-vpo-118',
        woNo: 'SEIPL/PO/2026-27/118',
        vendorId: 'seed-vnd-bharat-steel',
        vendorName: 'Brahmaputra TMT & Aggregates Pvt Ltd',
        projectCode: 'PRJ-PWD-01',
        billDate: addDays(-18),
        dueDate: addDays(12),
        grnRefNo: 'GRN-PWD01-204',
        poQty: 120,
        grnQty: 118.4,
        invoiceQty: 118.4,
        threeWayMatched: true,
        cumulativeCertifiedAmount: 6867200,
        previousBilledAmount: 0,
        currentGrossAmount: 6867200,
        gstPercent: 18,
        gstAmount: 1236096,
        retentionPercent: 0,
        retentionAmount: 0,
        mobAdvanceRecovery: 0,
        tdsPercent: 0.1,
        tdsAmount: 6867,
        freeIssuePenalty: 0,
        safetyHoldback: 0,
        totalDeductions: 6867,
        netPayable: 8096429,
        retentionReleasePcStatus: 'Released',
        retentionReleaseDlpStatus: 'Released',
        paymentStatus: 'Approved (AP)',
        paidAmount: 0,
        notes: '3-Way Match passed (PO 120 MT ≥ GRN 118.4 MT = Invoice 118.4 MT).',
      },
    },
    {
      col: 'vendorEvaluations',
      id: 'seed-vevl-1',
      data: {
        ...base,
        vendorId: 'seed-vnd-bharat-steel',
        vendorName: 'Brahmaputra TMT & Aggregates Pvt Ltd',
        projectCode: 'PRJ-PWD-01',
        refNo: 'GRN-PWD01-204',
        evalDate: addDays(-15),
        deliveryScore: 90,
        qualityScore: 92,
        safetyScore: 84,
        pricingScore: 84,
        weightedTotal: 88,
        evaluatorName: 'Procurement Lead',
        remarks: 'MTC supplied with batch; zero bend-test failures.',
      },
    },
    {
      col: 'vendorEvaluations',
      id: 'seed-vevl-2',
      data: {
        ...base,
        vendorId: 'seed-vnd-kamrup-equip',
        vendorName: 'Kamrup Earthmovers & Crane Hire',
        projectCode: 'PRJ-PWD-01',
        refNo: 'WO-EQP-09',
        evalDate: addDays(-10),
        deliveryScore: 48,
        qualityScore: 55,
        safetyScore: 52,
        pricingScore: 65,
        weightedTotal: 54,
        evaluatorName: 'Site Engineer',
        remarks: 'Frequent hydraulic breakdowns & missing operator PPE compliance — flagged for review.',
      },
    },
  ];

  try {
    for (const entry of entries) {
      batch.set(doc(db, entry.col, entry.id), {
        ...entry.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return entries.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'vendors/sample-seed');
  }
}

// --- Central Documents Store (FY-Wise, Work Order-Wise, Enlistments with Expiry Alerts) ---

function deriveDocStatus(
  explicitStatus: DocumentStatus | undefined,
  expiryDate?: string,
  alertDaysBefore?: number
): DocumentStatus {
  if (explicitStatus === 'Archived' || explicitStatus === 'Renewed') return explicitStatus;
  const info = computeExpiryAlert(expiryDate, alertDaysBefore);
  if (info.level === 'expired') return 'Expired';
  if (info.level === 'critical' || info.level === 'soon' || info.level === 'watch') {
    return 'Expiring Soon';
  }
  return explicitStatus || 'Active';
}

export async function saveDocumentRecord(
  uid: string,
  uploaderName: string,
  data: Omit<DocumentStoreRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const docNoVal = clampStr(data.docNo, 80);
  const titleVal = clampStr(data.title, 200);
  const vaultVal = data.vaultType;

  return runGuardedAction(
    {
      lockKey: `documents:save:${existingId || normStrictCode(`${vaultVal}-${docNoVal || titleVal}`)}`,
      confirm: {
        title: existingId ? 'Confirm Document Update' : 'Confirm Document Upload / Save',
        message: existingId
          ? 'Please confirm saving changes to this document record.'
          : 'Please confirm registering this document in the ERP Document Vault.',
        confirmLabel: existingId ? 'Save Changes' : 'Save Document',
        details: [
          { label: 'Vault', value: vaultVal },
          { label: 'Doc No', value: docNoVal || '—' },
          { label: 'Title', value: titleVal },
          { label: 'Financial Year', value: data.financialYear || deriveFinancialYear(data.issueDate) },
        ],
      },
      checkDuplicate: async () => {
        const docs = await getCollectionSnapshot<DocumentStoreRecord>('documents');
        const targetNo = normStrictCode(docNoVal);
        if (targetNo) {
          const dup = docs.find(
            (d) =>
              d.id !== existingId &&
              normKey(d.vaultType) === normKey(vaultVal) &&
              normStrictCode(d.docNo) === targetNo
          );
          if (dup) {
            return {
              title: 'Duplicate Document Number Not Accepted',
              message: `A document with this Document Number already exists in the ${vaultVal} vault.`,
              fieldLabel: 'Document No',
              duplicateValue: docNoVal,
              existingSummary: `${dup.title} (${dup.financialYear || dup.vaultType})`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('doc');
      const path = `documents/${id}`;
      const computedStatus = deriveDocStatus(data.status, data.expiryDate, data.alertDaysBefore);
      try {
        const ref = doc(db, 'documents', id);
        const mutable = cleanOptional({
          vaultType: data.vaultType,
          financialYear: clampStr(data.financialYear || deriveFinancialYear(data.issueDate), 20),
          workOrderRef: clampStr(data.workOrderRef, 80),
          projectCode: clampStr(data.projectCode, 40),
          enlistmentDepartment: clampStr(data.enlistmentDepartment, 140),
          enlistmentClass: clampStr(data.enlistmentClass, 80),
          tenderingLimit:
            data.tenderingLimit !== undefined && Number(data.tenderingLimit) > 0
              ? Math.max(0, Number(data.tenderingLimit))
              : undefined,
          category: clampStr(data.category, 80),
          docNo: docNoVal,
          title: titleVal,
          issuingAuthority: clampStr(data.issuingAuthority, 160),
          issueDate: clampStr(data.issueDate, 20),
          expiryDate: clampStr(data.expiryDate, 20),
          alertDaysBefore:
            data.alertDaysBefore !== undefined
              ? Math.min(365, Math.max(0, Number(data.alertDaysBefore) || 60))
              : 60,
          fileName: clampStr(data.fileName, 200),
          fileMimeType: clampStr(data.fileMimeType, 100),
          fileSizeBytes:
            data.fileSizeBytes !== undefined && Number(data.fileSizeBytes) > 0
              ? Math.max(0, Number(data.fileSizeBytes))
              : undefined,
          fileUrl: clampStr(data.fileUrl, 500),
          localFileKey: data.localFileKey ? clampStr(data.localFileKey, 128) : undefined,
          notes: clampStr(data.notes, 600),
          status: computedStatus,
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            uploadedByName: clampStr(data.uploadedByName || uploaderName, 120),
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        upsertCacheRow('documents', {
          id,
          ...data,
          docNo: docNoVal,
          title: titleVal,
          status: computedStatus,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function renewEnlistmentDocument(
  docId: string,
  updates: {
    docNo?: string;
    issueDate: string;
    expiryDate: string;
    notes?: string;
    fileName?: string;
    fileMimeType?: string;
    fileSizeBytes?: number;
    fileUrl?: string;
    localFileKey?: string;
  }
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `documents:renew:${docId}`,
      confirm: {
        title: 'Confirm Enlistment Renewal',
        message: 'Update this enlistment certificate with the renewed issue and expiry dates?',
        confirmLabel: 'Confirm Renewal',
        tone: 'approve',
        details: [
          { label: 'Renewed Doc No', value: updates.docNo || '(Unchanged)' },
          { label: 'New Issue Date', value: updates.issueDate },
          { label: 'New Expiry Date', value: updates.expiryDate },
        ],
      },
      checkDuplicate: async () => {
        if (!updates.docNo) return null;
        const docs = await getCollectionSnapshot<DocumentStoreRecord>('documents');
        const current = docs.find((d) => d.id === docId);
        const vaultVal = current?.vaultType || 'Enlistment';
        const targetNo = normStrictCode(updates.docNo);
        const dup = docs.find(
          (d) =>
            d.id !== docId &&
            normKey(d.vaultType) === normKey(vaultVal) &&
            normStrictCode(d.docNo) === targetNo
        );
        if (dup) {
          return {
            title: 'Duplicate Renewal Document No',
            message: 'Another enlistment document already uses this Document Number.',
            fieldLabel: 'Document No',
            duplicateValue: updates.docNo,
            existingSummary: dup.title,
          };
        }
        return null;
      },
    },
    async () => {
      const path = `documents/${docId}`;
      try {
        const nextStatus = deriveDocStatus('Active', updates.expiryDate, 60);
        await updateDoc(
          doc(db, 'documents', docId),
          cleanOptional({
            docNo: updates.docNo ? clampStr(updates.docNo, 80) : undefined,
            issueDate: clampStr(updates.issueDate, 20),
            expiryDate: clampStr(updates.expiryDate, 20),
            notes: updates.notes ? clampStr(updates.notes, 600) : undefined,
            fileName: updates.fileName ? clampStr(updates.fileName, 200) : undefined,
            fileMimeType: updates.fileMimeType ? clampStr(updates.fileMimeType, 100) : undefined,
            fileSizeBytes:
              updates.fileSizeBytes && updates.fileSizeBytes > 0
                ? Math.max(0, Number(updates.fileSizeBytes))
                : undefined,
            fileUrl: updates.fileUrl ? clampStr(updates.fileUrl, 500) : undefined,
            localFileKey: updates.localFileKey ? clampStr(updates.localFileKey, 128) : undefined,
            status: nextStatus === 'Active' ? 'Renewed' : nextStatus,
            updatedAt: serverTimestamp(),
          })
        );
        if (updates.docNo) {
          const existing = (latestWorkspaceCache.get('documents') || []).find((d) => d.id === docId);
          if (existing) {
            upsertCacheRow('documents', {
              ...existing,
              docNo: clampStr(updates.docNo, 80),
              issueDate: updates.issueDate,
              expiryDate: updates.expiryDate,
            });
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function loadSampleDocumentsData(uid: string, uploaderName: string): Promise<number> {
  return runGuardedAction(
    {
      lockKey: 'seed:documents',
      confirm: {
        title: 'Load Sample Document Vault Data?',
        message: 'This will seed sample Enlistment, Financial Year, and Work Order documents into the vault.',
        confirmLabel: 'Load Sample Documents',
        details: [{ label: 'Module', value: 'Document Vault (8 records)' }],
      },
    },
    async () => _loadSampleDocumentsDataImpl(uid, uploaderName)
  );
}

async function _loadSampleDocumentsDataImpl(uid: string, uploaderName: string): Promise<number> {
  const addDays = (d: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  };
  const base = {
    ownerId: uid,
    workspaceId: WORKSPACE_ID,
    uploadedByName: clampStr(uploaderName, 120),
  };

  const samples: { id: string; data: Record<string, unknown> }[] = [
    {
      id: 'seed-doc-enl-pwd',
      data: {
        ...base,
        vaultType: 'Enlistment',
        financialYear: 'FY 2026-27',
        enlistmentDepartment: 'Assam PWD (Roads & Building)',
        enlistmentClass: 'Class I (A) — Unlimited Civil',
        tenderingLimit: 500000000,
        category: 'Contractor Enlistment',
        docNo: 'PWD/CE/ENL/2023/1184',
        title: 'Assam PWD Class I(A) Contractor Enlistment Certificate',
        issuingAuthority: 'Chief Engineer, PWD (Roads), Chandmari, Guwahati',
        issueDate: addDays(-1085),
        expiryDate: addDays(11),
        alertDaysBefore: 60,
        fileName: 'SEIPL_Assam_PWD_Class1A_Enlistment.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 1482000,
        notes: 'Renewal application submitted to Chief Engineer office; renewal fee challan attached.',
        status: 'Expiring Soon',
      },
    },
    {
      id: 'seed-doc-enl-phed',
      data: {
        ...base,
        vaultType: 'Enlistment',
        financialYear: 'FY 2026-27',
        enlistmentDepartment: 'PHED Assam / Jal Jeevan Mission',
        enlistmentClass: 'Class I — Water Supply & Electro-Mechanical',
        tenderingLimit: 250000000,
        category: 'Contractor Enlistment',
        docNo: 'PHED/JJM/REG/2022/4492',
        title: 'PHED Assam Class-I Water Supply Enlistment',
        issuingAuthority: 'Chief Engineer (PHE) Water, Hengrabari',
        issueDate: addDays(-1110),
        expiryDate: addDays(-9),
        alertDaysBefore: 60,
        fileName: 'SEIPL_PHED_Enlistment_2022.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 985000,
        notes: 'Expired — immediate renewal required prior to upcoming JJM tender bids.',
        status: 'Expired',
      },
    },
    {
      id: 'seed-doc-enl-cpwd',
      data: {
        ...base,
        vaultType: 'Enlistment',
        financialYear: 'FY 2026-27',
        enlistmentDepartment: 'CPWD (Central Public Works Dept)',
        enlistmentClass: 'Class II — Composite',
        tenderingLimit: 300000000,
        category: 'Contractor Enlistment',
        docNo: 'CPWD/NEZ/ENL/2024/0892',
        title: 'CPWD North East Zone Composite Enlistment',
        issuingAuthority: 'ADG (NE Region), CPWD Guwahati',
        issueDate: addDays(-700),
        expiryDate: addDays(26),
        alertDaysBefore: 60,
        fileName: 'SEIPL_CPWD_Composite_Enlistment.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 1210000,
        notes: 'Verify performance certificates from 2 completed works before renewal.',
        status: 'Expiring Soon',
      },
    },
    {
      id: 'seed-doc-enl-nhidcl',
      data: {
        ...base,
        vaultType: 'Enlistment',
        financialYear: 'FY 2026-27',
        enlistmentDepartment: 'NHIDCL / MoRTH Vendor Empanelment',
        enlistmentClass: 'EPC Highway Contractor (Grade A)',
        tenderingLimit: 1000000000,
        category: 'Statutory Registration',
        docNo: 'NHIDCL/RO-GHY/EMP/2025/204',
        title: 'NHIDCL EPC Contractor & Bitumen Batching Empanelment',
        issuingAuthority: 'NHIDCL Regional Office, Guwahati',
        issueDate: addDays(-180),
        expiryDate: addDays(540),
        alertDaysBefore: 60,
        fileName: 'SEIPL_NHIDCL_Empanelment_2025.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 1640000,
        notes: 'Valid across Assam, Meghalaya, and Arunachal packages.',
        status: 'Active',
      },
    },
    {
      id: 'seed-doc-fy-audit',
      data: {
        ...base,
        vaultType: 'Financial Year',
        financialYear: 'FY 2025-26',
        category: 'Audited Balance Sheet & ITR',
        docNo: 'SEIPL/FIN/FY25-26/AUD-01',
        title: 'Audited Financial Statements, Form 3CD & Turnover Certificate (FY 2025-26)',
        issuingAuthority: 'Statutory Auditor (CA Firm)',
        issueDate: addDays(-90),
        fileName: 'SEIPL_Audited_BS_FY2025_26.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 3420000,
        notes: 'UDIN verified turnover & net worth certificate for tender pre-qualification.',
        status: 'Active',
      },
    },
    {
      id: 'seed-doc-fy-gst',
      data: {
        ...base,
        vaultType: 'Financial Year',
        financialYear: 'FY 2026-27',
        category: 'GST Annual & Tax Clearance',
        docNo: 'SEIPL/TAX/FY26-27/GSTR9',
        title: 'GSTR-9 / 9C Reconciliation & Solvency Certificate (FY 2026-27)',
        issuingAuthority: 'State Bank of India — Commercial Branch',
        issueDate: addDays(-25),
        expiryDate: addDays(340),
        alertDaysBefore: 45,
        fileName: 'SEIPL_Solvency_GST_FY26_27.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 890000,
        notes: 'Bank solvency certificate ₹25 Cr for active EPC bidding.',
        status: 'Active',
      },
    },
    {
      id: 'seed-doc-wo-loa',
      data: {
        ...base,
        vaultType: 'Work Order',
        financialYear: 'FY 2026-27',
        workOrderRef: 'LOA/PWD/NH37/2025/412',
        projectCode: 'PRJ-PWD-01',
        category: 'Work Order / LoA & Agreement',
        docNo: 'LOA/PWD/NH37/2025/412',
        title: 'Signed Contract Agreement, LoA & Approved BOQ — NH-37 Widening',
        issuingAuthority: 'Assam PWD (NH Division)',
        issueDate: addDays(-140),
        expiryDate: addDays(225),
        alertDaysBefore: 60,
        fileName: 'Signed_Agreement_NH37_PRJ_PWD_01.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 4820000,
        notes: 'Includes Performance Bank Guarantee copy and approved milestone schedule.',
        status: 'Active',
      },
    },
    {
      id: 'seed-doc-wo-sub',
      data: {
        ...base,
        vaultType: 'Work Order',
        financialYear: 'FY 2026-27',
        workOrderRef: 'WO-SUB-2026-014',
        projectCode: 'PRJ-PWD-01',
        category: 'Subcontract WO & Drawing',
        docNo: 'WO-SUB-2026-014',
        title: 'Signed Piling Subcontract Work Order & GFC Pier Drawings',
        issuingAuthority: 'Singo Engineering Infra Pvt Ltd — Procurement',
        issueDate: addDays(-45),
        fileName: 'WO_SUB_2026_014_Signed_GFC.pdf',
        fileMimeType: 'application/pdf',
        fileSizeBytes: 2150000,
        notes: 'Linked to Eastern Civil & Piling Subcontractors.',
        status: 'Active',
      },
    },
  ];

  try {
    const batch = writeBatch(db);
    for (const s of samples) {
      batch.set(doc(db, 'documents', s.id), {
        ...s.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return samples.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'documents/sample-seed');
  }
}

// --- Super-Admin-Controlled User Seal & Signature Governance ---

export async function saveUserSignatoryProfile(
  targetUserId: string,
  data: Omit<UserSignatoryProfile, 'id' | 'userId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `userSignatories:save:${targetUserId}`,
      confirm: {
        title: 'Confirm Signatory & Seal Profile',
        message: 'Save authorized signature and company seal settings for this user?',
        confirmLabel: 'Save Signatory Profile',
        details: [
          { label: 'Signatory', value: data.signatoryName },
          { label: 'Designation', value: data.signatoryDesignation },
          { label: 'Signing Enabled', value: data.signingEnabled ? 'Yes' : 'No' },
        ],
      },
    },
    async () => {
      const path = `userSignatories/${targetUserId}`;
      try {
        const ref = doc(db, 'userSignatories', targetUserId);
        const existing = await getDoc(ref);
        const payload = cleanOptional({
          userId: targetUserId,
          workspaceId: WORKSPACE_ID,
          signatoryName: clampStr(data.signatoryName, 120),
          signatoryDesignation: clampStr(data.signatoryDesignation, 120),
          signatoryDin: clampStr(data.signatoryDin, 40),
          signatureMode: data.signatureMode,
          signatureDataUrl:
            data.signatureMode === 'uploaded' && data.signatureDataUrl
              ? data.signatureDataUrl.slice(0, 120000)
              : undefined,
          sealMode: data.sealMode,
          sealDataUrl:
            data.sealMode === 'uploaded' && data.sealDataUrl
              ? data.sealDataUrl.slice(0, 120000)
              : undefined,
          signingEnabled: Boolean(data.signingEnabled),
          updatedBy: clampStr(data.updatedBy || 'Super Admin', 120),
          updatedAt: serverTimestamp(),
        });

        if (existing.exists()) {
          await setDoc(ref, {
            ...payload,
            createdAt: existing.data()?.createdAt || serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    }
  );
}

export async function deleteUserSignatoryProfile(targetUserId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `userSignatories:delete:${targetUserId}`,
      confirm: {
        title: 'Confirm Remove Signatory Profile',
        message: 'Remove this user’s authorized seal and signature profile?',
        confirmLabel: 'Remove Profile',
        tone: 'danger',
        details: [{ label: 'User ID', value: targetUserId }],
      },
    },
    async () => {
      const path = `userSignatories/${targetUserId}`;
      try {
        await deleteDoc(doc(db, 'userSignatories', targetUserId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// --- Employee Payroll Management, Salary Entries & Super Admin Payslip Designer ---

export async function saveEmployee(
  uid: string,
  data: Omit<EmployeeRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const empCode = sanitizeCode(data.empCode, 40);
  const emailNorm = clampStr(data.email.trim().toLowerCase(), 180);
  const panNorm = clampStr(data.panNo?.toUpperCase(), 20);

  return runGuardedAction(
    {
      lockKey: `employees:save:${existingId || normStrictCode(empCode)}`,
      confirm: {
        title: existingId ? 'Confirm Employee Update' : 'Confirm Add Employee',
        message: existingId
          ? 'Save changes to this employee’s payroll master record?'
          : 'Register this new employee in the Payroll Directory?',
        confirmLabel: existingId ? 'Save Changes' : 'Add Employee',
        details: [
          { label: 'Emp Code', value: empCode },
          { label: 'Full Name', value: data.fullName },
          { label: 'Designation', value: data.designation },
          { label: 'Email', value: emailNorm },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<EmployeeRecord>('employees');
        const dupCode = list.find(
          (e) => e.id !== existingId && normStrictCode(e.empCode) === normStrictCode(empCode)
        );
        if (dupCode) {
          return {
            title: 'Duplicate Employee Code Not Accepted',
            message: 'An employee with this Employee Code is already registered.',
            fieldLabel: 'Employee Code',
            duplicateValue: empCode,
            existingSummary: `${dupCode.fullName} (${dupCode.designation})`,
          };
        }
        if (emailNorm) {
          const dupEmail = list.find(
            (e) => e.id !== existingId && normKey(e.email) === normKey(emailNorm)
          );
          if (dupEmail) {
            return {
              title: 'Duplicate Employee Email Not Accepted',
              message: 'Another employee record already uses this email address.',
              fieldLabel: 'Email Address',
              duplicateValue: emailNorm,
              existingSummary: `${dupEmail.fullName} (${dupEmail.empCode})`,
            };
          }
        }
        if (panNorm) {
          const dupPan = list.find(
            (e) => e.id !== existingId && normStrictCode(e.panNo) === normStrictCode(panNorm)
          );
          if (dupPan) {
            return {
              title: 'Duplicate Employee PAN Not Accepted',
              message: 'Another employee record already has this PAN number.',
              fieldLabel: 'PAN Number',
              duplicateValue: panNorm,
              existingSummary: `${dupPan.fullName} (${dupPan.empCode})`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('emp');
      const path = `employees/${id}`;
      try {
        const ref = doc(db, 'employees', id);
        const mutable = cleanOptional({
          empCode,
          fullName: clampStr(data.fullName, 120),
          email: emailNorm,
          phone: clampStr(data.phone, 30),
          designation: clampStr(data.designation, 100),
          department: clampStr(data.department, 80),
          siteLocation: clampStr(data.siteLocation, 120),
          joiningDate: clampStr(data.joiningDate, 20),
          bankName: clampStr(data.bankName, 100),
          accountNo: clampStr(data.accountNo, 40),
          ifscCode: clampStr(data.ifscCode?.toUpperCase(), 20),
          panNo: panNorm,
          uanNo: clampStr(data.uanNo, 30),
          esicNo: clampStr(data.esicNo, 30),
          basicSalary: Math.max(0, Number(data.basicSalary) || 0),
          hra: Math.max(0, Number(data.hra) || 0),
          conveyanceAllowance: Math.max(0, Number(data.conveyanceAllowance) || 0),
          specialAllowance: Math.max(0, Number(data.specialAllowance) || 0),
          pfDeduction: Math.max(0, Number(data.pfDeduction) || 0),
          esicDeduction: Math.max(0, Number(data.esicDeduction) || 0),
          professionalTax: Math.max(0, Number(data.professionalTax) || 0),
          tdsDeduction: Math.max(0, Number(data.tdsDeduction) || 0),
          status: data.status || 'Active',
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        upsertCacheRow('employees', { id, ...data, empCode, email: emailNorm, panNo: panNorm });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function saveSalarySlip(
  uid: string,
  data: Omit<SalarySlipRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<SalarySlipRecord> {
  const slipNoVal = clampStr(data.slipNo, 64);
  const payMonthVal = clampStr(data.payMonth, 20);
  const payRefVal = clampStr(data.paymentRefNo, 80);

  return runGuardedAction(
    {
      lockKey: `salarySlips:create:${data.employeeId}:${normStrictCode(payMonthVal)}`,
      confirm: {
        title: 'Confirm Salary Slip Entry',
        message: 'Post this monthly salary slip to the Payroll Register?',
        confirmLabel: 'Confirm & Generate Slip',
        tone: 'approve',
        details: [
          { label: 'Slip No', value: slipNoVal },
          { label: 'Employee', value: `${data.employeeName} (${data.empCode})` },
          { label: 'Pay Month', value: payMonthVal },
          { label: 'Net Pay', value: fmtAmt(data.netPay) },
          { label: 'Payment Ref', value: payRefVal || '—' },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<SalarySlipRecord>('salarySlips');
        if (normStrictCode(slipNoVal)) {
          const dupSlip = list.find((s) => normStrictCode(s.slipNo) === normStrictCode(slipNoVal));
          if (dupSlip) {
            return {
              title: 'Duplicate Salary Slip Number',
              message: 'A salary slip with this Slip Number has already been generated.',
              fieldLabel: 'Slip No',
              duplicateValue: slipNoVal,
              existingSummary: `${dupSlip.employeeName} — ${dupSlip.payMonth} (${fmtAmt(dupSlip.netPay)})`,
            };
          }
        }
        const dupMonth = list.find(
          (s) =>
            s.employeeId === data.employeeId &&
            normStrictCode(s.payMonth) === normStrictCode(payMonthVal)
        );
        if (dupMonth) {
          return {
            title: 'Duplicate Monthly Salary Entry Blocked',
            message: 'Salary has already been recorded for this employee in this pay month. Double salary payment is not accepted.',
            fieldLabel: 'Employee + Pay Month',
            duplicateValue: `${data.employeeName} · ${payMonthVal}`,
            existingSummary: `Existing Slip ${dupMonth.slipNo} (${fmtAmt(dupMonth.netPay)})`,
          };
        }
        if (normStrictCode(payRefVal)) {
          const dupRef = list.find((s) => normStrictCode(s.paymentRefNo) === normStrictCode(payRefVal));
          if (dupRef) {
            return {
              title: 'Duplicate Payment Reference / UTR',
              message: 'This payment reference / UTR number is already used on another salary slip.',
              fieldLabel: 'Payment Ref / UTR',
              duplicateValue: payRefVal,
              existingSummary: `${dupRef.slipNo} — ${dupRef.employeeName} (${dupRef.payMonth})`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = slugId('sal');
      const path = `salarySlips/${id}`;
      try {
        const payload = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          slipNo: slipNoVal,
          employeeId: data.employeeId,
          empCode: clampStr(data.empCode, 40),
          employeeName: clampStr(data.employeeName, 120),
          employeeEmail: clampStr(data.employeeEmail.trim().toLowerCase(), 180),
          designation: clampStr(data.designation, 100),
          department: clampStr(data.department, 80),
          siteLocation: clampStr(data.siteLocation, 120),
          bankSummary: clampStr(data.bankSummary, 140),
          panNo: clampStr(data.panNo, 20),
          uanNo: clampStr(data.uanNo, 30),
          payMonth: payMonthVal,
          payDate: clampStr(data.payDate, 20),
          workingDays: Math.min(31, Math.max(0, Number(data.workingDays) || 30)),
          paidDays: Math.min(31, Math.max(0, Number(data.paidDays) || 30)),
          lopDays: Math.min(31, Math.max(0, Number(data.lopDays) || 0)),
          basicSalary: Math.max(0, Number(data.basicSalary) || 0),
          hra: Math.max(0, Number(data.hra) || 0),
          conveyanceAllowance: Math.max(0, Number(data.conveyanceAllowance) || 0),
          specialAllowance: Math.max(0, Number(data.specialAllowance) || 0),
          overtimeAmount: Math.max(0, Number(data.overtimeAmount) || 0),
          bonusAmount: Math.max(0, Number(data.bonusAmount) || 0),
          grossEarnings: Math.max(0, Number(data.grossEarnings) || 0),
          pfDeduction: Math.max(0, Number(data.pfDeduction) || 0),
          esicDeduction: Math.max(0, Number(data.esicDeduction) || 0),
          professionalTax: Math.max(0, Number(data.professionalTax) || 0),
          tdsDeduction: Math.max(0, Number(data.tdsDeduction) || 0),
          advanceRecovery: Math.max(0, Number(data.advanceRecovery) || 0),
          otherDeduction: Math.max(0, Number(data.otherDeduction) || 0),
          totalDeductions: Math.max(0, Number(data.totalDeductions) || 0),
          netPay: Math.max(0, Number(data.netPay) || 0),
          paymentStatus: data.paymentStatus,
          paymentMode: data.paymentMode,
          paymentRefNo: payRefVal,
          paymentReceiptName: clampStr(data.paymentReceiptName, 200),
          paymentReceiptLocalKey: data.paymentReceiptLocalKey
            ? clampStr(data.paymentReceiptLocalKey, 128)
            : undefined,
          paymentReceiptUrl: clampStr(data.paymentReceiptUrl, 500),
          emailSent: Boolean(data.emailSent),
          notes: clampStr(data.notes, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'salarySlips', id), payload);
        const created: SalarySlipRecord = {
          id,
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          ...data,
          slipNo: slipNoVal,
          payMonth: payMonthVal,
          paymentRefNo: payRefVal,
        };
        upsertCacheRow('salarySlips', created);
        return created;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function markSalarySlipEmailed(
  slipId: string,
  emailedBy: string,
  sentAtIso: string
): Promise<void> {
  const path = `salarySlips/${slipId}`;
  try {
    await updateDoc(doc(db, 'salarySlips', slipId), {
      emailSent: true,
      emailedAt: clampStr(sentAtIso, 40),
      emailedBy: clampStr(emailedBy, 180),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function savePayslipTemplate(
  data: Omit<PayslipTemplate, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  templateId = 'default'
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `payslipTemplates:save:${templateId}`,
      confirm: {
        title: 'Confirm Payslip Template Update',
        message: 'Save changes to the organization’s official payslip design template?',
        confirmLabel: 'Save Template',
        details: [
          { label: 'Template', value: data.templateName },
          { label: 'Company', value: data.companyName },
        ],
      },
    },
    async () => {
      const path = `payslipTemplates/${templateId}`;
      try {
        const ref = doc(db, 'payslipTemplates', templateId);
        const existing = await getDoc(ref);
        const payload = cleanOptional({
          workspaceId: WORKSPACE_ID,
          templateName: clampStr(data.templateName, 100),
          companyName: clampStr(data.companyName, 160),
          companySubtitle: clampStr(data.companySubtitle, 160),
          companyAddress: clampStr(data.companyAddress, 300),
          companyContact: clampStr(data.companyContact, 180),
          cinNo: clampStr(data.cinNo, 60),
          pfEstCode: clampStr(data.pfEstCode, 60),
          esicCode: clampStr(data.esicCode, 60),
          accentColor: clampStr(data.accentColor || '#1d4ed8', 20),
          headerStyle: data.headerStyle,
          showLogo: Boolean(data.showLogo),
          showBankDetails: data.showBankDetails ?? true,
          showStatutoryIds: data.showStatutoryIds ?? true,
          showAttendanceSummary: data.showAttendanceSummary ?? true,
          showPaymentRef: data.showPaymentRef ?? true,
          showAuthorizedSignatory: data.showAuthorizedSignatory ?? true,
          showCompanySeal: data.showCompanySeal ?? true,
          authorizedSignatoryLabel: clampStr(data.authorizedSignatoryLabel, 120),
          footerNote: clampStr(data.footerNote, 400),
          confidentialityText: clampStr(data.confidentialityText, 200),
          updatedBy: clampStr(data.updatedBy || 'Super Admin', 120),
          updatedAt: serverTimestamp(),
        });
        if (existing.exists()) {
          await setDoc(ref, {
            ...payload,
            createdAt: existing.data()?.createdAt || serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    }
  );
}

export async function loadSamplePayrollData(uid: string): Promise<number> {
  return runGuardedAction(
    {
      lockKey: 'seed:payroll',
      confirm: {
        title: 'Load Sample Payroll Employees?',
        message: 'Seed 3 sample employees into the Payroll Directory?',
        confirmLabel: 'Load Sample Payroll',
        details: [{ label: 'Module', value: 'Employee Payroll (3 employees)' }],
      },
    },
    async () => _loadSamplePayrollDataImpl(uid)
  );
}

async function _loadSamplePayrollDataImpl(uid: string): Promise<number> {
  const base = { ownerId: uid, workspaceId: WORKSPACE_ID };
  const samples = [
    {
      id: 'seed-emp-001',
      data: {
        ...base,
        empCode: 'SEIPL-EMP-001',
        fullName: 'Anupam Das',
        email: 'anupam.das@singoengineering.in',
        phone: '+91-98641-10294',
        designation: 'Senior Project Engineer',
        department: 'Civil Execution',
        siteLocation: 'PRJ-PWD-01 · NH-37 Guwahati',
        joiningDate: '2023-04-10',
        bankName: 'State Bank of India',
        accountNo: '38910421890',
        ifscCode: 'SBIN0003030',
        panNo: 'BRXPD4412K',
        uanNo: '101482910441',
        basicSalary: 32000,
        hra: 12800,
        conveyanceAllowance: 3200,
        specialAllowance: 10000,
        pfDeduction: 1800,
        esicDeduction: 0,
        professionalTax: 208,
        tdsDeduction: 1500,
        status: 'Active',
      },
    },
    {
      id: 'seed-emp-002',
      data: {
        ...base,
        empCode: 'SEIPL-EMP-002',
        fullName: 'Ritumoni Bora',
        email: 'ritumoni.bora@singoengineering.in',
        phone: '+91-94351-66421',
        designation: 'Billing & QS Engineer',
        department: 'Commercial & Billing',
        siteLocation: 'Head Office · Guwahati',
        joiningDate: '2024-01-15',
        bankName: 'HDFC Bank',
        accountNo: '50100394812091',
        ifscCode: 'HDFC0000412',
        panNo: 'CKGPB8821M',
        uanNo: '101792104882',
        basicSalary: 26000,
        hra: 10400,
        conveyanceAllowance: 2400,
        specialAllowance: 7200,
        pfDeduction: 1800,
        esicDeduction: 0,
        professionalTax: 208,
        tdsDeduction: 500,
        status: 'Active',
      },
    },
    {
      id: 'seed-emp-003',
      data: {
        ...base,
        empCode: 'SEIPL-EMP-003',
        fullName: 'Bikash Kalita',
        email: 'bikash.kalita@singoengineering.in',
        phone: '+91-88110-49320',
        designation: 'Site Storekeeper',
        department: 'Inventory & Stores',
        siteLocation: 'PRJ-JJM-02 · Kamrup',
        joiningDate: '2024-08-01',
        bankName: 'Punjab National Bank',
        accountNo: '0412000104982110',
        ifscCode: 'PUNB0041200',
        panNo: 'DGFPK2194R',
        uanNo: '101904412390',
        esicNo: '4319820144',
        basicSalary: 15000,
        hra: 4500,
        conveyanceAllowance: 1500,
        specialAllowance: 2000,
        pfDeduction: 1800,
        esicDeduction: 173,
        professionalTax: 208,
        tdsDeduction: 0,
        status: 'Active',
      },
    },
  ];
  try {
    const batch = writeBatch(db);
    for (const s of samples) {
      batch.set(doc(db, 'employees', s.id), {
        ...s.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return samples.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'employees/sample-seed');
  }
}

// ============================================================================
// Editable Role-Based Access Control (RBAC) Matrix Persistence
// ============================================================================

export async function saveRbacRoleRule(
  rule: Omit<RbacRoleRule, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  updatedByName: string
): Promise<void> {
  const roleKey = rule.roleKey || roleToKey(rule.role);
  return runGuardedAction(
    {
      lockKey: `rbac:save:${roleKey}`,
      confirm: {
        title: 'Confirm RBAC Permission Update',
        message: `Save updated role permissions for ${rule.role}?`,
        confirmLabel: 'Save Role Permissions',
        details: [
          { label: 'Role', value: rule.role },
          { label: 'HO Approve', value: rule.canHoApprove ? 'Enabled' : 'Disabled' },
          { label: 'Sales / GST', value: rule.canCreateGstBill ? 'GST Enabled' : rule.canCreateSales ? 'Sales Only' : 'Restricted' },
        ],
      },
    },
    async () => {
      const path = `rbacMatrix/${roleKey}`;
      try {
        const ref = doc(db, 'rbacMatrix', roleKey);
        const existing = await getDoc(ref);
        const payload = cleanOptional({
          workspaceId: WORKSPACE_ID,
          roleKey,
          role: rule.role,
          tendersBoq: clampStr(rule.tendersBoq, 60),
          hoApprovals: clampStr(rule.hoApprovals, 60),
          lettersSeal: clampStr(rule.lettersSeal, 60),
          salesGst: clampStr(rule.salesGst, 60),
          embDpr: clampStr(rule.embDpr, 60),
          userAdmin: clampStr(rule.userAdmin, 60),
          canHoApprove: Boolean(rule.canHoApprove),
          canApproveLetters: Boolean(rule.canApproveLetters),
          canCreateSales: Boolean(rule.canCreateSales),
          canCreateGstBill: Boolean(rule.canCreateGstBill),
          canSignGstBill: Boolean(rule.canSignGstBill),
          canManageUsers: Boolean(rule.canManageUsers),
          updatedBy: clampStr(updatedByName, 120),
          updatedAt: serverTimestamp(),
        });
        if (existing.exists()) {
          await setDoc(ref, {
            ...payload,
            createdAt: existing.data()?.createdAt || serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    }
  );
}

export async function saveRbacMatrixBatch(
  rules: Array<Omit<RbacRoleRule, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>>,
  updatedByName: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: 'rbac:batch',
      confirm: {
        title: 'Confirm Save RBAC Matrix',
        message: `Apply access control changes across ${rules.length} ERP roles?`,
        confirmLabel: 'Save RBAC Matrix',
        details: [
          { label: 'Roles Updated', value: `${rules.length}` },
          { label: 'Updated By', value: updatedByName },
        ],
      },
    },
    async () => {
      for (const r of rules) {
        await saveRbacRoleRule(r, updatedByName);
      }
    }
  );
}

export async function resetRbacMatrixDefaults(updatedByName: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: 'rbac:reset',
      confirm: {
        title: 'Confirm Reset RBAC Matrix?',
        message: 'Restore all role permissions back to factory default Singo ERP access controls?',
        confirmLabel: 'Reset to Defaults',
        tone: 'danger',
        details: [{ label: 'Scope', value: `${DEFAULT_RBAC_MATRIX.length} roles` }],
      },
    },
    async () => {
      await saveRbacMatrixBatch(DEFAULT_RBAC_MATRIX, updatedByName);
    }
  );
}

// ============================================================================
// Sales Entry Register CRUD
// ============================================================================

export async function saveSalesEntry(
  uid: string,
  makerName: string,
  data: Omit<SalesEntryRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const salesNoVal = clampStr(data.salesNo, 64);
  const payRefVal = clampStr(data.paymentRefNo, 80);

  return runGuardedAction(
    {
      lockKey: `salesEntries:save:${existingId || normStrictCode(salesNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm Sales Entry Update' : 'Confirm New Sales Entry',
        message: existingId
          ? 'Save changes to this Sales Entry record?'
          : 'Post this Sales Entry and submit it for Head Office review?',
        confirmLabel: existingId ? 'Save Changes' : 'Post Sales Entry',
        details: [
          { label: 'Sales No', value: salesNoVal },
          { label: 'Customer', value: data.customerName },
          { label: 'Type', value: data.saleType },
          { label: 'Grand Total', value: fmtAmt(data.grandTotal) },
          { label: 'Payment Ref', value: payRefVal || '—' },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<SalesEntryRecord>('salesEntries');
        if (normStrictCode(salesNoVal)) {
          const dupNo = list.find(
            (s) => s.id !== existingId && normStrictCode(s.salesNo) === normStrictCode(salesNoVal)
          );
          if (dupNo) {
            return {
              title: 'Duplicate Sales Entry Number',
              message: 'A sales entry with this Sales Number already exists.',
              fieldLabel: 'Sales No',
              duplicateValue: salesNoVal,
              existingSummary: `${dupNo.customerName} — ${fmtAmt(dupNo.grandTotal)}`,
            };
          }
        }
        if (normStrictCode(payRefVal)) {
          const dupRef = list.find(
            (s) => s.id !== existingId && normStrictCode(s.paymentRefNo) === normStrictCode(payRefVal)
          );
          if (dupRef) {
            return {
              title: 'Duplicate Payment Reference / UTR',
              message: 'This payment reference / UTR number is already recorded on another sales entry.',
              fieldLabel: 'Payment Ref / UTR',
              duplicateValue: payRefVal,
              existingSummary: `${dupRef.salesNo} — ${dupRef.customerName}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('sale');
      const path = `salesEntries/${id}`;
      try {
        const ref = doc(db, 'salesEntries', id);
        const mutable = cleanOptional({
          salesNo: salesNoVal,
          entryDate: clampStr(data.entryDate, 20),
          financialYear: clampStr(data.financialYear || deriveFinancialYear(data.entryDate), 20),
          saleType: data.saleType,
          projectCode: clampStr(data.projectCode, 40),
          workOrderRef: clampStr(data.workOrderRef, 80),
          sector: data.sector,
          customerName: clampStr(data.customerName, 160),
          customerGstin: clampStr(data.customerGstin, 20),
          customerState: clampStr(data.customerState, 60),
          customerAddress: clampStr(data.customerAddress, 300),
          customerEmail: clampStr(data.customerEmail, 180),
          description: clampStr(data.description, 300),
          hsnSacCode: clampStr(data.hsnSacCode, 20),
          quantity: Math.max(0, Number(data.quantity) || 0),
          unit: clampStr(data.unit || 'Nos', 24),
          rate: Math.max(0, Number(data.rate) || 0),
          taxableAmount: Math.max(0, Number(data.taxableAmount) || 0),
          supplyType: data.supplyType,
          gstRate: Math.min(28, Math.max(0, Number(data.gstRate) || 0)),
          cgstAmount: Math.max(0, Number(data.cgstAmount) || 0),
          sgstAmount: Math.max(0, Number(data.sgstAmount) || 0),
          igstAmount: Math.max(0, Number(data.igstAmount) || 0),
          totalGstAmount: Math.max(0, Number(data.totalGstAmount) || 0),
          grandTotal: Math.max(0, Number(data.grandTotal) || 0),
          paymentStatus: data.paymentStatus,
          paymentMode: data.paymentMode,
          paymentRefNo: payRefVal,
          paymentReceiptName: clampStr(data.paymentReceiptName, 200),
          paymentReceiptLocalKey: data.paymentReceiptLocalKey,
          paymentReceiptUrl: clampStr(data.paymentReceiptUrl, 500),
          hoStatus: data.hoStatus || 'Pending',
          gstBillId: data.gstBillId,
          gstBillNo: clampStr(data.gstBillNo, 64),
          createdByName: clampStr(data.createdByName || makerName, 120),
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });

        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'Sales Entry',
            refNo: salesNoVal,
            projectCode: data.projectCode,
            title: `Sales Entry: ${data.customerName} (${data.saleType})`,
            amount: Number(data.grandTotal) || 0,
            requiredRole: 'Head Office Approver',
            sourceCollection: 'salesEntries',
            sourceId: id,
          });
        }
        upsertCacheRow('salesEntries', { id, ...data, salesNo: salesNoVal, paymentRefNo: payRefVal });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function updateSalesEntryHoStatus(
  salesId: string,
  hoStatus: HoStatus,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `salesEntries:ho:${salesId}:${hoStatus}`,
      confirm: {
        title: `Confirm Sales Entry ${hoStatus}`,
        message: `Mark this Sales Entry as ${hoStatus} from Head Office?`,
        confirmLabel: `Confirm ${hoStatus}`,
        tone: hoStatus === 'Rejected' ? 'danger' : hoStatus === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'New HO Status', value: hoStatus },
          ...(notes ? [{ label: 'Remarks', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `salesEntries/${salesId}`;
      try {
        await updateDoc(
          doc(db, 'salesEntries', salesId),
          cleanOptional({
            hoStatus,
            notes: notes ? clampStr(notes, 600) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function linkSalesEntryToGstBill(
  salesId: string,
  gstBillId: string,
  gstBillNo: string
): Promise<void> {
  const path = `salesEntries/${salesId}`;
  try {
    await updateDoc(doc(db, 'salesEntries', salesId), {
      gstBillId,
      gstBillNo: clampStr(gstBillNo, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Accountant GST Tax Bills + Digital e-Sign / Own Seal & Sign
// ============================================================================

export async function saveGstBill(
  uid: string,
  makerName: string,
  data: Omit<GstBillRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const invoiceNoVal = clampStr(data.invoiceNo, 64);
  const payRefVal = clampStr(data.paymentRefNo, 80);

  return runGuardedAction(
    {
      lockKey: `gstBills:save:${existingId || normStrictCode(invoiceNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm GST Invoice Update' : 'Confirm GST Tax Invoice Creation',
        message: existingId
          ? 'Save changes to this GST Tax Invoice?'
          : 'Create this GST Tax Invoice and route it to Head Office approval?',
        confirmLabel: existingId ? 'Save Changes' : 'Create GST Invoice',
        details: [
          { label: 'Invoice No', value: invoiceNoVal },
          { label: 'Buyer', value: data.buyerName },
          { label: 'Grand Total', value: fmtAmt(data.grandTotal) },
          ...(data.raBillNo ? [{ label: 'Linked RA Bill', value: data.raBillNo }] : []),
          ...(data.salesNo ? [{ label: 'Linked Sales', value: data.salesNo }] : []),
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<GstBillRecord>('gstBills');
        if (normStrictCode(invoiceNoVal)) {
          const dupNo = list.find(
            (b) => b.id !== existingId && normStrictCode(b.invoiceNo) === normStrictCode(invoiceNoVal)
          );
          if (dupNo) {
            return {
              title: 'Duplicate GST Invoice Number',
              message: 'A GST Tax Invoice with this Invoice Number already exists.',
              fieldLabel: 'Invoice No',
              duplicateValue: invoiceNoVal,
              existingSummary: `${dupNo.buyerName} — ${fmtAmt(dupNo.grandTotal)}`,
            };
          }
        }
        if (data.salesEntryId) {
          const dupSales = list.find(
            (b) => b.id !== existingId && b.salesEntryId === data.salesEntryId
          );
          if (dupSales) {
            return {
              title: 'Duplicate GST Bill for Sales Entry',
              message: 'A GST Tax Invoice has already been raised for this Sales Entry.',
              fieldLabel: 'Linked Sales Entry',
              duplicateValue: data.salesNo || data.salesEntryId,
              existingSummary: `Existing Invoice ${dupSales.invoiceNo} (${fmtAmt(dupSales.grandTotal)})`,
            };
          }
        }
        if (data.raBillId) {
          const dupRa = list.find((b) => b.id !== existingId && b.raBillId === data.raBillId);
          if (dupRa) {
            return {
              title: 'Duplicate GST Bill for WO RA Bill',
              message: 'A GST Tax Invoice has already been created for this Work Order RA Bill.',
              fieldLabel: 'Linked WO RA Bill',
              duplicateValue: data.raBillNo || data.raBillId,
              existingSummary: `Existing Invoice ${dupRa.invoiceNo} (${fmtAmt(dupRa.grandTotal)})`,
            };
          }
        }
        if (normStrictCode(payRefVal)) {
          const dupRef = list.find(
            (b) => b.id !== existingId && normStrictCode(b.paymentRefNo) === normStrictCode(payRefVal)
          );
          if (dupRef) {
            return {
              title: 'Duplicate Payment Reference / UTR',
              message: 'This payment reference / UTR number is already used on another GST bill.',
              fieldLabel: 'Payment Ref / UTR',
              duplicateValue: payRefVal,
              existingSummary: `${dupRef.invoiceNo} — ${dupRef.buyerName}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('gst');
      const path = `gstBills/${id}`;
      try {
        const ref = doc(db, 'gstBills', id);
        const sanitizedItems = (data.items || []).slice(0, 40).map((item) => ({
          description: clampStr(item.description || 'Item', 240),
          hsnSac: clampStr(item.hsnSac || '9954', 20),
          quantity: Math.max(0, Number(item.quantity) || 0),
          unit: clampStr(item.unit || 'Nos', 24),
          rate: Math.max(0, Number(item.rate) || 0),
          gstRate: Math.min(28, Math.max(0, Number(item.gstRate) || 0)),
          taxableValue: Math.max(0, Number(item.taxableValue) || 0),
          taxAmount: Math.max(0, Number(item.taxAmount) || 0),
          lineTotal: Math.max(0, Number(item.lineTotal) || 0),
        }));

        const mutable = cleanOptional({
          invoiceNo: invoiceNoVal,
          invoiceDate: clampStr(data.invoiceDate, 20),
          dueDate: clampStr(data.dueDate, 20),
          financialYear: clampStr(data.financialYear || deriveFinancialYear(data.invoiceDate), 20),
          salesEntryId: data.salesEntryId,
          salesNo: clampStr(data.salesNo, 64),
          projectId: data.projectId,
          projectCode: clampStr(data.projectCode, 40),
          workOrderRef: clampStr(data.workOrderRef, 80),
          raBillId: data.raBillId,
          raBillNo: clampStr(data.raBillNo, 64),
          boqRevisionNo:
            data.boqRevisionNo !== undefined ? Math.max(0, Math.round(Number(data.boqRevisionNo) || 0)) : undefined,
          sector: data.sector,
          sellerName: clampStr(data.sellerName, 160),
          sellerGstin: clampStr(data.sellerGstin, 20),
          sellerAddress: clampStr(data.sellerAddress, 300),
          sellerStateCode: clampStr(data.sellerStateCode, 30),
          buyerName: clampStr(data.buyerName, 160),
          buyerGstin: clampStr(data.buyerGstin, 20),
          buyerState: clampStr(data.buyerState, 60),
          buyerAddress: clampStr(data.buyerAddress, 300),
          buyerEmail: clampStr(data.buyerEmail, 180),
          placeOfSupply: clampStr(data.placeOfSupply, 80),
          reverseCharge: Boolean(data.reverseCharge),
          ewayBillNo: clampStr(data.ewayBillNo, 40),
          irnNo: clampStr(data.irnNo, 80),
          supplyType: data.supplyType,
          items: sanitizedItems,
          taxableAmount: Math.max(0, Number(data.taxableAmount) || 0),
          cgstAmount: Math.max(0, Number(data.cgstAmount) || 0),
          sgstAmount: Math.max(0, Number(data.sgstAmount) || 0),
          igstAmount: Math.max(0, Number(data.igstAmount) || 0),
          totalGstAmount: Math.max(0, Number(data.totalGstAmount) || 0),
          roundOff: Number(data.roundOff) || 0,
          grandTotal: Math.max(0, Number(data.grandTotal) || 0),
          paymentStatus: data.paymentStatus,
          paymentMode: data.paymentMode,
          paymentRefNo: payRefVal,
          paymentReceiptName: clampStr(data.paymentReceiptName, 200),
          paymentReceiptLocalKey: data.paymentReceiptLocalKey,
          paymentReceiptUrl: clampStr(data.paymentReceiptUrl, 500),
          createdByAccountantName: clampStr(data.createdByAccountantName || makerName, 120),
          createdByAccountantRole: clampStr(data.createdByAccountantRole || 'Accountant', 60),
          signingStatus: data.signingStatus || 'Unsigned',
          signingMethod: data.signingMethod || 'none',
          signedByUid: data.signedByUid,
          signedByName: clampStr(data.signedByName, 120),
          signedByDesignation: clampStr(data.signedByDesignation, 120),
          signedByEmail: clampStr(data.signedByEmail, 180),
          signedAt: clampStr(data.signedAt, 40),
          eSignCertId: clampStr(data.eSignCertId, 64),
          signatureMode: data.signatureMode,
          signatureDataUrl: data.signatureDataUrl ? data.signatureDataUrl.slice(0, 120000) : undefined,
          sealMode: data.sealMode,
          sealDataUrl: data.sealDataUrl ? data.sealDataUrl.slice(0, 120000) : undefined,
          hoStatus: data.hoStatus || 'Pending',
          emailSent: data.emailSent,
          emailedAt: clampStr(data.emailedAt, 40),
          emailedBy: clampStr(data.emailedBy, 180),
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });

        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
          await enqueueHoApproval({
            uid,
            makerName,
            docType: 'GST Bill',
            refNo: invoiceNoVal,
            projectCode: data.projectCode,
            title: `GST Tax Invoice: ${data.buyerName}`,
            amount: Number(data.grandTotal) || 0,
            requiredRole: 'Head Office Approver',
            sourceCollection: 'gstBills',
            sourceId: id,
          });
        }
        upsertCacheRow('gstBills', { id, ...data, invoiceNo: invoiceNoVal, paymentRefNo: payRefVal });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function signGstBill(
  billId: string,
  payload: {
    signingMethod: GstBillRecord['signingMethod'];
    signedByUid: string;
    signedByName: string;
    signedByDesignation: string;
    signedByEmail: string;
    signedAt: string;
    eSignCertId?: string;
    signatureMode?: GstBillRecord['signatureMode'];
    signatureDataUrl?: string;
    sealMode?: GstBillRecord['sealMode'];
    sealDataUrl?: string;
  }
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `gstBills:sign:${billId}`,
      confirm: {
        title: 'Confirm GST Invoice Signing',
        message: 'Apply authorized e-Sign / Seal & Signature to this GST Tax Invoice?',
        confirmLabel: 'Confirm & Sign Invoice',
        tone: 'approve',
        details: [
          { label: 'Signatory', value: payload.signedByName },
          { label: 'Designation', value: payload.signedByDesignation },
          { label: 'Method', value: payload.signingMethod },
        ],
      },
    },
    async () => {
      const path = `gstBills/${billId}`;
      try {
        await updateDoc(
          doc(db, 'gstBills', billId),
          cleanOptional({
            signingStatus: 'Signed',
            signingMethod: payload.signingMethod,
            signedByUid: payload.signedByUid,
            signedByName: clampStr(payload.signedByName, 120),
            signedByDesignation: clampStr(payload.signedByDesignation, 120),
            signedByEmail: clampStr(payload.signedByEmail, 180),
            signedAt: clampStr(payload.signedAt, 40),
            eSignCertId: clampStr(payload.eSignCertId, 64),
            signatureMode: payload.signatureMode,
            signatureDataUrl: payload.signatureDataUrl ? payload.signatureDataUrl.slice(0, 120000) : undefined,
            sealMode: payload.sealMode,
            sealDataUrl: payload.sealDataUrl ? payload.sealDataUrl.slice(0, 120000) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function updateGstBillHoStatus(
  billId: string,
  hoStatus: HoStatus,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `gstBills:ho:${billId}:${hoStatus}`,
      confirm: {
        title: `Confirm GST Invoice ${hoStatus}`,
        message: `Update Head Office approval status of this GST Invoice to ${hoStatus}?`,
        confirmLabel: `Confirm ${hoStatus}`,
        tone: hoStatus === 'Rejected' ? 'danger' : hoStatus === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'New HO Status', value: hoStatus },
          ...(notes ? [{ label: 'Remarks', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `gstBills/${billId}`;
      try {
        await updateDoc(
          doc(db, 'gstBills', billId),
          cleanOptional({
            hoStatus,
            notes: notes ? clampStr(notes, 600) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function markGstBillEmailed(
  billId: string,
  emailedBy: string,
  emailedAt: string
): Promise<void> {
  const path = `gstBills/${billId}`;
  try {
    await updateDoc(doc(db, 'gstBills', billId), {
      emailSent: true,
      emailedBy: clampStr(emailedBy, 180),
      emailedAt: clampStr(emailedAt, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Accountant Personal Seal & Signature Profile (for GST Bill Signing)
// ============================================================================

export async function saveAccountantSignatoryProfile(
  targetUserId: string,
  data: Omit<AccountantSignatoryProfile, 'id' | 'userId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `accountantSignatories:save:${targetUserId}`,
      confirm: {
        title: 'Confirm Accountant Seal & Sign Profile',
        message: 'Save this Accountant’s personal seal and signature settings for GST invoicing?',
        confirmLabel: 'Save Seal & Sign',
        details: [
          { label: 'Accountant', value: data.accountantName },
          { label: 'Designation', value: data.designation },
          { label: 'Default Mode', value: data.defaultSigningMethod },
        ],
      },
    },
    async () => {
      const path = `accountantSignatories/${targetUserId}`;
      try {
        const ref = doc(db, 'accountantSignatories', targetUserId);
        const existing = await getDoc(ref);
        const payload = cleanOptional({
          userId: targetUserId,
          workspaceId: WORKSPACE_ID,
          accountantName: clampStr(data.accountantName, 120),
          designation: clampStr(data.designation, 120),
          membershipOrEmpId: clampStr(data.membershipOrEmpId, 40),
          defaultSigningMethod: data.defaultSigningMethod,
          signatureMode: data.signatureMode,
          signatureDataUrl: data.signatureDataUrl ? data.signatureDataUrl.slice(0, 120000) : undefined,
          sealMode: data.sealMode,
          sealDataUrl: data.sealDataUrl ? data.sealDataUrl.slice(0, 120000) : undefined,
          updatedAt: serverTimestamp(),
        });
        if (existing.exists()) {
          await setDoc(ref, {
            ...payload,
            createdAt: existing.data()?.createdAt || serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ...payload,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    }
  );
}

export async function deleteAccountantSignatoryProfile(targetUserId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `accountantSignatories:delete:${targetUserId}`,
      confirm: {
        title: 'Confirm Remove Accountant Profile',
        message: 'Delete this Accountant’s saved seal and signature profile?',
        confirmLabel: 'Delete Profile',
        tone: 'danger',
        details: [{ label: 'User ID', value: targetUserId }],
      },
    },
    async () => {
      const path = `accountantSignatories/${targetUserId}`;
      try {
        await deleteDoc(doc(db, 'accountantSignatories', targetUserId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// ============================================================================
// Banking, Statement Auto-Fetch Ledger, Term Loans & CC Loans
// ============================================================================

export async function saveBankAccount(
  uid: string,
  data: Omit<BankAccountRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const accNoVal = clampStr(data.accountNumber, 40);

  return runGuardedAction(
    {
      lockKey: `bankAccounts:save:${existingId || normStrictCode(accNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm Bank Account Update' : 'Confirm Add Bank Account',
        message: existingId
          ? 'Save updated details for this company bank account?'
          : 'Register this new bank account in Treasury & Banking?',
        confirmLabel: existingId ? 'Save Changes' : 'Add Bank Account',
        details: [
          { label: 'Bank', value: data.bankName },
          { label: 'Account No', value: accNoVal },
          { label: 'Account Type', value: data.accountType },
          { label: 'Current Balance', value: fmtAmt(data.currentBalance) },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<BankAccountRecord>('bankAccounts');
        const target = normStrictCode(accNoVal);
        if (target) {
          const dup = list.find(
            (a) => a.id !== existingId && normStrictCode(a.accountNumber) === target
          );
          if (dup) {
            return {
              title: 'Duplicate Bank Account Number',
              message: 'A bank account with this Account Number is already registered.',
              fieldLabel: 'Account Number',
              duplicateValue: accNoVal,
              existingSummary: `${dup.bankName} (${dup.accountType})`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('bnk');
      const path = `bankAccounts/${id}`;
      try {
        const ref = doc(db, 'bankAccounts', id);
        const mutable = cleanOptional({
          bankName: clampStr(data.bankName, 140),
          branchName: clampStr(data.branchName, 120),
          accountNumber: accNoVal,
          ifscCode: clampStr((data.ifscCode || '').toUpperCase(), 20),
          accountType: data.accountType,
          companyCode: clampStr(data.companyCode || 'SEIPL-HQ', 32),
          openingBalance: Number(data.openingBalance) || 0,
          currentBalance: Number(data.currentBalance) || 0,
          status: data.status,
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        upsertCacheRow('bankAccounts', { id, ...data, accountNumber: accNoVal });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function deleteBankAccount(accountId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `bankAccounts:delete:${accountId}`,
      confirm: {
        title: 'Confirm Delete Bank Account',
        message: 'Permanently delete this bank account record from Treasury & Banking?',
        confirmLabel: 'Delete Bank Account',
        tone: 'danger',
        details: [{ label: 'Account ID', value: accountId }],
      },
    },
    async () => {
      const path = `bankAccounts/${accountId}`;
      try {
        await deleteDoc(doc(db, 'bankAccounts', accountId));
        removeCacheRow('bankAccounts', accountId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

export async function saveBankTransaction(
  uid: string,
  data: Omit<BankTransactionRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string,
  updateAccountBalance?: number
): Promise<string> {
  const refVal = clampStr(data.chequeOrRefNo, 80);
  const debitVal = Math.max(0, Number(data.debit) || 0);
  const creditVal = Math.max(0, Number(data.credit) || 0);
  const fpKey = `${data.bankAccountId}|${clampStr(data.txnDate, 20)}|${debitVal.toFixed(2)}|${creditVal.toFixed(2)}|${normKey(data.description)}`;

  return runGuardedAction(
    {
      lockKey: `bankTransactions:save:${existingId || normStrictCode(refVal) || fpKey}`,
      confirm: {
        title: existingId ? 'Confirm Bank Entry Update' : 'Confirm Bank Ledger Entry',
        message: existingId
          ? 'Save changes to this bank transaction?'
          : 'Record this bank ledger entry and update the account balance?',
        confirmLabel: existingId ? 'Save Changes' : 'Post Bank Entry',
        details: [
          { label: 'Bank Account', value: data.bankAccountLabel },
          { label: 'Date', value: data.txnDate },
          { label: debitVal > 0 ? 'Debit' : 'Credit', value: fmtAmt(debitVal > 0 ? debitVal : creditVal) },
          { label: 'Cheque / UTR', value: refVal || '—' },
          { label: 'Narration', value: clampStr(data.description, 80) },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<BankTransactionRecord>('bankTransactions');
        if (normStrictCode(refVal)) {
          const dupRef = list.find(
            (t) =>
              t.id !== existingId &&
              t.bankAccountId === data.bankAccountId &&
              normStrictCode(t.chequeOrRefNo) === normStrictCode(refVal)
          );
          if (dupRef) {
            return {
              title: 'Duplicate Bank Reference / UTR',
              message: 'A bank entry with this Cheque / UTR / Reference number already exists for this bank account.',
              fieldLabel: 'Cheque / UTR Ref',
              duplicateValue: refVal,
              existingSummary: `${dupRef.txnDate} · ${dupRef.description} (${fmtAmt(dupRef.debit || dupRef.credit)})`,
            };
          }
        }
        const dupFp = list.find((t) => {
          if (t.id === existingId) return false;
          const existingFp = `${t.bankAccountId}|${clampStr(t.txnDate, 20)}|${Math.max(0, Number(t.debit) || 0).toFixed(2)}|${Math.max(0, Number(t.credit) || 0).toFixed(2)}|${normKey(t.description)}`;
          return existingFp === fpKey;
        });
        if (dupFp) {
          return {
            title: 'Duplicate Bank Transaction Blocked',
            message: 'An identical bank entry (same account, date, amount, and narration) is already recorded.',
            fieldLabel: 'Bank Transaction',
            duplicateValue: `${data.txnDate} · ${fmtAmt(debitVal || creditVal)}`,
            existingSummary: dupFp.description,
          };
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('btx');
      const path = `bankTransactions/${id}`;
      try {
        const ref = doc(db, 'bankTransactions', id);
        const mutable = cleanOptional({
          bankAccountLabel: clampStr(data.bankAccountLabel, 160),
          txnDate: clampStr(data.txnDate, 20),
          valueDate: clampStr(data.valueDate, 20),
          description: clampStr(data.description, 260),
          chequeOrRefNo: refVal,
          debit: debitVal,
          credit: creditVal,
          balance: data.balance !== undefined ? Number(data.balance) : undefined,
          category: data.category,
          projectCode: clampStr(data.projectCode, 40),
          reconciliationStatus: data.reconciliationStatus,
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            bankAccountId: data.bankAccountId,
            source: data.source,
            ...(data.importBatchName ? { importBatchName: clampStr(data.importBatchName, 160) } : {}),
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        if (typeof updateAccountBalance === 'number' && Number.isFinite(updateAccountBalance)) {
          await updateDoc(doc(db, 'bankAccounts', data.bankAccountId), {
            currentBalance: Math.round(updateAccountBalance * 100) / 100,
            updatedAt: serverTimestamp(),
          });
        }
        upsertCacheRow('bankTransactions', {
          id,
          ...data,
          chequeOrRefNo: refVal,
          debit: debitVal,
          credit: creditVal,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function importBankTransactionsBatch(
  uid: string,
  account: BankAccountRecord,
  rows: Array<{
    txnDate: string;
    valueDate?: string;
    description: string;
    chequeOrRefNo?: string;
    debit: number;
    credit: number;
    balance?: number;
    category: BankTransactionRecord['category'];
    projectCode?: string;
  }>,
  importBatchName: string
): Promise<number> {
  if (!account.id || rows.length === 0) return 0;
  const label = `${account.bankName} · ••••${account.accountNumber.slice(-4)}`;

  const existing = await getCollectionSnapshot<BankTransactionRecord>('bankTransactions');
  const existingRefs = new Set<string>();
  const existingFps = new Set<string>();
  existing
    .filter((t) => t.bankAccountId === account.id)
    .forEach((t) => {
      const rKey = normStrictCode(t.chequeOrRefNo);
      if (rKey) existingRefs.add(rKey);
      const fp = `${clampStr(t.txnDate, 20)}|${Math.max(0, Number(t.debit) || 0).toFixed(2)}|${Math.max(0, Number(t.credit) || 0).toFixed(2)}|${normKey(t.description)}`;
      existingFps.add(fp);
    });

  const seenBatchRefs = new Set<string>();
  const seenBatchFps = new Set<string>();
  const uniqueRows: typeof rows = [];
  let duplicateCount = 0;

  for (const r of rows) {
    const rKey = normStrictCode(r.chequeOrRefNo);
    const debitVal = Math.max(0, Number(r.debit) || 0);
    const creditVal = Math.max(0, Number(r.credit) || 0);
    const fp = `${clampStr(r.txnDate, 20)}|${debitVal.toFixed(2)}|${creditVal.toFixed(2)}|${normKey(r.description)}`;

    const isDupRef = Boolean(rKey && (existingRefs.has(rKey) || seenBatchRefs.has(rKey)));
    const isDupFp = existingFps.has(fp) || seenBatchFps.has(fp);

    if (isDupRef || isDupFp) {
      duplicateCount += 1;
      continue;
    }
    if (rKey) seenBatchRefs.add(rKey);
    seenBatchFps.add(fp);
    uniqueRows.push(r);
  }

  return runGuardedAction(
    {
      lockKey: `bankTransactions:import:${account.id}:${normStrictCode(importBatchName)}`,
      checkDuplicate: () => {
        if (uniqueRows.length === 0) {
          return {
            title: 'Duplicate Bank Statement Blocked',
            message: `All ${rows.length} rows in "${importBatchName}" are already imported in this bank account. Duplicate statement entries are not accepted.`,
            fieldLabel: 'Statement File',
            duplicateValue: importBatchName,
            existingSummary: `${label} (${duplicateCount} matching transactions already exist)`,
          };
        }
        return null;
      },
      confirm: {
        title: 'Confirm Bank Statement Import',
        message:
          duplicateCount > 0
            ? `Import ${uniqueRows.length} new bank transactions (${duplicateCount} duplicate rows automatically skipped)?`
            : `Import ${uniqueRows.length} parsed bank statement entries into ${label}?`,
        confirmLabel: `Import ${uniqueRows.length} Entries`,
        tone: 'approve',
        details: [
          { label: 'Bank Account', value: label },
          { label: 'Statement', value: importBatchName },
          { label: 'New Entries', value: `${uniqueRows.length}` },
          ...(duplicateCount > 0
            ? [{ label: 'Duplicates Skipped', value: `${duplicateCount}` }]
            : []),
        ],
      },
    },
    async () => {
      const CHUNK_SIZE = 200;
      let imported = 0;

      try {
        for (let i = 0; i < uniqueRows.length; i += CHUNK_SIZE) {
          const slice = uniqueRows.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          slice.forEach((r) => {
            const id = slugId('btx');
            const payload = cleanOptional({
              ownerId: uid,
              workspaceId: WORKSPACE_ID,
              bankAccountId: account.id!,
              bankAccountLabel: clampStr(label, 160),
              txnDate: clampStr(r.txnDate, 20),
              valueDate: clampStr(r.valueDate, 20),
              description: clampStr(r.description, 260),
              chequeOrRefNo: clampStr(r.chequeOrRefNo, 80),
              debit: Math.max(0, Number(r.debit) || 0),
              credit: Math.max(0, Number(r.credit) || 0),
              balance: r.balance !== undefined && Number.isFinite(r.balance) ? Number(r.balance) : undefined,
              category: r.category,
              projectCode: clampStr(r.projectCode, 40),
              source: 'Statement Import' as const,
              importBatchName: clampStr(importBatchName, 160),
              reconciliationStatus: 'Unreconciled' as const,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'bankTransactions', id), payload);
            upsertCacheRow('bankTransactions', {
              id,
              bankAccountId: account.id!,
              bankAccountLabel: label,
              txnDate: clampStr(r.txnDate, 20),
              description: clampStr(r.description, 260),
              chequeOrRefNo: clampStr(r.chequeOrRefNo, 80),
              debit: Math.max(0, Number(r.debit) || 0),
              credit: Math.max(0, Number(r.credit) || 0),
            });
          });
          await batch.commit();
          imported += slice.length;
        }

        // Recalculate closing balance from latest imported row balance if provided, or net delta
        const rowsWithBal = uniqueRows
          .filter((r) => typeof r.balance === 'number' && Number.isFinite(r.balance))
          .sort((a, b) => a.txnDate.localeCompare(b.txnDate));
        let nextBalance = account.currentBalance;
        if (rowsWithBal.length > 0) {
          nextBalance = rowsWithBal[rowsWithBal.length - 1].balance!;
        } else {
          const netDelta = uniqueRows.reduce((s, r) => s + (r.credit || 0) - (r.debit || 0), 0);
          nextBalance = Math.round((account.currentBalance + netDelta) * 100) / 100;
        }
        await updateDoc(doc(db, 'bankAccounts', account.id!), {
          currentBalance: nextBalance,
          updatedAt: serverTimestamp(),
        });
        return imported;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'bankTransactions');
      }
    }
  );
}

export async function updateBankTransactionStatus(
  txnId: string,
  reconciliationStatus: BankTransactionRecord['reconciliationStatus']
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `bankTransactions:status:${txnId}:${reconciliationStatus}`,
      confirm: {
        title: 'Confirm Reconciliation Status Update',
        message: `Change this bank entry’s reconciliation status to "${reconciliationStatus}"?`,
        confirmLabel: `Mark ${reconciliationStatus}`,
        tone: reconciliationStatus === 'Matched' ? 'approve' : 'default',
        details: [{ label: 'New Status', value: reconciliationStatus }],
      },
    },
    async () => {
      const path = `bankTransactions/${txnId}`;
      try {
        await updateDoc(doc(db, 'bankTransactions', txnId), {
          reconciliationStatus,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteBankTransaction(txnId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `bankTransactions:delete:${txnId}`,
      confirm: {
        title: 'Confirm Delete Bank Entry',
        message: 'Permanently delete this bank transaction from the ledger?',
        confirmLabel: 'Delete Entry',
        tone: 'danger',
        details: [{ label: 'Transaction ID', value: txnId }],
      },
    },
    async () => {
      const path = `bankTransactions/${txnId}`;
      try {
        await deleteDoc(doc(db, 'bankTransactions', txnId));
        removeCacheRow('bankTransactions', txnId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

export async function saveTermLoan(
  uid: string,
  data: Omit<
    TermLoanRecord,
    'id' | 'ownerId' | 'workspaceId' | 'emiAmount' | 'totalInterest' | 'totalPayable' | 'principalOutstanding' | 'nextEmiDate' | 'createdAt' | 'updatedAt'
  >,
  existingId?: string
): Promise<string> {
  const loanNoVal = clampStr(data.loanAccountNo, 64);
  const payRefVal = clampStr(data.lastPaymentRefNo, 80);

  return runGuardedAction(
    {
      lockKey: `termLoans:save:${existingId || normStrictCode(loanNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm Term Loan Update' : 'Confirm Add Term Loan',
        message: existingId
          ? 'Save updated details for this Term Loan facility?'
          : 'Register this Term Loan and compute its EMI schedule?',
        confirmLabel: existingId ? 'Save Changes' : 'Register Term Loan',
        details: [
          { label: 'Lender', value: data.lenderName },
          { label: 'Loan Account No', value: loanNoVal },
          { label: 'Sanctioned', value: fmtAmt(data.sanctionedAmount) },
          { label: 'Rate / Tenure', value: `${data.interestRatePa}% p.a. · ${data.tenureMonths} mos` },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<TermLoanRecord>('termLoans');
        if (normStrictCode(loanNoVal)) {
          const dup = list.find(
            (l) => l.id !== existingId && normStrictCode(l.loanAccountNo) === normStrictCode(loanNoVal)
          );
          if (dup) {
            return {
              title: 'Duplicate Term Loan Account No',
              message: 'A Term Loan with this Loan Account Number is already registered.',
              fieldLabel: 'Loan Account No',
              duplicateValue: loanNoVal,
              existingSummary: `${dup.lenderName} (${fmtAmt(dup.sanctionedAmount)})`,
            };
          }
        }
        if (normStrictCode(payRefVal)) {
          const dupRef = list.find(
            (l) => l.id !== existingId && normStrictCode(l.lastPaymentRefNo) === normStrictCode(payRefVal)
          );
          if (dupRef) {
            return {
              title: 'Duplicate Payment Reference / UTR',
              message: 'This payment reference / UTR number is already recorded on another loan.',
              fieldLabel: 'Payment Ref / UTR',
              duplicateValue: payRefVal,
              existingSummary: `${dupRef.lenderName} — ${dupRef.loanAccountNo}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('tln');
      const path = `termLoans/${id}`;
      const computed = computeTermLoanDetails({
        principal: data.sanctionedAmount,
        interestRatePa: data.interestRatePa,
        tenureMonths: data.tenureMonths,
        startDate: data.startDate,
        emiDueDay: data.emiDueDay,
        emisPaid: data.emisPaid,
      });

      const derivedStatus: TermLoanRecord['status'] =
        data.status === 'Closed' || data.status === 'Foreclosed'
          ? data.status
          : data.emisPaid >= data.tenureMonths
          ? 'Closed'
          : data.status;

      try {
        const ref = doc(db, 'termLoans', id);
        const mutable = cleanOptional({
          lenderName: clampStr(data.lenderName, 140),
          loanAccountNo: loanNoVal,
          loanType: data.loanType,
          linkedAssetOrProject: clampStr(data.linkedAssetOrProject, 140),
          sanctionedAmount: Math.max(0, Number(data.sanctionedAmount) || 0),
          interestRatePa: Math.max(0, Math.min(60, Number(data.interestRatePa) || 0)),
          tenureMonths: Math.max(1, Math.min(360, Math.round(Number(data.tenureMonths) || 12))),
          startDate: clampStr(data.startDate, 20),
          emiDueDay: Math.max(1, Math.min(28, Math.round(Number(data.emiDueDay) || 5))),
          emiAmount: computed.emiAmount,
          totalInterest: computed.totalInterest,
          totalPayable: computed.totalPayable,
          emisPaid: Math.max(0, Math.min(360, Math.round(Number(data.emisPaid) || 0))),
          principalOutstanding: computed.principalOutstanding,
          nextEmiDate: computed.nextEmiDate || undefined,
          processingFee: data.processingFee !== undefined ? Math.max(0, Number(data.processingFee) || 0) : undefined,
          collateralDetails: clampStr(data.collateralDetails, 200),
          lastPaymentDate: clampStr(data.lastPaymentDate, 20),
          lastPaymentRefNo: payRefVal,
          lastPaymentReceiptName: clampStr(data.lastPaymentReceiptName, 200),
          lastPaymentReceiptLocalKey: data.lastPaymentReceiptLocalKey || undefined,
          lastPaymentReceiptUrl: clampStr(data.lastPaymentReceiptUrl, 500),
          status: derivedStatus,
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });

        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        upsertCacheRow('termLoans', {
          id,
          ...data,
          loanAccountNo: loanNoVal,
          lastPaymentRefNo: payRefVal,
          emiAmount: computed.emiAmount,
          principalOutstanding: computed.principalOutstanding,
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function recordTermLoanEmiPayment(
  loan: TermLoanRecord,
  payment: {
    paymentDate: string;
    paymentRefNo: string;
    paymentReceiptName: string;
    paymentReceiptLocalKey?: string;
    paymentReceiptUrl?: string;
    notes?: string;
  }
): Promise<void> {
  if (!loan.id) return;
  const refVal = clampStr(payment.paymentRefNo, 80);
  const nextEmisPaid = Math.min(loan.tenureMonths, (loan.emisPaid || 0) + 1);

  return runGuardedAction(
    {
      lockKey: `termLoans:emi:${loan.id}:${normStrictCode(refVal) || nextEmisPaid}`,
      confirm: {
        title: 'Confirm Term Loan EMI Payment',
        message: `Record EMI #${nextEmisPaid} of ${loan.tenureMonths} for ${loan.lenderName}?`,
        confirmLabel: 'Confirm EMI Paid',
        tone: 'approve',
        details: [
          { label: 'Loan Account', value: loan.loanAccountNo },
          { label: 'EMI Amount', value: fmtAmt(loan.emiAmount) },
          { label: 'Payment Date', value: payment.paymentDate },
          { label: 'Payment Ref / UTR', value: refVal || '—' },
        ],
      },
      checkDuplicate: async () => {
        if (!normStrictCode(refVal)) return null;
        const list = await getCollectionSnapshot<TermLoanRecord>('termLoans');
        const dup = list.find((l) => normStrictCode(l.lastPaymentRefNo) === normStrictCode(refVal));
        if (dup) {
          return {
            title: 'Duplicate EMI Payment Reference',
            message: 'This payment reference / UTR number has already been recorded for an EMI payment.',
            fieldLabel: 'Payment Ref / UTR',
            duplicateValue: refVal,
            existingSummary: `${dup.lenderName} (${dup.loanAccountNo}) · Paid on ${dup.lastPaymentDate || '—'}`,
          };
        }
        return null;
      },
    },
    async () => {
      const path = `termLoans/${loan.id}`;
      const computed = computeTermLoanDetails({
        principal: loan.sanctionedAmount,
        interestRatePa: loan.interestRatePa,
        tenureMonths: loan.tenureMonths,
        startDate: loan.startDate,
        emiDueDay: loan.emiDueDay,
        emisPaid: nextEmisPaid,
      });

      try {
        await updateDoc(
          doc(db, 'termLoans', loan.id!),
          cleanOptional({
            emisPaid: nextEmisPaid,
            principalOutstanding: computed.principalOutstanding,
            nextEmiDate: computed.nextEmiDate || undefined,
            lastPaymentDate: clampStr(payment.paymentDate, 20),
            lastPaymentRefNo: refVal,
            lastPaymentReceiptName: clampStr(payment.paymentReceiptName, 200),
            lastPaymentReceiptLocalKey: payment.paymentReceiptLocalKey || undefined,
            lastPaymentReceiptUrl: clampStr(payment.paymentReceiptUrl, 500),
            status: nextEmisPaid >= loan.tenureMonths ? 'Closed' : 'Active',
            notes: payment.notes ? clampStr(payment.notes, 600) : loan.notes,
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('termLoans', {
          ...loan,
          emisPaid: nextEmisPaid,
          principalOutstanding: computed.principalOutstanding,
          lastPaymentDate: payment.paymentDate,
          lastPaymentRefNo: refVal,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteTermLoan(loanId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `termLoans:delete:${loanId}`,
      confirm: {
        title: 'Confirm Delete Term Loan',
        message: 'Permanently delete this Term Loan record?',
        confirmLabel: 'Delete Term Loan',
        tone: 'danger',
        details: [{ label: 'Loan ID', value: loanId }],
      },
    },
    async () => {
      const path = `termLoans/${loanId}`;
      try {
        await deleteDoc(doc(db, 'termLoans', loanId));
        removeCacheRow('termLoans', loanId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

export async function saveCcLoan(
  uid: string,
  data: Omit<CcLoanRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const accNoVal = clampStr(data.accountNo, 64);

  return runGuardedAction(
    {
      lockKey: `ccLoans:save:${existingId || normStrictCode(accNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm CC / OD Facility Update' : 'Confirm Add CC / OD Facility',
        message: existingId
          ? 'Save changes to this Cash Credit / Overdraft facility?'
          : 'Register this Cash Credit / Overdraft facility with renewal tracking?',
        confirmLabel: existingId ? 'Save Changes' : 'Register CC Facility',
        details: [
          { label: 'Bank', value: data.bankName },
          { label: 'CC Account No', value: accNoVal },
          { label: 'Sanctioned Limit', value: fmtAmt(data.sanctionedLimit) },
          { label: 'Renewal Due', value: data.renewalDueDate },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<CcLoanRecord>('ccLoans');
        if (normStrictCode(accNoVal)) {
          const dup = list.find(
            (c) => c.id !== existingId && normStrictCode(c.accountNo) === normStrictCode(accNoVal)
          );
          if (dup) {
            return {
              title: 'Duplicate CC / OD Account Number',
              message: 'A Cash Credit / OD facility with this Account Number is already registered.',
              fieldLabel: 'CC Account No',
              duplicateValue: accNoVal,
              existingSummary: `${dup.bankName} — Limit ${fmtAmt(dup.sanctionedLimit)}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('ccl');
      const path = `ccLoans/${id}`;
      try {
        const ref = doc(db, 'ccLoans', id);
        const mutable = cleanOptional({
          bankName: clampStr(data.bankName, 140),
          accountNo: accNoVal,
          facilityType: data.facilityType,
          linkedEntityOrProject: clampStr(data.linkedEntityOrProject, 140),
          sanctionedLimit: Math.max(0, Number(data.sanctionedLimit) || 0),
          drawingPower: Math.max(0, Number(data.drawingPower) || 0),
          utilizedAmount: Math.max(0, Number(data.utilizedAmount) || 0),
          interestRatePa: Math.max(0, Math.min(60, Number(data.interestRatePa) || 0)),
          penalInterestRatePa:
            data.penalInterestRatePa !== undefined
              ? Math.max(0, Math.min(60, Number(data.penalInterestRatePa) || 0))
              : undefined,
          compoundingBasis: data.compoundingBasis,
          sanctionDate: clampStr(data.sanctionDate, 20),
          renewalDueDate: clampStr(data.renewalDueDate, 20),
          alertDaysBefore: Math.max(0, Math.min(365, Math.round(Number(data.alertDaysBefore) || 45))),
          stockStatementDueDay:
            data.stockStatementDueDay !== undefined
              ? Math.max(1, Math.min(28, Math.round(Number(data.stockStatementDueDay) || 10)))
              : undefined,
          securityMarginPercent:
            data.securityMarginPercent !== undefined
              ? Math.max(0, Math.min(100, Number(data.securityMarginPercent) || 0))
              : undefined,
          accruedInterestMonth:
            data.accruedInterestMonth !== undefined
              ? Math.max(0, Number(data.accruedInterestMonth) || 0)
              : undefined,
          lastReviewDate: clampStr(data.lastReviewDate, 20),
          lastTxnRefNo: clampStr(data.lastTxnRefNo, 80),
          lastTxnReceiptName: clampStr(data.lastTxnReceiptName, 200),
          lastTxnReceiptLocalKey: data.lastTxnReceiptLocalKey || undefined,
          status: data.status,
          notes: clampStr(data.notes, 600),
          updatedAt: serverTimestamp(),
        });
        if (existingId) {
          await updateDoc(ref, mutable);
        } else {
          await setDoc(ref, {
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            ...mutable,
            createdAt: serverTimestamp(),
          });
        }
        upsertCacheRow('ccLoans', { id, ...data, accountNo: accNoVal });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function recordCcLoanActivity(
  cc: CcLoanRecord,
  activity: {
    utilizedAmount: number;
    accruedInterestMonth?: number;
    lastReviewDate?: string;
    renewalDueDate?: string;
    status?: CcLoanRecord['status'];
    lastTxnRefNo?: string;
    lastTxnReceiptName?: string;
    lastTxnReceiptLocalKey?: string;
    notes?: string;
  }
): Promise<void> {
  if (!cc.id) return;
  const refVal = clampStr(activity.lastTxnRefNo, 80);

  return runGuardedAction(
    {
      lockKey: `ccLoans:activity:${cc.id}:${normStrictCode(refVal) || activity.utilizedAmount}`,
      confirm: {
        title: 'Confirm CC / OD Utilization & Renewal Update',
        message: `Update CC facility ${cc.bankName} (${cc.accountNo}) with the new utilization / renewal values?`,
        confirmLabel: 'Confirm CC Update',
        tone: 'approve',
        details: [
          { label: 'CC Account', value: `${cc.bankName} · ${cc.accountNo}` },
          { label: 'Utilized Amount', value: fmtAmt(activity.utilizedAmount) },
          ...(activity.renewalDueDate ? [{ label: 'Renewal Due', value: activity.renewalDueDate }] : []),
          ...(refVal ? [{ label: 'Txn Ref / UTR', value: refVal }] : []),
        ],
      },
      checkDuplicate: async () => {
        if (!normStrictCode(refVal)) return null;
        const list = await getCollectionSnapshot<CcLoanRecord>('ccLoans');
        const dup = list.find((c) => normStrictCode(c.lastTxnRefNo) === normStrictCode(refVal));
        if (dup) {
          return {
            title: 'Duplicate CC Transaction Reference',
            message: 'This transaction reference / UTR has already been recorded on a Cash Credit facility.',
            fieldLabel: 'Txn Ref / UTR',
            duplicateValue: refVal,
            existingSummary: `${dup.bankName} (${dup.accountNo})`,
          };
        }
        return null;
      },
    },
    async () => {
      const path = `ccLoans/${cc.id}`;
      try {
        await updateDoc(
          doc(db, 'ccLoans', cc.id!),
          cleanOptional({
            utilizedAmount: Math.max(0, Number(activity.utilizedAmount) || 0),
            accruedInterestMonth:
              activity.accruedInterestMonth !== undefined
                ? Math.max(0, Number(activity.accruedInterestMonth) || 0)
                : cc.accruedInterestMonth,
            lastReviewDate: clampStr(activity.lastReviewDate || new Date().toISOString().slice(0, 10), 20),
            renewalDueDate: activity.renewalDueDate ? clampStr(activity.renewalDueDate, 20) : cc.renewalDueDate,
            status: activity.status || cc.status,
            lastTxnRefNo: refVal,
            lastTxnReceiptName: clampStr(activity.lastTxnReceiptName, 200),
            lastTxnReceiptLocalKey: activity.lastTxnReceiptLocalKey || undefined,
            notes: activity.notes !== undefined ? clampStr(activity.notes, 600) : cc.notes,
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('ccLoans', {
          ...cc,
          utilizedAmount: Math.max(0, Number(activity.utilizedAmount) || 0),
          lastTxnRefNo: refVal || cc.lastTxnRefNo,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteCcLoan(ccId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `ccLoans:delete:${ccId}`,
      confirm: {
        title: 'Confirm Delete CC / OD Facility',
        message: 'Permanently delete this Cash Credit / Overdraft facility record?',
        confirmLabel: 'Delete CC Facility',
        tone: 'danger',
        details: [{ label: 'Facility ID', value: ccId }],
      },
    },
    async () => {
      const path = `ccLoans/${ccId}`;
      try {
        await deleteDoc(doc(db, 'ccLoans', ccId));
        removeCacheRow('ccLoans', ccId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// ============================================================================
// WO / Contract DPR Attachment, BOQ Register, Revised BOQ & WO BOQ RA Bills
// ============================================================================

export interface WoBoqInputRow {
  id?: string;
  itemNo: string;
  description: string;
  category?: string;
  hsnSac?: string;
  unit: string;
  qty: number;
  rate: number;
  status?: WoBoqItemStatus;
  remarks?: string;
}

export async function updateProjectDpr(
  projectId: string,
  dpr: {
    dprFileName: string;
    dprFileMimeType?: string;
    dprLocalFileKey?: string;
    dprFileUrl?: string;
    dprUploadedAt?: string;
  }
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `projects:dpr:${projectId}`,
      confirm: {
        title: 'Confirm DPR Attachment Upload',
        message: 'Attach or update the Detailed Project Report (DPR) file on this Work Order?',
        confirmLabel: 'Confirm DPR Upload',
        details: [{ label: 'DPR File', value: dpr.dprFileName }],
      },
    },
    async () => {
      const path = `projects/${projectId}`;
      try {
        await updateDoc(
          doc(db, 'projects', projectId),
          cleanOptional({
            dprFileName: clampStr(dpr.dprFileName, 200),
            dprFileMimeType: clampStr(dpr.dprFileMimeType, 100),
            dprLocalFileKey: dpr.dprLocalFileKey ? clampStr(dpr.dprLocalFileKey, 128) : undefined,
            dprFileUrl: clampStr(dpr.dprFileUrl, 500),
            dprUploadedAt: clampStr(dpr.dprUploadedAt || new Date().toISOString().slice(0, 10), 40),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function saveProjectWithBoq(
  uid: string,
  makerName: string,
  projectData: Omit<ProjectRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>,
  initialBoqRows: WoBoqInputRow[],
  sourceFileName?: string
): Promise<string> {
  const cleanedRows = initialBoqRows
    .filter((r) => (r.description || '').trim().length > 0)
    .map((r, idx) => {
      const qty = Math.max(0, Number(r.qty) || 0);
      const rate = Math.max(0, Number(r.rate) || 0);
      const amount = Math.round(qty * rate * 100) / 100;
      return {
        itemNo: clampStr((r.itemNo || `${idx + 1}`).trim(), 32),
        description: clampStr(r.description.trim(), 300),
        category: clampStr(r.category, 80),
        hsnSac: clampStr(r.hsnSac || '9954', 20),
        unit: clampStr((r.unit || 'Nos').trim(), 24),
        qty,
        rate,
        amount,
        remarks: clampStr(r.remarks, 300),
        sortOrder: idx,
      };
    });

  const totalBoqValue = Math.round(cleanedRows.reduce((s, r) => s + r.amount, 0) * 100) / 100;
  const projectCodeVal = sanitizeCode(projectData.projectCode, 40);
  const loaRefVal = clampStr(projectData.loaRef, 80);

  return runGuardedAction(
    {
      lockKey: `projects:withBoq:${normStrictCode(projectCodeVal)}`,
      confirm: {
        title: 'Confirm Work Order & BOQ Registration',
        message: 'Create this Work Order / Contract along with its DPR and initial BOQ schedule?',
        confirmLabel: 'Confirm & Register WO',
        details: [
          { label: 'Project Code', value: projectCodeVal },
          { label: 'Contract Name', value: projectData.name },
          { label: 'LoA / WO Ref', value: loaRefVal || '—' },
          { label: 'BOQ Items', value: `${cleanedRows.length} items (${fmtAmt(totalBoqValue)})` },
        ],
      },
      checkDuplicate: async () => {
        const seenItems = new Set<string>();
        for (const r of cleanedRows) {
          const itemKey = normStrictCode(r.itemNo);
          if (itemKey && seenItems.has(itemKey)) {
            return {
              title: 'Duplicate BOQ Item Number',
              message: 'Your BOQ table contains duplicate Item Numbers. Each BOQ item must have a unique Item No.',
              fieldLabel: 'BOQ Item No',
              duplicateValue: r.itemNo,
              existingSummary: r.description,
            };
          }
          if (itemKey) seenItems.add(itemKey);
        }

        const existingProjects = await getCollectionSnapshot<ProjectRecord>('projects');
        const dupCode = existingProjects.find(
          (p) => normStrictCode(p.projectCode) === normStrictCode(projectCodeVal)
        );
        if (dupCode) {
          return {
            title: 'Duplicate Project / Work Order Code',
            message: 'A Work Order / Project with this Project Code already exists.',
            fieldLabel: 'Project Code',
            duplicateValue: projectCodeVal,
            existingSummary: `${dupCode.name} (${dupCode.client || dupCode.sector})`,
          };
        }
        if (normStrictCode(loaRefVal)) {
          const dupLoa = existingProjects.find(
            (p) => normStrictCode(p.loaRef) === normStrictCode(loaRefVal)
          );
          if (dupLoa) {
            return {
              title: 'Duplicate LoA / Work Order Reference',
              message: 'Another project already uses this LoA / Work Order Reference number.',
              fieldLabel: 'LoA / WO Ref',
              duplicateValue: loaRefVal,
              existingSummary: `${dupLoa.projectCode} — ${dupLoa.name}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const today = new Date().toISOString().slice(0, 10);

      const projectId = await saveProject(
        uid,
        {
          ...projectData,
          boqRevisionNo: cleanedRows.length > 0 ? 0 : undefined,
          boqLastRevisedAt: cleanedRows.length > 0 ? today : undefined,
          boqRevisionRef: cleanedRows.length > 0 ? 'ORIGINAL-BOQ-REV0' : undefined,
          boqRevisionNotes: cleanedRows.length > 0 ? 'Original Contract / Work Order BOQ' : undefined,
          originalBoqValue: cleanedRows.length > 0 ? totalBoqValue : undefined,
          revisedBoqValue: cleanedRows.length > 0 ? totalBoqValue : undefined,
          boqItemCount: cleanedRows.length,
        },
        undefined,
        makerName
      );

      if (cleanedRows.length === 0) {
        return projectId;
      }

      try {
        const chunkSize = 40;
        for (let i = 0; i < cleanedRows.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = cleanedRows.slice(i, i + chunkSize);
          chunk.forEach((row) => {
            const itemId = slugId('boq');
            batch.set(
              doc(db, 'woBoqItems', itemId),
              cleanOptional({
                ownerId: uid,
                workspaceId: WORKSPACE_ID,
                projectId,
                projectCode: clampStr(projectData.projectCode, 40),
                itemNo: row.itemNo,
                description: row.description,
                category: row.category,
                hsnSac: row.hsnSac,
                unit: row.unit,
                originalQty: row.qty,
                originalRate: row.rate,
                originalAmount: row.amount,
                revisedQty: row.qty,
                revisedRate: row.rate,
                revisedAmount: row.amount,
                revisionNo: 0,
                status: 'Original',
                remarks: row.remarks,
                sortOrder: row.sortOrder,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });
          await batch.commit();
        }

        const revId = slugId('boqrev');
        const revDoc = cleanOptional({
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          projectId,
          projectCode: clampStr(projectData.projectCode, 40),
          revisionNo: 0,
          revisionRef: 'ORIGINAL-BOQ-REV0',
          revisionDate: today,
          reason: 'Initial Contract / Work Order BOQ registration',
          previousValue: 0,
          revisedValue: totalBoqValue,
          deltaValue: totalBoqValue,
          itemCount: cleanedRows.length,
          sourceFileName: clampStr(sourceFileName, 200),
          createdByName: clampStr(makerName || 'ERP User', 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'woBoqRevisions', revId), revDoc);
        upsertCacheRow('woBoqRevisions', {
          id: revId,
          projectId,
          projectCode: projectCodeVal,
          revisionNo: 0,
          revisionRef: 'ORIGINAL-BOQ-REV0',
        });
        return projectId;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `woBoqItems/${projectId}`);
      }
    }
  );
}

export async function saveWoBoqRevision(
  uid: string,
  makerName: string,
  project: ProjectRecord,
  existingItems: WoBoqItem[],
  nextRows: WoBoqInputRow[],
  meta: {
    revisionRef: string;
    reason: string;
    sourceFileName?: string;
    syncContractValue?: boolean;
  }
): Promise<{ revisionNo: number; revisedValue: number }> {
  if (!project.id) {
    throw new Error('Project ID is missing for BOQ revision.');
  }
  const projectId = project.id;
  const hasExistingBoq = existingItems.length > 0;
  const nextRevisionNo = hasExistingBoq ? (project.boqRevisionNo ?? 0) + 1 : 0;
  const revRefVal = clampStr(meta.revisionRef || `REV-${nextRevisionNo}`, 80);
  const validRows = nextRows.filter((r) => (r.description || '').trim().length > 0);
  const previewRevisedTotal = Math.round(
    validRows
      .filter((r) => r.status !== 'Omitted')
      .reduce((s, r) => s + Math.max(0, Number(r.qty) || 0) * Math.max(0, Number(r.rate) || 0), 0) * 100
  ) / 100;

  return runGuardedAction(
    {
      lockKey: `woBoqRevisions:save:${projectId}:${normStrictCode(revRefVal)}`,
      confirm: {
        title: hasExistingBoq ? `Confirm BOQ Revision (Rev ${nextRevisionNo})` : 'Confirm Register Initial BOQ',
        message: hasExistingBoq
          ? `Publish Revised BOQ (${revRefVal}) for ${project.projectCode}? Future RA bills will lock to this revision.`
          : `Save initial BOQ schedule for ${project.projectCode}?`,
        confirmLabel: hasExistingBoq ? 'Publish Revised BOQ' : 'Save Initial BOQ',
        details: [
          { label: 'Work Order', value: `${project.projectCode} · ${project.name}` },
          { label: 'Revision Ref', value: revRefVal },
          { label: 'Active Line Items', value: `${validRows.filter((r) => r.status !== 'Omitted').length}` },
          { label: 'Revised BOQ Value', value: fmtAmt(previewRevisedTotal) },
        ],
      },
      checkDuplicate: async () => {
        const seenItems = new Set<string>();
        for (const r of validRows) {
          const itemKey = normStrictCode(r.itemNo);
          if (itemKey && seenItems.has(itemKey)) {
            return {
              title: 'Duplicate BOQ Item Number',
              message: 'Duplicate BOQ Item Numbers found in this revision. Each line item must have a unique Item No.',
              fieldLabel: 'BOQ Item No',
              duplicateValue: r.itemNo,
              existingSummary: r.description,
            };
          }
          if (itemKey) seenItems.add(itemKey);
        }

        const existingRevs = await getCollectionSnapshot<WoBoqRevisionRecord>('woBoqRevisions');
        const dupRev = existingRevs.find(
          (rv) => rv.projectId === projectId && normStrictCode(rv.revisionRef) === normStrictCode(revRefVal)
        );
        if (dupRev) {
          return {
            title: 'Duplicate BOQ Revision Reference',
            message: 'A BOQ revision with this Reference Number already exists for this Work Order.',
            fieldLabel: 'Revision Ref',
            duplicateValue: revRefVal,
            existingSummary: `Rev ${dupRev.revisionNo} (${dupRev.revisionDate})`,
          };
        }
        return null;
      },
    },
    async () => {
      const today = new Date().toISOString().slice(0, 10);

      const existingById = new Map<string, WoBoqItem>();
      const existingByCode = new Map<string, WoBoqItem>();
      existingItems.forEach((it) => {
        if (it.id) existingById.set(it.id, it);
        existingByCode.set(it.itemNo.trim().toLowerCase(), it);
      });

      const previousValue =
        Math.round(
          existingItems
            .filter((i) => i.status !== 'Omitted')
            .reduce((s, i) => s + (Number(i.revisedAmount) || 0), 0) * 100
        ) / 100;

      const operations: Array<{ type: 'set' | 'update'; id: string; payload: Record<string, unknown> }> = [];
      let revisedValue = 0;
      let originalValueAccumulator = 0;
      let activeCount = 0;

      validRows.forEach((row, idx) => {
        const matched =
          (row.id ? existingById.get(row.id) : undefined) ||
          existingByCode.get((row.itemNo || '').trim().toLowerCase());

        const qty = Math.max(0, Number(row.qty) || 0);
        const rate = Math.max(0, Number(row.rate) || 0);
        const amount = Math.round(qty * rate * 100) / 100;
        const isOmitted = row.status === 'Omitted';

        if (!isOmitted) {
          revisedValue += amount;
          activeCount++;
        }

        if (matched && matched.id) {
          const changed =
            Math.abs(qty - matched.originalQty) > 0.0001 ||
            Math.abs(rate - matched.originalRate) > 0.0001;
          const derivedStatus: WoBoqItemStatus = isOmitted
            ? 'Omitted'
            : matched.status === 'Extra Item'
            ? 'Extra Item'
            : changed
            ? 'Revised'
            : 'Original';

          originalValueAccumulator += Number(matched.originalAmount) || 0;
          operations.push({
            type: 'update',
            id: matched.id,
            payload: cleanOptional({
              itemNo: clampStr((row.itemNo || matched.itemNo).trim(), 32),
              description: clampStr(row.description.trim(), 300),
              category: clampStr(row.category || matched.category, 80),
              hsnSac: clampStr(row.hsnSac || matched.hsnSac || '9954', 20),
              unit: clampStr((row.unit || matched.unit || 'Nos').trim(), 24),
              revisedQty: isOmitted ? 0 : qty,
              revisedRate: rate,
              revisedAmount: isOmitted ? 0 : amount,
              revisionNo: nextRevisionNo,
              status: derivedStatus,
              remarks: clampStr(row.remarks, 300),
              sortOrder: idx,
              updatedAt: serverTimestamp(),
            }),
          });
        } else {
          const itemId = slugId('boq');
          const isInitialBoq = !hasExistingBoq;
          if (isInitialBoq) {
            originalValueAccumulator += amount;
          }
          operations.push({
            type: 'set',
            id: itemId,
            payload: cleanOptional({
              ownerId: uid,
              workspaceId: WORKSPACE_ID,
              projectId,
              projectCode: clampStr(project.projectCode, 40),
              itemNo: clampStr((row.itemNo || `${idx + 1}`).trim(), 32),
              description: clampStr(row.description.trim(), 300),
              category: clampStr(row.category, 80),
              hsnSac: clampStr(row.hsnSac || '9954', 20),
              unit: clampStr((row.unit || 'Nos').trim(), 24),
              originalQty: isInitialBoq ? qty : 0,
              originalRate: isInitialBoq ? rate : 0,
              originalAmount: isInitialBoq ? amount : 0,
              revisedQty: isOmitted ? 0 : qty,
              revisedRate: rate,
              revisedAmount: isOmitted ? 0 : amount,
              revisionNo: nextRevisionNo,
              status: isInitialBoq ? 'Original' : 'Extra Item',
              remarks: clampStr(row.remarks, 300),
              sortOrder: idx,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          });
        }
      });

      revisedValue = Math.round(revisedValue * 100) / 100;
      originalValueAccumulator = Math.round(originalValueAccumulator * 100) / 100;
      const deltaValue = Math.round((revisedValue - previousValue) * 100) / 100;

      try {
        const chunkSize = 40;
        for (let i = 0; i < operations.length; i += chunkSize) {
          const batch = writeBatch(db);
          const chunk = operations.slice(i, i + chunkSize);
          chunk.forEach((op) => {
            const ref = doc(db, 'woBoqItems', op.id);
            if (op.type === 'set') {
              batch.set(ref, op.payload);
            } else {
              batch.update(ref, op.payload);
            }
          });
          await batch.commit();
        }

        const revId = slugId('boqrev');
        await setDoc(
          doc(db, 'woBoqRevisions', revId),
          cleanOptional({
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            projectId,
            projectCode: clampStr(project.projectCode, 40),
            revisionNo: nextRevisionNo,
            revisionRef: revRefVal,
            revisionDate: today,
            reason: clampStr(meta.reason || 'BOQ Variation / Revision', 400),
            previousValue,
            revisedValue,
            deltaValue,
            itemCount: activeCount,
            sourceFileName: clampStr(meta.sourceFileName, 200),
            createdByName: clampStr(makerName || 'ERP User', 120),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('woBoqRevisions', {
          id: revId,
          projectId,
          projectCode: project.projectCode,
          revisionNo: nextRevisionNo,
          revisionRef: revRefVal,
          revisionDate: today,
        });

        const projectUpdate: Record<string, unknown> = {
          boqRevisionNo: nextRevisionNo,
          boqLastRevisedAt: today,
          boqRevisionRef: revRefVal,
          boqRevisionNotes: clampStr(meta.reason, 400),
          originalBoqValue:
            project.originalBoqValue !== undefined && hasExistingBoq
              ? project.originalBoqValue
              : originalValueAccumulator,
          revisedBoqValue: revisedValue,
          boqItemCount: activeCount,
          updatedAt: serverTimestamp(),
        };
        if (meta.syncContractValue) {
          projectUpdate.contractValue = revisedValue;
        }
        await updateDoc(doc(db, 'projects', projectId), cleanOptional(projectUpdate));

        return { revisionNo: nextRevisionNo, revisedValue };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `woBoqRevisions/${projectId}`);
      }
    }
  );
}

export async function saveWoRaBill(
  uid: string,
  makerName: string,
  data: Omit<WoRaBillRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const raBillNoVal = clampStr(data.raBillNo, 64);

  return runGuardedAction(
    {
      lockKey: `woRaBills:create:${data.projectId}:${normStrictCode(raBillNoVal)}`,
      confirm: {
        title: 'Confirm WO BOQ RA Bill Submission',
        message: 'Submit this Work Order Running Account (RA) Bill for Head Office approval?',
        confirmLabel: 'Submit RA Bill',
        tone: 'approve',
        details: [
          { label: 'RA Bill No', value: raBillNoVal },
          { label: 'Work Order', value: `${data.projectCode} · ${data.projectName}` },
          { label: 'Current Gross', value: fmtAmt(data.currentGrossAmount) },
          { label: 'Net Payable', value: fmtAmt(data.netPayable) },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<WoRaBillRecord>('woRaBills');
        if (normStrictCode(raBillNoVal)) {
          const dup = list.find(
            (b) => normStrictCode(b.raBillNo) === normStrictCode(raBillNoVal)
          );
          if (dup) {
            return {
              title: 'Duplicate WO RA Bill Number',
              message: 'A Work Order RA Bill with this RA Bill Number already exists.',
              fieldLabel: 'RA Bill No',
              duplicateValue: raBillNoVal,
              existingSummary: `${dup.projectCode} (${dup.billDate}) — Net ${fmtAmt(dup.netPayable)}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = slugId('worab');
      const path = `woRaBills/${id}`;
      try {
        const sanitizedItems: WoRaBillLineItem[] = (data.items || []).slice(0, 50).map((it) => ({
          boqItemId: clampStr(it.boqItemId, 128),
          itemNo: clampStr(it.itemNo, 32),
          description: clampStr(it.description, 300),
          ...(it.hsnSac ? { hsnSac: clampStr(it.hsnSac, 20) } : {}),
          unit: clampStr(it.unit || 'Nos', 24),
          boqQty: Math.max(0, Number(it.boqQty) || 0),
          boqRate: Math.max(0, Number(it.boqRate) || 0),
          prevQty: Math.max(0, Number(it.prevQty) || 0),
          currentQty: Math.max(0, Number(it.currentQty) || 0),
          cumQty: Math.max(0, Number(it.cumQty) || 0),
          balanceQty: Number(it.balanceQty) || 0,
          prevAmount: Math.max(0, Number(it.prevAmount) || 0),
          currentAmount: Math.max(0, Number(it.currentAmount) || 0),
          cumAmount: Math.max(0, Number(it.cumAmount) || 0),
        }));

        await setDoc(
          doc(db, 'woRaBills', id),
          cleanOptional({
            ownerId: uid,
            workspaceId: WORKSPACE_ID,
            raBillNo: raBillNoVal,
            billDate: clampStr(data.billDate, 20),
            projectId: data.projectId,
            projectCode: clampStr(data.projectCode, 40),
            projectName: clampStr(data.projectName, 180),
            workOrderRef: clampStr(data.workOrderRef, 80),
            clientName: clampStr(data.clientName, 140),
            sector: data.sector,
            boqRevisionNo: Math.max(0, Math.round(Number(data.boqRevisionNo) || 0)),
            mbRefNo: clampStr(data.mbRefNo, 64),
            periodFrom: clampStr(data.periodFrom, 20),
            periodTo: clampStr(data.periodTo, 20),
            items: sanitizedItems,
            previousGrossAmount: Math.max(0, Number(data.previousGrossAmount) || 0),
            currentGrossAmount: Math.max(0, Number(data.currentGrossAmount) || 0),
            cumulativeGrossAmount: Math.max(0, Number(data.cumulativeGrossAmount) || 0),
            escalationPercent:
              data.escalationPercent !== undefined ? Number(data.escalationPercent) || 0 : undefined,
            escalationAmount: Number(data.escalationAmount) || 0,
            subTotal: Math.max(0, Number(data.subTotal) || 0),
            gstPercent: Math.min(28, Math.max(0, Number(data.gstPercent) || 0)),
            gstAmount: Math.max(0, Number(data.gstAmount) || 0),
            gstTds: Math.max(0, Number(data.gstTds) || 0),
            labourCess: Math.max(0, Number(data.labourCess) || 0),
            itTdsPercent: Math.min(30, Math.max(0, Number(data.itTdsPercent) || 0)),
            itTds: Math.max(0, Number(data.itTds) || 0),
            retentionPercent: Math.min(50, Math.max(0, Number(data.retentionPercent) || 0)),
            retention: Math.max(0, Number(data.retention) || 0),
            royaltyAmount: data.royaltyAmount !== undefined ? Math.max(0, Number(data.royaltyAmount) || 0) : undefined,
            mobAdvanceRecovery:
              data.mobAdvanceRecovery !== undefined ? Math.max(0, Number(data.mobAdvanceRecovery) || 0) : undefined,
            contraCharges: data.contraCharges !== undefined ? Math.max(0, Number(data.contraCharges) || 0) : undefined,
            totalDeductions: Math.max(0, Number(data.totalDeductions) || 0),
            netPayable: Math.max(0, Number(data.netPayable) || 0),
            hoStatus: 'Pending',
            createdByName: clampStr(data.createdByName || makerName, 120),
            notes: clampStr(data.notes, 600),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );

        await enqueueHoApproval({
          uid,
          makerName,
          docType: 'RA Bill',
          refNo: raBillNoVal,
          projectCode: data.projectCode,
          title: `WO BOQ RA Bill (${data.projectCode} · Rev ${data.boqRevisionNo}): ${raBillNoVal}`,
          amount: Math.max(0, Number(data.netPayable) || 0),
          requiredRole: 'Head Office Approver',
          sourceCollection: 'woRaBills',
          sourceId: id,
        });

        upsertCacheRow('woRaBills', { id, ...data, raBillNo: raBillNoVal });
        return id;
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  );
}

export async function updateWoRaBillHoStatus(
  billId: string,
  hoStatus: HoStatus,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `woRaBills:ho:${billId}:${hoStatus}`,
      confirm: {
        title: `Confirm WO RA Bill ${hoStatus}`,
        message: `Mark this Work Order RA Bill as ${hoStatus} from Head Office?`,
        confirmLabel: `Confirm ${hoStatus}`,
        tone: hoStatus === 'Rejected' ? 'danger' : hoStatus === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'New HO Status', value: hoStatus },
          ...(notes ? [{ label: 'Remarks', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `woRaBills/${billId}`;
      try {
        await updateDoc(
          doc(db, 'woRaBills', billId),
          cleanOptional({
            hoStatus,
            notes: notes ? clampStr(notes, 600) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function linkWoRaBillToGstBill(
  raBillId: string,
  gstBillId: string,
  gstBillNo: string
): Promise<void> {
  const path = `woRaBills/${raBillId}`;
  try {
    await updateDoc(doc(db, 'woRaBills', raBillId), {
      gstBillId,
      gstBillNo: clampStr(gstBillNo, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteWoRaBill(billId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `woRaBills:delete:${billId}`,
      confirm: {
        title: 'Confirm Delete WO RA Bill',
        message: 'Permanently delete this Work Order RA Bill? This will also affect cumulative BOQ progress.',
        confirmLabel: 'Delete RA Bill',
        tone: 'danger',
        details: [{ label: 'RA Bill ID', value: billId }],
      },
    },
    async () => {
      const path = `woRaBills/${billId}`;
      try {
        await deleteDoc(doc(db, 'woRaBills', billId));
        removeCacheRow('woRaBills', billId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// ============================================================================
// Work Order-Wise Site Expenses CRUD (Feeds Live WO Profit & Loss)
// ============================================================================

export async function saveSiteExpense(
  uid: string,
  makerName: string,
  data: Omit<SiteExpenseRecord, 'id' | 'ownerId' | 'workspaceId' | 'hoStatus' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const voucherNoVal = clampStr(data.voucherNo, 64);
  const baseAmt = Math.max(0, Number(data.baseAmount) || 0);
  const gstAmt = Math.max(0, Number(data.gstAmount) || 0);
  const totalAmt = Math.max(0, Number(data.totalAmount) || Number((baseAmt + gstAmt).toFixed(2)));
  const payRefVal = clampStr(data.paymentRefNo, 80);

  return runGuardedAction(
    {
      lockKey: existingId
        ? `siteExpenses:update:${existingId}`
        : `siteExpenses:create:${data.projectId}:${normStrictCode(voucherNoVal)}`,
      confirm: {
        title: existingId ? 'Confirm Update Site Expense' : 'Confirm Save WO Site Expense',
        message: existingId
          ? `Save changes to site expense voucher ${voucherNoVal} for ${data.projectCode}?`
          : `Record new site expense ${voucherNoVal} under Work Order ${data.projectCode} and submit for Head Office approval?`,
        confirmLabel: existingId ? 'Save Changes' : 'Record Site Expense',
        details: [
          { label: 'Work Order', value: `${data.projectCode} · ${data.projectName}` },
          { label: 'Voucher No', value: voucherNoVal },
          { label: 'Category', value: data.category },
          { label: 'Payee', value: data.payeeName },
          { label: 'Total Amount', value: fmtAmt(totalAmt) },
          { label: 'Payment Status', value: data.paymentStatus },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<SiteExpenseRecord>('siteExpenses');
        const dupVoucher = list.find(
          (r) => r.id !== existingId && normStrictCode(r.voucherNo) === normStrictCode(voucherNoVal)
        );
        if (dupVoucher) {
          return {
            title: 'Duplicate Site Expense Voucher Blocked',
            message: `A site expense with voucher number "${voucherNoVal}" already exists under ${dupVoucher.projectCode}. Duplicate entries are not allowed.`,
            fieldLabel: 'Voucher No',
            duplicateValue: voucherNoVal,
            existingSummary: `${dupVoucher.voucherNo} · ${dupVoucher.projectCode} · ${fmtAmt(dupVoucher.totalAmount)}`,
          };
        }
        if (payRefVal) {
          const dupRef = list.find(
            (r) =>
              r.id !== existingId &&
              r.paymentRefNo &&
              normStrictCode(r.paymentRefNo) === normStrictCode(payRefVal)
          );
          if (dupRef) {
            return {
              title: 'Duplicate Payment Reference Blocked',
              message: `Payment reference / UTR "${payRefVal}" is already used on voucher ${dupRef.voucherNo}.`,
              fieldLabel: 'Payment Ref / UTR',
              duplicateValue: payRefVal,
              existingSummary: `${dupRef.voucherNo} · ${dupRef.payeeName} · ${fmtAmt(dupRef.totalAmount)}`,
            };
          }
        }
        const fp = `${data.projectId}|${data.expenseDate}|${totalAmt.toFixed(2)}|${data.category}|${normKey(data.payeeName)}|${normKey(data.description)}`;
        const dupFp = list.find(
          (r) =>
            r.id !== existingId &&
            `${r.projectId}|${r.expenseDate}|${Number(r.totalAmount || 0).toFixed(2)}|${r.category}|${normKey(r.payeeName)}|${normKey(r.description)}` === fp
        );
        if (dupFp) {
          return {
            title: 'Duplicate Site Expense Entry Blocked',
            message: `An identical site expense entry already exists for ${data.projectCode} on ${data.expenseDate} (${data.category}, ${fmtAmt(totalAmt)}).`,
            fieldLabel: 'Expense Entry',
            duplicateValue: `${data.projectCode} · ${data.expenseDate} · ${fmtAmt(totalAmt)}`,
            existingSummary: `${dupFp.voucherNo} · ${dupFp.payeeName} · ${dupFp.description}`,
          };
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('sexp');
      const path = `siteExpenses/${id}`;
      const payload = cleanOptional({
        voucherNo: voucherNoVal,
        expenseDate: clampStr(data.expenseDate, 20),
        projectId: data.projectId,
        projectCode: clampStr(data.projectCode, 40),
        projectName: clampStr(data.projectName, 180),
        workOrderRef: clampStr(data.workOrderRef, 80),
        sector: data.sector,
        category: data.category,
        payeeName: clampStr(data.payeeName, 140),
        description: clampStr(data.description, 240),
        billOrInvoiceNo: clampStr(data.billOrInvoiceNo, 64),
        baseAmount: baseAmt,
        gstAmount: gstAmt,
        totalAmount: totalAmt,
        paymentStatus: data.paymentStatus,
        paymentMode: data.paymentMode,
        paymentRefNo: payRefVal,
        receiptFileName: clampStr(data.receiptFileName, 200),
        receiptMimeType: clampStr(data.receiptMimeType, 100),
        receiptLocalKey: clampStr(data.receiptLocalKey, 128),
        receiptUrl: clampStr(data.receiptUrl, 500),
        notes: clampStr(data.notes, 600),
      });

      try {
        if (existingId) {
          await updateDoc(doc(db, 'siteExpenses', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
          upsertCacheRow('siteExpenses', { id, ...payload });
          return id;
        }

        await setDoc(doc(db, 'siteExpenses', id), {
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          ...payload,
          hoStatus: 'Pending',
          createdByName: clampStr(data.createdByName || makerName, 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await enqueueHoApproval({
          uid,
          makerName,
          docType: 'Site Expense',
          refNo: voucherNoVal,
          projectCode: data.projectCode,
          title: `WO Site Expense (${data.projectCode} · ${data.category}): ${clampStr(data.description, 90)}`,
          amount: totalAmt,
          requiredRole: 'Head Office Approver',
          sourceCollection: 'siteExpenses',
          sourceId: id,
        });

        upsertCacheRow('siteExpenses', {
          id,
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          ...payload,
          hoStatus: 'Pending',
          createdByName: clampStr(data.createdByName || makerName, 120),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function updateSiteExpenseHoStatus(
  expenseId: string,
  hoStatus: HoStatus,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `siteExpenses:ho:${expenseId}:${hoStatus}`,
      confirm: {
        title: `Confirm Site Expense ${hoStatus}`,
        message: `Mark this Work Order site expense as ${hoStatus} from Head Office?`,
        confirmLabel: `Confirm ${hoStatus}`,
        tone: hoStatus === 'Rejected' ? 'danger' : hoStatus === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'New HO Status', value: hoStatus },
          ...(notes ? [{ label: 'Remarks', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `siteExpenses/${expenseId}`;
      try {
        await updateDoc(
          doc(db, 'siteExpenses', expenseId),
          cleanOptional({
            hoStatus,
            notes: notes ? clampStr(notes, 600) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('siteExpenses', expenseId, { hoStatus });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteSiteExpense(expenseId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `siteExpenses:delete:${expenseId}`,
      confirm: {
        title: 'Confirm Delete Site Expense',
        message: 'Permanently delete this site expense voucher? This will recalculate WO Profit & Loss.',
        confirmLabel: 'Delete Expense',
        tone: 'danger',
        details: [{ label: 'Expense ID', value: expenseId }],
      },
    },
    async () => {
      const path = `siteExpenses/${expenseId}`;
      try {
        await deleteDoc(doc(db, 'siteExpenses', expenseId));
        removeCacheRow('siteExpenses', expenseId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}

// ============================================================================
// Fixed Assets Register CRUD (Land, Buildings, Plant & Machinery, Vehicles)
// ============================================================================

export async function saveFixedAsset(
  uid: string,
  makerName: string,
  data: Omit<FixedAssetRecord, 'id' | 'ownerId' | 'workspaceId' | 'hoStatus' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const assetCodeVal = clampStr(data.assetCode, 48);
  const regNoVal = clampStr(data.registrationNo, 100);
  const purchaseCost = Math.max(0, Number(data.purchaseCost) || 0);
  const stampCost = Math.max(0, Number(data.stampAndRegCost) || 0);
  const totalAcq = Math.max(0, Number(data.totalAcquisitionCost) || Number((purchaseCost + stampCost).toFixed(2)));
  const marketVal = Math.max(0, Number(data.currentMarketValue) || totalAcq);
  const depRate = Math.min(100, Math.max(0, Number(data.depreciationRatePa) || 0));

  return runGuardedAction(
    {
      lockKey: existingId
        ? `fixedAssets:update:${existingId}`
        : `fixedAssets:create:${normStrictCode(assetCodeVal)}`,
      confirm: {
        title: existingId ? 'Confirm Update Fixed Asset' : 'Confirm Register Fixed Asset',
        message: existingId
          ? `Save changes to fixed asset ${assetCodeVal} (${data.assetName})?`
          : `Register new ${data.assetCategory} asset "${data.assetName}" (${assetCodeVal}) and submit for Head Office verification?`,
        confirmLabel: existingId ? 'Save Changes' : 'Register Asset',
        details: [
          { label: 'Asset Code', value: assetCodeVal },
          { label: 'Category', value: data.assetCategory },
          { label: 'Asset Name', value: data.assetName },
          { label: 'Location', value: data.location },
          { label: 'Acquisition Cost', value: fmtAmt(totalAcq) },
          { label: 'Market Value', value: fmtAmt(marketVal) },
          { label: 'Status', value: data.ownershipStatus },
        ],
      },
      checkDuplicate: async () => {
        const list = await getCollectionSnapshot<FixedAssetRecord>('fixedAssets');
        const dupCode = list.find(
          (r) => r.id !== existingId && normStrictCode(r.assetCode) === normStrictCode(assetCodeVal)
        );
        if (dupCode) {
          return {
            title: 'Duplicate Asset Code Blocked',
            message: `Fixed asset code "${assetCodeVal}" is already registered for "${dupCode.assetName}". Duplicate entries are not allowed.`,
            fieldLabel: 'Asset Code',
            duplicateValue: assetCodeVal,
            existingSummary: `${dupCode.assetCode} · ${dupCode.assetCategory} · ${dupCode.assetName}`,
          };
        }
        if (regNoVal) {
          const dupReg = list.find(
            (r) =>
              r.id !== existingId &&
              r.registrationNo &&
              normStrictCode(r.registrationNo) === normStrictCode(regNoVal)
          );
          if (dupReg) {
            return {
              title: 'Duplicate Deed / Registration No. Blocked',
              message: `Registration / Sale Deed number "${regNoVal}" is already recorded on asset ${dupReg.assetCode}.`,
              fieldLabel: 'Deed / Registration No.',
              duplicateValue: regNoVal,
              existingSummary: `${dupReg.assetCode} · ${dupReg.assetName} · ${dupReg.location}`,
            };
          }
        }
        return null;
      },
    },
    async () => {
      const id = existingId || slugId('asset');
      const path = `fixedAssets/${id}`;
      const payload = cleanOptional({
        assetCode: assetCodeVal,
        assetCategory: data.assetCategory,
        assetName: clampStr(data.assetName, 180),
        companyCode: clampStr(data.companyCode, 40),
        projectId: data.projectId || undefined,
        projectCode: clampStr(data.projectCode, 40),
        location: clampStr(data.location, 240),
        registrationNo: regNoVal,
        plotOrKhataNo: clampStr(data.plotOrKhataNo, 100),
        areaQuantity:
          data.areaQuantity !== undefined && Number(data.areaQuantity) > 0
            ? Number(data.areaQuantity)
            : undefined,
        areaUnit: data.areaUnit,
        sellerOrVendor: clampStr(data.sellerOrVendor, 140),
        purchaseDate: clampStr(data.purchaseDate, 20),
        purchaseCost,
        stampAndRegCost: stampCost,
        totalAcquisitionCost: totalAcq,
        currentMarketValue: marketVal,
        depreciationRatePa: depRate,
        ownershipStatus: data.ownershipStatus,
        mortgageOrLoanRef: clampStr(data.mortgageOrLoanRef, 120),
        insurancePolicyNo: clampStr(data.insurancePolicyNo, 80),
        insuranceExpiry: clampStr(data.insuranceExpiry, 20),
        deedFileName: clampStr(data.deedFileName, 200),
        deedMimeType: clampStr(data.deedMimeType, 100),
        deedLocalKey: clampStr(data.deedLocalKey, 128),
        deedUrl: clampStr(data.deedUrl, 500),
        notes: clampStr(data.notes, 600),
      });

      try {
        if (existingId) {
          await updateDoc(doc(db, 'fixedAssets', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
          upsertCacheRow('fixedAssets', { id, ...payload });
          return id;
        }

        await setDoc(doc(db, 'fixedAssets', id), {
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          ...payload,
          hoStatus: 'Pending',
          createdByName: clampStr(data.createdByName || makerName, 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await enqueueHoApproval({
          uid,
          makerName,
          docType: 'Fixed Asset',
          refNo: assetCodeVal,
          projectCode: data.projectCode || data.companyCode,
          title: `Fixed Asset (${data.assetCategory}): ${clampStr(data.assetName, 100)}`,
          amount: totalAcq,
          requiredRole: 'Head Office Approver',
          sourceCollection: 'fixedAssets',
          sourceId: id,
        });

        upsertCacheRow('fixedAssets', {
          id,
          ownerId: uid,
          workspaceId: WORKSPACE_ID,
          ...payload,
          hoStatus: 'Pending',
          createdByName: clampStr(data.createdByName || makerName, 120),
        });
        return id;
      } catch (err) {
        handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
      }
    }
  );
}

export async function updateFixedAssetHoStatus(
  assetId: string,
  hoStatus: HoStatus,
  notes?: string
): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `fixedAssets:ho:${assetId}:${hoStatus}`,
      confirm: {
        title: `Confirm Fixed Asset ${hoStatus}`,
        message: `Mark this fixed asset entry as ${hoStatus} from Head Office?`,
        confirmLabel: `Confirm ${hoStatus}`,
        tone: hoStatus === 'Rejected' ? 'danger' : hoStatus === 'Approved' ? 'approve' : 'default',
        details: [
          { label: 'New HO Status', value: hoStatus },
          ...(notes ? [{ label: 'Remarks', value: notes }] : []),
        ],
      },
    },
    async () => {
      const path = `fixedAssets/${assetId}`;
      try {
        await updateDoc(
          doc(db, 'fixedAssets', assetId),
          cleanOptional({
            hoStatus,
            notes: notes ? clampStr(notes, 600) : undefined,
            updatedAt: serverTimestamp(),
          })
        );
        upsertCacheRow('fixedAssets', assetId, { hoStatus });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  );
}

export async function deleteFixedAsset(assetId: string): Promise<void> {
  return runGuardedAction(
    {
      lockKey: `fixedAssets:delete:${assetId}`,
      confirm: {
        title: 'Confirm Delete Fixed Asset',
        message: 'Permanently delete this fixed asset from the corporate asset register?',
        confirmLabel: 'Delete Asset',
        tone: 'danger',
        details: [{ label: 'Asset ID', value: assetId }],
      },
    },
    async () => {
      const path = `fixedAssets/${assetId}`;
      try {
        await deleteDoc(doc(db, 'fixedAssets', assetId));
        removeCacheRow('fixedAssets', assetId);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    }
  );
}




