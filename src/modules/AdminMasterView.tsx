import React, { useMemo, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Stamp,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  auth,
  evaluatePasswordStrength,
  generateStrongPassword,
  provisionUserWithPassword,
} from '../lib/firebase';
import {
  ApprovalItem,
  CompanyEntity,
  ErpDataState,
  MasterItem,
  RbacRoleRule,
  SignatorySealMode,
  SignatorySignatureMode,
  UserProfile,
  UserRole,
} from '../lib/types';
import {
  createAdminUser,
  createApproval,
  deleteRecord,
  deleteUserSignatoryProfile,
  linkProvisionedAuthUidForUser,
  recordUserPasswordResetAudit,
  resetRbacMatrixDefaults,
  saveCompany,
  saveMasterItem,
  saveRbacRoleRule,
  saveUserSignatoryProfile,
  updateAdminUser,
  updateApprovalStage,
  updateUserRole,
} from '../lib/erpService';
import { ALL_USER_ROLES, getMergedRbacMatrix, RBAC_PERMISSION_OPTIONS } from '../lib/rbac';
import { formatINR, statusTextClass } from '../lib/format';
import { processUploadedStampOrSignature } from '../lib/imageUtils';
import {
  ActionCancelledError,
  confirmErpAction,
  DuplicateEntryError,
  normKey,
  runInsideConfirmedScope,
  showDuplicateBlockedDialog,
} from '../lib/actionGuard';
import { Column, DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { btnPrimaryClass, btnSecondaryClass, cardClass, Field, inputClass } from '../components/Field';

interface AdminMasterViewProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  canApproveLetters: boolean;
  onOpenOwnPasswordModal?: () => void;
  onRefresh: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'info' | 'warning') => void;
}

type Tab = 'approvals' | 'rbac' | 'companies' | 'masters';

const ROLES: UserRole[] = ALL_USER_ROLES;

const EMPTY_USER_FORM = {
  displayName: '',
  email: '',
  role: 'Site Engineer' as UserRole,
  department: 'Site Execution',
  companyId: 'SEIPL-HQ',
  status: 'active' as UserProfile['status'],
};

export function AdminMasterView({
  data,
  uid,
  profile,
  isAdmin,
  isSuperAdmin,
  canApproveLetters,
  onOpenOwnPasswordModal,
  onRefresh,
  onToast,
}: AdminMasterViewProps) {
  const [tab, setTab] = useState<Tab>('approvals');
  const [busy, setBusy] = useState(false);

  // Add/Edit User modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userForm, setUserForm] = useState(EMPTY_USER_FORM);
  const [createLoginWithPwd, setCreateLoginWithPwd] = useState(true);
  const [newUserPwd, setNewUserPwd] = useState('');
  const [newUserConfirmPwd, setNewUserConfirmPwd] = useState('');
  const [showNewUserPwd, setShowNewUserPwd] = useState(false);
  const [userFormError, setUserFormError] = useState<string | null>(null);

  // One-time copyable credentials notice (strictly in-memory; never persisted)
  const [createdCredNotice, setCreatedCredNotice] = useState<{
    displayName: string;
    email: string;
    role: string;
    password: string;
    verificationSent: boolean;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Admin Create / Reset User Password modal
  const [pwdTargetUser, setPwdTargetUser] = useState<UserProfile | null>(null);
  const [pwdMode, setPwdMode] = useState<'create' | 'reset'>('create');
  const [adminNewPwd, setAdminNewPwd] = useState('');
  const [adminConfirmPwd, setAdminConfirmPwd] = useState('');
  const [showAdminPwd, setShowAdminPwd] = useState(false);
  const [pwdExistingAccountConflict, setPwdExistingAccountConflict] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMessage, setPwdMessage] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  // Super Admin Seal & Sign governance modal
  const [sigTargetUser, setSigTargetUser] = useState<UserProfile | null>(null);
  const [sigForm, setSigForm] = useState({
    signatoryName: '',
    signatoryDesignation: '',
    signatoryDin: '',
    signatureMode: 'uploaded' as SignatorySignatureMode,
    signatureDataUrl: '',
    sealMode: 'default' as SignatorySealMode,
    sealDataUrl: '',
    signingEnabled: true,
  });
  const [removeBgOnUpload, setRemoveBgOnUpload] = useState(true);
  const [sigError, setSigError] = useState<string | null>(null);
  const padCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  // Company modal
  const [cmpOpen, setCmpOpen] = useState(false);
  const [cmpForm, setCmpForm] = useState({
    code: '',
    name: '',
    entityType: 'Sister Concern' as CompanyEntity['entityType'],
    gstin: '',
    pan: '',
    sharePercent: 100,
    leadPartner: 'Singo Engineering India Pvt Ltd',
    status: 'active' as 'active' | 'inactive',
  });

  // Master Item modal
  const [mstOpen, setMstOpen] = useState(false);
  const [mstForm, setMstForm] = useState({
    category: 'Material' as MasterItem['category'],
    code: '',
    name: '',
    hsnOrRef: '',
    unit: 'MT',
    standardRate: 0,
    gstRate: 18,
    sector: 'BOTH' as 'BOTH' | 'GOV' | 'PRIVATE',
  });

  // Approval modal
  const [aprOpen, setAprOpen] = useState(false);
  const [aprForm, setAprForm] = useState({
    docType: 'Indent' as ApprovalItem['docType'],
    refNo: '',
    projectCode: '',
    title: '',
    amount: 0,
    requiredRole: 'Director' as ApprovalItem['requiredRole'],
  });

  // Editable RBAC Matrix state
  const rbacRows = useMemo(() => getMergedRbacMatrix(data.rbacMatrix), [data.rbacMatrix]);
  const [editingRbacRow, setEditingRbacRow] = useState<RbacRoleRule | null>(null);
  const [savingRbac, setSavingRbac] = useState(false);

  const canCheck =
    isAdmin ||
    [
      'Director',
      'Head Office Approver',
      'Accountant',
      'Project Manager',
      'Billing Engineer',
      'Finance / Accounts',
      'Auditor',
    ].includes(profile.role);

  const closeUserModal = () => {
    setUserModalOpen(false);
    setEditingUserId(null);
    setNewUserPwd('');
    setNewUserConfirmPwd('');
    setShowNewUserPwd(false);
    setUserFormError(null);
  };

  const openAddUser = (presetRole?: UserRole, presetDept?: string) => {
    if (!isAdmin) return;
    setEditingUserId(null);
    setUserForm({
      ...EMPTY_USER_FORM,
      role: presetRole || 'Site Engineer',
      department: presetDept || 'Site Execution',
    });
    setCreateLoginWithPwd(true);
    setNewUserPwd('');
    setNewUserConfirmPwd('');
    setShowNewUserPwd(false);
    setUserFormError(null);
    setUserModalOpen(true);
  };

  const openPwdModal = (u: UserProfile) => {
    setPwdError(null);
    setPwdMessage(null);
    setPwdExistingAccountConflict(false);
    setAdminNewPwd('');
    setAdminConfirmPwd('');
    setShowAdminPwd(false);
    setPwdMode('create');
    setPwdTargetUser(u);
  };

  const closePwdModal = () => {
    setPwdTargetUser(null);
    setAdminNewPwd('');
    setAdminConfirmPwd('');
    setShowAdminPwd(false);
    setPwdError(null);
    setPwdMessage(null);
    setPwdExistingAccountConflict(false);
  };

  const copyCredentialsText = async (email: string, password: string, displayName: string, role: string) => {
    const text = `Singo Engineering ERP Login Credentials\nName: ${displayName}\nRole: ${role}\nEmail: ${email}\nPassword: ${password}\nNote: Please verify your email via the link sent to your inbox, then sign in and change your password from your profile menu.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      onToast?.('Login credentials copied to clipboard.', 'success');
      window.setTimeout(() => setCopiedCreds(false), 2500);
    } catch {
      onToast?.('Unable to copy automatically — please select and copy the password manually.', 'warning');
    }
  };

  const handleSaveRbacRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRbacRow) return;
    setSavingRbac(true);
    try {
      await saveRbacRoleRule(
        {
          roleKey: editingRbacRow.roleKey,
          role: editingRbacRow.role,
          tendersBoq: editingRbacRow.tendersBoq,
          hoApprovals: editingRbacRow.hoApprovals,
          lettersSeal: editingRbacRow.lettersSeal,
          salesGst: editingRbacRow.salesGst,
          embDpr: editingRbacRow.embDpr,
          userAdmin: editingRbacRow.userAdmin,
          canHoApprove: editingRbacRow.canHoApprove,
          canApproveLetters: editingRbacRow.canApproveLetters,
          canCreateSales: editingRbacRow.canCreateSales,
          canCreateGstBill: editingRbacRow.canCreateGstBill,
          canSignGstBill: editingRbacRow.canSignGstBill,
          canManageUsers: editingRbacRow.canManageUsers,
        },
        profile.displayName
      );
      setEditingRbacRow(null);
      await onRefresh();
      onToast?.(`Updated RBAC permissions for ${editingRbacRow.role}.`, 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to update RBAC rule.', 'error');
    } finally {
      setSavingRbac(false);
    }
  };

  const handleResetRbacDefaults = async () => {
    setSavingRbac(true);
    try {
      await resetRbacMatrixDefaults(profile.displayName);
      await onRefresh();
      onToast?.('RBAC matrix reset to Singo Engineering defaults.', 'success');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Failed to reset RBAC matrix.', 'error');
    } finally {
      setSavingRbac(false);
    }
  };

  const openEditUser = (u: UserProfile) => {
    if (!isAdmin) return;
    setEditingUserId(u.uid);
    setUserForm({
      displayName: u.displayName,
      email: u.email,
      role: u.role,
      department: u.department || 'Operations',
      companyId: u.companyId || 'SEIPL-HQ',
      status: u.status,
    });
    setCreateLoginWithPwd(false);
    setNewUserPwd('');
    setNewUserConfirmPwd('');
    setUserFormError(null);
    setUserModalOpen(true);
  };

  const submitUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setUserFormError(null);

    if (!editingUserId && createLoginWithPwd) {
      if (newUserPwd.length < 6) {
        setUserFormError('Initial password must be at least 6 characters (8+ recommended).');
        return;
      }
      if (newUserPwd !== newUserConfirmPwd) {
        setUserFormError('Password and Confirm Password do not match.');
        return;
      }
      const normalizedEmail = normKey(userForm.email);
      const dupUser = data.users.find((u) => normKey(u.email) === normalizedEmail);
      if (dupUser) {
        await showDuplicateBlockedDialog({
          title: 'Duplicate User Email Not Accepted',
          message: 'An ERP user account with this email address already exists in the directory.',
          fieldLabel: 'Email Address',
          duplicateValue: userForm.email.trim().toLowerCase(),
          existingSummary: `${dupUser.displayName} (${dupUser.role})`,
        });
        return;
      }
      const confirmed = await confirmErpAction({
        title: 'Confirm Create ERP User & Password',
        message: 'Provision a new Firebase Auth login and add this user to the Singo ERP directory?',
        confirmLabel: 'Create User & Password',
        tone: 'approve',
        details: [
          { label: 'Full Name', value: userForm.displayName },
          { label: 'Email', value: userForm.email.trim().toLowerCase() },
          { label: 'Role', value: userForm.role },
          { label: 'Department', value: userForm.department },
        ],
      });
      if (!confirmed) return;
    }

    setBusy(true);
    try {
      if (editingUserId) {
        await updateAdminUser(editingUserId, userForm, isSuperAdmin);
        onToast?.(
          isSuperAdmin
            ? `Updated user ${userForm.displayName} (${userForm.role}).`
            : `Updated profile details for ${userForm.displayName}.`,
          'success'
        );
        closeUserModal();
        setUserForm(EMPTY_USER_FORM);
        await onRefresh();
      } else if (createLoginWithPwd) {
        const provisioned = await runInsideConfirmedScope(async () => {
          const prov = await provisionUserWithPassword(
            userForm.email,
            newUserPwd,
            userForm.displayName
          );
          await createAdminUser({
            ...userForm,
            authUid: prov.uid,
            passwordSetBy: profile.displayName || profile.email,
          });
          return prov;
        });
        const capturedPwd = newUserPwd;
        const capturedName = userForm.displayName;
        const capturedEmail = userForm.email.trim().toLowerCase();
        const capturedRole = userForm.role;
        closeUserModal();
        setUserForm(EMPTY_USER_FORM);
        setCopiedCreds(false);
        setCreatedCredNotice({
          displayName: capturedName,
          email: capturedEmail,
          role: capturedRole,
          password: capturedPwd,
          verificationSent: provisioned.verificationSent,
        });
        onToast?.(`Created ERP login & password for ${capturedName}.`, 'success');
        await onRefresh();
      } else {
        await createAdminUser(userForm);
        onToast?.(`Added ERP user ${userForm.displayName}.`, 'success');
        closeUserModal();
        setUserForm(EMPTY_USER_FORM);
        await onRefresh();
      }
    } catch (err) {
      if (err instanceof ActionCancelledError || err instanceof DuplicateEntryError) {
        return;
      }
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setUserFormError(
          'A Firebase Auth login already exists for this email. Uncheck "Create initial login password" to save the directory entry, then send a reset link from the Password button.'
        );
      } else if (code === 'auth/operation-not-allowed') {
        setUserFormError(
          'Email/Password sign-in is disabled in Firebase Console. Enable Authentication → Sign-in method → Email/Password, or uncheck "Create initial login password".'
        );
      } else if (code === 'auth/weak-password') {
        setUserFormError('Password is too weak. Use at least 8 characters with letters and numbers.');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to save user.';
        setUserFormError(msg);
        onToast?.(msg, 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAdminCreateUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !pwdTargetUser?.email) return;
    setPwdError(null);
    setPwdMessage(null);
    setPwdExistingAccountConflict(false);

    if (adminNewPwd.length < 6) {
      setPwdError('New password must be at least 6 characters (8+ recommended).');
      return;
    }
    if (adminNewPwd !== adminConfirmPwd) {
      setPwdError('New password and confirmation do not match.');
      return;
    }

    const confirmed = await confirmErpAction({
      title: 'Confirm Create Login Password for User',
      message: `Create a new sign-in password for ${pwdTargetUser.displayName} (${pwdTargetUser.email})?`,
      confirmLabel: 'Create Password',
      tone: 'approve',
      details: [
        { label: 'User', value: pwdTargetUser.displayName },
        { label: 'Email', value: pwdTargetUser.email },
        { label: 'Role', value: pwdTargetUser.role },
      ],
    });
    if (!confirmed) return;

    setPwdBusy(true);
    try {
      const provisioned = await runInsideConfirmedScope(async () => {
        const prov = await provisionUserWithPassword(
          pwdTargetUser.email,
          adminNewPwd,
          pwdTargetUser.displayName
        );
        await linkProvisionedAuthUidForUser(
          pwdTargetUser,
          prov.uid,
          profile.displayName || profile.email
        );
        return prov;
      });
      const capturedPwd = adminNewPwd;
      const capturedUser = pwdTargetUser;
      closePwdModal();
      setCopiedCreds(false);
      setCreatedCredNotice({
        displayName: capturedUser.displayName,
        email: capturedUser.email.trim().toLowerCase(),
        role: capturedUser.role,
        password: capturedPwd,
        verificationSent: provisioned.verificationSent,
      });
      onToast?.(`New login password created for ${capturedUser.displayName}.`, 'success');
      await onRefresh();
    } catch (err) {
      if (err instanceof ActionCancelledError) return;
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setPwdExistingAccountConflict(true);
        setPwdError(
          `An active Firebase Auth login already exists for ${pwdTargetUser.email}. For security, existing accounts require the official password-reset email below.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setPwdError(
          'Email/Password sign-in is currently disabled in Firebase Console. Enable Authentication → Sign-in method → Email/Password first.'
        );
      } else if (code === 'auth/weak-password') {
        setPwdError('Password is too weak. Use at least 8 mixed characters.');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to create user password.';
        setPwdError(msg);
        onToast?.(msg, 'error');
      }
    } finally {
      setPwdBusy(false);
    }
  };

  const handleAdminSendPasswordReset = async () => {
    if (!pwdTargetUser?.email) return;
    const confirmed = await confirmErpAction({
      title: 'Confirm Send User Password Reset',
      message: `Send an official Firebase password reset link to ${pwdTargetUser.displayName}?`,
      confirmLabel: 'Send Reset Email',
      details: [
        { label: 'User', value: pwdTargetUser.displayName },
        { label: 'Email', value: pwdTargetUser.email },
      ],
    });
    if (!confirmed) return;

    setPwdBusy(true);
    setPwdError(null);
    setPwdMessage(null);
    setPwdExistingAccountConflict(false);
    try {
      await sendPasswordResetEmail(auth, pwdTargetUser.email);
      await recordUserPasswordResetAudit(pwdTargetUser.uid, profile.displayName || profile.email);
      const msg = `Official password reset email sent to ${pwdTargetUser.email}. They can set their new password via the secure link.`;
      setPwdMessage(msg);
      onToast?.(msg, 'success');
      await onRefresh();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to dispatch Firebase password reset email.';
      setPwdError(msg);
      onToast?.(msg, 'error');
    } finally {
      setPwdBusy(false);
    }
  };

  const handleDeleteUser = async (targetUid: string) => {
    setBusy(true);
    try {
      await deleteRecord('users', targetUid);
      onToast?.('User removed from ERP directory.', 'success');
      await onRefresh();
    } catch (err) {
      if (err instanceof ActionCancelledError) return;
      onToast?.(err instanceof Error ? err.message : 'Unable to remove user.', 'error');
    } finally {
      setBusy(false);
    }
  };

  // --- Super Admin Seal & Signature Governance Handlers ---
  const openSignatoryModal = (u: UserProfile) => {
    const existing = data.userSignatories.find((s) => s.userId === u.uid);
    setSigError(null);
    setSigTargetUser(u);
    setSigForm({
      signatoryName: existing?.signatoryName || u.displayName,
      signatoryDesignation: existing?.signatoryDesignation || u.role,
      signatoryDin: existing?.signatoryDin || '',
      signatureMode: existing?.signatureMode || 'uploaded',
      signatureDataUrl: existing?.signatureDataUrl || '',
      sealMode: existing?.sealMode || 'default',
      sealDataUrl: existing?.sealDataUrl || '',
      signingEnabled: existing?.signingEnabled ?? true,
    });
  };

  const handleUploadUserSignature = async (file?: File | null) => {
    if (!file) return;
    setSigError(null);
    try {
      const processed = await processUploadedStampOrSignature(file, {
        maxWidth: 260,
        maxHeight: 96,
        removeWhiteBg: removeBgOnUpload,
      });
      if (processed.length > 118000) {
        setSigError('Signature image is too detailed. Try a simpler cropped PNG/JPG.');
        return;
      }
      setSigForm((f) => ({ ...f, signatureMode: 'uploaded', signatureDataUrl: processed }));
    } catch (err) {
      setSigError(err instanceof Error ? err.message : 'Unable to process signature image.');
    }
  };

  const handleUploadUserSeal = async (file?: File | null) => {
    if (!file) return;
    setSigError(null);
    try {
      const processed = await processUploadedStampOrSignature(file, {
        maxWidth: 210,
        maxHeight: 210,
        removeWhiteBg: removeBgOnUpload,
      });
      if (processed.length > 118000) {
        setSigError('Seal image is too detailed. Try a cleaner cropped stamp image.');
        return;
      }
      setSigForm((f) => ({ ...f, sealMode: 'uploaded', sealDataUrl: processed }));
    } catch (err) {
      setSigError(err instanceof Error ? err.message : 'Unable to process seal image.');
    }
  };

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const startPadStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pt = getPadPoint(e);
    drawingRef.current = true;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f2747';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const movePadStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !padCanvasRef.current) return;
    const ctx = padCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pt = getPadPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const endPadStroke = () => {
    if (!drawingRef.current || !padCanvasRef.current) return;
    drawingRef.current = false;
    const dataUrl = padCanvasRef.current.toDataURL('image/png');
    setSigForm((f) => ({ ...f, signatureMode: 'uploaded', signatureDataUrl: dataUrl }));
  };

  const clearPad = () => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setSigForm((f) => ({ ...f, signatureDataUrl: '' }));
  };

  const handleSaveSignatory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sigTargetUser) return;
    if (!sigForm.signatoryName.trim() || !sigForm.signatoryDesignation.trim()) {
      setSigError('Signatory Name and Designation are required.');
      return;
    }
    if (sigForm.signatureMode === 'uploaded' && !sigForm.signatureDataUrl) {
      setSigError('Upload or draw a signature image, or choose E-Sign / Script mode.');
      return;
    }
    if (sigForm.sealMode === 'uploaded' && !sigForm.sealDataUrl) {
      setSigError('Upload a custom seal image, or select the Official Singo Seal.');
      return;
    }
    setBusy(true);
    setSigError(null);
    try {
      await saveUserSignatoryProfile(sigTargetUser.uid, {
        signatoryName: sigForm.signatoryName.trim(),
        signatoryDesignation: sigForm.signatoryDesignation.trim(),
        signatoryDin: sigForm.signatoryDin.trim() || undefined,
        signatureMode: sigForm.signatureMode,
        signatureDataUrl:
          sigForm.signatureMode === 'uploaded' ? sigForm.signatureDataUrl : undefined,
        sealMode: sigForm.sealMode,
        sealDataUrl: sigForm.sealMode === 'uploaded' ? sigForm.sealDataUrl : undefined,
        signingEnabled: sigForm.signingEnabled,
        updatedBy: 'Super Admin',
      });
      await onRefresh();
      onToast?.(`Saved Seal & Signature profile for ${sigTargetUser.displayName}.`);
      setSigTargetUser(null);
    } catch (err) {
      setSigError(err instanceof Error ? err.message : 'Failed to save signatory settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeSignatory = async () => {
    if (!sigTargetUser) return;
    setBusy(true);
    try {
      await deleteUserSignatoryProfile(sigTargetUser.uid);
      await onRefresh();
      onToast?.(`Removed assigned Seal & Signature for ${sigTargetUser.displayName}.`);
      setSigTargetUser(null);
    } catch (err) {
      setSigError(err instanceof Error ? err.message : 'Unable to clear signatory settings.');
    } finally {
      setBusy(false);
    }
  };

  const submitCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveCompany(uid, cmpForm, undefined, profile.displayName);
      setCmpOpen(false);
      setCmpForm({
        code: '',
        name: '',
        entityType: 'Sister Concern',
        gstin: '',
        pan: '',
        sharePercent: 100,
        leadPartner: 'Singo Engineering India Pvt Ltd',
        status: 'active',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const submitMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveMasterItem(uid, mstForm, undefined, profile.displayName);
      setMstOpen(false);
      setMstForm({
        category: 'Material',
        code: '',
        name: '',
        hsnOrRef: '',
        unit: 'MT',
        standardRate: 0,
        gstRate: 18,
        sector: 'BOTH',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const submitApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await createApproval(uid, {
        ...aprForm,
        makerName: profile.displayName,
        stage: 'Checker',
      });
      setAprOpen(false);
      setAprForm({
        docType: 'Indent',
        refNo: '',
        projectCode: '',
        title: '',
        amount: 0,
        requiredRole: 'Director',
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const pendingCount = data.approvals.filter(
    (a) => a.stage === 'Maker' || a.stage === 'Checker'
  ).length;

  const companyCols: Column<CompanyEntity>[] = [
    { key: 'code', label: 'Code', sortValue: (r) => r.code, csvValue: (r) => r.code, render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', label: 'Entity Name', sortValue: (r) => r.name, csvValue: (r) => r.name, render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
    { key: 'type', label: 'Structure', csvValue: (r) => r.entityType, render: (r) => r.entityType },
    { key: 'gst', label: 'GSTIN / PAN', csvValue: (r) => `${r.gstin || ''} / ${r.pan || ''}`, render: (r) => <span className="font-mono text-xs">{r.gstin || '—'} · {r.pan || '—'}</span> },
    { key: 'share', label: 'Share %', align: 'right', sortValue: (r) => r.sharePercent || 0, csvValue: (r) => r.sharePercent, render: (r) => <span className="font-mono">{r.sharePercent ?? 100}%</span> },
    { key: 'status', label: 'Status', csvValue: (r) => r.status, render: (r) => <span className={`text-xs font-medium capitalize ${statusTextClass(r.status)}`}>{r.status}</span> },
    {
      key: 'act',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete entity"
            onClick={async () => {
              await deleteRecord('companies', r.id!);
              await onRefresh();
            }}
            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ),
    },
  ];

  const masterCols: Column<MasterItem>[] = [
    { key: 'code', label: 'Code', sortValue: (r) => r.code, csvValue: (r) => r.code, render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'cat', label: 'Library', sortValue: (r) => r.category, csvValue: (r) => r.category, render: (r) => r.category },
    { key: 'name', label: 'Description', sortValue: (r) => r.name, csvValue: (r) => r.name, render: (r) => <span className="font-medium text-slate-900 dark:text-slate-100">{r.name}</span> },
    { key: 'hsn', label: 'HSN / SOR Ref', csvValue: (r) => r.hsnOrRef, render: (r) => <span className="font-mono text-xs">{r.hsnOrRef || '—'}</span> },
    { key: 'rate', label: 'Std Rate', align: 'right', sortValue: (r) => r.standardRate, csvValue: (r) => r.standardRate, render: (r) => <span className="font-mono">{formatINR(r.standardRate)} / {r.unit}</span> },
    { key: 'gst', label: 'GST %', align: 'right', csvValue: (r) => r.gstRate, render: (r) => <span className="font-mono">{r.gstRate ?? 0}%</span> },
    {
      key: 'act',
      label: '',
      align: 'right',
      render: (r) =>
        r.id && (
          <button
            type="button"
            aria-label="Delete item"
            onClick={async () => {
              await deleteRecord('masterItems', r.id!);
              await onRefresh();
            }}
            className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ),
    },
  ];

  const isLetterQueueItem = (r: ApprovalItem) =>
    r.sourceCollection === 'letters' ||
    r.docType === 'Official Letter' ||
    r.docType === 'Board Resolution' ||
    r.docType === 'Custom Document';

  const approvalCols: Column<ApprovalItem>[] = [
    { key: 'ref', label: 'Ref No.', sortValue: (r) => r.refNo, csvValue: (r) => r.refNo, render: (r) => <span className="font-mono text-xs">{r.refNo}</span> },
    { key: 'type', label: 'Entry Type', sortValue: (r) => r.docType, csvValue: (r) => r.docType, render: (r) => <span className="text-xs font-medium">{r.docType}</span> },
    {
      key: 'title',
      label: 'Particulars',
      csvValue: (r) => r.title,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-slate-100">{r.title}</div>
          <div className="text-xs text-slate-500">
            Maker: {r.makerName}
            {r.projectCode ? ` · ${r.projectCode}` : ''} ·{' '}
            {isLetterQueueItem(r) ? 'Approver: HO / Dilbor Hossain' : `HO Approver: ${r.requiredRole}`}
          </div>
        </div>
      ),
    },
    { key: 'amt', label: 'Amount', align: 'right', sortValue: (r) => r.amount, csvValue: (r) => r.amount, render: (r) => <span className="font-mono text-xs">{r.amount ? formatINR(r.amount) : '—'}</span> },
    {
      key: 'stage',
      label: 'HO Stage',
      sortValue: (r) => r.stage,
      csvValue: (r) => r.stage,
      render: (r) => (
        <span className={`text-xs font-medium ${statusTextClass(r.stage)}`}>
          {r.stage === 'Checker'
            ? isLetterQueueItem(r)
              ? 'Pending HO / Dilbor'
              : 'Pending HO'
            : r.stage}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Head Office Decision',
      align: 'right',
      render: (r) => {
        const isLetter = isLetterQueueItem(r);
        const canActOnRow = isLetter ? canApproveLetters : canCheck;
        if (r.id && (r.stage === 'Maker' || r.stage === 'Checker')) {
          if (!canActOnRow) {
            return (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                {isLetter ? 'HO / Dilbor Hossain only' : 'Checker required'}
              </span>
            );
          }
          return (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  await updateApprovalStage(
                    r,
                    'Approved',
                    profile.displayName,
                    isLetter
                      ? 'Head Office approval granted'
                      : `HO Approved (${r.requiredRole})`
                  );
                  await onRefresh();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approve
              </button>
              <button
                type="button"
                onClick={async () => {
                  await updateApprovalStage(
                    r,
                    'Rejected',
                    profile.displayName,
                    isLetter
                      ? 'Returned by Head Office for revision'
                      : `Returned by Head Office`
                  );
                  await onRefresh();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                Reject
              </button>
            </div>
          );
        }
        return (
          <span className="text-xs text-slate-400">
            {isLetter ? (r.stage === 'Approved' ? 'Head Office Approved' : r.stage) : r.checkerNotes || 'Locked'}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
          {(
            [
              ['approvals', `HO Approvals (${pendingCount})`],
              ['rbac', 'Users & RBAC'],
              ['companies', 'Multi-Company & JVs'],
              ['masters', 'Master Libraries'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'companies' && (
          <button type="button" onClick={() => setCmpOpen(true)} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            Add entity
          </button>
        )}
        {tab === 'masters' && (
          <button type="button" onClick={() => setMstOpen(true)} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            Add master item
          </button>
        )}
        {tab === 'approvals' && (
          <button type="button" onClick={() => setAprOpen(true)} className={btnPrimaryClass}>
            <Plus className="w-4 h-4" />
            Submit for HO approval
          </button>
        )}
        {tab === 'rbac' && isAdmin && (
          <button type="button" onClick={() => openAddUser()} className={btnPrimaryClass}>
            <UserPlus className="w-4 h-4" />
            Add user
          </button>
        )}
      </div>

      {tab === 'approvals' && (
        <div className="space-y-4">
          <div className={`${cardClass} px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400`}>
            <span>
              <strong className="font-semibold text-slate-900 dark:text-slate-100">Mandatory Head Office Governance:</strong>{' '}
              Every new ERP record (DPR imports, Indents, POs, RA Bills, Contracts, Tenders, and Official Letters) is automatically routed here for HO sign-off. Approving here unlocks final status and seals official letters.
            </span>
          </div>
          <DataTable
            rows={data.approvals}
            columns={approvalCols}
            loading={data.loading}
            searchPlaceholder="Search ref no., entry type, letter, project, maker…"
            searchText={(r) => `${r.refNo} ${r.docType} ${r.title} ${r.makerName} ${r.projectCode || ''}`}
            exportName="singo-ho-approvals"
            emptyTitle="Head Office approval queue is clear"
            emptyDescription="Every new entry across the ERP automatically appears here for Head Office sign-off."
          />
        </div>
      )}

      {tab === 'rbac' && (
        <div className="space-y-5">
          {isAdmin ? (
            <div className={`${cardClass} overflow-hidden`}>
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    ERP User Directory ({data.users.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Add, edit, suspend, or remove Singo Engineering staff and assign RBAC roles
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openAddUser('Head Office Approver', 'Head Office Approvals')}
                    className={btnPrimaryClass}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Add Head Office Approver
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddUser('Accountant', 'Accounts & GST')}
                    className={btnSecondaryClass}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Add Accountant
                  </button>
                  <button type="button" onClick={() => openAddUser()} className={btnSecondaryClass}>
                    <UserPlus className="w-3.5 h-3.5" />
                    New user
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-500">
                      <th className="px-4 py-2.5 font-medium">Name &amp; Email</th>
                      <th className="px-4 py-2.5 font-medium">Department / Entity</th>
                      <th className="px-4 py-2.5 font-medium">Role</th>
                      <th className="px-4 py-2.5 font-medium">Letter Seal &amp; Sign</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {data.users.map((u) => {
                      const isSelf = u.uid === uid;
                      const sig = data.userSignatories.find((s) => s.userId === u.uid);
                      return (
                        <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {u.displayName}
                              {isSelf && <span className="ml-2 text-[11px] text-slate-400">(You)</span>}
                            </div>
                            <div className="text-xs text-slate-500 font-mono">{u.email}</div>
                            {u.passwordResetRequestedAt && (
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                Pwd reset sent {u.passwordResetRequestedAt.slice(0, 10)}
                                {u.passwordResetBy ? ` by ${u.passwordResetBy}` : ''}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-400">
                            <div>{u.department || 'Operations'}</div>
                            <div className="font-mono text-slate-400">{u.companyId || 'SEIPL-HQ'}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            {isSuperAdmin ? (
                              <select
                                aria-label={`Role for ${u.displayName}`}
                                value={u.role}
                                onChange={async (e) => {
                                  const nextRole = e.target.value as UserRole;
                                  try {
                                    await updateUserRole(u.uid, nextRole, u.status);
                                    onToast?.(
                                      `Updated ${u.displayName}'s role to ${nextRole}.`,
                                      'success'
                                    );
                                    await onRefresh();
                                  } catch (err) {
                                    onToast?.(
                                      err instanceof Error ? err.message : 'Unable to update role.',
                                      'error'
                                    );
                                  }
                                }}
                                className="px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                              >
                                {ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {r}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span
                                title="Only Super Admin can change user roles"
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300"
                              >
                                <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                                {u.role}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {sig ? (
                              <div className="space-y-0.5">
                                <span
                                  className={`font-medium ${
                                    sig.signingEnabled
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {sig.signingEnabled ? 'Assigned' : 'Disabled'}
                                </span>
                                <div className="text-[11px] text-slate-500">
                                  Sign: {sig.signatureMode} · Seal: {sig.sealMode}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">Not Configured</span>
                            )}
                          </td>
                          <td className={`px-4 py-2.5 text-xs font-medium capitalize ${statusTextClass(u.status)}`}>
                            {u.status}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isSelf && onOpenOwnPasswordModal) {
                                    onOpenOwnPasswordModal();
                                  } else {
                                    openPwdModal(u);
                                  }
                                }}
                                title={isSelf ? 'Change your own password' : `Create or reset password for ${u.displayName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                Password
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => openSignatoryModal(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:bg-[var(--app-surface-muted)] cursor-pointer"
                                >
                                  <Stamp className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                                  {sig ? 'Edit Seal & Sign' : 'Set Seal & Sign'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                aria-label={`Edit ${u.displayName}`}
                                className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleDeleteUser(u.uid)}
                                  aria-label={`Remove ${u.displayName}`}
                                  className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                  Only Super Admin can change user roles &amp; assign letter seals. Admins can trigger secure password resets for staff.
                </span>
                {!isSuperAdmin && (
                  <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    Super Admin login required to change roles or edit seals
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className={`${cardClass} p-5 text-xs text-slate-500 dark:text-slate-400`}>
              Only Head Office Administrators / Directors can add, edit, or remove ERP users.
            </div>
          )}

          <div className={`${cardClass} p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Role-Based Access Control Matrix ({rbacRows.length} Roles)
                </h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Live editable governance matrix covering Head Office Approver, Accountant (GST Billing &amp; E-Sign), Directors, Project Managers, Site &amp; Billing Engineers, and Auditors.
                </p>
              </div>
              {isAdmin && (
                <button
                  type="button"
                  disabled={savingRbac}
                  onClick={handleResetRbacDefaults}
                  className={btnSecondaryClass}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Defaults
                </button>
              )}
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Role</th>
                    <th className="py-2 px-3 font-medium">Tenders / BOQ</th>
                    <th className="py-2 px-3 font-medium">HO Approvals</th>
                    <th className="py-2 px-3 font-medium">Letters &amp; Seal</th>
                    <th className="py-2 px-3 font-medium">Sales &amp; GST Bills</th>
                    <th className="py-2 px-3 font-medium">e-MB / DPR</th>
                    <th className="py-2 px-3 font-medium">User Admin</th>
                    <th className="py-2 px-3 font-medium">Active Gates</th>
                    {isAdmin && <th className="py-2 pl-3 font-medium text-right">Edit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rbacRows.map((row) => {
                    const isHighlighted =
                      row.role === 'Head Office Approver' || row.role === 'Accountant';
                    return (
                      <tr
                        key={row.roleKey}
                        className={
                          isHighlighted
                            ? 'bg-[var(--accent-soft)]/35 dark:bg-[var(--accent-soft-dark)]/25'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                        }
                      >
                        <td className="py-2.5 pr-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.role}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.tendersBoq}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.hoApprovals}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.lettersSeal}</td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-200 font-medium">{row.salesGst}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.embDpr}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">{row.userAdmin}</td>
                        <td className="py-2.5 px-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {[
                            row.canHoApprove ? 'HO' : null,
                            row.canApproveLetters ? 'LTR' : null,
                            row.canCreateSales ? 'SALES' : null,
                            row.canCreateGstBill ? 'GST' : null,
                            row.canSignGstBill ? 'ESIGN' : null,
                            row.canManageUsers ? 'ADM' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'READ'}
                        </td>
                        {isAdmin && (
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setEditingRbacRow({ ...row })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3 text-[var(--accent-text)]" />
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'companies' && (
        <DataTable
          rows={data.companies}
          columns={companyCols}
          loading={data.loading}
          searchPlaceholder="Search company, GSTIN, JV partner…"
          searchText={(r) => `${r.code} ${r.name} ${r.entityType} ${r.gstin || ''} ${r.leadPartner || ''}`}
          exportName="singo-companies"
          emptyTitle="No companies or JVs configured"
          emptyDescription="Register Singo Engineering India Pvt Ltd, sister concerns, JVs, and consortiums."
        />
      )}

      {tab === 'masters' && (
        <DataTable
          rows={data.masterItems}
          columns={masterCols}
          loading={data.loading}
          searchPlaceholder="Search material, HSN, SOR/DSR code…"
          searchText={(r) => `${r.code} ${r.name} ${r.category} ${r.hsnOrRef || ''}`}
          exportName="singo-master-library"
          emptyTitle="Master libraries are empty"
          emptyDescription="Standardize Material Masters (with HSN), Labor Trades, Equipment, and CPWD/State SOR rates."
        />
      )}

      {/* Add / Edit User Modal */}
      <Modal
        open={userModalOpen && isAdmin}
        onClose={closeUserModal}
        title={editingUserId ? 'Edit ERP User' : 'Add New ERP User (Admin Only)'}
        subtitle={
          editingUserId
            ? 'Update staff role, operating entity, and workspace access status'
            : 'Only Admins can create ERP users. Set staff role and initial ERP login password.'
        }
      >
        <form onSubmit={submitUser} className="grid sm:grid-cols-2 gap-4">
          {userFormError && (
            <div className="sm:col-span-2 p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{userFormError}</span>
            </div>
          )}
          <Field label="Full Name" required className="sm:col-span-2">
            <input
              required
              value={userForm.displayName}
              onChange={(e) => setUserForm({ ...userForm, displayName: e.target.value })}
              placeholder="e.g., Bikram Das"
              className={inputClass}
            />
          </Field>
          <Field label="Corporate Email" required className="sm:col-span-2">
            <input
              type="email"
              required
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              placeholder="bikram.das@singo.co.in"
              className={inputClass}
            />
          </Field>
          <Field
            label="RBAC Role"
            required
            hint={editingUserId && !isSuperAdmin ? 'Only Super Admin can change an existing user role' : undefined}
          >
            <select
              value={userForm.role}
              disabled={Boolean(editingUserId && !isSuperAdmin)}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as UserRole })}
              className={`${inputClass} disabled:opacity-60 disabled:cursor-not-allowed`}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Account Status" required>
            <select
              value={userForm.status}
              onChange={(e) => setUserForm({ ...userForm, status: e.target.value as UserProfile['status'] })}
              className={inputClass}
            >
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="suspended">Suspended</option>
            </select>
          </Field>
          <Field label="Department">
            <input
              value={userForm.department}
              onChange={(e) => setUserForm({ ...userForm, department: e.target.value })}
              placeholder="Site Execution / Billing / HO"
              className={inputClass}
            />
          </Field>
          <Field label="Operating Entity">
            <input
              list="erp-company-codes"
              value={userForm.companyId}
              onChange={(e) => setUserForm({ ...userForm, companyId: e.target.value })}
              placeholder="SEIPL-HQ"
              className={inputClass}
            />
            <datalist id="erp-company-codes">
              <option value="SEIPL-HQ">Singo Engineering India Pvt Ltd</option>
              {data.companies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </datalist>
          </Field>

          {!editingUserId && (
            <div className="sm:col-span-2 p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createLoginWithPwd}
                    onChange={(e) => {
                      setCreateLoginWithPwd(e.target.checked);
                      setUserFormError(null);
                    }}
                    className="rounded border-slate-300 accent-[var(--accent)]"
                  />
                  <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Create initial login password now
                </label>
                {createLoginWithPwd && (
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateStrongPassword(12);
                      setNewUserPwd(generated);
                      setNewUserConfirmPwd(generated);
                      setShowNewUserPwd(true);
                      setUserFormError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Generate Strong Password
                  </button>
                )}
              </div>

              {createLoginWithPwd && (() => {
                const strength = evaluatePasswordStrength(newUserPwd);
                return (
                  <div className="grid sm:grid-cols-2 gap-3 pt-1">
                    <Field label="New Password" required>
                      <div className="relative">
                        <input
                          type={showNewUserPwd ? 'text' : 'password'}
                          required={createLoginWithPwd}
                          minLength={6}
                          autoComplete="new-password"
                          value={newUserPwd}
                          onChange={(e) => setNewUserPwd(e.target.value)}
                          placeholder="Min 8 chars recommended"
                          className={`${inputClass} pr-9 font-mono`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewUserPwd((v) => !v)}
                          aria-label={showNewUserPwd ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showNewUserPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </Field>
                    <Field label="Confirm Password" required>
                      <input
                        type={showNewUserPwd ? 'text' : 'password'}
                        required={createLoginWithPwd}
                        minLength={6}
                        autoComplete="new-password"
                        value={newUserConfirmPwd}
                        onChange={(e) => setNewUserConfirmPwd(e.target.value)}
                        placeholder="Re-enter password"
                        className={`${inputClass} font-mono`}
                      />
                    </Field>
                    {newUserPwd && (
                      <div className="sm:col-span-2 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">Password strength</span>
                          <span className={`font-semibold ${strength.textClass}`}>{strength.label}</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[1, 2, 3, 4].map((step) => (
                            <div
                              key={step}
                              className={`h-1.5 rounded-full transition-colors ${
                                strength.score >= step ? strength.barClass : 'bg-slate-200 dark:bg-slate-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                    <p className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400">
                      Creates a real Firebase Auth email/password login without signing you out, and emails a verification link to the user. Passwords are never saved to Firestore.
                    </p>
                  </div>
                );
              })()}
            </div>
          )}

          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeUserModal} className={btnSecondaryClass}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>
              {busy
                ? 'Creating…'
                : editingUserId
                ? 'Save changes'
                : createLoginWithPwd
                ? 'Create user & password'
                : 'Create directory user'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Company Modal */}
      <Modal open={cmpOpen} onClose={() => setCmpOpen(false)} title="Register Company / JV Entity">
        <form onSubmit={submitCompany} className="grid sm:grid-cols-2 gap-4">
          <Field label="Entity Code" required>
            <input required value={cmpForm.code} onChange={(e) => setCmpForm({ ...cmpForm, code: e.target.value })} placeholder="SEIPL-JV-01" className={inputClass} />
          </Field>
          <Field label="Structure Type" required>
            <select value={cmpForm.entityType} onChange={(e) => setCmpForm({ ...cmpForm, entityType: e.target.value as CompanyEntity['entityType'] })} className={inputClass}>
              <option>Parent</option>
              <option>Sister Concern</option>
              <option>Joint Venture</option>
              <option>Consortium</option>
              <option>Division</option>
            </select>
          </Field>
          <Field label="Legal Name" required className="sm:col-span-2">
            <input required value={cmpForm.name} onChange={(e) => setCmpForm({ ...cmpForm, name: e.target.value })} placeholder="Singo Engineering — Partner JV" className={inputClass} />
          </Field>
          <Field label="GSTIN">
            <input value={cmpForm.gstin} onChange={(e) => setCmpForm({ ...cmpForm, gstin: e.target.value })} placeholder="18AABCS1429B1Z5" className={inputClass} />
          </Field>
          <Field label="PAN">
            <input value={cmpForm.pan} onChange={(e) => setCmpForm({ ...cmpForm, pan: e.target.value })} placeholder="AABCS1429B" className={inputClass} />
          </Field>
          <Field label="Singo Share %">
            <input type="number" min={0} max={100} value={cmpForm.sharePercent} onChange={(e) => setCmpForm({ ...cmpForm, sharePercent: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="Lead Partner">
            <input value={cmpForm.leadPartner} onChange={(e) => setCmpForm({ ...cmpForm, leadPartner: e.target.value })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCmpOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>{busy ? 'Saving…' : 'Save & submit to HO'}</button>
          </div>
        </form>
      </Modal>

      {/* Master Item Modal */}
      <Modal open={mstOpen} onClose={() => setMstOpen(false)} title="Add Master Library Item">
        <form onSubmit={submitMaster} className="grid sm:grid-cols-2 gap-4">
          <Field label="Category" required>
            <select value={mstForm.category} onChange={(e) => setMstForm({ ...mstForm, category: e.target.value as MasterItem['category'] })} className={inputClass}>
              <option>Material</option>
              <option>Labor Trade</option>
              <option>Equipment</option>
              <option>SOR/DSR</option>
            </select>
          </Field>
          <Field label="Item Code" required>
            <input required value={mstForm.code} onChange={(e) => setMstForm({ ...mstForm, code: e.target.value })} placeholder="MAT-AGG-20MM" className={inputClass} />
          </Field>
          <Field label="Item Name" required className="sm:col-span-2">
            <input required value={mstForm.name} onChange={(e) => setMstForm({ ...mstForm, name: e.target.value })} className={inputClass} />
          </Field>
          <Field label="HSN / SAC / SOR Ref">
            <input value={mstForm.hsnOrRef} onChange={(e) => setMstForm({ ...mstForm, hsnOrRef: e.target.value })} placeholder="HSN 2517 / DSR 2023" className={inputClass} />
          </Field>
          <Field label="Unit" required>
            <input required value={mstForm.unit} onChange={(e) => setMstForm({ ...mstForm, unit: e.target.value })} placeholder="MT, Cum, Bag, Hour" className={inputClass} />
          </Field>
          <Field label="Standard Rate (₹)" required>
            <input type="number" min={0} step="0.01" required value={mstForm.standardRate} onChange={(e) => setMstForm({ ...mstForm, standardRate: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="GST %">
            <input type="number" min={0} max={28} value={mstForm.gstRate} onChange={(e) => setMstForm({ ...mstForm, gstRate: Number(e.target.value) })} className={inputClass} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setMstOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>{busy ? 'Saving…' : 'Save & submit to HO'}</button>
          </div>
        </form>
      </Modal>

      {/* Manual HO Approval Modal */}
      <Modal open={aprOpen} onClose={() => setAprOpen(false)} title="Submit Entry for Head Office Approval">
        <form onSubmit={submitApproval} className="grid sm:grid-cols-2 gap-4">
          <Field label="Document Type" required>
            <select value={aprForm.docType} onChange={(e) => setAprForm({ ...aprForm, docType: e.target.value as ApprovalItem['docType'] })} className={inputClass}>
              <option>Indent</option>
              <option>Purchase Order</option>
              <option>Work Order</option>
              <option>RA Bill</option>
              <option>Petty Cash</option>
              <option>Variation Order</option>
              <option>Official Letter</option>
              <option>Sales Entry</option>
              <option>GST Bill</option>
            </select>
          </Field>
          <Field label="Ref No." required>
            <input required value={aprForm.refNo} onChange={(e) => setAprForm({ ...aprForm, refNo: e.target.value })} placeholder="PO/2027/1055" className={inputClass} />
          </Field>
          <Field label="Title / Description" required className="sm:col-span-2">
            <input required value={aprForm.title} onChange={(e) => setAprForm({ ...aprForm, title: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Project Code">
            <input value={aprForm.projectCode} onChange={(e) => setAprForm({ ...aprForm, projectCode: e.target.value })} placeholder="PRJ-PWD-01" className={inputClass} />
          </Field>
          <Field label="Amount (₹)" required>
            <input type="number" min={0} required value={aprForm.amount} onChange={(e) => setAprForm({ ...aprForm, amount: Number(e.target.value) })} className={inputClass} />
          </Field>
          <Field label="HO Approver Role" required className="sm:col-span-2">
            <select value={aprForm.requiredRole} onChange={(e) => setAprForm({ ...aprForm, requiredRole: e.target.value as ApprovalItem['requiredRole'] })} className={inputClass}>
              <option>Head Office Approver</option>
              <option>Director</option>
              <option>Accountant</option>
              <option>Project Manager</option>
              <option>Billing Engineer</option>
              <option>Auditor</option>
            </select>
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setAprOpen(false)} className={btnSecondaryClass}>Cancel</button>
            <button type="submit" disabled={busy} className={btnPrimaryClass}>{busy ? 'Submitting…' : 'Submit to HO'}</button>
          </div>
        </form>
      </Modal>

      {/* Edit RBAC Matrix Role Modal */}
      <Modal
        open={Boolean(editingRbacRow)}
        onClose={() => setEditingRbacRow(null)}
        title={editingRbacRow ? `Edit RBAC Matrix · ${editingRbacRow.role}` : 'Edit RBAC Matrix'}
        subtitle="Customize module access levels and live ERP enforcement gates for this role."
        wide
      >
        {editingRbacRow && (
          <form onSubmit={handleSaveRbacRule} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <Field label="Tenders / BOQ">
                <select
                  value={editingRbacRow.tendersBoq}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, tendersBoq: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.tendersBoq.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="HO Approvals">
                <select
                  value={editingRbacRow.hoApprovals}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, hoApprovals: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.hoApprovals.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Letters & Seal">
                <select
                  value={editingRbacRow.lettersSeal}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, lettersSeal: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.lettersSeal.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Sales & GST Bills">
                <select
                  value={editingRbacRow.salesGst}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, salesGst: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.salesGst.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="e-MB / DPR">
                <select
                  value={editingRbacRow.embDpr}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, embDpr: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.embDpr.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="User Admin">
                <select
                  value={editingRbacRow.userAdmin}
                  onChange={(e) =>
                    setEditingRbacRow((r) => (r ? { ...r, userAdmin: e.target.value } : null))
                  }
                  className={inputClass}
                >
                  {RBAC_PERMISSION_OPTIONS.userAdmin.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="p-4 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/50 space-y-2.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Live Enforcement Capability Gates
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                {(
                  [
                    ['canHoApprove', 'Head Office Approve Entries'],
                    ['canApproveLetters', 'Approve Official Letters'],
                    ['canCreateSales', 'Create Sales Entries'],
                    ['canCreateGstBill', 'Create GST Tax Bills (Accountant)'],
                    ['canSignGstBill', 'E-Sign / Seal GST Bills'],
                    ['canManageUsers', 'Manage Users & RBAC'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center gap-2 p-2 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(editingRbacRow[key])}
                      onChange={(e) =>
                        setEditingRbacRow((r) => (r ? { ...r, [key]: e.target.checked } : null))
                      }
                      className="rounded border-slate-300"
                    />
                    <span className="text-slate-700 dark:text-slate-200 font-medium">{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingRbacRow(null)}
                className={btnSecondaryClass}
              >
                Cancel
              </button>
              <button type="submit" disabled={savingRbac} className={btnPrimaryClass}>
                <Save className="w-4 h-4" />
                {savingRbac ? 'Saving…' : 'Save RBAC Permissions'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Super Admin: Assign User Seal & Signature Modal */}
      <Modal
        open={Boolean(sigTargetUser)}
        onClose={() => setSigTargetUser(null)}
        title={sigTargetUser ? `Seal & Signature Governance · ${sigTargetUser.displayName}` : 'Seal & Signature'}
        subtitle="Only Super Admin can configure or update a user's authorized letter seal and signature."
        wide
      >
        {sigTargetUser && (
          <form onSubmit={handleSaveSignatory} className="space-y-4">
            {sigError && (
              <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                {sigError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <Field label="Authorized Signatory Name" required>
                <input
                  required
                  value={sigForm.signatoryName}
                  onChange={(e) => setSigForm((f) => ({ ...f, signatoryName: e.target.value }))}
                  placeholder="Full name as printed on letters"
                  className={inputClass}
                />
              </Field>
              <Field label="Designation" required>
                <input
                  required
                  value={sigForm.signatoryDesignation}
                  onChange={(e) => setSigForm((f) => ({ ...f, signatoryDesignation: e.target.value }))}
                  placeholder="e.g. Project Manager / Director"
                  className={inputClass}
                />
              </Field>
              <Field label="DIN / Auth Code" hint="Optional">
                <input
                  value={sigForm.signatoryDin}
                  onChange={(e) => setSigForm((f) => ({ ...f, signatoryDin: e.target.value }))}
                  placeholder="e.g. DIN: 09428114"
                  className={inputClass}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sigForm.signingEnabled}
                  onChange={(e) => setSigForm((f) => ({ ...f, signingEnabled: e.target.checked }))}
                  className="rounded border-slate-300"
                />
                Authorize this user to sign letters using the assigned seal &amp; signature
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeBgOnUpload}
                  onChange={(e) => setRemoveBgOnUpload(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Auto-remove white paper background on upload
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Signature Section */}
              <div className="p-4 rounded-xl border border-[var(--app-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    1. User Signature
                  </h4>
                  <select
                    value={sigForm.signatureMode}
                    onChange={(e) =>
                      setSigForm((f) => ({
                        ...f,
                        signatureMode: e.target.value as SignatorySignatureMode,
                      }))
                    }
                    className="px-2.5 py-1 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)]"
                  >
                    <option value="uploaded">Uploaded / Drawn Image</option>
                    <option value="esigned">E-Sign (Name &amp; Date)</option>
                    <option value="script">Formal Script Text</option>
                    <option value="none">No Signature</option>
                  </select>
                </div>

                {sigForm.signatureMode === 'uploaded' && (
                  <div className="space-y-2.5">
                    <label className={`${btnSecondaryClass} w-full text-xs`}>
                      <Upload className="w-3.5 h-3.5" />
                      Upload Signature PNG / JPG
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => handleUploadUserSignature(e.target.files?.[0])}
                      />
                    </label>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] text-slate-500">Or draw signature below:</span>
                        <button
                          type="button"
                          onClick={clearPad}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600 cursor-pointer"
                        >
                          <Eraser className="w-3 h-3" />
                          Clear
                        </button>
                      </div>
                      <canvas
                        ref={padCanvasRef}
                        width={260}
                        height={92}
                        onPointerDown={startPadStroke}
                        onPointerMove={movePadStroke}
                        onPointerUp={endPadStroke}
                        onPointerLeave={endPadStroke}
                        className="w-full h-24 rounded-lg border border-[var(--app-border)] bg-white touch-none cursor-crosshair"
                      />
                    </div>
                  </div>
                )}

                {sigForm.signatureMode === 'esigned' && (
                  <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 text-[11px] text-emerald-800 dark:text-emerald-300">
                    Generates a verified electronic signature block displaying{' '}
                    <strong>{sigForm.signatoryName || sigTargetUser.displayName}</strong> and the
                    letter signing date.
                  </div>
                )}

                {sigForm.signatureMode === 'script' && (
                  <div className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)] text-center">
                    <p
                      className="text-xl text-slate-900 dark:text-slate-100 italic"
                      style={{ fontFamily: 'Georgia, serif' }}
                    >
                      {sigForm.signatoryName || sigTargetUser.displayName}
                    </p>
                  </div>
                )}
              </div>

              {/* Company Seal Section */}
              <div className="p-4 rounded-xl border border-[var(--app-border)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    2. Official Company Seal
                  </h4>
                  <select
                    value={sigForm.sealMode}
                    onChange={(e) =>
                      setSigForm((f) => ({ ...f, sealMode: e.target.value as SignatorySealMode }))
                    }
                    className="px-2.5 py-1 text-xs rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)]"
                  >
                    <option value="default">Official Singo SVG Seal</option>
                    <option value="uploaded">Uploaded Custom Seal</option>
                    <option value="none">No Seal</option>
                  </select>
                </div>

                {sigForm.sealMode === 'uploaded' && (
                  <div className="space-y-2.5">
                    <label className={`${btnSecondaryClass} w-full text-xs`}>
                      <Upload className="w-3.5 h-3.5" />
                      Upload Seal / Rubber Stamp Image
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => handleUploadUserSeal(e.target.files?.[0])}
                      />
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Recommended: square PNG/JPG scan of the Singo Engineering rubber stamp.
                    </p>
                  </div>
                )}

                {sigForm.sealMode === 'default' && (
                  <div className="p-3 rounded-lg border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-[11px] text-slate-600 dark:text-slate-400">
                    Applies the standard circular Singo Engineering India Pvt Ltd official seal
                    upon Head Office approval.
                  </div>
                )}
              </div>
            </div>

            {/* Live Mini Preview */}
            <div className="p-4 rounded-xl border border-[var(--app-border)] bg-white text-slate-900">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Preview on Official Letterhead
              </p>
              <div className="flex items-end justify-between gap-4 min-h-[76px]">
                <div className="space-y-1">
                  {sigForm.signatureMode === 'uploaded' && sigForm.signatureDataUrl ? (
                    <img
                      src={sigForm.signatureDataUrl}
                      alt="Assigned signature preview"
                      className="h-12 max-w-[200px] object-contain"
                    />
                  ) : sigForm.signatureMode === 'esigned' ? (
                    <div className="inline-block px-2.5 py-1 rounded border border-emerald-300 bg-emerald-50 text-[10px] text-emerald-900">
                      <div className="font-bold">E-SIGNED BY {sigForm.signatoryName || sigTargetUser.displayName}</div>
                      <div>Date: {new Date().toISOString().slice(0, 10)}</div>
                    </div>
                  ) : sigForm.signatureMode === 'script' ? (
                    <p className="text-lg italic text-slate-900" style={{ fontFamily: 'Georgia, serif' }}>
                      {sigForm.signatoryName || sigTargetUser.displayName}
                    </p>
                  ) : (
                    <div className="h-8" />
                  )}
                  <div className="border-t border-slate-300 pt-1 text-xs">
                    <p className="font-bold text-slate-900">{sigForm.signatoryName || '—'}</p>
                    <p className="text-[11px] text-slate-600">{sigForm.signatoryDesignation || '—'}</p>
                    {sigForm.signatoryDin && (
                      <p className="text-[10px] font-mono text-slate-500">{sigForm.signatoryDin}</p>
                    )}
                  </div>
                </div>
                <div className="shrink-0">
                  {sigForm.sealMode === 'uploaded' && sigForm.sealDataUrl ? (
                    <img
                      src={sigForm.sealDataUrl}
                      alt="Assigned seal preview"
                      className="h-16 w-16 object-contain"
                    />
                  ) : sigForm.sealMode === 'default' ? (
                    <div className="h-16 w-16 rounded-full border-2 border-blue-900/70 flex items-center justify-center text-[8px] font-bold text-blue-900 text-center leading-tight p-1">
                      SINGO ENG. OFFICIAL SEAL
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">No Seal</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--app-border)]">
              <div>
                {data.userSignatories.some((s) => s.userId === sigTargetUser.uid) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRevokeSignatory}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Assigned Seal &amp; Sign
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSigTargetUser(null)}
                  className={btnSecondaryClass}
                >
                  Cancel
                </button>
                <button type="submit" disabled={busy} className={btnPrimaryClass}>
                  <ShieldCheck className="w-4 h-4" />
                  {busy ? 'Saving…' : 'Save User Seal & Sign'}
                </button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Admin: Create / Reset User Password Modal */}
      <Modal
        open={Boolean(pwdTargetUser)}
        onClose={closePwdModal}
        title={pwdTargetUser ? `User Password · ${pwdTargetUser.displayName}` : 'Manage User Password'}
        subtitle={pwdTargetUser ? `${pwdTargetUser.email} · ${pwdTargetUser.role}` : undefined}
      >
        {pwdTargetUser && (
          <div className="space-y-4">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]">
              <button
                type="button"
                onClick={() => {
                  setPwdMode('create');
                  setPwdError(null);
                  setPwdMessage(null);
                  setPwdExistingAccountConflict(false);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  pwdMode === 'create'
                    ? 'bg-[var(--app-surface)] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Create New Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setPwdMode('reset');
                  setPwdError(null);
                  setPwdMessage(null);
                  setPwdExistingAccountConflict(false);
                }}
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  pwdMode === 'reset'
                    ? 'bg-[var(--app-surface)] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Mail className="w-3.5 h-3.5 text-[var(--accent-text)]" />
                Send Reset Email
              </button>
            </div>

            {pwdMode === 'create' ? (
              <form onSubmit={handleAdminCreateUserPassword} className="space-y-3.5">
                <div className="p-3 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                      Provision Login Password
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const generated = generateStrongPassword(12);
                        setAdminNewPwd(generated);
                        setAdminConfirmPwd(generated);
                        setShowAdminPwd(true);
                        setPwdError(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-[var(--app-border)] bg-[var(--app-surface)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Generate Strong
                    </button>
                  </div>
                  <p>
                    Creates a Firebase Auth password login for{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {pwdTargetUser.email}
                    </span>{' '}
                    and links their assigned role ({pwdTargetUser.role}) without interrupting your session.
                  </p>
                </div>

                <Field label="New Password" required>
                  <div className="relative">
                    <input
                      type={showAdminPwd ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={adminNewPwd}
                      onChange={(e) => setAdminNewPwd(e.target.value)}
                      placeholder="Enter new password (8+ chars recommended)"
                      className={`${inputClass} pr-10 font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPwd((v) => !v)}
                      aria-label={showAdminPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showAdminPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </Field>

                <Field label="Confirm New Password" required>
                  <input
                    type={showAdminPwd ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={adminConfirmPwd}
                    onChange={(e) => setAdminConfirmPwd(e.target.value)}
                    placeholder="Re-enter new password"
                    className={`${inputClass} font-mono`}
                  />
                </Field>

                {adminNewPwd && (() => {
                  const strength = evaluatePasswordStrength(adminNewPwd);
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500">Password strength</span>
                        <span className={`font-semibold ${strength.textClass}`}>{strength.label}</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {[1, 2, 3, 4].map((step) => (
                          <div
                            key={step}
                            className={`h-1.5 rounded-full transition-colors ${
                              strength.score >= step ? strength.barClass : 'bg-slate-200 dark:bg-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {pwdError && (
                  <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{pwdError}</span>
                    </div>
                    {pwdExistingAccountConflict && (
                      <button
                        type="button"
                        disabled={pwdBusy}
                        onClick={handleAdminSendPasswordReset}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        Send Official Password Reset Email Now
                      </button>
                    )}
                  </div>
                )}

                {pwdMessage && (
                  <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwdMessage}</span>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
                  <button type="button" onClick={closePwdModal} className={btnSecondaryClass}>
                    Cancel
                  </button>
                  <button type="submit" disabled={pwdBusy} className={btnPrimaryClass}>
                    <KeyRound className="w-4 h-4" />
                    {pwdBusy ? 'Creating Password…' : 'Create User Password'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                    Firebase Auth Verified Password Reset
                  </div>
                  <p>
                    Dispatches an official Firebase Authentication password-change link directly to{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {pwdTargetUser.email}
                    </span>{' '}
                    and records the admin audit timestamp in the user directory. Use this for users who already have an active login.
                  </p>
                  {pwdTargetUser.passwordResetRequestedAt && (
                    <p className="text-[11px] text-slate-500">
                      Last password action:{' '}
                      <span className="font-mono">
                        {pwdTargetUser.passwordResetRequestedAt.slice(0, 16).replace('T', ' ')}
                      </span>
                      {pwdTargetUser.passwordResetBy ? ` by ${pwdTargetUser.passwordResetBy}` : ''}
                    </p>
                  )}
                </div>

                {pwdError && (
                  <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {pwdError}
                  </div>
                )}

                {pwdMessage && (
                  <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{pwdMessage}</span>
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
                  <button type="button" onClick={closePwdModal} className={btnSecondaryClass}>
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={pwdBusy}
                    onClick={handleAdminSendPasswordReset}
                    className={btnPrimaryClass}
                  >
                    <Mail className="w-4 h-4" />
                    {pwdBusy ? 'Sending Reset Link…' : 'Send Password Change Link'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* One-Time Copyable Credentials Confirmation Modal */}
      <Modal
        open={Boolean(createdCredNotice)}
        onClose={() => {
          setCreatedCredNotice(null);
          setCopiedCreds(false);
        }}
        title="User Login Credentials Created"
        subtitle="Share securely with the employee — this password is not stored in the database and will not be shown again."
      >
        {createdCredNotice && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Firebase Auth login active for {createdCredNotice.displayName} ({createdCredNotice.role})
              </div>
              <div className="grid grid-cols-1 gap-2 pt-1 font-mono text-xs">
                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                  <span className="text-slate-500 font-sans text-[11px]">Email</span>
                  <span className="font-semibold text-slate-900 dark:text-white select-all">
                    {createdCredNotice.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[var(--app-surface)] border border-[var(--app-border)]">
                  <span className="text-slate-500 font-sans text-[11px]">Password</span>
                  <span className="font-semibold text-slate-900 dark:text-white select-all">
                    {createdCredNotice.password}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-emerald-800/90 dark:text-emerald-300/90">
                {createdCredNotice.verificationSent
                  ? 'A verification email has been sent to their inbox. They should click the verification link before signing in for the first time, then change their password anytime from the top-right profile menu.'
                  : 'Ask the user to sign in with these credentials and complete email verification when prompted.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--app-border)]">
              <button
                type="button"
                onClick={() =>
                  copyCredentialsText(
                    createdCredNotice.email,
                    createdCredNotice.password,
                    createdCredNotice.displayName,
                    createdCredNotice.role
                  )
                }
                className={btnSecondaryClass}
              >
                {copiedCreds ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    Copy Login Credentials
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatedCredNotice(null);
                  setCopiedCreds(false);
                }}
                className={btnPrimaryClass}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
