import React, { useState } from 'react';
import {
  Archive,
  Banknote,
  Building2,
  Calculator,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FilePenLine,
  FileSignature,
  FileText,
  FolderArchive,
  Gavel,
  Handshake,
  LayoutDashboard,
  Landmark,
  Package,
  ReceiptText,
  Scale,
  ShoppingCart,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { RouteId } from '../lib/types';

export const LOGO_URL = '/assets/aistudio/20540d03-83bf-4ce6-ae1f-9ecb7ec45938_beaa713a.jpeg';

export interface NavItem {
  id: RouteId;
  code?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'records', label: 'Letters & All Records', icon: Archive, group: 'Overview' },
  { id: 'documents', label: 'Documents Store', icon: FolderArchive, group: 'Overview' },
  { id: 'admin', code: 'A', label: 'Admin & Masters', icon: Building2, group: 'Enterprise Setup' },
  { id: 'tenders', code: 'B', label: 'Tendering & BG', icon: Gavel, group: 'Pre-Construction' },
  { id: 'contracts', code: 'C', label: 'Contracts & WOs', icon: FileSignature, group: 'Pre-Construction' },
  { id: 'vendors', code: 'N', label: 'Vendors & Subcontractors', icon: Handshake, group: 'Execution' },
  { id: 'planning', code: 'D', label: 'Planning & DPR', icon: CalendarRange, group: 'Execution' },
  { id: 'procurement', code: 'E', label: 'Procurement & WB', icon: ShoppingCart, group: 'Execution' },
  { id: 'inventory', code: 'F', label: 'Store & Inventory', icon: Package, group: 'Execution' },
  { id: 'fleet', code: 'G', label: 'Plant & Fleet', icon: Truck, group: 'Resources' },
  { id: 'payroll', code: 'H', label: 'Labor & Payroll', icon: Users, group: 'Resources' },
  { id: 'billing', code: 'I', label: 'e-MB & RA Billing', icon: Calculator, group: 'Commercial' },
  { id: 'sales-gst', code: 'S', label: 'Sales & GST Billing', icon: ReceiptText, group: 'Commercial' },
  { id: 'banking', code: 'T', label: 'Banking & Loans', icon: Banknote, group: 'Commercial' },
  { id: 'qaqc', code: 'J', label: 'QA/QC & Safety', icon: ClipboardCheck, group: 'Commercial' },
  { id: 'finance', code: 'K', label: 'Finance, P&L & Assets', icon: Landmark, group: 'Commercial' },
  { id: 'letters', code: 'M', label: 'Letters & Letterhead', icon: FilePenLine, group: 'Commercial' },
  { id: 'dlp', code: 'L', label: 'Handover & DLP', icon: FileText, group: 'Closure' },
  { id: 'gov-private', label: 'Gov vs. Private Logic', icon: Scale, group: 'Closure' },
];

const GROUPS = [
  'Overview',
  'Enterprise Setup',
  'Pre-Construction',
  'Execution',
  'Resources',
  'Commercial',
  'Closure',
];

interface SidebarProps {
  active: RouteId;
  onSelect: (id: RouteId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  pendingApprovals: number;
  totalRecords: number;
  lettersCount: number;
  docsCount?: number;
  expiringDocsCount?: number;
  gstBillsCount?: number;
  bankingAlertsCount?: number;
}

export function Sidebar({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
  pendingApprovals,
  totalRecords,
  lettersCount,
  docsCount = 0,
  expiringDocsCount = 0,
  gstBillsCount = 0,
  bankingAlertsCount = 0,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);

  const renderNav = (isCompact: boolean, isFloatingDesktop: boolean) => (
    <div
      className={`erp-rail-shell flex flex-col h-full text-[var(--rail-text)] select-none overflow-hidden ${
        isFloatingDesktop
          ? 'rounded-2xl border border-[var(--rail-border)]'
          : 'border-r border-[var(--rail-border)]'
      }`}
    >
      {/* Brand Lockup Header */}
      <div
        className={`h-16 flex items-center justify-between gap-2 border-b border-[var(--rail-border)] shrink-0 ${
          isCompact ? 'px-3 justify-center' : 'px-4'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            onSelect('dashboard');
            onCloseMobile();
          }}
          className={`flex items-center gap-2.5 min-w-0 text-left cursor-pointer group ${
            isCompact ? 'justify-center' : ''
          }`}
          title="Singo Engineering ERP"
        >
          <img
            src={LOGO_URL}
            alt="Singo Engineering"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-xl object-cover shrink-0 ring-1 ring-[var(--rail-border)] transition-transform duration-200 group-hover:scale-105"
          />
          {!isCompact && (
            <div className="min-w-0">
              <div className="font-display text-sm font-bold tracking-tight text-[var(--rail-text-strong)] truncate">
                Singo Engineering
              </div>
              <div className="text-[11px] text-[var(--rail-muted)] truncate">
                EPC ERP Suite
              </div>
            </div>
          )}
        </button>

        {!isCompact && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            className="hidden lg:inline-flex p-1.5 rounded-xl text-[var(--rail-muted)] hover:text-[var(--rail-text-strong)] hover:bg-[var(--rail-hover)] transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-xl text-[var(--rail-muted)] hover:text-[var(--rail-text-strong)] hover:bg-[var(--rail-hover)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Expand toggle when collapsed */}
      {isCompact && (
        <div className="hidden lg:flex justify-center py-2 border-b border-[var(--rail-border)]">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="p-1.5 rounded-xl text-[var(--rail-muted)] hover:text-[var(--rail-text-strong)] hover:bg-[var(--rail-hover)] transition-colors cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Sections */}
      <nav className={`flex-1 overflow-y-auto py-3 space-y-4 ${isCompact ? 'px-2' : 'px-3'}`}>
        {GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((i) => i.group === group);
          return (
            <div key={group} className="space-y-0.5">
              {!isCompact && (
                <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-tight text-[var(--rail-muted)]">
                  {group}
                </div>
              )}
              {items.map((item) => {
                const Icon = item.icon;
                const isActive = active === item.id;
                const trailing =
                  item.id === 'admin' && pendingApprovals > 0
                    ? String(pendingApprovals)
                    : item.id === 'documents' && expiringDocsCount > 0
                    ? `${expiringDocsCount} exp`
                    : item.id === 'documents' && docsCount > 0
                    ? String(docsCount)
                    : item.id === 'records' && totalRecords > 0
                    ? String(totalRecords)
                    : item.id === 'letters' && lettersCount > 0
                    ? String(lettersCount)
                    : item.id === 'sales-gst' && gstBillsCount > 0
                    ? String(gstBillsCount)
                    : item.id === 'banking' && bankingAlertsCount > 0
                    ? `${bankingAlertsCount} due`
                    : item.code || '';

                return (
                  <button
                    key={item.id}
                    type="button"
                    title={isCompact ? item.label : undefined}
                    onClick={() => {
                      onSelect(item.id);
                      onCloseMobile();
                    }}
                    className={`group w-full flex items-center ${
                      isCompact ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-2.5 py-2'
                    } rounded-xl text-[13px] transition-all duration-150 active:scale-[0.985] cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[var(--rail-active-bg)] text-[var(--rail-active-text)] font-semibold'
                        : 'text-[var(--rail-text)] hover:bg-[var(--rail-hover)] hover:text-[var(--rail-text-strong)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                          isActive
                            ? 'opacity-100'
                            : 'opacity-65 group-hover:opacity-100 group-hover:translate-x-0.5'
                        }`}
                      />
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCompact && trailing && (
                      <span
                        className={`text-[11px] font-mono shrink-0 tabular-nums ${
                          isActive
                            ? 'text-[var(--rail-active-text)] font-semibold'
                            : item.id === 'documents' && expiringDocsCount > 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : item.id === 'banking' && bankingAlertsCount > 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : item.id === 'admin' && pendingApprovals > 0
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-[var(--rail-muted)]'
                        }`}
                      >
                        {trailing}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Quiet Corporate Footer */}
      {!isCompact && (
        <div className="px-4 py-3 border-t border-[var(--rail-border)] text-[11px] text-[var(--rail-muted)] flex items-center justify-between gap-2">
          <span className="truncate">CIN · U45201AS2018PTC</span>
          <span className="font-mono tabular-nums shrink-0">{totalRecords} rec</span>
        </div>
      )}
    </div>
  );

  return (
    <>
      <aside
        className={`no-print hidden lg:block shrink-0 h-screen sticky top-0 p-3 pr-0 transition-[width] duration-200 ease-out ${
          collapsed ? 'w-[82px]' : 'w-[268px]'
        }`}
      >
        {renderNav(collapsed, true)}
      </aside>

      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden flex">
          <div className="erp-drawer-enter w-72 max-w-[85vw] h-full shadow-2xl">
            {renderNav(false, false)}
          </div>
          <div
            className="erp-backdrop-enter flex-1 bg-slate-950/60 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
        </div>
      )}
    </>
  );
}
