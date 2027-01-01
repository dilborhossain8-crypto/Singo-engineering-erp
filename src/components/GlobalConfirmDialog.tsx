import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ActiveGuardDialog,
  resolveCurrentConfirm,
  subscribeGuardDialog,
} from '../lib/actionGuard';

export function GlobalConfirmDialog() {
  const [dialog, setDialog] = useState<ActiveGuardDialog | null>(null);
  const [lockingClick, setLockingClick] = useState(false);

  useEffect(() => {
    return subscribeGuardDialog((next) => {
      setDialog(next);
      setLockingClick(false);
    });
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        resolveCurrentConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog]);

  if (!dialog) return null;

  const handleResolve = (confirmed: boolean) => {
    if (lockingClick) return;
    setLockingClick(true);
    resolveCurrentConfirm(confirmed);
  };

  if (dialog.kind === 'duplicate') {
    const { payload } = dialog;
    return createPortal(
      <div
        className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="erp-duplicate-title"
      >
        <div className="w-full max-w-md rounded-2xl border border-rose-300 dark:border-rose-800 bg-[var(--app-surface)] shadow-2xl overflow-hidden">
          <div className="h-1.5 w-full bg-rose-600" />
          <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Ban className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h2
                  id="erp-duplicate-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-white"
                >
                  {payload.title || 'Duplicate Entry Not Accepted'}
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {payload.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleResolve(false)}
                aria-label="Close duplicate warning"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/30 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{payload.fieldLabel}</span>
                <span className="font-mono font-semibold text-rose-700 dark:text-rose-300 break-all text-right">
                  {payload.duplicateValue}
                </span>
              </div>
              {payload.existingSummary && (
                <div className="pt-2 border-t border-rose-200/70 dark:border-rose-900/60 text-[11px] text-rose-800 dark:text-rose-200">
                  Existing record: <span className="font-medium">{payload.existingSummary}</span>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                autoFocus
                onClick={() => handleResolve(false)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs cursor-pointer"
              >
                Close &amp; Edit Entry
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  const { request } = dialog;
  const tone = request.tone || 'default';
  const details = (request.details || []).filter((d) => d.value && d.value.trim() !== '');

  const accentBar =
    tone === 'danger'
      ? 'bg-rose-600'
      : tone === 'approve'
      ? 'bg-emerald-600'
      : 'bg-[var(--accent)]';

  const iconBox =
    tone === 'danger'
      ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400'
      : tone === 'approve'
      ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400'
      : 'bg-[var(--accent-soft)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]';

  const confirmBtnClass =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : tone === 'approve'
      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
      : 'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-contrast)]';

  return createPortal(
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="erp-confirm-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-2xl overflow-hidden">
        <div className={`h-1.5 w-full ${accentBar}`} />
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBox}`}>
              {tone === 'danger' ? (
                <ShieldAlert className="w-5 h-5" />
              ) : tone === 'approve' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                Action Confirmation Required
              </div>
              <h2
                id="erp-confirm-title"
                className="font-display text-base font-bold text-slate-900 dark:text-white mt-0.5"
              >
                {request.title}
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {request.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleResolve(false)}
              aria-label="Cancel action"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {details.length > 0 && (
            <div className="p-3.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-muted)]/60 space-y-1.5 text-xs">
              {details.map((row, idx) => (
                <div key={`${row.label}-${idx}`} className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400 shrink-0">{row.label}</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 text-right break-words">
                    {row.value}
                  </span>
                </div>
              ))}
            </div>
          )}

          {tone === 'danger' && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Please verify carefully — this action cannot be undone.</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--app-border)]">
            <button
              type="button"
              onClick={() => handleResolve(false)}
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-muted)] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {request.cancelLabel || 'Cancel'}
            </button>
            <button
              type="button"
              autoFocus
              disabled={lockingClick}
              onClick={() => handleResolve(true)}
              className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl shadow-xs disabled:opacity-60 cursor-pointer ${confirmBtnClass}`}
            >
              {request.confirmLabel || 'Confirm & Proceed'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
