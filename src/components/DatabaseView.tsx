import { Download, FileJson, FileSpreadsheet, FileText, Search, X } from 'lucide-react';
import type { ImageRecord } from '../types/crawler';
import { formatExtractionMethod, getConfidenceColorClass } from '../utils/formatters';

interface DatabaseViewProps {
  records: ImageRecord[];
  totalRecords: number;
  categories: string[];
  domains: string[];
  query: string;
  category: string;
  domain: string;
  language: string;
  status: string;
  method: string;
  onChangeQuery: (q: string) => void;
  onChangeCategory: (c: string) => void;
  onChangeDomain: (d: string) => void;
  onChangeLanguage: (l: string) => void;
  onChangeStatus: (s: string) => void;
  onChangeMethod: (m: string) => void;
  onSelectRecord: (rec: ImageRecord) => void;
  onExport: (format: 'xlsx' | 'csv' | 'json' | 'zip') => void;
}

export function DatabaseView({
  records,
  totalRecords,
  categories,
  domains,
  query,
  category,
  domain,
  language,
  status,
  method,
  onChangeQuery,
  onChangeCategory,
  onChangeDomain,
  onChangeLanguage,
  onChangeStatus,
  onChangeMethod,
  onSelectRecord,
  onExport,
}: DatabaseViewProps) {
  const hasActiveFilters =
    query.trim() !== '' ||
    category !== 'all' ||
    domain !== 'all' ||
    language !== 'all' ||
    status !== 'all' ||
    method !== 'all';

  const clearFilters = () => {
    onChangeQuery('');
    onChangeCategory('all');
    onChangeDomain('all');
    onChangeLanguage('all');
    onChangeStatus('all');
    onChangeMethod('all');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Searchable Archive Database
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            Showing {records.length} of {totalRecords} record{totalRecords === 1 ? '' : 's'} — indexed across captions, descriptions, titles, filenames, and Arabic/English keywords.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={totalRecords === 0}
            onClick={() => onExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-500" aria-hidden="true" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={totalRecords === 0}
            onClick={() => onExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-sky-500" aria-hidden="true" />
            CSV (UTF-8)
          </button>
          <button
            type="button"
            disabled={totalRecords === 0}
            onClick={() => onExport('json')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <FileJson className="w-4 h-4 text-amber-500" aria-hidden="true" />
            JSON
          </button>
          <button
            type="button"
            disabled={totalRecords === 0}
            onClick={() => onExport('zip')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Archive (.zip)
          </button>
        </div>
      </div>

      <div className="space-y-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-3 relative">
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
              placeholder="Search caption, URL, filename, Arabic..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <select
            aria-label="Filter database by category"
            value={category}
            onChange={(e) => onChangeCategory(e.target.value)}
            className="lg:col-span-2 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter database by domain"
            value={domain}
            onChange={(e) => onChangeDomain(e.target.value)}
            className="lg:col-span-2 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">All domains</option>
            {domains.map((dom) => (
              <option key={dom} value={dom}>
                {dom}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter database by language"
            value={language}
            onChange={(e) => onChangeLanguage(e.target.value)}
            className="lg:col-span-1 px-2.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Lang</option>
            <option value="en">EN</option>
            <option value="ar">AR</option>
            <option value="mixed">Mixed</option>
          </select>

          <select
            aria-label="Filter database by extraction method"
            value={method}
            onChange={(e) => onChangeMethod(e.target.value)}
            className="lg:col-span-2 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">All methods</option>
            <option value="figure_figcaption">Figure / Figcaption</option>
            <option value="image_specific_caption">Image Caption</option>
            <option value="nearby_descriptive_text">Nearby Text</option>
            <option value="alt_attribute">Alt Attribute</option>
            <option value="title_attribute">Title Attribute</option>
            <option value="surrounding_paragraph">Paragraph</option>
            <option value="section_heading">Section Heading</option>
            <option value="page_title">Page Title</option>
            <option value="none">None Found</option>
          </select>

          <select
            aria-label="Filter database by status"
            value={status}
            onChange={(e) => onChangeStatus(e.target.value)}
            className="lg:col-span-2 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">All statuses</option>
            <option value="downloaded">Downloaded</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {hasActiveFilters && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              <X className="w-3.5 h-3.5" />
              Clear active filters
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0a0f1a]/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Image ID</th>
                <th className="py-3 px-4 whitespace-nowrap">Filename</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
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
                  <td colSpan={10} className="py-12 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                    {hasActiveFilters
                      ? 'No database rows match your active search and filters.'
                      : 'No database rows yet. Run a crawl from the Workbench to populate the archive.'}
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
                    <td
                      className={`py-3 px-4 text-xs font-semibold capitalize whitespace-nowrap ${
                        rec.downloadStatus === 'downloaded'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {rec.downloadStatus}
                    </td>
                    <td dir="auto" className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-md truncate">
                      {rec.caption}
                    </td>
                    <td dir="auto" className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 max-w-[180px] truncate">
                      {rec.pageTitle || '—'}
                    </td>
                    <td dir="auto" className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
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
