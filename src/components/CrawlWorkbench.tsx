import { useState } from 'react';
import {
  ArrowRight,
  Download,
  FlaskConical,
  FolderOpen,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import type { ArchiveSummary, CrawlConfig, CrawlSessionSnapshot } from '../types/crawler';
import {
  computeProgressPercent,
  formatCrawlStatus,
  formatTimeShort,
  getStatusColorClass,
} from '../utils/formatters';

interface CrawlWorkbenchProps {
  snapshot: CrawlSessionSnapshot;
  config: CrawlConfig;
  archives: ArchiveSummary[];
  isDark: boolean;
  onToggleTheme: () => void;
  onChangeConfig: (next: Partial<CrawlConfig>) => void;
  onSwitchArchive: (name: string) => Promise<void>;
  onStartCrawl: (useSampleFixture?: boolean) => Promise<void>;
  onPauseCrawl: () => Promise<void>;
  onResumeCrawl: () => Promise<void>;
  onStopCrawl: () => Promise<void>;
  onRetryFailed: () => Promise<void>;
  onClearLogs: () => Promise<void>;
  onOpenGallery: () => void;
  actionError: string | null;
}

export function CrawlWorkbench({
  snapshot,
  config,
  archives,
  isDark,
  onToggleTheme,
  onChangeConfig,
  onSwitchArchive,
  onStartCrawl,
  onPauseCrawl,
  onResumeCrawl,
  onStopCrawl,
  onRetryFailed,
  onClearLogs,
  onOpenGallery,
  actionError,
}: CrawlWorkbenchProps) {
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'success' | 'warning' | 'error'>('all');

  const isRunning = snapshot.status === 'running';
  const isStopping = snapshot.status === 'stopping';
  const isBusy = isRunning || isStopping;
  const isPaused = snapshot.status === 'paused';
  const targetMaxPages =
    isRunning || isPaused || isStopping ? snapshot.config.maxPages : config.maxPages;
  const progressPct = computeProgressPercent(
    snapshot.stats.processedPages,
    snapshot.stats.discoveredPages,
    targetMaxPages,
    snapshot.status
  );

  const visibleLogs = snapshot.recentLogs.filter((entry) =>
    logFilter === 'all' ? true : entry.level === logFilter
  );

  const statItems = [
    { label: 'Discovered pages', value: snapshot.stats.discoveredPages },
    { label: 'Processed pages', value: snapshot.stats.processedPages },
    { label: 'Downloaded images', value: snapshot.stats.downloadedImages },
    { label: 'Failed downloads', value: snapshot.stats.failedDownloads },
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onStartCrawl(false);
  };

  return (
    <div className="space-y-6">
      {/* Header row with title & workspace theme switch */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-white text-balance">
            Archive websites with original image captions
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            Discover public internal pages, deduplicate images by SHA-256 hash, extract English and Arabic descriptions from DOM structure, and export paired TXT files and Excel indexes.
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center gap-2 self-start sm:self-auto px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          {isDark ? 'Light mode' : 'Dark mode'}
        </button>
      </div>

      {/* Crawl control panel */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 space-y-1.5">
            <label
              htmlFor="crawl-url"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              Website URL
            </label>
            <input
              id="crawl-url"
              type="url"
              value={config.startUrl}
              onChange={(e) => onChangeConfig({ startUrl: e.target.value })}
              placeholder="https://example.org"
              disabled={isBusy}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:opacity-60"
            />
          </div>

          <div className="lg:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="archive-folder"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Output archive folder
              </label>
              {archives.length > 1 && (
                <select
                  aria-label="Switch saved archive"
                  disabled={isBusy}
                  value={snapshot.archiveName}
                  onChange={(e) => void onSwitchArchive(e.target.value)}
                  className="text-[11px] font-mono bg-transparent text-sky-600 dark:text-sky-400 focus:outline-none cursor-pointer disabled:opacity-50"
                >
                  {archives.map((a) => (
                    <option key={a.name} value={a.name} className="bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100">
                      {a.name} ({a.recordCount})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="relative">
              <FolderOpen
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="archive-folder"
                type="text"
                dir="auto"
                value={config.archiveName}
                onChange={(e) => onChangeConfig({ archiveName: e.target.value })}
                placeholder="Website_Archive"
                disabled={isBusy}
                className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {(actionError || snapshot.error) && (
          <p role="alert" dir="auto" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {actionError || snapshot.error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              Start Crawling
            </button>

            <button
              type="button"
              onClick={() => void onPauseCrawl()}
              disabled={!isRunning}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Pause className="w-4 h-4" aria-hidden="true" />
              Pause
            </button>

            <button
              type="button"
              onClick={() => void onResumeCrawl()}
              disabled={!isPaused || !snapshot.canResume}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Resume
            </button>

            <button
              type="button"
              onClick={() => void onStopCrawl()}
              disabled={!isRunning && !isPaused}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-rose-300 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Square className="w-4 h-4" aria-hidden="true" />
              Stop
            </button>

            {snapshot.stats.failedDownloads > 0 && !isBusy && (
              <button
                type="button"
                onClick={() => void onRetryFailed()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border border-amber-300 dark:border-amber-800/80 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry Failed ({snapshot.stats.failedDownloads})
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => void onStartCrawl(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
          >
            <FlaskConical className="w-4 h-4 text-sky-500" aria-hidden="true" />
            Run Sample Bilingual Crawl (EN &amp; AR)
          </button>
        </div>

        {/* Progress track */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800/90 space-y-2">
          <div className="flex items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`font-semibold ${getStatusColorClass(snapshot.status)}`}>
                {formatCrawlStatus(snapshot.status)}
              </span>
              {snapshot.currentUrl && (
                <>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 truncate">
                    {snapshot.currentUrl}
                  </span>
                </>
              )}
            </div>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums shrink-0">
              {progressPct}%
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Crawling progress"
            className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className="h-full bg-sky-500 transition-transform duration-300 origin-left"
              style={{ transform: `scaleX(${progressPct / 100})` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Active archive: {snapshot.archiveName}</span>
            <span>Queued: {snapshot.stats.queuedPages}</span>
            <span>Duplicates merged: {snapshot.stats.duplicateImages}</span>
            <span>Filtered (size/format/icons): {snapshot.stats.filteredImages}</span>
            <span>Total occurrences: {snapshot.stats.totalOccurrences}</span>
          </div>
        </div>
      </form>

      {/* 4-column summary metric strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border-y border-slate-200 dark:border-slate-800 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {statItems.map((item) => (
          <div key={item.label} className="px-4 py-5 sm:px-6">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {item.label}
            </div>
            <div className="mt-1.5 text-3xl font-semibold tracking-tight text-slate-900 dark:text-white font-mono tabular-nums">
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Live activity log */}
      <section className="rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Activity Log
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {visibleLogs.length} entries
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0a0f1a]">
              {(['all', 'info', 'success', 'warning', 'error'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLogFilter(lvl)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors ${
                    logFilter === lvl
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>

            {snapshot.recentLogs.length > 0 && (
              <div className="flex items-center gap-2">
                <a
                  href="/api/logs/download"
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </a>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onClearLogs()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-40 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            )}

            {snapshot.stats.downloadedImages > 0 && (
              <button
                type="button"
                onClick={onOpenGallery}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
              >
                Open Gallery
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto p-4 font-mono text-xs leading-relaxed space-y-1.5 bg-slate-50/70 dark:bg-[#0a0f1a]/60">
          {visibleLogs.length === 0 ? (
            <p className="py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
              No activity recorded yet. Enter a public website URL or run the sample bilingual crawl to begin.
            </p>
          ) : (
            [...visibleLogs].reverse().map((log) => (
              <div key={log.id} className="flex items-start gap-3">
                <span className="text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
                  {formatTimeShort(log.timestamp)}
                </span>
                <span
                  className={`uppercase font-semibold shrink-0 w-16 ${
                    log.level === 'error'
                      ? 'text-rose-600 dark:text-rose-400'
                      : log.level === 'warning'
                        ? 'text-amber-600 dark:text-amber-400'
                        : log.level === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  {log.level}
                </span>
                <span dir="auto" className="text-slate-700 dark:text-slate-300 break-words min-w-0">
                  {log.message}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
