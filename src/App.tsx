import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { CrawlWorkbench } from './components/CrawlWorkbench';
import { DatabaseView } from './components/DatabaseView';
import { GalleryView } from './components/GalleryView';
import { MetadataInspector } from './components/MetadataInspector';
import { SettingsView } from './components/SettingsView';
import { TopNav, type NavTab } from './components/TopNav';
import { WindowsAppView } from './components/WindowsAppView';
import {
  DEFAULT_CRAWL_CONFIG,
  type ArchiveSummary,
  type CrawlConfig,
  type CrawlSessionSnapshot,
  type ImageRecord,
} from './types/crawler';

const EMPTY_SNAPSHOT: CrawlSessionSnapshot = {
  sessionId: '',
  status: 'idle',
  archiveName: 'Website_Archive',
  startUrl: '',
  isSampleFixture: false,
  startedAt: null,
  updatedAt: null,
  finishedAt: null,
  canResume: false,
  config: DEFAULT_CRAWL_CONFIG,
  stats: {
    discoveredPages: 0,
    processedPages: 0,
    queuedPages: 0,
    downloadedImages: 0,
    duplicateImages: 0,
    filteredImages: 0,
    failedDownloads: 0,
    totalOccurrences: 0,
  },
  currentUrl: '',
  recentLogs: [],
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('workbench');
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('crawler-theme');
    return saved ? saved === 'dark' : true;
  });
  const [config, setConfig] = useState<CrawlConfig>(DEFAULT_CRAWL_CONFIG);
  const [snapshot, setSnapshot] = useState<CrawlSessionSnapshot>(EMPTY_SNAPSHOT);
  const [archives, setArchives] = useState<ArchiveSummary[]>([]);
  const [records, setRecords] = useState<ImageRecord[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [categories, setCategories] = useState<string[]>([]);
  const [domains, setDomains] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [domain, setDomain] = useState('all');
  const [language, setLanguage] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const syncedInitialConfig = useRef(false);

  const selectedRecord = selectedRecordId
    ? records.find((r) => r.id === selectedRecordId) || null
    : null;

  // Auto-dismiss transient success notice
  useEffect(() => {
    if (!actionNotice) return;
    const t = setTimeout(() => setActionNotice(null), 4000);
    return () => clearTimeout(t);
  }, [actionNotice]);

  // Sync Tailwind dark variant class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('crawler-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  const fetchArchives = useCallback(async () => {
    try {
      const res = await fetch('/api/archives');
      if (!res.ok) return;
      const data = (await res.json()) as { archives?: ArchiveSummary[] };
      setArchives(data.archives || []);
    } catch {
      // ignore transient poll failure
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = (await res.json()) as CrawlSessionSnapshot;
      setSnapshot(data);
      if (!syncedInitialConfig.current) {
        syncedInitialConfig.current = true;
        if (data.status === 'paused' || data.status === 'running') {
          setConfig({ ...DEFAULT_CRAWL_CONFIG, ...data.config, archiveName: data.archiveName });
        } else if (data.archiveName) {
          setConfig((prev) => ({ ...prev, archiveName: data.archiveName }));
        }
      }
    } catch {
      // ignore transient poll failure
    }
  }, []);

  const fetchImages = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (category !== 'all') params.set('category', category);
      if (domain !== 'all') params.set('domain', domain);
      if (language !== 'all') params.set('language', language);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (methodFilter !== 'all') params.set('method', methodFilter);
      const res = await fetch(`/api/images?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        total: number;
        items: ImageRecord[];
        categories: string[];
        domains: string[];
      };
      setRecords(data.items || []);
      setTotalRecords(typeof data.total === 'number' ? data.total : (data.items || []).length);
      setCategories(data.categories || []);
      setDomains(data.domains || []);
    } catch {
      // ignore transient poll failure
    }
  }, [query, category, domain, language, statusFilter, methodFilter]);

  useEffect(() => {
    void fetchStatus();
    void fetchImages();
    void fetchArchives();
  }, [fetchStatus, fetchImages, fetchArchives]);

  // Poll live status & images while crawler is running or stopping
  useEffect(() => {
    const active = snapshot.status === 'running' || snapshot.status === 'stopping';
    const interval = setInterval(() => {
      void fetchStatus();
      void fetchImages();
      if (!active) void fetchArchives();
    }, active ? 750 : 5000);
    return () => clearInterval(interval);
  }, [snapshot.status, fetchStatus, fetchImages, fetchArchives]);

  // Close inspector on Escape
  useEffect(() => {
    if (!selectedRecordId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRecordId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedRecordId]);

  const resetFilters = () => {
    setQuery('');
    setCategory('all');
    setDomain('all');
    setLanguage('all');
    setStatusFilter('all');
    setMethodFilter('all');
  };

  const handleChangeConfig = (partial: Partial<CrawlConfig>) => {
    setActionError(null);
    setConfig((prev) => ({ ...prev, ...partial }));
  };

  const handleStartCrawl = async (useSampleFixture = false) => {
    setActionError(null);
    setActionNotice(null);
    if (!useSampleFixture && !config.startUrl.trim()) {
      setActionError('Please enter a public website URL starting with http:// or https://.');
      return;
    }
    try {
      const res = await fetch('/api/crawl/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...config,
          useSampleFixture,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Could not start crawl session.');
        return;
      }
      setSnapshot(data as CrawlSessionSnapshot);
      resetFilters();
      setSelectedRecordId(null);
      void fetchArchives();
      setTimeout(() => void fetchImages(), 400);
    } catch {
      setActionError('Network error while starting crawl.');
    }
  };

  const handlePauseCrawl = async () => {
    setActionError(null);
    try {
      const res = await fetch('/api/crawl/pause', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Could not pause crawl.');
        return;
      }
      setSnapshot(data as CrawlSessionSnapshot);
    } catch {
      setActionError('Network error while pausing crawl.');
    }
  };

  const handleResumeCrawl = async () => {
    setActionError(null);
    try {
      const res = await fetch('/api/crawl/resume', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Could not resume session.');
        return;
      }
      setSnapshot(data as CrawlSessionSnapshot);
    } catch {
      setActionError('Network error while resuming crawl.');
    }
  };

  const handleStopCrawl = async () => {
    setActionError(null);
    try {
      const res = await fetch('/api/crawl/stop', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Could not stop crawl.');
        return;
      }
      setSnapshot(data as CrawlSessionSnapshot);
    } catch {
      setActionError('Network error while stopping crawl.');
    }
  };

  const handleSwitchArchive = async (name: string) => {
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/archives/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archiveName: name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Unable to switch archive.');
        return;
      }
      const nextSnap = data as CrawlSessionSnapshot;
      setSnapshot(nextSnap);
      setConfig((prev) => ({
        ...prev,
        archiveName: nextSnap.archiveName,
        ...(nextSnap.status === 'paused' ? nextSnap.config : {}),
      }));
      resetFilters();
      setSelectedRecordId(null);
      await fetchImages();
      await fetchArchives();
      setActionNotice(`Switched to archive "${nextSnap.archiveName}".`);
    } catch {
      setActionError('Network error while switching archive.');
    }
  };

  const handleClearArchive = async () => {
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch('/api/archive/clear', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Unable to clear archive.');
        return;
      }
      setSnapshot(data.status as CrawlSessionSnapshot);
      setRecords([]);
      setTotalRecords(0);
      setCategories([]);
      setDomains([]);
      setSelectedRecordId(null);
      resetFilters();
      await fetchArchives();
      setActionNotice(`Archive "${snapshot.archiveName}" cleared.`);
    } catch {
      setActionError('Network error while clearing archive.');
    }
  };

  const handleRetryFailed = async (recordId?: string) => {
    setActionError(null);
    setActionNotice(null);
    try {
      const endpoint = recordId
        ? `/api/images/${encodeURIComponent(recordId)}/retry`
        : '/api/images/retry-failed';
      const res = await fetch(endpoint, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Unable to retry failed download(s).');
        return;
      }
      setSnapshot(data.status as CrawlSessionSnapshot);
      await fetchImages();
      await fetchArchives();
      setActionNotice(
        `Retried ${data.retried}: ${data.recovered} recovered, ${data.stillFailed} still failed.`
      );
    } catch {
      setActionError('Network error while retrying download(s).');
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/images/${encodeURIComponent(recordId)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Unable to delete record.');
        return;
      }
      setSnapshot(data.status as CrawlSessionSnapshot);
      if (selectedRecordId === recordId) setSelectedRecordId(null);
      await fetchImages();
      await fetchArchives();
      setActionNotice('Record deleted from archive.');
    } catch {
      setActionError('Network error while deleting record.');
    }
  };

  const handleClearLogs = async () => {
    setActionError(null);
    try {
      const res = await fetch('/api/logs/clear', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setActionError(data.error || 'Unable to clear activity log.');
        return;
      }
      setSnapshot(data.status as CrawlSessionSnapshot);
      setActionNotice('Activity log cleared.');
    } catch {
      setActionError('Network error while clearing activity log.');
    }
  };

  const handleExport = (format: 'xlsx' | 'csv' | 'json' | 'zip') => {
    const link = document.createElement('a');
    link.href = `/api/export/${format}`;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const isBusy = snapshot.status === 'running' || snapshot.status === 'stopping';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0a0f1a] text-slate-900 dark:text-slate-100 transition-colors">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportArchive={() => handleExport('zip')}
        hasRecords={totalRecords > 0 || snapshot.stats.downloadedImages > 0}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-4">
        {actionError && activeTab !== 'workbench' && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            <span dir="auto">{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} aria-label="Dismiss error">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {actionNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/35 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
          >
            <span dir="auto">{actionNotice}</span>
            <button type="button" onClick={() => setActionNotice(null)} aria-label="Dismiss notification">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {activeTab === 'workbench' && (
          <CrawlWorkbench
            snapshot={snapshot}
            config={config}
            archives={archives}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onChangeConfig={handleChangeConfig}
            onSwitchArchive={handleSwitchArchive}
            onStartCrawl={handleStartCrawl}
            onPauseCrawl={handlePauseCrawl}
            onResumeCrawl={handleResumeCrawl}
            onStopCrawl={handleStopCrawl}
            onRetryFailed={() => handleRetryFailed()}
            onClearLogs={handleClearLogs}
            onOpenGallery={() => setActiveTab('gallery')}
            actionError={actionError}
          />
        )}

        {activeTab === 'gallery' && (
          <GalleryView
            records={records}
            totalRecords={totalRecords}
            failedCount={snapshot.stats.failedDownloads}
            categories={categories}
            domains={domains}
            query={query}
            category={category}
            domain={domain}
            language={language}
            status={statusFilter}
            method={methodFilter}
            isBusy={isBusy}
            onChangeQuery={setQuery}
            onChangeCategory={setCategory}
            onChangeDomain={setDomain}
            onChangeLanguage={setLanguage}
            onChangeStatus={setStatusFilter}
            onChangeMethod={setMethodFilter}
            onRetryFailed={() => handleRetryFailed()}
            onSelectRecord={(rec) => setSelectedRecordId(rec.id)}
            onGoToWorkbench={() => setActiveTab('workbench')}
          />
        )}

        {activeTab === 'database' && (
          <DatabaseView
            records={records}
            totalRecords={totalRecords}
            categories={categories}
            domains={domains}
            query={query}
            category={category}
            domain={domain}
            language={language}
            status={statusFilter}
            method={methodFilter}
            onChangeQuery={setQuery}
            onChangeCategory={setCategory}
            onChangeDomain={setDomain}
            onChangeLanguage={setLanguage}
            onChangeStatus={setStatusFilter}
            onChangeMethod={setMethodFilter}
            onSelectRecord={(rec) => setSelectedRecordId(rec.id)}
            onExport={handleExport}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            config={config}
            activeArchive={snapshot.archiveName}
            archives={archives}
            isRunning={isBusy}
            onChangeConfig={handleChangeConfig}
            onSwitchArchive={handleSwitchArchive}
            onClearArchive={handleClearArchive}
          />
        )}

        {activeTab === 'windows' && <WindowsAppView />}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-5 px-4 sm:px-6">
        <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Universal Website Image &amp; Caption Crawler</span>
          <span>Original captions preserved verbatim · English &amp; Arabic supported</span>
        </div>
      </footer>

      <MetadataInspector
        record={selectedRecord}
        isBusy={isBusy}
        onClose={() => setSelectedRecordId(null)}
        onRetryRecord={(id) => handleRetryFailed(id)}
        onDeleteRecord={handleDeleteRecord}
      />
    </div>
  );
}
