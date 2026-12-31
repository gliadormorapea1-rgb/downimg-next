import { useState } from 'react';
import { FolderOpen, RotateCcw, Trash2 } from 'lucide-react';
import {
  DEFAULT_CRAWL_CONFIG,
  type ArchiveSummary,
  type CrawlConfig,
  type ImageFormat,
} from '../types/crawler';

interface SettingsViewProps {
  config: CrawlConfig;
  activeArchive: string;
  archives: ArchiveSummary[];
  isRunning: boolean;
  onChangeConfig: (next: Partial<CrawlConfig>) => void;
  onSwitchArchive: (name: string) => Promise<void>;
  onClearArchive: () => Promise<void>;
}

const ALL_FORMATS: ImageFormat[] = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'];

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const num = Number.parseInt(raw, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function SettingsView({
  config,
  activeArchive,
  archives,
  isRunning,
  onChangeConfig,
  onSwitchArchive,
  onClearArchive,
}: SettingsViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const toggleFormat = (fmt: ImageFormat) => {
    const exists = config.allowedFormats.includes(fmt);
    if (exists && config.allowedFormats.length === 1) return; // keep at least one
    const next = exists
      ? config.allowedFormats.filter((f) => f !== fmt)
      : [...config.allowedFormats, fmt];
    onChangeConfig({ allowedFormats: next });
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await onClearArchive();
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const handleResetDefaults = () => {
    onChangeConfig({
      maxDepth: DEFAULT_CRAWL_CONFIG.maxDepth,
      maxPages: DEFAULT_CRAWL_CONFIG.maxPages,
      concurrency: DEFAULT_CRAWL_CONFIG.concurrency,
      delayMs: DEFAULT_CRAWL_CONFIG.delayMs,
      respectRobots: DEFAULT_CRAWL_CONFIG.respectRobots,
      minWidth: DEFAULT_CRAWL_CONFIG.minWidth,
      minHeight: DEFAULT_CRAWL_CONFIG.minHeight,
      minFileSizeBytes: DEFAULT_CRAWL_CONFIG.minFileSizeBytes,
      allowedFormats: [...DEFAULT_CRAWL_CONFIG.allowedFormats],
      includeIconsAndLogos: DEFAULT_CRAWL_CONFIG.includeIconsAndLogos,
    });
  };

  return (
    <div className="max-w-4xl space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Crawler Settings
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Configure recursion depth, politeness rules, image resolution thresholds, and allowed file formats.
          </p>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={handleResetDefaults}
          className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Crawl Scope &amp; Rate Limiting
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Maximum crawl depth</span>
            <input
              type="number"
              min={0}
              max={6}
              value={config.maxDepth}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ maxDepth: clampInt(e.target.value, 0, 6, DEFAULT_CRAWL_CONFIG.maxDepth) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Maximum page count</span>
            <input
              type="number"
              min={1}
              max={200}
              value={config.maxPages}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ maxPages: clampInt(e.target.value, 1, 200, DEFAULT_CRAWL_CONFIG.maxPages) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Concurrent downloads</span>
            <input
              type="number"
              min={1}
              max={6}
              value={config.concurrency}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ concurrency: clampInt(e.target.value, 1, 6, DEFAULT_CRAWL_CONFIG.concurrency) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Polite delay (ms)</span>
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              value={config.delayMs}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ delayMs: clampInt(e.target.value, 0, 5000, DEFAULT_CRAWL_CONFIG.delayMs) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <label className="flex items-center gap-3 pt-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={config.respectRobots}
            disabled={isRunning}
            onChange={(e) => onChangeConfig({ respectRobots: e.target.checked })}
            className="w-4 h-4 rounded accent-sky-500"
          />
          <span>Respect robots.txt directives and crawl-delay hints</span>
        </label>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          Image Quality &amp; Format Filtering
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Minimum width (px)</span>
            <input
              type="number"
              min={0}
              max={4000}
              value={config.minWidth}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ minWidth: clampInt(e.target.value, 0, 4000, 0) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Minimum height (px)</span>
            <input
              type="number"
              min={0}
              max={4000}
              value={config.minHeight}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ minHeight: clampInt(e.target.value, 0, 4000, 0) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Minimum file size (bytes)</span>
            <input
              type="number"
              min={0}
              max={20000000}
              step={512}
              value={config.minFileSizeBytes}
              disabled={isRunning}
              onChange={(e) =>
                onChangeConfig({ minFileSizeBytes: clampInt(e.target.value, 0, 20000000, 0) })
              }
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
            Allowed image formats
          </span>
          <div className="flex flex-wrap gap-3">
            {ALL_FORMATS.map((fmt) => {
              const checked = config.allowedFormats.includes(fmt);
              return (
                <label
                  key={fmt}
                  className="inline-flex items-center gap-2 text-xs font-mono uppercase text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isRunning}
                    onChange={() => toggleFormat(fmt)}
                    className="w-4 h-4 rounded accent-sky-500"
                  />
                  {fmt}
                </label>
              );
            })}
          </div>
        </div>

        <label className="flex items-center gap-3 pt-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={config.includeIconsAndLogos}
            disabled={isRunning}
            onChange={(e) => onChangeConfig({ includeIconsAndLogos: e.target.checked })}
            className="w-4 h-4 rounded accent-sky-500"
          />
          <span>Include small icons, sprites, and site logos</span>
        </label>
      </section>

      {archives.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Archives
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Switch between archive folders stored on disk without overwriting previous crawls.
            </p>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            {archives.map((arch) => {
              const isActive = arch.name === activeArchive;
              return (
                <div
                  key={arch.name}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs bg-slate-50/50 dark:bg-[#0a0f1a]/40"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderOpen className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
                    <span dir="auto" className="font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                      {arch.name}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {arch.recordCount} record{arch.recordCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  {isActive ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">Active</span>
                  ) : (
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => void onSwitchArchive(arch.name)}
                      className="px-3 py-1 font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                    >
                      Open
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Local Archive Storage ({activeArchive})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Remove all downloaded images, paired TXT files, logs, and saved crawl state for the active archive folder.
          </p>
        </div>

        {!confirmClear ? (
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-4 h-4" />
            Clear Archive
          </button>
        ) : (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={clearing}
              onClick={() => setConfirmClear(false)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isRunning || clearing}
              onClick={() => void handleConfirmClear()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {clearing ? 'Clearing...' : 'Confirm Clear'}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
