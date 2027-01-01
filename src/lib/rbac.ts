import { RbacRoleRule, UserProfile, UserRole } from './types';

export const ALL_USER_ROLES: UserRole[] = [
  'Director',
  'Head Office Approver',
  'Accountant',
  'Project Manager',
  'Site Engineer',
  'Billing Engineer',
  'Procurement Manager',
  'Finance / Accounts',
  'Storekeeper',
  'Auditor',
  'Vendor Portal',
  'Viewer',
];

export function roleToKey(role: UserRole): string {
  return role
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export type DefaultRbacRow = Omit<RbacRoleRule, 'id' | 'workspaceId' | 'createdAt' | 'updatedAt'>;

export const DEFAULT_RBAC_MATRIX: DefaultRbacRow[] = [
  {
    roleKey: roleToKey('Director'),
    role: 'Director',
    tendersBoq: 'Full',
    hoApprovals: 'Final HO Approve',
    lettersSeal: 'Approve & Seal',
    salesGst: 'Create, E-Sign & Approve',
    embDpr: 'Approve',
    userAdmin: 'Add / Edit / Remove',
    canHoApprove: true,
    canApproveLetters: true,
    canCreateSales: true,
    canCreateGstBill: true,
    canSignGstBill: true,
    canManageUsers: true,
  },
  {
    roleKey: roleToKey('Head Office Approver'),
    role: 'Head Office Approver',
    tendersBoq: 'Review & Approve',
    hoApprovals: 'Final HO Approve',
    lettersSeal: 'Approve Letters',
    salesGst: 'Approve Sales & GST',
    embDpr: 'Approve',
    userAdmin: 'Read Only',
    canHoApprove: true,
    canApproveLetters: true,
    canCreateSales: true,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Accountant'),
    role: 'Accountant',
    tendersBoq: 'Read Only',
    hoApprovals: 'Verify Finance',
    lettersSeal: 'Draft Only',
    salesGst: 'Create, E-Sign & Seal',
    embDpr: 'Verify Bills',
    userAdmin: 'No Access',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: true,
    canSignGstBill: true,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Finance / Accounts'),
    role: 'Finance / Accounts',
    tendersBoq: 'Read Only',
    hoApprovals: 'Verify Finance',
    lettersSeal: 'Draft Only',
    salesGst: 'Create, E-Sign & Seal',
    embDpr: 'Verify Bills',
    userAdmin: 'No Access',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: true,
    canSignGstBill: true,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Project Manager'),
    role: 'Project Manager',
    tendersBoq: 'Review',
    hoApprovals: 'Checker Tier-1',
    lettersSeal: 'Draft & Verify',
    salesGst: 'Sales Entry Only',
    embDpr: 'Verify & Import',
    userAdmin: 'No Access',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Billing Engineer'),
    role: 'Billing Engineer',
    tendersBoq: 'BOQ & Rates',
    hoApprovals: 'Verify Bills',
    lettersSeal: 'Draft Only',
    salesGst: 'Sales Entry Only',
    embDpr: 'Generate RA Bill',
    userAdmin: 'No Access',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Procurement Manager'),
    role: 'Procurement Manager',
    tendersBoq: 'Review',
    hoApprovals: 'Verify PO / WO',
    lettersSeal: 'Draft Only',
    salesGst: 'Read Only',
    embDpr: 'Read Only',
    userAdmin: 'No Access',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Site Engineer'),
    role: 'Site Engineer',
    tendersBoq: 'No Access',
    hoApprovals: 'Submit Only',
    lettersSeal: 'Draft Only',
    salesGst: 'Sales Entry Only',
    embDpr: 'Log & Import DPR',
    userAdmin: 'No Access',
    canHoApprove: false,
    canApproveLetters: false,
    canCreateSales: true,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Storekeeper'),
    role: 'Storekeeper',
    tendersBoq: 'No Access',
    hoApprovals: 'Submit GRN',
    lettersSeal: 'No Access',
    salesGst: 'No Access',
    embDpr: 'Stock Only',
    userAdmin: 'No Access',
    canHoApprove: false,
    canApproveLetters: false,
    canCreateSales: false,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Auditor'),
    role: 'Auditor',
    tendersBoq: 'Read Only',
    hoApprovals: 'Audit & Flag',
    lettersSeal: 'Read Only',
    salesGst: 'Read Only',
    embDpr: 'Audit Trail',
    userAdmin: 'Read Only',
    canHoApprove: true,
    canApproveLetters: false,
    canCreateSales: false,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Vendor Portal'),
    role: 'Vendor Portal',
    tendersBoq: 'No Access',
    hoApprovals: 'Submit Bills',
    lettersSeal: 'No Access',
    salesGst: 'No Access',
    embDpr: 'Read Assigned',
    userAdmin: 'No Access',
    canHoApprove: false,
    canApproveLetters: false,
    canCreateSales: false,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
  {
    roleKey: roleToKey('Viewer'),
    role: 'Viewer',
    tendersBoq: 'Read Only',
    hoApprovals: 'Read Only',
    lettersSeal: 'Read Only',
    salesGst: 'Read Only',
    embDpr: 'Read Only',
    userAdmin: 'No Access',
    canHoApprove: false,
    canApproveLetters: false,
    canCreateSales: false,
    canCreateGstBill: false,
    canSignGstBill: false,
    canManageUsers: false,
  },
];

export const RBAC_PERMISSION_OPTIONS = {
  tendersBoq: ['Full', 'Review & Approve', 'Review', 'BOQ & Rates', 'Read Only', 'No Access'],
  hoApprovals: [
    'Final HO Approve',
    'Checker Tier-1',
    'Verify Finance',
    'Verify Bills',
    'Verify PO / WO',
    'Submit Only',
    'Submit GRN',
    'Submit Bills',
    'Audit & Flag',
    'Read Only',
    'No Access',
  ],
  lettersSeal: ['Approve & Seal', 'Approve Letters', 'Draft & Verify', 'Draft Only', 'Read Only', 'No Access'],
  salesGst: [
    'Create, E-Sign & Approve',
    'Create, E-Sign & Seal',
    'Approve Sales & GST',
    'Sales Entry Only',
    'Read Only',
    'No Access',
  ],
  embDpr: [
    'Approve',
    'Verify & Import',
    'Verify Bills',
    'Generate RA Bill',
    'Log & Import DPR',
    'Stock Only',
    'Audit Trail',
    'Read Assigned',
    'Read Only',
    'No Access',
  ],
  userAdmin: ['Add / Edit / Remove', 'Read Only', 'No Access'],
} as const;

export function getMergedRbacMatrix(stored: RbacRoleRule[]): RbacRoleRule[] {
  const byRole = new Map<UserRole, RbacRoleRule>();
  stored.forEach((r) => {
    byRole.set(r.role, r);
  });
  return DEFAULT_RBAC_MATRIX.map((def) => {
    const custom = byRole.get(def.role);
    if (custom) {
      return {
        ...def,
        ...custom,
        workspaceId: custom.workspaceId || 'singo-india',
      };
    }
    return {
      ...def,
      id: def.roleKey,
      workspaceId: 'singo-india',
    };
  });
}

export interface EffectivePermissions {
  canHoApprove: boolean;
  canApproveLetters: boolean;
  canCreateSales: boolean;
  canCreateGstBill: boolean;
  canSignGstBill: boolean;
  canManageUsers: boolean;
  isHeadOfficeApprover: boolean;
  isAccountant: boolean;
}

export function resolveEffectivePermissions(
  profile: UserProfile,
  isAdmin: boolean,
  isSuperAdmin: boolean,
  storedMatrix: RbacRoleRule[]
): EffectivePermissions {
  const merged = getMergedRbacMatrix(storedMatrix);
  const row = merged.find((r) => r.role === profile.role);
  const isHeadOfficeApprover =
    isSuperAdmin || isAdmin || profile.role === 'Head Office Approver';
  const isAccountant =
    isSuperAdmin ||
    isAdmin ||
    profile.role === 'Accountant' ||
    profile.role === 'Finance / Accounts';

  return {
    canHoApprove: isSuperAdmin || isAdmin || isHeadOfficeApprover || Boolean(row?.canHoApprove),
    canApproveLetters: isSuperAdmin || isAdmin || isHeadOfficeApprover || Boolean(row?.canApproveLetters),
    canCreateSales: isSuperAdmin || isAdmin || Boolean(row?.canCreateSales),
    canCreateGstBill: isSuperAdmin || isAdmin || isAccountant || Boolean(row?.canCreateGstBill),
    canSignGstBill: isSuperAdmin || isAdmin || isAccountant || Boolean(row?.canSignGstBill),
    canManageUsers: isSuperAdmin || isAdmin || Boolean(row?.canManageUsers),
    isHeadOfficeApprover,
    isAccountant,
  };
}
