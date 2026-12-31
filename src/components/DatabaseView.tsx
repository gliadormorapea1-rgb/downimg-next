import { Download, FileJson, FileSpreadsheet, FileText, Search } from 'lucide-react';
import type { ImageRecord } from '../types/crawler';
import { formatExtractionMethod, getConfidenceColorClass } from '../utils/formatters';

interface DatabaseViewProps {
  records: ImageRecord[];
  query: string;
  onChangeQuery: (q: string) => void;
  onSelectRecord: (rec: ImageRecord) => void;
  onExport: (format: 'xlsx' | 'csv' | 'json' | 'zip') => void;
}

export function DatabaseView({
  records,
  query,
  onChangeQuery,
  onSelectRecord,
  onExport,
}: DatabaseViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Searchable Archive Database
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            Indexed across captions, descriptions, page titles, filenames, and Arabic/English keywords ({records.length} record{records.length === 1 ? '' : 's'}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => onExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => onExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-sky-500" aria-hidden="true" />
            CSV (UTF-8)
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => onExport('json')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileJson className="w-4 h-4 text-amber-500" aria-hidden="true" />
            JSON
          </button>
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => onExport('zip')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Archive (.zip)
          </button>
        </div>
      </div>

      <div className="relative max-w-xl">
        <Search
          className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          dir="auto"
          aria-label="Search database records"
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder="Search caption, description, website, filename, or Arabic text..."
          className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0a0f1a]/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Image ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Filename</th>
                <th className="py-3 px-4 min-w-[260px]">Caption</th>
                <th className="py-3 px-4 whitespace-nowrap">Page Title</th>
                <th className="py-3 px-4 whitespace-nowrap">Category</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Size</th>
                <th className="py-3 px-4 whitespace-nowrap">Method</th>
                <th className="py-3 px-4 whitespace-nowrap">Confidence</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Pages</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    No database rows match your current query.
                  </td>
                </tr>
              ) : (
                records.map((rec) => (
                  <tr
                    key={rec.id}
                    onClick={() => onSelectRecord(rec)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {rec.id}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {rec.filename || '—'}
                    </td>
                    <td dir="auto" className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-md truncate">
                      {rec.caption}
                    </td>
                    <td dir="auto" className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                      {rec.pageTitle || '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {rec.category}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 text-right whitespace-nowrap tabular-nums">
                      {rec.width > 0 ? `${rec.width}×${rec.height}` : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatExtractionMethod(rec.extractionMethod)}
                    </td>
                    <td className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${getConfidenceColorClass(rec.confidenceLevel)}`}>
                      {rec.confidenceLevel}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-400 text-right whitespace-nowrap tabular-nums">
                      {Math.max(1, rec.occurrences.length)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
