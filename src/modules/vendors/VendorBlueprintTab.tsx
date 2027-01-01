import React, { useMemo, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { ErpDataState } from '../../lib/types';
import { formatINR, statusTextClass } from '../../lib/format';
import {
  PRISMA_SQL_SCHEMA,
  RBAC_MATRIX,
  REST_INTEGRATION_ENDPOINTS,
  VENDOR_WORKFLOW_DIAGRAM,
} from '../../lib/vendorCalculations';
import { btnSecondaryClass, cardClass } from '../../components/Field';

interface VendorBlueprintTabProps {
  data: ErpDataState;
}

export function VendorBlueprintTab({ data }: VendorBlueprintTabProps) {
  const [portalVendorId, setPortalVendorId] = useState(data.vendors[0]?.id || '');
  const [copiedSchema, setCopiedSchema] = useState(false);

  const selectedVendor = useMemo(
    () => data.vendors.find((v) => v.id === portalVendorId) || data.vendors[0],
    [data.vendors, portalVendorId]
  );

  const vendorWos = useMemo(
    () => data.vendorWorkOrders.filter((w) => w.vendorId === selectedVendor?.id),
    [data.vendorWorkOrders, selectedVendor]
  );

  const vendorBills = useMemo(
    () => data.vendorBills.filter((b) => b.vendorId === selectedVendor?.id),
    [data.vendorBills, selectedVendor]
  );

  const vendorDocs = useMemo(
    () => data.vendorDocuments.filter((d) => d.vendorId === selectedVendor?.id),
    [data.vendorDocuments, selectedVendor]
  );

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard.writeText(PRISMA_SQL_SCHEMA);
      setCopiedSchema(true);
      window.setTimeout(() => setCopiedSchema(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-8">
      {/* External Vendor / Subcontractor Self-Service Portal View */}
      <div className={`${cardClass} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              External Vendor / Subcontractor Self-Service Portal View
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Read-only portal for assigned PO/WOs, compliance doc status, and RA Bill payment &amp; retention tracking
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500">Preview as:</span>
            <select
              aria-label="Preview vendor portal"
              value={selectedVendor?.id || ''}
              onChange={(e) => setPortalVendorId(e.target.value)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {data.vendors.length === 0 && <option value="">No vendors onboarded</option>}
              {data.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.vendorCode} · {v.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {selectedVendor ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Assigned PO / Work Orders ({vendorWos.length})
              </div>
              {vendorWos.length === 0 ? (
                <p className="text-slate-500">No POs or WOs assigned.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vendorWos.map((w) => (
                    <div key={w.id} className="py-2">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {w.woNo} · Rev {w.revisionNo}
                      </div>
                      <div className="text-slate-500 truncate">{w.scopeSummary}</div>
                      <div className="mt-0.5 flex justify-between font-mono tabular-nums">
                        <span>{formatINR(w.totalValue, true)}</span>
                        <span className={statusTextClass(w.status)}>{w.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Invoices, RA Bills &amp; Payment Status ({vendorBills.length})
              </div>
              {vendorBills.length === 0 ? (
                <p className="text-slate-500">No bills submitted yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vendorBills.map((b) => (
                    <div key={b.id} className="py-2">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                        {b.billNo} · {b.billDate}
                      </div>
                      <div className="mt-0.5 flex justify-between font-mono tabular-nums">
                        <span>Net {formatINR(b.netPayable, true)}</span>
                        <span className={statusTextClass(b.paymentStatus)}>{b.paymentStatus}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Retention: {formatINR(b.retentionAmount || 0, true)} (PC: {b.retentionReleasePcStatus || 'Held'} / DLP: {b.retentionReleaseDlpStatus || 'Held'})
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Submitted Compliance Docs &amp; BGs ({vendorDocs.length})
              </div>
              {vendorDocs.length === 0 ? (
                <p className="text-slate-500">No compliance docs on file.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vendorDocs.map((d) => (
                    <div key={d.id} className="py-2 flex justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{d.docType}</div>
                        <div className="text-[11px] font-mono text-slate-500 truncate">{d.documentNo}</div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div>{d.expiryDate || 'Perpetual'}</div>
                        <div className={statusTextClass(d.status)}>{d.status}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500">Onboard a vendor or load sample vendor data to inspect the portal view.</p>
        )}
      </div>

      {/* 1. Module Architecture & Workflow Diagram */}
      <div className={`${cardClass} p-5 space-y-3`}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          01. Module Architecture &amp; End-to-End EPC Workflow
        </h3>
        <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
          {VENDOR_WORKFLOW_DIAGRAM}
        </pre>
      </div>

      {/* 2. Role-Based Access Control (RBAC) Matrix */}
      <div className={`${cardClass} p-5 space-y-3`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            02. Role-Based Access Control (RBAC) Governance Matrix
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Enforced across Firestore security rules, Admin RBAC setup, and module-level approval buttons
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3 font-medium">Role</th>
                <th className="py-2 px-3 font-medium">Onboarding &amp; KYC</th>
                <th className="py-2 px-3 font-medium">RFQ &amp; Work Orders</th>
                <th className="py-2 px-3 font-medium">MB &amp; GRN</th>
                <th className="py-2 px-3 font-medium">RA Billing</th>
                <th className="py-2 pl-3 font-medium">Finance &amp; Retention</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {RBAC_MATRIX.map((row) => (
                <tr key={row.role}>
                  <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.role}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{row.onboarding}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{row.rfqWo}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{row.mbGrn}</td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{row.raBilling}</td>
                  <td className="py-2.5 pl-3 text-slate-600 dark:text-slate-400">{row.financeRetention}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. REST Integration Endpoints */}
      <div className={`${cardClass} p-5 space-y-3`}>
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            03. ERP Integration Endpoints (Accounting GL, Inventory GRN, BOQ &amp; Notifications)
          </h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {REST_INTEGRATION_ENDPOINTS.map((ep) => (
            <div key={ep.path} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  <span className="text-rose-600 dark:text-rose-400 mr-2">{ep.method}</span>
                  {ep.path}
                </div>
                <div className="text-slate-600 dark:text-slate-400">{ep.purpose}</div>
              </div>
              <span className="text-[11px] font-mono text-slate-500 shrink-0 inline-flex items-center gap-1">
                <ExternalLink className="w-3 h-3" />
                {ep.system}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Normalized Relational Schema (Prisma / SQL Blueprint) */}
      <div className={`${cardClass} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              04. Normalized Relational Database Schema (Prisma / SQL Blueprint)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Covers all 14 normalized tables (`vendors`, `vendor_documents`, `rfqs`, `rfq_items`, `vendor_quotes`, `work_orders`, `wo_line_items`, `wo_amendments`, `measurement_books`, `ra_bills`, `bill_deductions`, `vendor_ledgers`, `retention_schedules`, `vendor_evaluations`)
            </p>
          </div>
          <button type="button" onClick={handleCopySchema} className={btnSecondaryClass}>
            {copiedSchema ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSchema ? 'Copied schema' : 'Copy Prisma schema'}
          </button>
        </div>
        <pre className="p-4 rounded-lg bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-96 leading-relaxed">
          {PRISMA_SQL_SCHEMA}
        </pre>
      </div>
    </div>
  );
}
