import React, { useEffect, useState } from 'react';
import { Pin, PinOff } from 'lucide-react';
import { LOGO_URL } from './Sidebar';
import { RouteId } from '../lib/types';

interface AppFooterProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  selectedCompany: string;
  financialYear: string;
  totalRecords: number;
  pinned?: boolean;
  onTogglePin?: () => void;
}

const FOOTER_LINKS: { id: RouteId; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'finance', label: 'P&L & Assets' },
  { id: 'banking', label: 'Banking & Loans' },
  { id: 'sales-gst', label: 'Sales & GST' },
  { id: 'documents', label: 'Documents' },
  { id: 'records', label: 'Records' },
  { id: 'admin', label: 'Admin' },
];

export function AppFooter({
  activeRoute,
  onNavigate,
  selectedCompany,
  financialYear,
  totalRecords,
  pinned = true,
  onTogglePin,
}: AppFooterProps) {
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  useEffect(() => {
    const checkScroll = () => {
      const remaining =
        document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
      setHasMoreBelow(remaining > 8);
    };
    checkScroll();
    window.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
    };
  }, [activeRoute, totalRecords]);

  return (
    <footer
      className={`no-print px-3 sm:px-4 lg:px-6 pt-1.5 pb-2.5 mt-auto transition-all duration-200 ${
        pinned
          ? 'sticky bottom-0 z-20 bg-[var(--app-bg)]/88 backdrop-blur-xl'
          : 'relative z-10'
      }`}
    >
      <div
        className={`erp-modern-card max-w-[1440px] mx-auto min-h-[44px] rounded-2xl border bg-[var(--glass-surface)] backdrop-blur-2xl px-3.5 lg:px-5 py-2 flex items-center justify-between gap-3 pr-36 sm:pr-44 transition-all duration-200 ${
          pinned && hasMoreBelow
            ? 'border-[var(--accent)]/20 shadow-[0_-10px_28px_-16px_rgba(15,23,42,0.22)] dark:shadow-[0_-12px_32px_-14px_rgba(0,0,0,0.8)]'
            : 'border-[var(--app-border)]'
        }`}
      >
        {/* Left: Corporate Brand & Quiet Legal Metadata */}
        <div className="flex items-center gap-x-2.5 min-w-0 text-xs text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-2 text-slate-900 dark:text-slate-100 font-display font-semibold hover:text-[var(--accent)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <img
              src={LOGO_URL}
              alt="Singo Engineering"
              referrerPolicy="no-referrer"
              className="w-5 h-5 rounded-md object-cover ring-1 ring-[var(--app-border)] shrink-0"
            />
            <span className="truncate">Singo Engineering ERP</span>
          </button>
          <span aria-hidden="true" className="hidden sm:inline text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="hidden sm:inline whitespace-nowrap">
            © {new Date().getFullYear()} SEIPL · Guwahati
          </span>
          <span aria-hidden="true" className="hidden md:inline text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="hidden md:inline font-mono text-[11px] tabular-nums whitespace-nowrap">
            {selectedCompany} / {financialYear}
          </span>
          <span aria-hidden="true" className="hidden 2xl:inline text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="hidden 2xl:inline font-mono text-[11px] tabular-nums whitespace-nowrap">
            {totalRecords.toLocaleString('en-IN')} records
          </span>
        </div>

        {/* Center/Right: Clean Functional Quick Links + Pin Toggle */}
        <div className="flex items-center gap-3 shrink-0">
          <nav
            aria-label="Footer navigation"
            className="hidden xl:flex items-center gap-x-3.5 text-xs"
          >
            {FOOTER_LINKS.map((link) => {
              const active = activeRoute === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => onNavigate(link.id)}
                  className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'font-semibold text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              aria-pressed={pinned}
              aria-label={pinned ? 'Unpin footer' : 'Pin footer to bottom'}
              title={pinned ? 'Footer pinned — click to unpin' : 'Footer unpinned — click to pin'}
              className={`h-7 px-2 inline-flex items-center gap-1 rounded-lg border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer ${
                pinned
                  ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                  : 'border-[var(--app-border)] bg-[var(--app-surface)] text-slate-500 dark:text-slate-400 hover:border-[var(--accent)] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {pinned ? (
                <Pin className="w-3 h-3 shrink-0" />
              ) : (
                <PinOff className="w-3 h-3 shrink-0" />
              )}
              <span className="hidden sm:inline">{pinned ? 'Pinned' : 'Pin'}</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
