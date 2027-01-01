import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Calculator,
  ChevronDown,
  ChevronUp,
  FilePenLine,
  FileSignature,
  FolderArchive,
  GitBranch,
  Pin,
  PinOff,
  ReceiptText,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { RouteId, UserProfile } from '../lib/types';

interface WelcomeBannerProps {
  profile: UserProfile;
  userEmail: string;
  selectedCompany: string;
  financialYear: string;
  activeRoute: RouteId;
  activeStaffCount: number;
  activeProjectsCount: number;
  pendingApprovals: number;
  expiringDocsCount: number;
  bankingAlertsCount: number;
  onNavigate: (route: RouteId) => void;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
  headerPinned?: boolean;
}

const PRIMARY_SHORTCUTS: {
  route: RouteId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { route: 'contracts', label: 'Contracts & BOQ', icon: FileSignature },
  { route: 'billing', label: 'e-MB & RA Bill', icon: Calculator },
  { route: 'sales-gst', label: 'Sales & GST', icon: ReceiptText },
  { route: 'banking', label: 'Banking', icon: Banknote },
  { route: 'payroll', label: 'Payroll', icon: Wallet },
];

const SECONDARY_SHORTCUTS: {
  route: RouteId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { route: 'finance', label: 'P&L & Assets', icon: TrendingUp },
  { route: 'planning', label: 'Gantt Schedule', icon: GitBranch },
  { route: 'documents', label: 'Docs Vault', icon: FolderArchive },
  { route: 'letters', label: 'Letterhead', icon: FilePenLine },
  { route: 'admin', label: 'HO Approvals', icon: ShieldCheck },
];

function getGreeting(date: Date): string {
  const hr = date.getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function getInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'SE'
  );
}

export function WelcomeBanner({
  profile,
  userEmail,
  selectedCompany,
  financialYear,
  activeRoute,
  activeStaffCount,
  activeProjectsCount,
  pendingApprovals,
  expiringDocsCount,
  bankingAlertsCount,
  onNavigate,
  onToast,
  headerPinned = true,
}: WelcomeBannerProps) {
  const [pinned, setPinned] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('singo-welcome-pinned');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    try {
      localStorage.setItem('singo-welcome-pinned', String(next));
    } catch {
      // ignore storage errors
    }
    onToast?.(
      next
        ? 'Welcome banner pinned below the top navigation bar.'
        : 'Welcome banner unpinned — it will now scroll with page content.',
      'info'
    );
  };

  const formattedDate = now.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const formattedTime = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const displayName = profile.displayName || 'ERP User';
  const emailDisplay = userEmail || profile.email || '';

  return (
    <div
      className={`no-print px-3 sm:px-4 lg:px-6 pt-1.5 transition-all duration-200 ${
        pinned
          ? headerPinned
            ? 'relative z-10 sm:sticky sm:top-[70px] sm:z-20'
            : 'relative z-10 sm:sticky sm:top-2 sm:z-20'
          : 'relative z-10'
      }`}
    >
      <section
        aria-label="User welcome and workspace command ribbon"
        className="erp-modern-card max-w-[1440px] mx-auto rounded-2xl border border-[var(--app-border)] bg-[var(--glass-surface)] backdrop-blur-2xl overflow-hidden transition-colors duration-200"
      >
        {/* Subtle 1px top architectural accent rule */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full opacity-80"
          style={{
            background:
              'linear-gradient(90deg, var(--accent) 0%, transparent 65%)',
          }}
        />

        {/* Primary Compact Row */}
        <div className="px-3.5 sm:px-4 lg:px-5 py-2 sm:py-2.5 flex items-center justify-between gap-3">
          {/* Left: Architectural Monogram + Greeting & Unboxed Context Metadata */}
          <div className="flex items-center gap-3 min-w-0">
            <div
              aria-hidden="true"
              className="hidden sm:flex w-9 h-9 rounded-xl bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] ring-1 ring-[var(--accent)]/20 text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] font-display font-bold text-xs items-center justify-center shrink-0 tracking-tight"
            >
              {getInitials(displayName)}
            </div>

            <div className="min-w-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2 className="font-display text-[13.5px] sm:text-[15px] font-semibold tracking-tight text-slate-900 dark:text-white truncate">
                  {getGreeting(now)}, {displayName}
                </h2>
                <span className="hidden md:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="hidden md:inline text-xs font-medium text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] whitespace-nowrap truncate">
                  {profile.role}
                  {profile.department ? ` / ${profile.department}` : ''}
                </span>
              </div>

              <div className="hidden sm:flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                  {selectedCompany}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">{financialYear}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {formattedDate}, {formattedTime}
                </span>
                {emailDisplay && (
                  <>
                    <span className="hidden lg:inline" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden lg:inline font-mono truncate max-w-[210px]">
                      {emailDisplay}
                    </span>
                  </>
                )}
                <span className="hidden 2xl:inline" aria-hidden="true">
                  ·
                </span>
                <span className="hidden 2xl:inline tabular-nums whitespace-nowrap">
                  {activeStaffCount} active staff
                </span>
              </div>
            </div>
          </div>

          {/* Right: Segmented Quick-Workspace Rail + Live Pending Counter + Pin/Expand Controls */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Desktop Quick-Module Segmented Navigation */}
            <nav
              aria-label="Pinned workspace shortcuts"
              className="hidden xl:flex items-center gap-0.5 p-1 rounded-xl bg-[var(--app-surface-muted)] border border-[var(--app-border)]"
            >
              {PRIMARY_SHORTCUTS.map((item) => {
                const Icon = item.icon;
                const isActive = activeRoute === item.route;
                const hasAlert = item.route === 'banking' && bankingAlertsCount > 0;
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => onNavigate(item.route)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                      isActive
                        ? 'bg-[var(--app-surface)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                    <span>{item.label}</span>
                    {hasAlert && (
                      <span className="font-mono tabular-nums text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                        ({bankingAlertsCount})
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Unboxed Pending HO Approvals Shortcut */}
            {pendingApprovals > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('admin')}
                title="Review pending Head Office approvals"
                className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono tabular-nums font-semibold">{pendingApprovals}</span>
                <span className="hidden lg:inline">Pending HO</span>
              </button>
            )}

            {/* Divider */}
            <span
              aria-hidden="true"
              className="hidden sm:block h-5 w-px bg-[var(--app-border)]"
            />

            {/* Expand / Collapse Briefing Strip */}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse workspace briefing' : 'Expand workspace briefing'}
              title={expanded ? 'Collapse briefing' : 'More shortcuts & live summary'}
              className="h-8 px-2 inline-flex items-center gap-1 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-[var(--accent)] hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="hidden sm:inline">{expanded ? 'Less' : 'Briefing'}</span>
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {/* Pin / Unpin Control */}
            <button
              type="button"
              onClick={togglePin}
              aria-pressed={pinned}
              aria-label={pinned ? 'Unpin welcome banner' : 'Pin welcome banner to top'}
              title={pinned ? 'Pinned to top — click to unpin' : 'Unpinned — click to pin'}
              className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                pinned
                  ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                  : 'border-[var(--app-border)] bg-[var(--app-surface)] text-slate-500 dark:text-slate-400 hover:border-[var(--accent)] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {pinned ? (
                <Pin className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <PinOff className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="hidden sm:inline">{pinned ? 'Pinned' : 'Pin'}</span>
            </button>
          </div>
        </div>

        {/* Expandable Executive Briefing & Full Quick-Jump Strip */}
        {expanded && (
          <div className="border-t border-[var(--app-border)] bg-[var(--app-surface-muted)]/70 px-3.5 sm:px-4 lg:px-5 py-3 space-y-3 erp-panel-reveal">
            {/* Live Unboxed KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Work Orders</div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('contracts');
                    setExpanded(false);
                  }}
                  className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white hover:text-[var(--accent)] cursor-pointer"
                >
                  {activeProjectsCount} WOs
                </button>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Pending HO Approvals</div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('admin');
                    setExpanded(false);
                  }}
                  className={`mt-0.5 font-mono tabular-nums text-sm font-semibold cursor-pointer ${
                    pendingApprovals > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {pendingApprovals} {pendingApprovals === 1 ? 'item' : 'items'}
                </button>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Staff (excl. SA)</div>
                <div className="mt-0.5 font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-white">
                  {activeStaffCount} online
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Document Alerts</div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('documents');
                    setExpanded(false);
                  }}
                  className={`mt-0.5 font-mono tabular-nums text-sm font-semibold cursor-pointer ${
                    expiringDocsCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {expiringDocsCount} expiring
                </button>
              </div>
              <div className="col-span-2 sm:col-span-1">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Banking &amp; CC Alerts</div>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('banking');
                    setExpanded(false);
                  }}
                  className={`mt-0.5 font-mono tabular-nums text-sm font-semibold cursor-pointer ${
                    bankingAlertsCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {bankingAlertsCount} due
                </button>
              </div>
            </div>

            {/* Clean Divider + Full Module Jump Links */}
            <div className="pt-2.5 border-t border-[var(--app-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[...PRIMARY_SHORTCUTS, ...SECONDARY_SHORTCUTS].map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.route;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => {
                        onNavigate(item.route);
                        setExpanded(false);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 opacity-80" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              {emailDisplay && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Signed in: {emailDisplay}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
