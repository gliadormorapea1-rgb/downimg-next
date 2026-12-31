import { Trash2 } from 'lucide-react';
import type { CrawlConfig, ImageFormat } from '../types/crawler';

interface SettingsViewProps {
  config: CrawlConfig;
  isRunning: boolean;
  onChangeConfig: (next: Partial<CrawlConfig>) => void;
  onClearArchive: () => Promise<void>;
}

const ALL_FORMATS: ImageFormat[] = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'];

export function SettingsView({
  config,
  isRunning,
  onChangeConfig,
  onClearArchive,
}: SettingsViewProps) {
  const toggleFormat = (fmt: ImageFormat) => {
    const exists = config.allowedFormats.includes(fmt);
    if (exists && config.allowedFormats.length === 1) return; // keep at least one
    const next = exists
      ? config.allowedFormats.filter((f) => f !== fmt)
      : [...config.allowedFormats, fmt];
    onChangeConfig({ allowedFormats: next });
  };

  return (
    <div className="max-w-4xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Crawler Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure recursion depth, politeness rules, image resolution thresholds, and allowed file formats.
        </p>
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
              onChange={(e) => onChangeConfig({ maxDepth: Number(e.target.value) })}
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
              onChange={(e) => onChangeConfig({ maxPages: Number(e.target.value) })}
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
              onChange={(e) => onChangeConfig({ concurrency: Number(e.target.value) })}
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
              onChange={(e) => onChangeConfig({ delayMs: Number(e.target.value) })}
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
              onChange={(e) => onChangeConfig({ minWidth: Number(e.target.value) })}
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
              onChange={(e) => onChangeConfig({ minHeight: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <span>Minimum file size (bytes)</span>
            <input
              type="number"
              min={0}
              step={512}
              value={config.minFileSizeBytes}
              disabled={isRunning}
              onChange={(e) => onChangeConfig({ minFileSizeBytes: Number(e.target.value) })}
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

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            Local Archive Storage
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Remove all downloaded images, paired TXT files, logs, and saved crawl state for the current archive folder.
          </p>
        </div>

        <button
          type="button"
          disabled={isRunning}
          onClick={() => void onClearArchive()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-4 h-4" />
          Clear Archive
        </button>
      </section>
    </div>
  );
}
