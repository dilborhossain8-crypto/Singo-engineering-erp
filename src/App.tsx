/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import { CheckCircle2, LogOut, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, testConnection } from './lib/firebase';
import {
  ensureUserProfile,
  fetchAllErpData,
  loadSampleSingoData,
  UserAccessDeniedError,
  UserAccessDeniedReason,
} from './lib/erpService';
import {
  ActiveUserPresence,
  AppThemeId,
  ErpDataState,
  RouteId,
  SectorFilter,
  UserProfile,
  WoRaBillRecord,
} from './lib/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { Sidebar } from './components/Sidebar';
import { APP_THEMES, TopBar } from './components/TopBar';
import { WelcomeBanner } from './components/WelcomeBanner';
import { AppFooter } from './components/AppFooter';
import {
  LiveNotificationItem,
  NotificationFooterDock,
  NotificationTone,
} from './components/NotificationFooterDock';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { GlobalConfirmDialog } from './components/GlobalConfirmDialog';
import {
  confirmErpAction,
  isActionCancelledError,
  isDuplicateEntryError,
} from './lib/actionGuard';
import { DashboardView } from './modules/DashboardView';
import { RecordsRegisterView } from './modules/RecordsRegisterView';
import { AdminMasterView } from './modules/AdminMasterView';
import { TenderingView } from './modules/TenderingView';
import { ContractsView } from './modules/ContractsView';
import { PlanningView } from './modules/PlanningView';
import { ProcurementView } from './modules/ProcurementView';
import { InventoryView } from './modules/InventoryView';
import { FleetView } from './modules/FleetView';
import { PayrollView } from './modules/PayrollView';
import { BillingView } from './modules/BillingView';
import { QaSafetyView } from './modules/QaSafetyView';
import { FinanceView } from './modules/FinanceView';
import { HandoverDlpView } from './modules/HandoverDlpView';
import { GovPrivateMatrixView } from './modules/GovPrivateMatrixView';
import { LettersView } from './modules/LettersView';
import { VendorsView } from './modules/VendorsView';
import { DocumentsStoreView } from './modules/DocumentsStoreView';
import { SalesGstView } from './modules/SalesGstView';
import { BankingLoansView } from './modules/BankingLoansView';
import { computeExpiryAlert } from './lib/docFileStore';
import { computeCcRenewalAlert, computeTermLoanEmiAlert } from './lib/loanCalculations';
import { resolveEffectivePermissions } from './lib/rbac';

const EMPTY_DATA: ErpDataState = {
  companies: [],
  masterItems: [],
  tenders: [],
  projects: [],
  operations: [],
  approvals: [],
  letters: [],
  documents: [],
  userSignatories: [],
  vendors: [],
  vendorDocuments: [],
  vendorWorkOrders: [],
  vendorBills: [],
  vendorEvaluations: [],
  users: [],
  activeUsers: [],
  employees: [],
  salarySlips: [],
  payslipTemplates: [],
  rbacMatrix: [],
  salesEntries: [],
  gstBills: [],
  accountantSignatories: [],
  bankAccounts: [],
  bankTransactions: [],
  termLoans: [],
  ccLoans: [],
  woBoqItems: [],
  woBoqRevisions: [],
  woRaBills: [],
  siteExpenses: [],
  fixedAssets: [],
  loading: true,
  error: null,
};

function ErpWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [data, setData] = useState<ErpDataState>(EMPTY_DATA);
  const [activeRoute, setActiveRoute] = useState<RouteId>('dashboard');
  const [focusedLetterId, setFocusedLetterId] = useState<string | null>(null);
  const [pendingGstRaBill, setPendingGstRaBill] = useState<WoRaBillRecord | null>(null);
  const [sectorFilter, setSectorFilter] = useState<SectorFilter>('ALL');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [toasts, setToasts] = useState<LiveNotificationItem[]>([]);
  const [activityLog, setActivityLog] = useState<LiveNotificationItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('singo-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [appTheme, setAppTheme] = useState<AppThemeId>(() => {
    try {
      const saved = localStorage.getItem('singo-accent-theme-v3') as AppThemeId | null;
      if (saved && ['electric', 'violet', 'emerald', 'rose', 'carbon'].includes(saved)) {
        return saved;
      }
      return 'electric';
    } catch {
      return 'electric';
    }
  });
  const [selectedCompany, setSelectedCompany] = useState<string>(() => {
    try {
      return localStorage.getItem('singo-company') || 'SEIPL-HQ';
    } catch {
      return 'SEIPL-HQ';
    }
  });
  const [financialYear, setFinancialYear] = useState<string>(() => {
    try {
      return localStorage.getItem('singo-fy') || 'FY 2026–27';
    } catch {
      return 'FY 2026–27';
    }
  });
  const [headerPinned, setHeaderPinned] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('singo-header-pinned');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [footerPinned, setFooterPinned] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('singo-footer-pinned');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const themeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('singo-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    document.documentElement.dataset.theme = appTheme;
    try {
      localStorage.setItem('singo-accent-theme-v3', appTheme);
    } catch {
      // ignore storage errors
    }
  }, [appTheme]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      if (themeTimerRef.current !== null) {
        window.clearTimeout(themeTimerRef.current);
      }
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  const runIrisTransition = useCallback(
    (applyChange: () => void, event?: React.MouseEvent<HTMLButtonElement>) => {
      const root = document.documentElement;
      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const startViewTransition = (
        document as Document & {
          startViewTransition?: (cb: () => void) => { ready: Promise<void> };
        }
      ).startViewTransition;

      if (!prefersReducedMotion && typeof startViewTransition === 'function') {
        const x = event ? event.clientX : window.innerWidth - 48;
        const y = event ? event.clientY : 32;
        const maxRadius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y)
        );

        const transition = startViewTransition.call(document, () => {
          flushSync(() => {
            applyChange();
          });
        });

        transition.ready
          .then(() => {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 520,
                easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
                pseudoElement: '::view-transition-new(root)',
              }
            );
          })
          .catch(() => {
            // Fallback already applied
          });
        return;
      }

      if (!prefersReducedMotion) {
        root.classList.add('theme-transitioning');
        if (themeTimerRef.current !== null) {
          window.clearTimeout(themeTimerRef.current);
        }
        themeTimerRef.current = window.setTimeout(() => {
          root.classList.remove('theme-transitioning');
          themeTimerRef.current = null;
        }, 390);
      }
      applyChange();
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      tone: NotificationTone = 'success',
      options?: { title?: string; durationMs?: number; actionLabel?: string; onAction?: () => void }
    ) => {
      if (
        message === 'Action cancelled by user.' ||
        message === 'Action already in progress.' ||
        message.startsWith('Duplicate Entry Blocked:')
      ) {
        return;
      }
      const id = `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const durationMs = options?.durationMs ?? (tone === 'error' || tone === 'warning' ? 6200 : 4500);
      const now = new Date();
      const timestamp = now.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const entry: LiveNotificationItem = {
        id,
        message,
        title: options?.title,
        tone,
        timestamp,
        durationMs,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      };
      setToasts((prev) => [...prev.slice(-3), entry]);
      setActivityLog((prev) => [entry, ...prev].slice(0, 25));

      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const handleChangeAppTheme = useCallback(
    (nextTheme: AppThemeId, event?: React.MouseEvent<HTMLButtonElement>) => {
      runIrisTransition(() => {
        document.documentElement.dataset.theme = nextTheme;
        setAppTheme(nextTheme);
      }, event);
      const label = APP_THEMES.find((t) => t.id === nextTheme)?.label || nextTheme;
      showToast(`Switched app theme to ${label}.`, 'info', { title: 'Theme Updated', durationMs: 3200 });
    },
    [runIrisTransition, showToast]
  );

  const handleToggleDark = useCallback(
    (event?: React.MouseEvent<HTMLButtonElement>) => {
      const nextDark = !darkMode;
      runIrisTransition(() => {
        document.documentElement.classList.toggle('dark', nextDark);
        setDarkMode(nextDark);
      }, event);
      showToast(
        nextDark ? 'Dark mode enabled.' : 'Light mode enabled.',
        'info',
        { title: 'Appearance', durationMs: 2800 }
      );
    },
    [darkMode, runIrisTransition, showToast]
  );

  useEffect(() => {
    try {
      localStorage.setItem('singo-company', selectedCompany);
      localStorage.setItem('singo-fy', financialYear);
    } catch {
      // ignore storage errors
    }
  }, [selectedCompany, financialYear]);

  const handleToggleHeaderPin = useCallback(() => {
    setHeaderPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('singo-header-pinned', String(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        next
          ? 'Header pinned to top of screen.'
          : 'Header unpinned — it will scroll with page content.',
        'info',
        { title: 'Layout', durationMs: 2800 }
      );
      return next;
    });
  }, [showToast]);

  const handleToggleFooterPin = useCallback(() => {
    setFooterPinned((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('singo-footer-pinned', String(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        next
          ? 'Footer pinned to bottom of screen.'
          : 'Footer unpinned — it will appear at the end of the page.',
        'info',
        { title: 'Layout', durationMs: 2800 }
      );
      return next;
    });
  }, [showToast]);

  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState<{
    reason: UserAccessDeniedReason;
    message: string;
  } | null>(null);
  const [accessCheckNonce, setAccessCheckNonce] = useState(0);
  const [profileLoading, setProfileLoading] = useState(false);

  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isActionCancelledError(event.reason) || isDuplicateEntryError(event.reason)) {
        event.preventDefault();
      }
    };
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => window.removeEventListener('unhandledrejection', onUnhandledRejection);
  }, []);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setEmailVerifiedState(Boolean(u?.emailVerified));
      setVerifyNotice(null);
      setAccessDenied(null);
      setAuthReady(true);
      if (!u) {
        setProfile(null);
        setProfileLoading(false);
        setData({ ...EMPTY_DATA, loading: false });
      }
    });
    return unsub;
  }, []);

  const isAdmin =
    Boolean(user?.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) ||
    profile?.role === 'Director';

  const refreshData = useCallback(
    async (adminFlag?: boolean) => {
      if (!user) return;
      setData((prev) => ({ ...prev, loading: true, error: null }));
      try {
        const res = await fetchAllErpData(adminFlag ?? isAdmin);
        setData({ ...res, loading: false, error: null });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load workspace data.';
        setData((prev) => ({ ...prev, loading: false, error: msg }));
        showToast(msg, 'error', { title: 'Workspace Sync' });
      }
    },
    [user, isAdmin, showToast]
  );

  useEffect(() => {
    if (!authReady || !user || !emailVerifiedState) return;
    let cancelled = false;
    setProfileLoading(true);
    setAccessDenied(null);
    (async () => {
      try {
        const p = await ensureUserProfile({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        });
        if (cancelled) return;
        setProfile(p);
        setAccessDenied(null);
        const adminCheck =
          (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL || p.role === 'Director';
        await refreshData(adminCheck);
      } catch (err) {
        if (!cancelled) {
          if (err instanceof UserAccessDeniedError) {
            setProfile(null);
            setAccessDenied({ reason: err.reason, message: err.message });
            setData({ ...EMPTY_DATA, loading: false, error: null });
          } else {
            const msg = err instanceof Error ? err.message : 'Failed to initialize ERP profile.';
            setData((prev) => ({
              ...prev,
              loading: false,
              error: msg,
            }));
            showToast(msg, 'error', { title: 'Profile Sync' });
          }
        }
      } finally {
        if (!cancelled) {
          setProfileLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, emailVerifiedState, accessCheckNonce, refreshData, showToast]);

  const handleLoadSampleData = async () => {
    if (!user) return;
    setSeeding(true);
    try {
      const count = await loadSampleSingoData(user.uid);
      await refreshData();
      showToast(`Loaded ${count} sample Singo Engineering records.`);
    } finally {
      setSeeding(false);
    }
  };

  const openLetterInComposer = useCallback((letterId: string) => {
    setFocusedLetterId(letterId);
    setActiveRoute('letters');
  }, []);

  const startNewLetterInComposer = useCallback(() => {
    setFocusedLetterId(null);
    setActiveRoute('letters');
  }, []);

  const totalRecords = useMemo(
    () =>
      data.companies.length +
      data.masterItems.length +
      data.tenders.length +
      data.projects.length +
      data.operations.length +
      data.approvals.length +
      data.letters.length +
      data.documents.length +
      data.vendors.length +
      data.vendorDocuments.length +
      data.vendorWorkOrders.length +
      data.vendorBills.length +
      data.vendorEvaluations.length +
      data.employees.length +
      data.salarySlips.length +
      data.salesEntries.length +
      data.gstBills.length +
      data.bankAccounts.length +
      data.bankTransactions.length +
      data.termLoans.length +
      data.ccLoans.length +
      data.woBoqItems.length +
      data.woRaBills.length +
      data.siteExpenses.length +
      data.fixedAssets.length,
    [data]
  );

  // Active users list strictly excluding Super Admin (dilborhossain8@gmail.com)
  const activeNonAdminUsers = useMemo<ActiveUserPresence[]>(() => {
    const map = new Map<string, ActiveUserPresence>();
    data.activeUsers.forEach((u) => {
      if (u.status === 'active' && !u.isSuperAdmin) {
        map.set(u.uid || u.id || u.displayName, u);
      }
    });
    // Also merge non-super-admin active users if admin loaded data.users
    data.users.forEach((u) => {
      const emailLower = (u.email || '').toLowerCase();
      if (u.status === 'active' && emailLower !== BOOTSTRAPPED_ADMIN_EMAIL) {
        if (!map.has(u.uid)) {
          map.set(u.uid, {
            id: u.uid,
            uid: u.uid,
            workspaceId: u.workspaceId || 'singo-india',
            displayName: u.displayName,
            role: u.role,
            department: u.department || 'General',
            status: u.status,
            isSuperAdmin: false,
          });
        }
      }
    });
    // Filter out any record matching Super Admin email just in case
    const superAdminUids = new Set(
      data.users
        .filter((u) => (u.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL)
        .map((u) => u.uid)
    );
    return Array.from(map.values())
      .filter((u) => !u.isSuperAdmin && !superAdminUids.has(u.uid))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [data.activeUsers, data.users]);

  const companyOptions = useMemo(() => {
    const codes = new Set<string>(['SEIPL-HQ']);
    data.companies.forEach((c) => {
      if (c.code) codes.add(c.code);
    });
    return Array.from(codes);
  }, [data.companies]);

  const expiringDocsCount = useMemo(
    () =>
      data.documents.filter((d) => {
        if (d.status === 'Archived' || !d.expiryDate) return false;
        const level = computeExpiryAlert(d.expiryDate, d.alertDaysBefore).level;
        return level === 'expired' || level === 'critical' || level === 'soon' || level === 'watch';
      }).length,
    [data.documents]
  );

  const bankingAlertsCount = useMemo(() => {
    const ccDue = data.ccLoans.filter((c) => {
      if (c.status === 'Closed') return false;
      const lvl = computeCcRenewalAlert(c).level;
      return lvl === 'expired' || lvl === 'critical' || lvl === 'soon';
    }).length;
    const emiDue = data.termLoans.filter((l) => {
      if (l.status !== 'Active' || !l.nextEmiDate) return false;
      const alert = computeTermLoanEmiAlert(l);
      return alert.isOverdue || alert.isDueSoon;
    }).length;
    return ccDue + emiDue;
  }, [data.ccLoans, data.termLoans]);

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--app-bg)] text-sm text-slate-500">
        Initializing Singo Engineering ERP…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        darkMode={darkMode}
        onToggleDark={handleToggleDark}
        appTheme={appTheme}
        onChangeAppTheme={handleChangeAppTheme}
      />
    );
  }

  if (!emailVerifiedState) {
    const handleCheckVerified = async () => {
      setVerifyBusy(true);
      setVerifyNotice(null);
      try {
        await user.reload();
        await user.getIdToken(true);
        if (auth.currentUser?.emailVerified) {
          setEmailVerifiedState(true);
        } else {
          setVerifyNotice(
            'Email is not verified yet. Please click the verification link sent to your inbox (check spam/junk), then try again.'
          );
        }
      } catch (err) {
        setVerifyNotice(err instanceof Error ? err.message : 'Unable to check verification status.');
      } finally {
        setVerifyBusy(false);
      }
    };

    const handleResendVerification = async () => {
      setVerifyBusy(true);
      setVerifyNotice(null);
      try {
        await sendEmailVerification(user);
        setVerifyNotice(`Fresh verification email sent to ${user.email}.`);
      } catch (err) {
        setVerifyNotice(err instanceof Error ? err.message : 'Unable to resend verification email right now.');
      } finally {
        setVerifyBusy(false);
      }
    };

    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--app-bg)] px-4 py-10 text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl overflow-hidden">
          <div className="h-1 w-full bg-gradient-to-r from-[var(--accent)] via-[var(--accent-deep)] to-[var(--accent)]" />
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Verify Your Corporate Email
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Required once before entering Singo Engineering ERP
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
              <p>
                We sent a verification link to{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {user.email}
                </span>
                .
              </p>
              <p>
                Open your inbox, click the verification link, and then press{' '}
                <strong className="text-slate-900 dark:text-white">I&apos;ve Verified — Enter ERP</strong> below.
              </p>
            </div>

            {verifyNotice && (
              <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{verifyNotice}</span>
              </div>
            )}

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={verifyBusy}
                onClick={handleCheckVerified}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${verifyBusy ? 'animate-spin' : ''}`} />
                {verifyBusy ? 'Checking Status…' : "I've Verified — Enter ERP"}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleResendVerification}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-slate-700 dark:text-slate-200 disabled:opacity-60 cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Resend Email
                </button>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-600 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (accessDenied) {
    const heading =
      accessDenied.reason === 'suspended'
        ? 'Account Suspended'
        : accessDenied.reason === 'pending'
        ? 'Account Pending Activation'
        : 'Admin Provisioning Required';
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--app-bg)] px-4 py-10 text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl overflow-hidden">
          <div className="h-1 w-full bg-gradient-to-r from-rose-500 via-amber-500 to-rose-500" />
          <div className="p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {heading}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Singo Engineering ERP — Admin-Managed Access
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 text-xs text-slate-600 dark:text-slate-300 space-y-2 leading-relaxed">
              <p>{accessDenied.message}</p>
              {user.email && (
                <p className="pt-1 border-t border-[var(--app-border)] text-[11px] text-slate-500 dark:text-slate-400">
                  Signed-in email:{' '}
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {user.email}
                  </span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={profileLoading}
                onClick={() => setAccessCheckNonce((n) => n + 1)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-xl bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${profileLoading ? 'animate-spin' : ''}`} />
                Check Access Again
              </button>
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-600 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (profileLoading || !profile) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--app-bg)] text-sm text-slate-500">
        Verifying Singo Engineering ERP access…
      </div>
    );
  }

  const activeProfile: UserProfile = profile;

  const pendingApprovals = data.approvals.filter(
    (a) => a.stage === 'Maker' || a.stage === 'Checker'
  ).length;

  const isSuperAdmin = Boolean(
    user?.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL
  );

  const perms = resolveEffectivePermissions(
    activeProfile,
    isAdmin,
    isSuperAdmin,
    data.rbacMatrix
  );

  const canHoApprove = perms.canHoApprove;
  const canApproveLetters = perms.canApproveLetters;

  return (
    <div className="min-h-screen flex bg-[var(--app-bg)] text-slate-900 dark:text-slate-100">
      <Sidebar
        active={activeRoute}
        onSelect={setActiveRoute}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        pendingApprovals={pendingApprovals}
        totalRecords={totalRecords}
        lettersCount={data.letters.length}
        docsCount={data.documents.length}
        expiringDocsCount={expiringDocsCount}
        gstBillsCount={data.gstBills.length}
        bankingAlertsCount={bankingAlertsCount}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeRoute={activeRoute}
          onNavigate={setActiveRoute}
          sectorFilter={sectorFilter}
          onSectorFilter={setSectorFilter}
          darkMode={darkMode}
          onToggleDark={handleToggleDark}
          appTheme={appTheme}
          onChangeAppTheme={handleChangeAppTheme}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          profile={activeProfile}
          selectedCompany={selectedCompany}
          onChangeCompany={setSelectedCompany}
          companyOptions={companyOptions}
          financialYear={financialYear}
          onChangeFinancialYear={setFinancialYear}
          onOpenChangePassword={() => setChangePasswordOpen(true)}
          pinned={headerPinned}
          onTogglePin={handleToggleHeaderPin}
          onSignOut={async () => {
            const ok = await confirmErpAction({
              title: 'Confirm Sign Out',
              message: 'Are you sure you want to sign out of Singo Engineering ERP?',
              confirmLabel: 'Sign Out',
              tone: 'danger',
              details: [{ label: 'Account', value: user.email || activeProfile.displayName }],
            });
            if (ok) {
              await signOut(auth);
            }
          }}
        />

        <WelcomeBanner
          profile={activeProfile}
          userEmail={user.email || activeProfile.email}
          selectedCompany={selectedCompany}
          financialYear={financialYear}
          activeRoute={activeRoute}
          activeStaffCount={activeNonAdminUsers.length}
          activeProjectsCount={data.projects.length}
          pendingApprovals={pendingApprovals}
          expiringDocsCount={expiringDocsCount}
          bankingAlertsCount={bankingAlertsCount}
          onNavigate={setActiveRoute}
          onToast={showToast}
          headerPinned={headerPinned}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 pt-4 pb-8 print:p-0 print:max-w-none">
          <div key={activeRoute} className="erp-route-enter">
            {activeRoute === 'dashboard' && (
              <DashboardView
                data={data}
                activeNonAdminUsers={activeNonAdminUsers}
                sectorFilter={sectorFilter}
                onNavigate={setActiveRoute}
                onOpenLetter={openLetterInComposer}
                onLoadSampleData={handleLoadSampleData}
                seeding={seeding}
              />
            )}
            {activeRoute === 'records' && (
              <RecordsRegisterView
                data={data}
                profile={activeProfile}
                userEmail={user.email || activeProfile.email}
                isSuperAdmin={isSuperAdmin}
                canApproveLetters={canApproveLetters}
                sectorFilter={sectorFilter}
                onNavigate={setActiveRoute}
                onOpenLetter={openLetterInComposer}
                onCreateNewLetter={startNewLetterInComposer}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'documents' && (
              <DocumentsStoreView
                uid={user.uid}
                userName={activeProfile.displayName}
                userEmail={user.email || activeProfile.email}
                isAdmin={isAdmin}
                data={data}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'admin' && (
              <AdminMasterView
                data={data}
                uid={user.uid}
                profile={activeProfile}
                isAdmin={isAdmin}
                isSuperAdmin={isSuperAdmin}
                canApproveLetters={canApproveLetters}
                onOpenOwnPasswordModal={() => setChangePasswordOpen(true)}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'tenders' && (
              <TenderingView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'contracts' && (
              <ContractsView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'vendors' && (
              <VendorsView
                data={data}
                uid={user.uid}
                profile={activeProfile}
                isAdmin={isAdmin}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'planning' && (
              <PlanningView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'procurement' && (
              <ProcurementView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'inventory' && (
              <InventoryView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'fleet' && (
              <FleetView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'payroll' && (
              <PayrollView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                userEmail={user.email || activeProfile.email}
                isSuperAdmin={isSuperAdmin}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'billing' && (
              <BillingView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
                onToast={showToast}
                onCreateGstFromRaBill={(raBill) => {
                  setPendingGstRaBill(raBill);
                  setActiveRoute('sales-gst');
                }}
                onNavigateToContracts={() => setActiveRoute('contracts')}
              />
            )}
            {activeRoute === 'sales-gst' && (
              <SalesGstView
                data={data}
                uid={user.uid}
                profile={activeProfile}
                userEmail={user.email || activeProfile.email}
                financialYear={financialYear}
                canHoApprove={perms.canHoApprove}
                canCreateSales={perms.canCreateSales}
                canCreateGstBill={perms.canCreateGstBill}
                canSignGstBill={perms.canSignGstBill}
                isAccountant={perms.isAccountant}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
                onToast={showToast}
                preselectedRaBill={pendingGstRaBill}
                onClearPreselectedRaBill={() => setPendingGstRaBill(null)}
              />
            )}
            {activeRoute === 'banking' && (
              <BankingLoansView
                data={data}
                uid={user.uid}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'qaqc' && (
              <QaSafetyView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'finance' && (
              <FinanceView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                isAdmin={isAdmin}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'letters' && (
              <LettersView
                data={data}
                uid={user.uid}
                profile={activeProfile}
                userEmail={user.email || activeProfile.email}
                isSuperAdmin={isSuperAdmin}
                canApproveLetters={canApproveLetters}
                initialLetterId={focusedLetterId}
                onOpenFullRegister={() => setActiveRoute('records')}
                onNavigateToAdmin={() => setActiveRoute('admin')}
                onRefresh={() => refreshData()}
                onToast={showToast}
              />
            )}
            {activeRoute === 'dlp' && (
              <HandoverDlpView
                data={data}
                uid={user.uid}
                makerName={activeProfile.displayName}
                canHoApprove={canHoApprove}
                sectorFilter={sectorFilter}
                onRefresh={() => refreshData()}
              />
            )}
            {activeRoute === 'gov-private' && <GovPrivateMatrixView />}
          </div>
        </main>

        <AppFooter
          activeRoute={activeRoute}
          onNavigate={setActiveRoute}
          selectedCompany={selectedCompany}
          financialYear={financialYear}
          totalRecords={totalRecords}
          pinned={footerPinned}
          onTogglePin={handleToggleFooterPin}
        />
      </div>

      {/* Self-Service Password Update Modal */}
      <ChangePasswordModal
        open={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        user={user}
        onToast={showToast}
      />

      {/* Unified Right-Side Footer Notification Stack & Center */}
      <NotificationFooterDock
        data={data}
        toasts={toasts}
        activityLog={activityLog}
        onDismissToast={dismissToast}
        onClearActivity={() => setActivityLog([])}
        onNavigate={setActiveRoute}
        onOpenLetter={openLetterInComposer}
        onRetryData={() => refreshData()}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ErpWorkspace />
      <GlobalConfirmDialog />
    </ErrorBoundary>
  );
}
