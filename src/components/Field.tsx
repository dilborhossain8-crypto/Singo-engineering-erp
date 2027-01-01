import React from 'react';

interface FieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}

export function Field({ label, required, hint, children, className = '' }: FieldProps) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <span className="flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
        <span>
          {label}
          {required && <span className="text-rose-600 ml-0.5">*</span>}
        </span>
        {hint && <span className="font-normal text-slate-400 dark:text-slate-500">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

export const inputClass =
  'w-full px-3.5 py-2 text-sm rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] focus:border-[var(--accent)] transition-all duration-150';

export const selectClass = inputClass;
export const textareaClass = inputClass;

export const btnPrimaryClass =
  'inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-b from-[var(--accent)] to-[var(--accent-deep)] text-[var(--accent-contrast)] shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_6px_16px_-8px_var(--accent-glow)] hover:brightness-105 hover:-translate-y-[1px] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_12px_24px_-10px_var(--accent-glow)] active:translate-y-0 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:active:scale-100 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer';

export const btnSecondaryClass =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-medium rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-700 dark:text-slate-200 hover:border-[var(--accent-ring)] hover:bg-[var(--app-surface-muted)] hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] disabled:opacity-50 disabled:hover:translate-y-0 disabled:active:scale-100 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer';

export const cardClass =
  'erp-modern-card bg-[var(--app-surface)] border border-[var(--app-border)] rounded-2xl transition-colors duration-200';
