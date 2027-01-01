import React, { useMemo, useState } from 'react';
import { ArrowUpDown, Download, FileDown, Search, X } from 'lucide-react';
import { exportToCsv } from '../lib/format';
import { exportTableToPdf } from '../lib/pdfExport';
import { btnSecondaryClass, cardClass } from './Field';

export interface Column<T> {
  key: string;
  label: string;
  align?: 'left' | 'right';
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  csvValue?: (row: T) => string | number | undefined;
}

interface DataTableProps<T extends { id?: string }> {
  rows: T[];
  columns: Column<T>[];
  searchPlaceholder?: string;
  searchText?: (row: T) => string;
  exportName?: string;
  exportTitle?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  loading?: boolean;
  toolbarExtra?: React.ReactNode;
  onRowClick?: (row: T) => void;
}

export function DataTable<T extends { id?: string }>({
  rows,
  columns,
  searchPlaceholder = 'Search records…',
  searchText,
  exportName,
  exportTitle,
  emptyTitle = 'No records yet',
  emptyDescription = 'Add your first entry to begin tracking here.',
  emptyAction,
  loading = false,
  toolbarExtra,
  onRowClick,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = rows;
    if (q && searchText) {
      list = rows.filter((r) => searchText(r).toLowerCase().includes(q));
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col?.sortValue) {
        list = [...list].sort((a, b) => {
          const av = col.sortValue!(a);
          const bv = col.sortValue!(b);
          if (typeof av === 'number' && typeof bv === 'number') {
            return sortDir === 'asc' ? av - bv : bv - av;
          }
          return sortDir === 'asc'
            ? String(av).localeCompare(String(bv))
            : String(bv).localeCompare(String(av));
        });
      }
    }
    return list;
  }, [rows, query, searchText, sortKey, sortDir, columns]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleExport = () => {
    if (!exportName || filtered.length === 0) return;
    const csvRows = filtered.map((row) => {
      const obj: Record<string, string | number | undefined> = {};
      columns.forEach((col) => {
        if (col.csvValue) obj[col.label] = col.csvValue(row);
      });
      return obj;
    });
    exportToCsv(exportName, csvRows);
  };

  const handleExportPdf = () => {
    if (!exportName || filtered.length === 0) return;
    const exportCols = columns.filter((col) => col.csvValue || (col.label && col.key !== 'actions' && col.key !== 'del' && col.key !== 'open'));
    const title =
      exportTitle ||
      exportName
        .replace(/^singo-/, '')
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ') + ' Register';

    const pdfRows = filtered.map((row) =>
      exportCols.map((col) => {
        if (col.csvValue) return col.csvValue(row) ?? '—';
        if (col.sortValue) return col.sortValue(row);
        return '—';
      })
    );

    exportTableToPdf({
      title,
      exportName,
      columns: exportCols.map((c) => ({ label: c.label, align: c.align })),
      rows: pdfRows,
      meta: [
        { label: 'Export File', value: `${exportName}.pdf` },
        { label: 'Filtered Records', value: String(filtered.length) },
        ...(query.trim() ? [{ label: 'Search Filter', value: query.trim() }] : []),
      ],
    });
  };

  return (
    <div className={`${cardClass} overflow-hidden`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]/60">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-9 pr-8 py-1.5 text-sm rounded-xl border border-[var(--app-border)] bg-[var(--app-surface)] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)] focus:border-[var(--accent)] transition-all duration-150"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {toolbarExtra}
          {exportName && filtered.length > 0 && (
            <>
              <button type="button" onClick={handleExportPdf} className={btnSecondaryClass}>
                <FileDown className="w-3.5 h-3.5" />
                Export PDF
              </button>
              <button type="button" onClick={handleExport} className={btnSecondaryClass}>
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </>
          )}
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap pl-1">
            {filtered.length} {filtered.length === 1 ? 'record' : 'records'}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--app-border)] bg-[var(--app-surface-muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {col.sortValue ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={`inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer ${
                        col.align === 'right' ? 'flex-row-reverse' : ''
                      } ${sortKey === col.key ? 'text-[var(--accent-text)] dark:text-[var(--accent-text-dark)]' : ''}`}
                    >
                      {col.label}
                      <ArrowUpDown className="w-3 h-3 opacity-60" />
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--app-border)]/70">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3.5">
                      <div className="h-4 bg-slate-200/70 dark:bg-slate-800 rounded-md animate-pulse w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-6 py-14 text-center">
                  <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {emptyTitle}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {emptyDescription}
                  </p>
                  {emptyAction && <div className="mt-4 flex justify-center">{emptyAction}</div>}
                </td>
              </tr>
            ) : (
              filtered.map((row, idx) => (
                <tr
                  key={row.id || idx}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`erp-row-hover hover:bg-[var(--app-surface-muted)] ${
                    onRowClick ? 'cursor-pointer' : ''
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-sm text-slate-700 dark:text-slate-300 align-middle ${
                        col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
