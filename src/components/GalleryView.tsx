import { useEffect, useState } from 'react';
import { Image as ImageIcon, RotateCcw, Search, X } from 'lucide-react';
import type { ImageRecord } from '../types/crawler';
import { formatExtractionMethod, getConfidenceColorClass } from '../utils/formatters';

interface GalleryViewProps {
  records: ImageRecord[];
  totalRecords: number;
  failedCount: number;
  categories: string[];
  domains: string[];
  query: string;
  category: string;
  domain: string;
  language: string;
  status: string;
  method: string;
  isBusy: boolean;
  onChangeQuery: (q: string) => void;
  onChangeCategory: (c: string) => void;
  onChangeDomain: (d: string) => void;
  onChangeLanguage: (l: string) => void;
  onChangeStatus: (s: string) => void;
  onChangeMethod: (m: string) => void;
  onRetryFailed: () => Promise<void>;
  onSelectRecord: (rec: ImageRecord) => void;
  onGoToWorkbench: () => void;
}

function GalleryCard({
  record,
  onSelect,
}: {
  record: ImageRecord;
  onSelect: () => void;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [record.previewUrl, record.downloadStatus]);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group text-left flex flex-col rounded-xl overflow-hidden bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-sky-500/70 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500"
    >
      <div className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-[#0a0f1a] overflow-hidden flex items-center justify-center">
        {record.previewUrl && !failed ? (
          <img
            src={record.previewUrl}
            alt={record.altText || record.caption}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            loading="lazy"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex flex-col items-center gap-2 text-slate-400 dark:text-slate-500 p-4 text-center">
            <ImageIcon className="w-7 h-7" aria-hidden="true" />
            <span className="text-xs">
              {record.downloadStatus === 'failed' ? 'Download failed' : 'No preview'}
            </span>
          </div>
        )}
      </div>

      <div className="p-4 flex-1 flex flex-col gap-2 min-w-0">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono truncate">{record.filename || record.id}</span>
          <span
            className={`font-semibold capitalize shrink-0 ${
              record.downloadStatus === 'downloaded'
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {record.downloadStatus}
          </span>
        </div>

        <p
          dir="auto"
          className="text-sm leading-snug text-slate-900 dark:text-slate-100 line-clamp-2 flex-1"
        >
          {record.caption}
        </p>

        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
          <span dir="auto" className="truncate">{record.sourceDomain}</span>
          <span className={`shrink-0 font-medium ${getConfidenceColorClass(record.confidenceLevel)}`}>
            {record.confidenceLevel}
          </span>
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
          {formatExtractionMethod(record.extractionMethod)}
          {record.occurrences.length > 1 ? ` · ${record.occurrences.length} pages` : ''}
        </div>
      </div>
    </button>
  );
}

export function GalleryView({
  records,
  totalRecords,
  failedCount,
  categories,
  domains,
  query,
  category,
  domain,
  language,
  status,
  method,
  isBusy,
  onChangeQuery,
  onChangeCategory,
  onChangeDomain,
  onChangeLanguage,
  onChangeStatus,
  onChangeMethod,
  onRetryFailed,
  onSelectRecord,
  onGoToWorkbench,
}: GalleryViewProps) {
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Image Gallery
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 tabular-nums">
            Showing {records.length} of {totalRecords} archive record{totalRecords === 1 ? '' : 's'} — click any image to inspect full metadata and paired TXT file.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          {failedCount > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void onRetryFailed()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-800/80 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-40 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry Failed ({failedCount})
            </button>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Search & filter bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
        <div className="sm:col-span-2 lg:col-span-3 relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            dir="auto"
            aria-label="Search images and captions"
            value={query}
            onChange={(e) => onChangeQuery(e.target.value)}
            placeholder="Search English or Arabic..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <select
          aria-label="Filter by category"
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
          aria-label="Filter by domain"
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
          aria-label="Filter by language"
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
          aria-label="Filter by extraction method"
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
          aria-label="Filter by download status"
          value={status}
          onChange={(e) => onChangeStatus(e.target.value)}
          className="lg:col-span-2 px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <option value="all">All statuses</option>
          <option value="downloaded">Downloaded</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {records.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] py-16 px-6 text-center space-y-3">
          <ImageIcon className="w-9 h-9 mx-auto text-slate-400" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            {hasActiveFilters ? 'No matching images found' : 'No images archived yet'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {hasActiveFilters
              ? 'Try clearing your search term or relaxing the category, domain, and method filters.'
              : 'Run a crawl from the Workbench (or try the built-in English & Arabic sample site) to populate the gallery.'}
          </p>
          <button
            type="button"
            onClick={hasActiveFilters ? clearFilters : onGoToWorkbench}
            className="mt-2 inline-flex items-center px-4 py-2 text-sm font-semibold rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
          >
            {hasActiveFilters ? 'Reset filters' : 'Go to Workbench'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {records.map((rec) => (
            <GalleryCard key={rec.id} record={rec} onSelect={() => onSelectRecord(rec)} />
          ))}
        </div>
      )}
    </div>
  );
}
