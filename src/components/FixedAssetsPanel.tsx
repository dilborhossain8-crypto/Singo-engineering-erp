import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileDown,
  Paperclip,
  Plus,
  Search,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  ErpDataState,
  FixedAssetAreaUnit,
  FixedAssetCategory,
  FixedAssetOwnership,
  FixedAssetRecord,
  HoStatus,
} from '../lib/types';
import { computeFixedAssetValuation } from '../lib/woPnlAnalytics';
import {
  deleteFixedAsset,
  saveFixedAsset,
  updateFixedAssetHoStatus,
} from '../lib/erpService';
import { getLocalDocFile, saveLocalDocFile } from '../lib/docFileStore';
import { exportToCsv, formatDate, formatINR, todayIso } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import { isActionCancelledError, isDuplicateEntryError } from '../lib/actionGuard';
import { NotificationTone } from './NotificationFooterDock';
import { Modal } from './Modal';
import {
  btnPrimaryClass,
  btnSecondaryClass,
  cardClass,
  Field,
  inputClass,
  selectClass,
  textareaClass,
} from './Field';

interface FixedAssetsPanelProps {
  data: ErpDataState;
  uid: string;
  makerName: string;
  canHoApprove: boolean;
  isAdmin: boolean;
  onRefresh: () => Promise<void>;
  onToast?: (
    message: string,
    tone?: NotificationTone,
    options?: { title?: string; durationMs?: number }
  ) => void;
}

const ASSET_CATEGORIES: FixedAssetCategory[] = [
  'Land',
  'Building',
  'Land & Building',
  'Plant & Machinery',
  'Heavy Vehicle',
  'Site Camp / Shed',
  'Office & IT Equipment',
  'Furniture & Fixtures',
];

const OWNERSHIP_STATUSES: FixedAssetOwnership[] = [
  'Owned',
  'Mortgaged / Pledged',
  'Leased',
  'Under Construction',
  'Disposed',
];

const AREA_UNITS: FixedAssetAreaUnit[] = [
  'Sq.Ft',
  'Sq.M',
  'Bigha',
  'Katha',
  'Acre',
  'Hectare',
  'Nos',
];

const DEFAULT_DEP_RATE: Record<FixedAssetCategory, number> = {
  Land: 0,
  Building: 5,
  'Land & Building': 2.5,
  'Plant & Machinery': 15,
  'Heavy Vehicle': 15,
  'Site Camp / Shed': 10,
  'Office & IT Equipment': 20,
  'Furniture & Fixtures': 10,
};

const CODE_PREFIX: Record<FixedAssetCategory, string> = {
  Land: 'FA-LND-',
  Building: 'FA-BLD-',
  'Land & Building': 'FA-LNB-',
  'Plant & Machinery': 'FA-PM-',
  'Heavy Vehicle': 'FA-VEH-',
  'Site Camp / Shed': 'FA-CMP-',
  'Office & IT Equipment': 'FA-OFC-',
  'Furniture & Fixtures': 'FA-FRN-',
};

function suggestAssetCode(category: FixedAssetCategory, existing: FixedAssetRecord[]): string {
  const prefix = CODE_PREFIX[category] || 'FA-';
  let maxSeq = 0;
  existing.forEach((a) => {
    if (a.assetCode && a.assetCode.toUpperCase().startsWith(prefix)) {
      const n = parseInt(a.assetCode.slice(prefix.length), 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

interface AssetFormState {
  assetCode: string;
  assetCategory: FixedAssetCategory;
  assetName: string;
  companyCode: string;
  projectId: string;
  location: string;
  registrationNo: string;
  plotOrKhataNo: string;
  areaQuantity: string;
  areaUnit: FixedAssetAreaUnit;
  sellerOrVendor: string;
  purchaseDate: string;
  purchaseCost: string;
  stampAndRegCost: string;
  currentMarketValue: string;
  depreciationRatePa: string;
  ownershipStatus: FixedAssetOwnership;
  mortgageOrLoanRef: string;
  insurancePolicyNo: string;
  insuranceExpiry: string;
  deedFileName: string;
  deedMimeType: string;
  deedLocalKey: string;
  deedUrl: string;
  notes: string;
}

type CategoryTab = 'ALL' | 'REAL_ESTATE' | FixedAssetCategory;

export function FixedAssetsPanel({
  data,
  uid,
  makerName,
  canHoApprove,
  isAdmin,
  onRefresh,
  onToast,
}: FixedAssetsPanelProps) {
  const [catTab, setCatTab] = useState<CategoryTab>('ALL');
  const [ownershipFilter, setOwnershipFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deedFile, setDeedFile] = useState<File | null>(null);

  const [previewDoc, setPreviewDoc] = useState<{
    name: string;
    url: string;
    mimeType: string;
  } | null>(null);

  const [form, setForm] = useState<AssetFormState>(() => ({
    assetCode: suggestAssetCode('Land', data.fixedAssets),
    assetCategory: 'Land',
    assetName: '',
    companyCode: data.companies[0]?.code || 'SEIPL-HQ',
    projectId: '',
    location: '',
    registrationNo: '',
    plotOrKhataNo: '',
    areaQuantity: '',
    areaUnit: 'Sq.Ft',
    sellerOrVendor: '',
    purchaseDate: todayIso(),
    purchaseCost: '',
    stampAndRegCost: '0',
    currentMarketValue: '',
    depreciationRatePa: '0',
    ownershipStatus: 'Owned',
    mortgageOrLoanRef: '',
    insurancePolicyNo: '',
    insuranceExpiry: '',
    deedFileName: '',
    deedMimeType: '',
    deedLocalKey: '',
    deedUrl: '',
    notes: '',
  }));

  const openCreateModal = (initialCategory: FixedAssetCategory = 'Land') => {
    setEditingId(null);
    setDeedFile(null);
    setFormError(null);
    setForm({
      assetCode: suggestAssetCode(initialCategory, data.fixedAssets),
      assetCategory: initialCategory,
      assetName: '',
      companyCode: data.companies[0]?.code || 'SEIPL-HQ',
      projectId: '',
      location: '',
      registrationNo: '',
      plotOrKhataNo: '',
      areaQuantity: '',
      areaUnit: initialCategory === 'Land' ? 'Bigha' : 'Sq.Ft',
      sellerOrVendor: '',
      purchaseDate: todayIso(),
      purchaseCost: '',
      stampAndRegCost: '0',
      currentMarketValue: '',
      depreciationRatePa: String(DEFAULT_DEP_RATE[initialCategory]),
      ownershipStatus: 'Owned',
      mortgageOrLoanRef: '',
      insurancePolicyNo: '',
      insuranceExpiry: '',
      deedFileName: '',
      deedMimeType: '',
      deedLocalKey: '',
      deedUrl: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (rec: FixedAssetRecord) => {
    setEditingId(rec.id || null);
    setDeedFile(null);
    setFormError(null);
    setForm({
      assetCode: rec.assetCode,
      assetCategory: rec.assetCategory,
      assetName: rec.assetName,
      companyCode: rec.companyCode || '',
      projectId: rec.projectId || '',
      location: rec.location,
      registrationNo: rec.registrationNo || '',
      plotOrKhataNo: rec.plotOrKhataNo || '',
      areaQuantity: rec.areaQuantity ? String(rec.areaQuantity) : '',
      areaUnit: rec.areaUnit || 'Sq.Ft',
      sellerOrVendor: rec.sellerOrVendor || '',
      purchaseDate: rec.purchaseDate,
      purchaseCost: String(rec.purchaseCost ?? 0),
      stampAndRegCost: String(rec.stampAndRegCost ?? 0),
      currentMarketValue: String(rec.currentMarketValue ?? 0),
      depreciationRatePa: String(rec.depreciationRatePa ?? 0),
      ownershipStatus: rec.ownershipStatus,
      mortgageOrLoanRef: rec.mortgageOrLoanRef || '',
      insurancePolicyNo: rec.insurancePolicyNo || '',
      insuranceExpiry: rec.insuranceExpiry || '',
      deedFileName: rec.deedFileName || '',
      deedMimeType: rec.deedMimeType || '',
      deedLocalKey: rec.deedLocalKey || '',
      deedUrl: rec.deedUrl || '',
      notes: rec.notes || '',
    });
    setModalOpen(true);
  };

  const assetsWithVal = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...data.fixedAssets]
      .filter((a) => {
        if (catTab === 'REAL_ESTATE') {
          if (!['Land', 'Building', 'Land & Building'].includes(a.assetCategory)) return false;
        } else if (catTab !== 'ALL' && a.assetCategory !== catTab) {
          return false;
        }
        if (ownershipFilter !== 'ALL' && a.ownershipStatus !== ownershipFilter) return false;
        if (!q) return true;
        return (
          a.assetCode.toLowerCase().includes(q) ||
          a.assetName.toLowerCase().includes(q) ||
          a.assetCategory.toLowerCase().includes(q) ||
          a.location.toLowerCase().includes(q) ||
          (a.registrationNo || '').toLowerCase().includes(q) ||
          (a.plotOrKhataNo || '').toLowerCase().includes(q) ||
          (a.companyCode || '').toLowerCase().includes(q)
        );
      })
      .map((asset) => ({
        asset,
        val: computeFixedAssetValuation(asset),
      }))
      .sort((a, b) => (b.asset.purchaseDate || '').localeCompare(a.asset.purchaseDate || ''));
  }, [data.fixedAssets, catTab, ownershipFilter, search]);

  const kpis = useMemo(() => {
    const active = assetsWithVal.filter((r) => r.asset.ownershipStatus !== 'Disposed');
    const grossCost = active.reduce((s, r) => s + r.val.totalAcquisitionCost, 0);
    const marketValue = active.reduce((s, r) => s + r.val.currentMarketValue, 0);
    const netBookValue = active.reduce((s, r) => s + r.val.netBookValue, 0);
    const landBuildings = active
      .filter((r) => ['Land', 'Building', 'Land & Building'].includes(r.asset.assetCategory))
      .reduce((s, r) => s + r.val.currentMarketValue, 0);
    const mortgagedCount = active.filter(
      (r) => r.asset.ownershipStatus === 'Mortgaged / Pledged'
    ).length;
    const gain = marketValue - grossCost;
    const gainPct = grossCost > 0 ? (gain / grossCost) * 100 : 0;
    return { grossCost, marketValue, netBookValue, landBuildings, mortgagedCount, gain, gainPct };
  }, [assetsWithVal]);

  const previewFormValuation = useMemo(() => {
    const pCost = Math.max(0, Number(form.purchaseCost) || 0);
    const sCost = Math.max(0, Number(form.stampAndRegCost) || 0);
    const totalAcq = Number((pCost + sCost).toFixed(2));
    const marketVal =
      form.currentMarketValue.trim() === ''
        ? totalAcq
        : Math.max(0, Number(form.currentMarketValue) || 0);
    const depRate =
      form.assetCategory === 'Land'
        ? 0
        : Math.min(100, Math.max(0, Number(form.depreciationRatePa) || 0));
    return computeFixedAssetValuation({
      ownerId: uid,
      workspaceId: 'singo-india',
      assetCode: form.assetCode || 'PREVIEW',
      assetCategory: form.assetCategory,
      assetName: form.assetName || 'Preview',
      location: form.location || 'Site',
      purchaseDate: form.purchaseDate || todayIso(),
      purchaseCost: pCost,
      stampAndRegCost: sCost,
      totalAcquisitionCost: totalAcq,
      currentMarketValue: marketVal,
      depreciationRatePa: depRate,
      ownershipStatus: form.ownershipStatus,
      hoStatus: 'Pending',
      createdByName: makerName,
    });
  }, [form, uid, makerName]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!form.assetCode.trim() || !form.assetName.trim() || !form.location.trim()) {
      setFormError('Asset code, name, and location are required.');
      return;
    }
    const purchaseCost = Math.max(0, Number(form.purchaseCost) || 0);
    const stampCost = Math.max(0, Number(form.stampAndRegCost) || 0);
    const totalAcq = Number((purchaseCost + stampCost).toFixed(2));
    if (totalAcq <= 0) {
      setFormError('Purchase / acquisition cost must be greater than zero.');
      return;
    }
    const marketVal =
      form.currentMarketValue.trim() === ''
        ? totalAcq
        : Math.max(0, Number(form.currentMarketValue) || 0);
    const depRate =
      form.assetCategory === 'Land'
        ? 0
        : Math.min(100, Math.max(0, Number(form.depreciationRatePa) || 0));
    const linkedProject = form.projectId
      ? data.projects.find((p) => p.id === form.projectId)
      : undefined;

    setSaving(true);
    try {
      let deedLocalKey = form.deedLocalKey;
      let deedFileName = form.deedFileName;
      let deedMimeType = form.deedMimeType;

      if (deedFile) {
        const key = `asset_deed_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await saveLocalDocFile(key, deedFile);
        deedLocalKey = key;
        deedFileName = deedFile.name;
        deedMimeType = deedFile.type || 'application/octet-stream';
      }

      await saveFixedAsset(
        uid,
        makerName,
        {
          assetCode: form.assetCode.trim(),
          assetCategory: form.assetCategory,
          assetName: form.assetName.trim(),
          companyCode: form.companyCode.trim() || undefined,
          projectId: linkedProject?.id,
          projectCode: linkedProject?.projectCode,
          location: form.location.trim(),
          registrationNo: form.registrationNo.trim() || undefined,
          plotOrKhataNo: form.plotOrKhataNo.trim() || undefined,
          areaQuantity: form.areaQuantity ? Number(form.areaQuantity) : undefined,
          areaUnit: form.areaQuantity ? form.areaUnit : undefined,
          sellerOrVendor: form.sellerOrVendor.trim() || undefined,
          purchaseDate: form.purchaseDate || todayIso(),
          purchaseCost,
          stampAndRegCost: stampCost,
          totalAcquisitionCost: totalAcq,
          currentMarketValue: marketVal,
          depreciationRatePa: depRate,
          ownershipStatus: form.ownershipStatus,
          mortgageOrLoanRef: form.mortgageOrLoanRef.trim() || undefined,
          insurancePolicyNo: form.insurancePolicyNo.trim() || undefined,
          insuranceExpiry: form.insuranceExpiry.trim() || undefined,
          deedFileName: deedFileName || undefined,
          deedMimeType: deedMimeType || undefined,
          deedLocalKey: deedLocalKey || undefined,
          deedUrl: form.deedUrl.trim() || undefined,
          createdByName: makerName,
          notes: form.notes.trim() || undefined,
        },
        editingId || undefined
      );

      setModalOpen(false);
      await onRefresh();
      onToast?.(
        `${form.assetCode.trim()} — ${form.assetName.trim()} saved to Fixed Assets Register.`,
        'success',
        { title: editingId ? 'Fixed Asset Updated' : 'Fixed Asset Registered' }
      );
    } catch (err) {
      if (isActionCancelledError(err)) return;
      if (isDuplicateEntryError(err)) {
        setFormError(err.message);
        return;
      }
      setFormError(err instanceof Error ? err.message : 'Failed to save fixed asset.');
    } finally {
      setSaving(false);
    }
  };

  const handleHoDecision = async (rec: FixedAssetRecord, hoStatus: HoStatus) => {
    if (!rec.id) return;
    try {
      await updateFixedAssetHoStatus(rec.id, hoStatus);
      await onRefresh();
      onToast?.(
        `${rec.assetCode} (${rec.assetName}) marked ${hoStatus}.`,
        hoStatus === 'Approved' ? 'success' : 'warning',
        { title: `Fixed Asset ${hoStatus}` }
      );
    } catch (err) {
      if (isActionCancelledError(err)) return;
      onToast?.(
        err instanceof Error ? err.message : 'Unable to update HO status.',
        'error',
        { title: 'Action Failed' }
      );
    }
  };

  const handleDelete = async (rec: FixedAssetRecord) => {
    if (!rec.id) return;
    try {
      await deleteFixedAsset(rec.id);
      await onRefresh();
      onToast?.(`${rec.assetCode} removed from register.`, 'info', {
        title: 'Fixed Asset Deleted',
      });
    } catch (err) {
      if (isActionCancelledError(err)) return;
      onToast?.(
        err instanceof Error ? err.message : 'Unable to delete fixed asset.',
        'error',
        { title: 'Delete Failed' }
      );
    }
  };

  const handlePreviewDeed = async (rec: FixedAssetRecord) => {
    if (rec.deedLocalKey) {
      const stored = await getLocalDocFile(rec.deedLocalKey);
      if (stored) {
        const url = URL.createObjectURL(stored.blob);
        setPreviewDoc({
          name: stored.name || rec.deedFileName || 'Asset Deed',
          url,
          mimeType: stored.type || rec.deedMimeType || 'application/pdf',
        });
        return;
      }
    }
    if (rec.deedUrl) {
      setPreviewDoc({
        name: rec.deedFileName || 'Deed Document',
        url: rec.deedUrl,
        mimeType: rec.deedMimeType || 'application/pdf',
      });
      return;
    }
    onToast?.(
      'This deed was uploaded on another device or has no file attached.',
      'warning',
      { title: 'Document Not Available Locally' }
    );
  };

  const handleExportCsv = () => {
    exportToCsv(
      'singo-fixed-assets-register',
      assetsWithVal.map(({ asset, val }) => ({
        'Asset Code': asset.assetCode,
        Category: asset.assetCategory,
        'Asset Name': asset.assetName,
        Company: asset.companyCode || '',
        'Linked WO': asset.projectCode || '',
        Location: asset.location,
        'Registration / Deed No': asset.registrationNo || '',
        'Plot / Patta / Khata No': asset.plotOrKhataNo || '',
        Area: asset.areaQuantity ? `${asset.areaQuantity} ${asset.areaUnit || ''}` : '',
        'Purchase Date': asset.purchaseDate,
        'Purchase Cost (INR)': asset.purchaseCost,
        'Stamp & Reg Cost (INR)': asset.stampAndRegCost,
        'Total Acquisition Cost (INR)': val.totalAcquisitionCost,
        'Dep Rate (% p.a.)': asset.depreciationRatePa,
        'Net Book Value (INR)': val.netBookValue,
        'Current Market Value (INR)': val.currentMarketValue,
        'Market Gain / Loss (INR)': val.appreciationAmount,
        'Ownership Status': asset.ownershipStatus,
        'Mortgage / Loan Ref': asset.mortgageOrLoanRef || '',
        'HO Status': asset.hoStatus,
      }))
    );
  };

  const handleExportPdf = () => {
    exportTableToPdf({
      title: 'Fixed Assets Register (Land, Buildings & Capital Assets)',
      subtitle: `${assetsWithVal.length} asset(s) · Market Value: ${formatINR(kpis.marketValue)}`,
      exportName: 'singo-fixed-assets-register',
      landscape: true,
      meta: [
        { label: 'Gross Acquisition Value', value: formatINR(kpis.grossCost) },
        { label: 'Current Market Value', value: formatINR(kpis.marketValue) },
        { label: 'Net Book Value (WDV)', value: formatINR(kpis.netBookValue) },
        { label: 'Land & Buildings Value', value: formatINR(kpis.landBuildings) },
      ],
      columns: [
        { label: 'Asset Code' },
        { label: 'Category' },
        { label: 'Asset Name & Location' },
        { label: 'Deed / Plot & Area' },
        { label: 'Purchase Date' },
        { label: 'Acquisition Cost', align: 'right' },
        { label: 'Net Book Value', align: 'right' },
        { label: 'Market Value', align: 'right' },
        { label: 'Status' },
      ],
      rows: assetsWithVal.map(({ asset, val }) => [
        asset.assetCode,
        asset.assetCategory,
        `${asset.assetName} — ${asset.location}`,
        [
          asset.registrationNo ? `Deed: ${asset.registrationNo}` : '',
          asset.plotOrKhataNo ? `Plot: ${asset.plotOrKhataNo}` : '',
          asset.areaQuantity ? `${asset.areaQuantity} ${asset.areaUnit || ''}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || '—',
        formatDate(asset.purchaseDate),
        formatINR(val.totalAcquisitionCost),
        formatINR(val.netBookValue),
        formatINR(val.currentMarketValue),
        asset.ownershipStatus,
      ]),
    });
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Gross Acquisition Value
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(kpis.grossCost, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {assetsWithVal.length} registered asset{assetsWithVal.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Current Market Valuation
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatINR(kpis.marketValue, true)}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500">
            {kpis.gain >= 0 ? 'Appreciation: +' : 'Variance: '}
            {formatINR(kpis.gain, true)} ({kpis.gainPct >= 0 ? '+' : ''}
            {kpis.gainPct.toFixed(1)}%)
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Net Book Value (WDV)
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(kpis.netBookValue, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            After accumulated depreciation (0% on Land)
          </div>
        </div>

        <div className={`${cardClass} p-4`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Land &amp; Buildings Portfolio
            </span>
            <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatINR(kpis.landBuildings, true)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
            {kpis.mortgagedCount} mortgaged / pledged asset{kpis.mortgagedCount === 1 ? '' : 's'}
          </div>
        </div>
      </div>

      {/* Category Filter Strip + Table */}
      <div className={`${cardClass} overflow-hidden`}>
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-60 max-w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search asset, deed no, plot, city..."
                  className={`${inputClass} pl-8 py-1.5 text-xs`}
                />
              </div>

              <select
                value={ownershipFilter}
                onChange={(e) => setOwnershipFilter(e.target.value)}
                className={`${selectClass} w-auto py-1.5 text-xs`}
              >
                <option value="ALL">All Ownership Status</option>
                {OWNERSHIP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
              >
                <FileDown className="w-3.5 h-3.5" />
                Asset PDF
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('Land')}
                className={`${btnSecondaryClass} text-xs py-1.5 px-3`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Land
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('Building')}
                className={`${btnPrimaryClass} text-xs py-1.5 px-3`}
              >
                <Plus className="w-3.5 h-3.5" />
                Add Asset / Building
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {(
              [
                { id: 'ALL', label: 'All Assets' },
                { id: 'REAL_ESTATE', label: 'Land & Buildings' },
                { id: 'Land', label: 'Land' },
                { id: 'Building', label: 'Building' },
                { id: 'Land & Building', label: 'Land & Building' },
                { id: 'Plant & Machinery', label: 'Plant & Machinery' },
                { id: 'Heavy Vehicle', label: 'Vehicles' },
                { id: 'Site Camp / Shed', label: 'Site Camps' },
                { id: 'Office & IT Equipment', label: 'Office & IT' },
              ] as { id: CategoryTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  catTab === tab.id
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Asset Code &amp; Category</th>
                <th className="py-3 px-3">Asset Name &amp; Location</th>
                <th className="py-3 px-3">Deed / Plot &amp; Area</th>
                <th className="py-3 px-3 text-right">Acquisition Cost</th>
                <th className="py-3 px-3 text-right">Net Book Value</th>
                <th className="py-3 px-3 text-right">Market Valuation</th>
                <th className="py-3 px-3">Ownership &amp; HO</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {assetsWithVal.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No fixed assets recorded yet. Add corporate Land, Buildings, Plant &amp; Machinery, or Vehicles using the button above.
                  </td>
                </tr>
              ) : (
                assetsWithVal.map(({ asset, val }) => {
                  const canEdit = isAdmin || (asset.ownerId === uid && asset.hoStatus !== 'Approved');
                  return (
                    <tr
                      key={asset.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {asset.assetCode}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {asset.assetCategory}
                          {asset.companyCode ? ` · ${asset.companyCode}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {asset.assetName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                          {asset.location}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          Purchased {formatDate(asset.purchaseDate)}
                          {asset.projectCode ? ` · WO: ${asset.projectCode}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                          {asset.registrationNo ? `Deed: ${asset.registrationNo}` : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {[
                            asset.plotOrKhataNo ? `Plot/Patta: ${asset.plotOrKhataNo}` : '',
                            asset.areaQuantity
                              ? `${asset.areaQuantity.toLocaleString('en-IN')} ${asset.areaUnit || ''}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'No plot/area recorded'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatINR(val.totalAcquisitionCost, true)}
                        </div>
                        {asset.stampAndRegCost > 0 && (
                          <div className="text-[10px] text-slate-400">
                            Incl. Stamp {formatINR(asset.stampAndRegCost, true)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {formatINR(val.netBookValue, true)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Dep: {asset.depreciationRatePa}% p.a.
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(val.currentMarketValue, true)}
                        </div>
                        <div
                          className={`text-[10px] font-semibold ${
                            val.appreciationAmount >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {val.appreciationAmount >= 0 ? '+' : ''}
                          {val.appreciationPercent.toFixed(1)}% vs cost
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            asset.ownershipStatus === 'Owned'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : asset.ownershipStatus === 'Mortgaged / Pledged'
                              ? 'text-amber-700 dark:text-amber-400'
                              : asset.ownershipStatus === 'Disposed'
                              ? 'text-slate-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {asset.ownershipStatus}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          HO: {asset.hoStatus}
                          {asset.mortgageOrLoanRef ? ` · ${asset.mortgageOrLoanRef}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {(asset.deedLocalKey || asset.deedUrl) && (
                            <button
                              type="button"
                              onClick={() => handlePreviewDeed(asset)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title="View Sale Deed / Document"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canHoApprove && asset.hoStatus === 'Pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleHoDecision(asset, 'Approved')}
                                className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                                title="Approve Asset at HO"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleHoDecision(asset, 'Rejected')}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Reject Asset at HO"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(asset)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                title="Edit Asset"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(asset)}
                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="Delete Asset"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Fixed Asset Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId ? 'Edit Fixed Asset' : 'Register Fixed Asset (Land, Building & Capital Assets)'}
        subtitle="Record ownership details, registry / sale deed numbers, area, valuation, and depreciation."
        extraWide
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Field label="Asset Category" required>
              <select
                value={form.assetCategory}
                onChange={(e) => {
                  const cat = e.target.value as FixedAssetCategory;
                  setForm((f) => ({
                    ...f,
                    assetCategory: cat,
                    assetCode: editingId ? f.assetCode : suggestAssetCode(cat, data.fixedAssets),
                    depreciationRatePa: String(DEFAULT_DEP_RATE[cat]),
                    areaUnit: cat === 'Land' ? 'Bigha' : cat === 'Building' || cat === 'Land & Building' ? 'Sq.Ft' : 'Nos',
                  }));
                }}
                className={selectClass}
              >
                {ASSET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Asset Code" required hint="Unique code">
              <input
                type="text"
                value={form.assetCode}
                onChange={(e) => setForm((f) => ({ ...f, assetCode: e.target.value }))}
                className={`${inputClass} font-mono`}
                placeholder="FA-LND-001"
                required
              />
            </Field>

            <Field label="Owning Company Entity">
              <select
                value={form.companyCode}
                onChange={(e) => setForm((f) => ({ ...f, companyCode: e.target.value }))}
                className={selectClass}
              >
                <option value="SEIPL-HQ">SEIPL-HQ (Parent)</option>
                {data.companies.map((c) => (
                  <option key={c.id || c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Linked Work Order (Optional)">
              <select
                value={form.projectId}
                onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value }))}
                className={selectClass}
              >
                <option value="">Corporate / HO Asset (Unlinked)</option>
                {data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectCode} — {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Asset Name / Property Title" required>
              <input
                type="text"
                value={form.assetName}
                onChange={(e) => setForm((f) => ({ ...f, assetName: e.target.value }))}
                className={inputClass}
                placeholder="e.g. Guwahati Head Office Building / NH-27 Yard Plot"
                required
              />
            </Field>

            <Field label="Full Location / Address" required>
              <input
                type="text"
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                className={inputClass}
                placeholder="Plot, Mouza, District, State, PIN"
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Field label="Sale Deed / Registration No." hint="Duplicate-checked">
              <input
                type="text"
                value={form.registrationNo}
                onChange={(e) => setForm((f) => ({ ...f, registrationNo: e.target.value }))}
                className={inputClass}
                placeholder="e.g. DEED/2024/4812"
              />
            </Field>

            <Field label="Plot / Dag / Patta / Khata No.">
              <input
                type="text"
                value={form.plotOrKhataNo}
                onChange={(e) => setForm((f) => ({ ...f, plotOrKhataNo: e.target.value }))}
                className={inputClass}
                placeholder="e.g. Dag 412, Patta 89"
              />
            </Field>

            <Field label="Area / Built-up Qty">
              <div className="flex gap-2">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.areaQuantity}
                  onChange={(e) => setForm((f) => ({ ...f, areaQuantity: e.target.value }))}
                  className={`${inputClass} font-mono tabular-nums`}
                  placeholder="e.g. 4500"
                />
                <select
                  value={form.areaUnit}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, areaUnit: e.target.value as FixedAssetAreaUnit }))
                  }
                  className={`${selectClass} w-28 shrink-0`}
                >
                  {AREA_UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </Field>

            <Field label="Seller / Vendor / Authority">
              <input
                type="text"
                value={form.sellerOrVendor}
                onChange={(e) => setForm((f) => ({ ...f, sellerOrVendor: e.target.value }))}
                className={inputClass}
                placeholder="Previous owner or developer"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <Field label="Purchase / Acquisition Date" required>
              <input
                type="date"
                value={form.purchaseDate}
                onChange={(e) => setForm((f) => ({ ...f, purchaseDate: e.target.value }))}
                className={inputClass}
                required
              />
            </Field>

            <Field label="Purchase Price (₹)" required>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.purchaseCost}
                onChange={(e) => setForm((f) => ({ ...f, purchaseCost: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder="0.00"
                required
              />
            </Field>

            <Field label="Stamp Duty & Reg. (₹)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.stampAndRegCost}
                onChange={(e) => setForm((f) => ({ ...f, stampAndRegCost: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder="0.00"
              />
            </Field>

            <Field label="Current Market Value (₹)" hint="Defaults to total cost">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.currentMarketValue}
                onChange={(e) => setForm((f) => ({ ...f, currentMarketValue: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
                placeholder={String(previewFormValuation.totalAcquisitionCost || 0)}
              />
            </Field>

            <Field
              label="Depreciation (% p.a.)"
              hint={form.assetCategory === 'Land' ? '0% for Land' : 'WDV annual rate'}
            >
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={form.assetCategory === 'Land' ? '0' : form.depreciationRatePa}
                disabled={form.assetCategory === 'Land'}
                onChange={(e) => setForm((f) => ({ ...f, depreciationRatePa: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </Field>
          </div>

          {/* Live Valuation Preview Strip */}
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-500">Total Acquisition Cost</span>
              <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatINR(previewFormValuation.totalAcquisitionCost)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Accumulated Dep. ({previewFormValuation.elapsedYears}y)</span>
              <div className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                {formatINR(previewFormValuation.accumulatedDepreciation)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Net Book Value (WDV)</span>
              <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatINR(previewFormValuation.netBookValue)}
              </div>
            </div>
            <div>
              <span className="text-slate-500">Market Appreciation</span>
              <div
                className={`font-mono tabular-nums font-bold mt-0.5 ${
                  previewFormValuation.appreciationAmount >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {previewFormValuation.appreciationAmount >= 0 ? '+' : ''}
                {formatINR(previewFormValuation.appreciationAmount)} (
                {previewFormValuation.appreciationPercent.toFixed(1)}%)
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Field label="Ownership / Encumbrance Status" required>
              <select
                value={form.ownershipStatus}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    ownershipStatus: e.target.value as FixedAssetOwnership,
                  }))
                }
                className={selectClass}
              >
                {OWNERSHIP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Bank / Mortgage / Loan Ref">
              <input
                type="text"
                value={form.mortgageOrLoanRef}
                onChange={(e) => setForm((f) => ({ ...f, mortgageOrLoanRef: e.target.value }))}
                className={inputClass}
                placeholder="e.g. SBI CC Collateral / TL-01"
              />
            </Field>

            <Field label="Insurance Policy No.">
              <input
                type="text"
                value={form.insurancePolicyNo}
                onChange={(e) => setForm((f) => ({ ...f, insurancePolicyNo: e.target.value }))}
                className={inputClass}
                placeholder="Optional policy number"
              />
            </Field>

            <Field label="Insurance Expiry Date">
              <input
                type="date"
                value={form.insuranceExpiry}
                onChange={(e) => setForm((f) => ({ ...f, insuranceExpiry: e.target.value }))}
                className={inputClass}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Sale Deed / Registry / Valuation Report (PDF/Image)">
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-slate-400 cursor-pointer text-xs text-slate-600 dark:text-slate-300">
                <span className="truncate flex items-center gap-2">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  {deedFile
                    ? deedFile.name
                    : form.deedFileName || 'Upload Sale Deed / Patta / Valuation PDF...'}
                </span>
                <input
                  type="file"
                  accept=".pdf,image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setDeedFile(file);
                  }}
                />
              </label>
            </Field>

            <Field label="Notes / Legal & Mutation Remarks">
              <textarea
                rows={1}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className={textareaClass}
                placeholder="Mutation status, municipal holding no., boundary remarks..."
              />
            </Field>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className={btnSecondaryClass}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className={btnPrimaryClass}>
              {saving ? 'Saving...' : editingId ? 'Update Fixed Asset' : 'Register Fixed Asset'}
            </button>
          </div>
        </form>
      </Modal>

      {/* In-App Deed Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          if (previewDoc?.url.startsWith('blob:')) {
            URL.revokeObjectURL(previewDoc.url);
          }
          setPreviewDoc(null);
        }}
        title={previewDoc?.name || 'Asset Deed Preview'}
        wide
      >
        {previewDoc && (
          <div className="space-y-3">
            {previewDoc.mimeType.startsWith('image/') ? (
              <img
                src={previewDoc.url}
                alt={previewDoc.name}
                className="max-h-[68vh] mx-auto rounded-xl border border-slate-200 dark:border-slate-700 object-contain"
              />
            ) : (
              <iframe
                src={previewDoc.url}
                title={previewDoc.name}
                className="w-full h-[68vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
              />
            )}
            <div className="flex justify-end">
              <a href={previewDoc.url} download={previewDoc.name} className={btnSecondaryClass}>
                <Eye className="w-3.5 h-3.5" />
                Download Document
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
