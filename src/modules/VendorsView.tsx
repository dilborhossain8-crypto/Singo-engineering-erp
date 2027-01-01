import React, { useMemo, useState } from 'react';
import { Database } from 'lucide-react';
import { ErpDataState, UserProfile } from '../lib/types';
import { loadSampleVendorData } from '../lib/erpService';
import { formatINR } from '../lib/format';
import { getExpiryAlertMeta } from '../lib/vendorCalculations';
import { btnPrimaryClass, cardClass } from '../components/Field';
import { VendorOnboardingTab } from './vendors/VendorOnboardingTab';
import { VendorRfqWoTab } from './vendors/VendorRfqWoTab';
import { VendorBillingTab } from './vendors/VendorBillingTab';
import { VendorFinanceRatingsTab } from './vendors/VendorFinanceRatingsTab';
import { VendorBlueprintTab } from './vendors/VendorBlueprintTab';

type VendorTab = 'onboarding' | 'rfq-wo' | 'billing' | 'finance-ratings' | 'portal-blueprint';

interface VendorsViewProps {
  data: ErpDataState;
  uid: string;
  profile: UserProfile;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
}

export function VendorsView({ data, uid, profile, isAdmin, onRefresh }: VendorsViewProps) {
  const isExternalPortal = profile.role === 'Vendor Portal';
  const [tab, setTab] = useState<VendorTab>(isExternalPortal ? 'portal-blueprint' : 'onboarding');
  const [seeding, setSeeding] = useState(false);

  const canApproveProcurement =
    isAdmin || ['Director', 'Head Office Approver', 'Procurement Manager', 'Project Manager'].includes(profile.role);
  const canApproveFinance =
    isAdmin ||
    ['Director', 'Head Office Approver', 'Accountant', 'Finance / Accounts', 'Project Manager', 'Billing Engineer', 'Auditor'].includes(profile.role);

  // Vendor 360° KPIs
  const kpis = useMemo(() => {
    const activeWos = data.vendorWorkOrders.filter(
      (w) => !['Closed', 'Rejected'].includes(w.status)
    );
    const activeWoValue = activeWos.reduce((s, w) => s + (w.totalValue || 0), 0);

    const pendingBills = data.vendorBills.filter(
      (b) => b.paymentStatus === 'Pending Approval' || b.paymentStatus === 'Approved (AP)' || b.paymentStatus === 'Partially Paid'
    );
    const apOutstanding = pendingBills.reduce(
      (s, b) => s + Math.max(0, (b.netPayable || 0) - (b.paidAmount || 0)),
      0
    );

    const retentionHeld = data.vendorBills
      .filter((b) => b.paymentStatus !== 'Rejected')
      .reduce((s, b) => {
        const ret = b.retentionAmount || 0;
        const pcHeld = b.retentionReleasePcStatus === 'Released' ? 0 : ret * 0.5;
        const dlpHeld = b.retentionReleaseDlpStatus === 'Released' ? 0 : ret * 0.5;
        return s + pcHeld + dlpHeld;
      }, 0);

    const expiringDocsCount = data.vendorDocuments.filter((d) => {
      if (d.status === 'Released') return false;
      const meta = getExpiryAlertMeta(d.expiryDate);
      return ['expired', '7d', '15d', '30d'].includes(meta.level);
    }).length;

    const ratedVendors = data.vendors.filter((v) => (v.ratingCount || 0) > 0);
    const avgScore =
      ratedVendors.length > 0
        ? Math.round(
            ratedVendors.reduce((s, v) => s + (v.ratingScore || 0), 0) / ratedVendors.length
          )
        : 0;
    const flaggedCount = data.vendors.filter(
      (v) => v.flaggedForReview || v.onboardingStage === 'Blacklisted'
    ).length;

    return {
      activeWoCount: activeWos.length,
      activeWoValue,
      pendingBillCount: pendingBills.length,
      apOutstanding,
      retentionHeld,
      expiringDocsCount,
      avgScore,
      ratedCount: ratedVendors.length,
      flaggedCount,
    };
  }, [data.vendorWorkOrders, data.vendorBills, data.vendorDocuments, data.vendors]);

  const handleLoadSample = async () => {
    setSeeding(true);
    try {
      await loadSampleVendorData(uid);
      await onRefresh();
    } finally {
      setSeeding(false);
    }
  };

  const isEmpty =
    data.vendors.length === 0 &&
    data.vendorWorkOrders.length === 0 &&
    data.vendorBills.length === 0;

  return (
    <div className="space-y-6">
      {isEmpty && !data.loading && (
        <div className={`${cardClass} p-5 flex flex-col md:flex-row md:items-center justify-between gap-4`}>
          <div className="space-y-1 max-w-2xl">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Vendor &amp; Subcontractor Management Workspace Ready
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Load a realistic Indian EPC vendor sample set (TMT Steel Supplier, Piling Subcontractor, Crane Rental with 6/14/26-day WC/BG expiry alerts, Subcontract WO + VO, RA Bill with deductions, 3-Way Match Invoice, and Weighted Ratings), or onboard your first vendor manually.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSample}
            disabled={seeding}
            className={btnPrimaryClass}
          >
            <Database className="w-4 h-4" />
            {seeding ? 'Loading vendor data…' : 'Load sample vendor data'}
          </button>
        </div>
      )}

      {/* Vendor 360° KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Work Orders</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {kpis.activeWoCount}
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
            {formatINR(kpis.activeWoValue, true)} committed
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Bills &amp; AP</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {formatINR(kpis.apOutstanding, true)}
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
            {kpis.pendingBillCount} open bills
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Retention Held</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
            {formatINR(kpis.retentionHeld, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">50% PC / 50% Post-DLP</div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Expiring Compliance</div>
          <div
            className={`mt-1.5 text-xl font-bold font-mono tabular-nums ${
              kpis.expiringDocsCount > 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {kpis.expiringDocsCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">WC/CAR/BG within 30d</div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Avg Vendor Score</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
            {kpis.ratedCount > 0 ? `${kpis.avgScore}/100` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {kpis.flaggedCount > 0 ? `${kpis.flaggedCount} flagged / blacklisted` : `${data.vendors.length} total vendors`}
          </div>
        </div>
      </div>

      {/* Sub-Module Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto w-fit max-w-full">
        {(
          [
            { id: 'onboarding', label: 'Onboarding & Vault' },
            { id: 'rfq-wo', label: 'RFQ & Work Orders' },
            { id: 'billing', label: 'MB, RA Billing & 3-Way Match' },
            { id: 'finance-ratings', label: 'Retention, AP & Ratings' },
            { id: 'portal-blueprint', label: 'Vendor Portal & Blueprint' },
          ] as { id: VendorTab; label: string }[]
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === item.id
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'onboarding' && (
        <VendorOnboardingTab
          data={data}
          uid={uid}
          profile={profile}
          canApproveProcurement={canApproveProcurement}
          canApproveFinance={canApproveFinance}
          isAdmin={isAdmin}
          onRefresh={onRefresh}
        />
      )}
      {tab === 'rfq-wo' && (
        <VendorRfqWoTab
          data={data}
          uid={uid}
          profile={profile}
          isAdmin={isAdmin}
          onRefresh={onRefresh}
        />
      )}
      {tab === 'billing' && (
        <VendorBillingTab
          data={data}
          uid={uid}
          profile={profile}
          canApproveFinance={canApproveFinance}
          isAdmin={isAdmin}
          onRefresh={onRefresh}
        />
      )}
      {tab === 'finance-ratings' && (
        <VendorFinanceRatingsTab
          data={data}
          uid={uid}
          profile={profile}
          canApproveFinance={canApproveFinance}
          onRefresh={onRefresh}
        />
      )}
      {tab === 'portal-blueprint' && <VendorBlueprintTab data={data} />}
    </div>
  );
}
