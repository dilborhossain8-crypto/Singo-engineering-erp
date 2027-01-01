import React, { useEffect, useRef, useState } from 'react';
import { Archive, Check, FolderArchive, KeyRound, LogOut, Menu, Moon, Palette, Pin, PinOff, Sun } from 'lucide-react';
import { LOGO_URL, NAV_ITEMS } from './Sidebar';
import { AppThemeId, RouteId, SectorFilter, UserProfile } from '../lib/types';

export const APP_THEMES: {
  id: AppThemeId;
  label: string;
  swatch: string;
  railSwatch: string;
  desc: string;
}[] = [
  { id: 'electric', label: 'Electric Cobalt', swatch: '#2563eb', railSwatch: '#eef4ff', desc: 'Crisp modern cobalt' },
  { id: 'violet', label: 'Studio Iris', swatch: '#6d28d9', railSwatch: '#f3efff', desc: 'Linear-inspired indigo' },
  { id: 'emerald', label: 'Mint Slate', swatch: '#059669', railSwatch: '#ecfdf5', desc: 'Clean fintech emerald' },
  { id: 'rose', label: 'Singo Coral', swatch: '#e11d48', railSwatch: '#fff1f3', desc: 'Modern Singo ruby' },
  { id: 'carbon', label: 'Pure Carbon', swatch: '#18181b', railSwatch: '#f4f4f5', desc: 'Minimalist monochrome' },
];

interface TopBarProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  sectorFilter: SectorFilter;
  onSectorFilter: (f: SectorFilter) => void;
  darkMode: boolean;
  onToggleDark: (e: React.MouseEvent<HTMLButtonElement>) => void;
  appTheme: AppThemeId;
  onChangeAppTheme: (theme: AppThemeId, e?: React.MouseEvent<HTMLButtonElement>) => void;
  onOpenMobileMenu: () => void;
  profile: UserProfile;
  selectedCompany: string;
  onChangeCompany?: (code: string) => void;
  companyOptions?: string[];
  financialYear: string;
  onChangeFinancialYear?: (fy: string) => void;
  onOpenChangePassword?: () => void;
  onSignOut: () => void;
  pinned?: boolean;
  onTogglePin?: () => void;
}

const FY_OPTIONS = ['FY 2026–27', 'FY 2025–26', 'FY 2024–25', 'FY 2023–24'];

export function TopBar({
  activeRoute,
  onNavigate,
  sectorFilter,
  onSectorFilter,
  darkMode,
  onToggleDark,
  appTheme,
  onChangeAppTheme,
  onOpenMobileMenu,
  profile,
  selectedCompany,
  onChangeCompany,
  companyOptions = ['SEIPL-HQ'],
  financialYear,
  onChangeFinancialYear,
  onOpenChangePassword,
  onSignOut,
  pinned = true,
  onTogglePin,
}: TopBarProps) {
  const current = NAV_ITEMS.find((i) => i.id === activeRoute);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 6);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [themeMenuOpen]);

  return (
    <div
      className={`no-print px-3 sm:px-4 lg:px-6 pt-2.5 pb-1 transition-all duration-200 ${
        pinned
          ? 'sticky top-0 z-30 bg-[var(--app-bg)]/88 backdrop-blur-xl'
          : 'relative z-20'
      }`}
    >
      <header
        className={`erp-modern-card h-12 sm:h-14 rounded-2xl bg-[var(--glass-surface)] backdrop-blur-2xl border px-3.5 lg:px-5 flex items-center justify-between gap-4 transition-all duration-200 ${
          pinned && scrolled
            ? 'border-[var(--accent)]/25 shadow-[0_10px_28px_-14px_rgba(15,23,42,0.22)] dark:shadow-[0_12px_32px_-12px_rgba(0,0,0,0.75)]'
            : 'border-[var(--app-border)]'
        }`}
      >
      {/* Left: Mobile Menu + Brand Mark + Active Route Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open menu"
          className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="lg:hidden inline-flex items-center gap-2 shrink-0 cursor-pointer"
          title="Singo Engineering ERP"
        >
          <img
            src={LOGO_URL}
            alt="Singo Engineering"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded-lg object-cover ring-1 ring-[var(--app-border)]"
          />
        </button>

        <div key={activeRoute} className="erp-panel-reveal min-w-0 flex items-center gap-2 text-sm">
          <span className="hidden sm:inline text-xs font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
            {current?.group || 'Overview'}
          </span>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
          <h1 className="font-display text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            {current?.code ? `${current.code}. ` : ''}
            {current?.label || 'Dashboard'}
          </h1>
        </div>

        {/* Active Entity & Financial Year Context */}
        <div className="hidden 2xl:flex items-center gap-1.5 pl-3 ml-1 border-l border-[var(--app-border)] text-xs text-slate-500 dark:text-slate-400">
          {onChangeCompany ? (
            <select
              aria-label="Active company entity"
              value={selectedCompany}
              onChange={(e) => onChangeCompany(e.target.value)}
              className="bg-transparent font-mono text-xs text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
            >
              {companyOptions.map((c) => (
                <option key={c} value={c} className="bg-[var(--app-surface)] text-slate-900 dark:text-slate-100">
                  {c}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-mono whitespace-nowrap">{selectedCompany}</span>
          )}
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            ·
          </span>
          {onChangeFinancialYear ? (
            <select
              aria-label="Active financial year"
              value={financialYear}
              onChange={(e) => onChangeFinancialYear(e.target.value)}
              className="bg-transparent font-mono text-xs text-slate-700 dark:text-slate-300 focus:outline-none cursor-pointer"
            >
              {FY_OPTIONS.map((fy) => (
                <option key={fy} value={fy} className="bg-[var(--app-surface)] text-slate-900 dark:text-slate-100">
                  {fy}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-mono whitespace-nowrap">{financialYear}</span>
          )}
        </div>
      </div>

      {/* Right: Sector Filter, Quick Jumps, Theme & Profile */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="hidden md:flex items-center gap-0.5 p-1 bg-[var(--app-surface-muted)] border border-[var(--app-border)] rounded-xl"
          role="tablist"
          aria-label="Sector filter"
        >
          {(['ALL', 'GOV', 'PRIVATE'] as SectorFilter[]).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={sectorFilter === s}
              onClick={() => onSectorFilter(s)}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 cursor-pointer ${
                sectorFilter === s
                  ? 'bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {s === 'ALL' ? 'All Projects' : s === 'GOV' ? 'Government' : 'Private'}
            </button>
          ))}
        </div>

        {/* Direct Jump to Documents Store */}
        {activeRoute !== 'documents' && (
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            title="Open Documents Store"
            className="hidden xl:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            <span>Documents</span>
          </button>
        )}

        {/* Direct Jump to All Records & Letters Register */}
        {activeRoute !== 'records' && (
          <button
            type="button"
            onClick={() => onNavigate('records')}
            title="Open Letters Register & All ERP Records"
            className="hidden lg:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-[0.97] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Register</span>
          </button>
        )}

        {/* App Theme Palette Switcher */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeMenuOpen((o) => !o)}
            aria-label="Change app theme palette"
            title="Change app theme"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-[var(--accent)] active:scale-95 transition-all duration-150 cursor-pointer"
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 ring-1 ring-black/15 dark:ring-white/20"
              style={{
                backgroundColor:
                  APP_THEMES.find((t) => t.id === appTheme)?.swatch || '#2563eb',
              }}
            />
            <Palette className="w-3.5 h-3.5" />
          </button>

          {themeMenuOpen && (
            <div className="erp-modal-enter absolute right-0 mt-2 w-64 rounded-2xl border border-[var(--app-border)] bg-[var(--app-surface)] shadow-xl p-1.5 z-50">
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                App Theme Palette
              </div>
              {APP_THEMES.map((t) => {
                const active = t.id === appTheme;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={(e) => {
                      onChangeAppTheme(t.id, e);
                      setThemeMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-slate-900 dark:text-slate-100'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span className="relative flex items-center shrink-0">
                        <span
                          className="w-4 h-4 rounded-full ring-1 ring-black/10 dark:ring-white/20"
                          style={{ backgroundColor: t.swatch }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full -ml-1.5 ring-2 ring-[var(--app-surface)]"
                          style={{ backgroundColor: t.railSwatch }}
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{t.label}</span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {t.desc}
                        </span>
                      </span>
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {onTogglePin && (
          <button
            type="button"
            onClick={onTogglePin}
            aria-pressed={pinned}
            aria-label={pinned ? 'Unpin header' : 'Pin header to top'}
            title={pinned ? 'Header pinned — click to unpin' : 'Header unpinned — click to pin'}
            className={`w-8 h-8 inline-flex items-center justify-center rounded-xl border transition-all duration-150 active:scale-90 cursor-pointer ${
              pinned
                ? 'border-[var(--accent)]/35 bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]'
                : 'border-[var(--app-border)] bg-[var(--app-surface)] text-slate-500 dark:text-slate-400 hover:border-[var(--accent)] hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
          </button>
        )}

        <button
          type="button"
          onClick={(e) => onToggleDark(e)}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="relative w-8 h-8 inline-flex items-center justify-center rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-500 dark:text-slate-400 hover:border-[var(--accent)] hover:text-slate-900 dark:hover:text-slate-100 active:scale-90 transition-all duration-150 cursor-pointer"
        >
          <Sun
            className={`w-4 h-4 absolute transition-all duration-300 ${
              darkMode
                ? 'rotate-0 scale-100 opacity-100'
                : 'rotate-90 scale-0 opacity-0'
            }`}
          />
          <Moon
            className={`w-4 h-4 absolute transition-all duration-300 ${
              darkMode
                ? '-rotate-90 scale-0 opacity-0'
                : 'rotate-0 scale-100 opacity-100'
            }`}
          />
        </button>

        <div className="hidden sm:flex items-center gap-2.5 pl-2.5 border-l border-[var(--app-border)]">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent-soft)] dark:bg-[var(--accent-soft-dark)] text-[var(--accent-text)] dark:text-[var(--accent-text-dark)] font-display font-bold text-xs flex items-center justify-center shrink-0">
            {(profile.displayName || 'U')
              .split(' ')
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase()}
          </div>
          <div className="text-right min-w-0 hidden md:block">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[130px]">
              {profile.displayName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {profile.role}
            </div>
          </div>
          {onOpenChangePassword && (
            <button
              type="button"
              onClick={onOpenChangePassword}
              aria-label="Change my password"
              title="Change my password"
              className="p-2 rounded-xl text-slate-500 hover:text-[var(--accent)] dark:text-slate-400 dark:hover:text-[var(--accent-text-dark)] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="p-2 rounded-xl text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
    </div>
  );
}
