import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronUp,
  Clock,
  FilePenLine,
  FolderArchive,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { ErpDataState, RouteId } from '../lib/types';
import { computeExpiryAlert } from '../lib/docFileStore';
import { computeCcRenewalAlert, computeTermLoanEmiAlert } from '../lib/loanCalculations';
import { daysUntil, formatINR } from '../lib/format';

export type NotificationTone = 'success' | 'error' | 'warning' | 'info';

export interface LiveNotificationItem {
  id: string;
  message: string;
  title?: string;
  tone: NotificationTone;
  timestamp: string;
  durationMs: number;
  actionLabel?: string;
  onAction?: () => void;
}

interface WorkspaceAlertItem {
  id: string;
  group: 'expiry' | 'approvals' | 'system';
  severity: 'critical' | 'warning' | 'info';
  label: string;
  title: string;
  meta: string;
  route?: RouteId;
  letterId?: string;
  isError?: boolean;
}

interface NotificationFooterDockProps {
  data: ErpDataState;
  toasts: LiveNotificationItem[];
  activityLog: LiveNotificationItem[];
  onDismissToast: (id: string) => void;
  onClearActivity: () => void;
  onNavigate: (route: RouteId) => void;
  onOpenLetter: (letterId: string) => void;
  onRetryData: () => void;
}

type FilterTab = 'all' | 'expiry' | 'approvals' | 'activity';

function toneMeta(tone: NotificationTone) {
  switch (tone) {
    case 'error':
      return {
        label: 'Alert',
        icon: XCircle,
        iconClass: 'text-rose-600 dark:text-rose-400',
        barClass: 'bg-rose-500',
        borderClass: 'border-rose-200 dark:border-rose-900/80',
      };
    case 'warning':
      return {
        label: 'Notice',
        icon: AlertTriangle,
        iconClass: 'text-amber-600 dark:text-amber-400',
        barClass: 'bg-amber-500',
        borderClass: 'border-amber-200 dark:border-amber-900/80',
      };
    case 'info':
      return {
        label: 'Update',
        icon: Info,
        iconClass: 'text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]',
        barClass: 'bg-[var(--accent)]',
        borderClass: 'border-[var(--app-border)]',
      };
    default:
      return {
        label: 'Done',
        icon: CheckCircle2,
        iconClass: 'text-emerald-600 dark:text-emerald-400',
        barClass: 'bg-emerald-500',
        borderClass: 'border-[var(--app-border)]',
      };
  }
}

export function NotificationFooterDock({
  data,
  toasts,
  activityLog,
  onDismissToast,
  onClearActivity,
  onNavigate,
  onOpenLetter,
  onRetryData,
}: NotificationFooterDockProps) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false);
    };
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [panelOpen]);

  const workspaceAlerts = useMemo<WorkspaceAlertItem[]>(() => {
    const items: WorkspaceAlertItem[] = [];

    if (data.error) {
      items.push({
        id: `sys-err-${data.error.slice(0, 32)}`,
        group: 'system',
        severity: 'critical',
        label: 'Sync Error',
        title: 'Workspace data failed to load',
        meta: data.error,
        isError: true,
      });
    }

    // 1. Enlistment & Document expiry alerts
    data.documents
      .filter((d) => d.status !== 'Archived' && d.expiryDate)
      .map((d) => ({ doc: d, alert: computeExpiryAlert(d.expiryDate, d.alertDaysBefore) }))
      .filter(({ alert }) =>
        alert.level === 'expired' ||
        alert.level === 'critical' ||
        alert.level === 'soon' ||
        alert.level === 'watch'
      )
      .sort((a, b) => (a.alert.daysLeft ?? 9999) - (b.alert.daysLeft ?? 9999))
      .forEach(({ doc, alert }, idx) => {
        items.push({
          id: `doc-exp-${doc.id || idx}`,
          group: 'expiry',
          severity: alert.level === 'expired' || alert.level === 'critical' ? 'critical' : 'warning',
          label: doc.vaultType === 'Enlistment' ? 'Enlistment Expiry' : 'Document Expiry',
          title: doc.title,
          meta: `${alert.label} · ${doc.enlistmentDepartment || doc.issuingAuthority || doc.financialYear || doc.category} · ${doc.expiryDate}`,
          route: 'documents',
        });
      });

    // 2. Tender Bank Guarantee expiries
    data.tenders.forEach((t, idx) => {
      const days = daysUntil(t.bgExpiry);
      if (days !== null && days <= 90) {
        items.push({
          id: `bg-exp-${t.id || idx}`,
          group: 'expiry',
          severity: days <= 30 ? 'critical' : 'warning',
          label: `${t.bgType || 'BG'} Expiry`,
          title: `${t.tenderNo} · ${t.title}`,
          meta: `${days < 0 ? 'Expired' : `${days} days left`} · Exp ${t.bgExpiry}`,
          route: 'tenders',
        });
      }
    });

    // 2b. CC / Overdraft Loan Renewal Alerts
    data.ccLoans
      .filter((c) => c.status !== 'Closed')
      .map((c) => ({ cc: c, alert: computeCcRenewalAlert(c) }))
      .filter(
        ({ alert }) =>
          alert.level === 'expired' || alert.level === 'critical' || alert.level === 'soon'
      )
      .sort((a, b) => (a.alert.daysLeft ?? 9999) - (b.alert.daysLeft ?? 9999))
      .forEach(({ cc, alert }, idx) => {
        items.push({
          id: `cc-ren-${cc.id || idx}`,
          group: 'expiry',
          severity: alert.level === 'expired' || alert.level === 'critical' ? 'critical' : 'warning',
          label: `${cc.facilityType} Renewal`,
          title: `${cc.bankName} · ${cc.accountNo}`,
          meta: `${alert.label} · Due ${cc.renewalDueDate} · Utilized ${formatINR(cc.utilizedAmount)}`,
          route: 'banking',
        });
      });

    // 2c. Term Loan EMI Overdue / Due Soon Alerts
    data.termLoans
      .filter((l) => l.status === 'Active' && l.nextEmiDate)
      .map((l) => ({ loan: l, alert: computeTermLoanEmiAlert(l) }))
      .filter(({ alert }) => alert.isOverdue || alert.isDueSoon)
      .sort((a, b) => (a.alert.daysLeft ?? 9999) - (b.alert.daysLeft ?? 9999))
      .forEach(({ loan, alert }, idx) => {
        items.push({
          id: `emi-due-${loan.id || idx}`,
          group: 'expiry',
          severity: alert.isOverdue ? 'critical' : 'warning',
          label: 'Term Loan EMI',
          title: `${loan.lenderName} · ${loan.loanAccountNo}`,
          meta: `${alert.label} · EMI ${formatINR(loan.emiAmount)} · Due ${loan.nextEmiDate}`,
          route: 'banking',
        });
      });

    // 3. Pending letter approvals (HO / Dilbor Hossain)
    data.letters
      .filter((l) => l.hoStatus === 'Pending')
      .slice(0, 8)
      .forEach((l, idx) => {
        items.push({
          id: `ltr-pending-${l.id || idx}`,
          group: 'approvals',
          severity: 'info',
          label: 'Letter Approval',
          title: l.customTitle || l.subject,
          meta: `${l.refNo} · ${l.letterDate} · Pending HO / Dilbor`,
          route: 'letters',
          letterId: l.id,
        });
      });

    // 4. Pending HO Maker-Checker approvals
    data.approvals
      .filter((a) => a.stage === 'Maker' || a.stage === 'Checker')
      .slice(0, 8)
      .forEach((a, idx) => {
        items.push({
          id: `apr-pending-${a.id || idx}`,
          group: 'approvals',
          severity: 'warning',
          label: 'HO Queue',
          title: a.title,
          meta: `${a.docType} · ${a.refNo} · Stage: ${a.stage}`,
          route: 'admin',
        });
      });

    // 5. Flagged operations / QA-QC / weighbridge alerts
    data.operations
      .filter((o) => o.status === 'Flagged')
      .slice(0, 6)
      .forEach((o, idx) => {
        const targetRoute: RouteId =
          o.module === 'procurement'
            ? 'procurement'
            : o.module === 'inventory'
            ? 'inventory'
            : 'qaqc';
        items.push({
          id: `op-flag-${o.id || idx}`,
          group: 'system',
          severity: 'critical',
          label: 'Flagged Alert',
          title: `${o.subType}: ${o.title}`,
          meta: `${o.refNo} · ${o.projectCode || 'Site'}`,
          route: targetRoute,
        });
      });

    return items.filter((item) => !dismissedIds.includes(item.id));
  }, [
    data.error,
    data.documents,
    data.tenders,
    data.ccLoans,
    data.termLoans,
    data.letters,
    data.approvals,
    data.operations,
    dismissedIds,
  ]);

  const unreadAlertsCount = useMemo(
    () => workspaceAlerts.filter((a) => !readIds.includes(a.id)).length,
    [workspaceAlerts, readIds]
  );

  const criticalCount = useMemo(
    () => workspaceAlerts.filter((a) => a.severity === 'critical' && !readIds.includes(a.id)).length,
    [workspaceAlerts, readIds]
  );

  const expiryCount = useMemo(
    () => workspaceAlerts.filter((a) => a.group === 'expiry').length,
    [workspaceAlerts]
  );

  const approvalCount = useMemo(
    () => workspaceAlerts.filter((a) => a.group === 'approvals').length,
    [workspaceAlerts]
  );

  const filteredAlerts = useMemo(() => {
    if (activeTab === 'expiry') return workspaceAlerts.filter((a) => a.group === 'expiry');
    if (activeTab === 'approvals') return workspaceAlerts.filter((a) => a.group === 'approvals');
    if (activeTab === 'activity') return [];
    return workspaceAlerts;
  }, [workspaceAlerts, activeTab]);

  const handleMarkAllRead = () => {
    setReadIds(workspaceAlerts.map((a) => a.id));
  };

  const handleAlertClick = (item: WorkspaceAlertItem) => {
    setReadIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setPanelOpen(false);
    if (item.isError) {
      onRetryData();
    } else if (item.letterId) {
      onOpenLetter(item.letterId);
    } else if (item.route) {
      onNavigate(item.route);
    }
  };

  const handleDismissAlert = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  return (
    <div
      ref={containerRef}
      className="no-print fixed bottom-3.5 right-4 lg:right-7 z-50 flex flex-col items-end gap-2.5 pointer-events-none max-w-[calc(100vw-2rem)]"
    >
      {/* 1. Live Action Toast Notifications Stack (Right-Side Footer) */}
      {toasts.length > 0 && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Recent notifications"
          className="flex flex-col items-end gap-2 w-[340px] sm:w-[376px] max-w-full pointer-events-none"
        >
          {toasts.slice(-4).map((t) => {
            const meta = toneMeta(t.tone);
            const Icon = meta.icon;
            return (
              <div
                key={t.id}
                role={t.tone === 'error' ? 'alert' : 'status'}
                className={`erp-notif-enter pointer-events-auto relative w-full overflow-hidden rounded-2xl border ${meta.borderClass} bg-[var(--app-surface)]/95 backdrop-blur-md shadow-xl`}
              >
                <div className="px-3.5 py-3 flex items-start gap-2.5">
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${meta.iconClass}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span className={meta.iconClass}>{t.title || meta.label}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-normal">{t.timestamp}</span>
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 leading-relaxed break-words">
                      {t.message}
                    </p>
                    {t.actionLabel && t.onAction && (
                      <button
                        type="button"
                        onClick={() => {
                          t.onAction?.();
                          onDismissToast(t.id);
                        }}
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] hover:underline cursor-pointer"
                      >
                        {t.actionLabel}
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissToast(t.id)}
                    aria-label="Dismiss notification"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="h-[2px] w-full bg-[var(--app-border)]/60 overflow-hidden">
                  <div
                    className={`erp-notif-timer h-full ${meta.barClass}`}
                    style={{ '--notif-duration': `${t.durationMs}ms` } as React.CSSProperties}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Expandable Right-Side Footer Notification Center Drawer */}
      {panelOpen && (
        <section
          aria-label="Notification center"
          className="erp-notif-popover pointer-events-auto w-[360px] sm:w-[410px] max-w-[calc(100vw-2rem)] max-h-[68vh] flex flex-col rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/70 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Notifications
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {workspaceAlerts.length} active alerts · {activityLog.length} recent updates
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {unreadAlertsCount > 0 && activeTab !== 'activity' && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  Mark read
                </button>
              )}
              {activeTab === 'activity' && activityLog.length > 0 && (
                <button
                  type="button"
                  onClick={onClearActivity}
                  className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Clear log
                </button>
              )}
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                aria-label="Close notifications"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Filter Tabs */}
          <div
            role="tablist"
            aria-label="Notification filter"
            className="px-3 py-2 border-b border-[var(--app-border)] bg-[var(--app-surface)] flex items-center gap-1 overflow-x-auto"
          >
            {(
              [
                { id: 'all', label: 'All', count: workspaceAlerts.length },
                { id: 'expiry', label: 'Expiry', count: expiryCount },
                { id: 'approvals', label: 'Approvals', count: approvalCount },
                { id: 'activity', label: 'Activity', count: activityLog.length },
              ] as { id: FilterTab; label: string; count: number }[]
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)] font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-[var(--app-surface-muted)] hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'opacity-85' : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* List Body */}
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--app-border)]/70">
            {activeTab === 'activity' ? (
              activityLog.length === 0 ? (
                <div className="px-5 py-10 text-center space-y-1">
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    No recent activity yet
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Saves, uploads, approvals, and system updates will appear here.
                  </p>
                </div>
              ) : (
                activityLog.map((entry) => {
                  const meta = toneMeta(entry.tone);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={entry.id}
                      className="px-4 py-3 flex items-start gap-2.5 hover:bg-[var(--app-surface-muted)]/70 transition-colors"
                    >
                      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${meta.iconClass}`} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${meta.iconClass}`}>
                            {entry.title || meta.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{entry.timestamp}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-900 dark:text-slate-100 leading-relaxed break-words">
                          {entry.message}
                        </p>
                      </div>
                    </div>
                  );
                })
              )
            ) : filteredAlerts.length === 0 ? (
              <div className="px-5 py-10 text-center space-y-1">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  All clear
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  No pending alerts in this category right now.
                </p>
              </div>
            ) : (
              filteredAlerts.map((item) => {
                const isRead = readIds.includes(item.id);
                const Icon = item.isError
                  ? RefreshCw
                  : item.group === 'expiry'
                  ? FolderArchive
                  : item.letterId
                  ? FilePenLine
                  : item.group === 'approvals'
                  ? Clock
                  : ShieldAlert;
                const toneColor =
                  item.severity === 'critical'
                    ? 'text-rose-600 dark:text-rose-400'
                    : item.severity === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]';

                return (
                  <div
                    key={item.id}
                    onClick={() => handleAlertClick(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleAlertClick(item);
                      }
                    }}
                    className={`group px-4 py-3 flex items-start gap-2.5 hover:bg-[var(--app-surface-muted)] transition-colors cursor-pointer ${
                      isRead ? 'opacity-65' : ''
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${toneColor}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11px]">
                        <span className={`font-semibold ${toneColor}`}>{item.label}</span>
                        {!isRead && (
                          <>
                            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">Unread</span>
                          </>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {item.meta}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                      {!item.isError && (
                        <button
                          type="button"
                          onClick={(e) => handleDismissAlert(item.id, e)}
                          aria-label={`Dismiss ${item.title}`}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      {/* 3. Right-Side Footer Notification Anchor Button */}
      <button
        type="button"
        onClick={() => setPanelOpen((o) => !o)}
        aria-expanded={panelOpen}
        aria-label={`Notifications (${unreadAlertsCount} unread)`}
        className={`pointer-events-auto h-9 px-3 inline-flex items-center gap-2 rounded-xl border transition-all duration-200 active:scale-[0.97] shadow-md backdrop-blur-md cursor-pointer ${
          panelOpen
            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)]'
            : criticalCount > 0
            ? 'border-rose-300 dark:border-rose-800 bg-[var(--app-surface)]/95 text-slate-900 dark:text-slate-100 hover:border-rose-400 dark:hover:border-rose-700'
            : 'border-[var(--app-border)] bg-[var(--app-surface)]/95 text-slate-800 dark:text-slate-100 hover:border-[var(--accent-ring)]'
        }`}
      >
        <Bell className="w-4 h-4 shrink-0" />
        <span className="text-xs font-semibold whitespace-nowrap">Notifications</span>
        {unreadAlertsCount > 0 && (
          <span
            className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
              panelOpen
                ? 'text-[var(--accent-contrast)]'
                : criticalCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
            }`}
          >
            {unreadAlertsCount}
          </span>
        )}
        <ChevronUp
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
            panelOpen ? 'rotate-180 opacity-90' : 'opacity-60'
          }`}
        />
      </button>
    </div>
  );
}
