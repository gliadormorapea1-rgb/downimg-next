import { useCallback, useEffect, useState } from 'react';
import { CrawlWorkbench } from './components/CrawlWorkbench';
import { DatabaseView } from './components/DatabaseView';
import { GalleryView } from './components/GalleryView';
import { MetadataInspector } from './components/MetadataInspector';
import { SettingsView } from './components/SettingsView';
import { TopNav, type NavTab } from './components/TopNav';
import { WindowsAppView } from './components/WindowsAppView';
import {
  DEFAULT_CRAWL_CONFIG,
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
  const [records, setRecords] = useState<ImageRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [language, setLanguage] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [selectedRecord, setSelectedRecord] = useState<ImageRecord | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Sync Tailwind dark variant class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    localStorage.setItem('crawler-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = (await res.json()) as CrawlSessionSnapshot;
      setSnapshot(data);
    } catch {
      // ignore transient poll failure
    }
  }, []);

  const fetchImages = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (category !== 'all') params.set('category', category);
      if (language !== 'all') params.set('language', language);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (methodFilter !== 'all') params.set('method', methodFilter);
      const res = await fetch(`/api/images?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        items: ImageRecord[];
        categories: string[];
      };
      setRecords(data.items || []);
      setCategories(data.categories || []);
    } catch {
      // ignore transient poll failure
    }
  }, [query, category, language, statusFilter, methodFilter]);

  useEffect(() => {
    void fetchStatus();
    void fetchImages();
  }, [fetchStatus, fetchImages]);

  // Poll live status & images while crawler is running or stopping
  useEffect(() => {
    const active = snapshot.status === 'running' || snapshot.status === 'stopping';
    const interval = setInterval(() => {
      void fetchStatus();
      void fetchImages();
    }, active ? 750 : 4000);
    return () => clearInterval(interval);
  }, [snapshot.status, fetchStatus, fetchImages]);

  // Close inspector on Escape
  useEffect(() => {
    if (!selectedRecord) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRecord(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedRecord]);

  const handleChangeConfig = (partial: Partial<CrawlConfig>) => {
    setActionError(null);
    setConfig((prev) => ({ ...prev, ...partial }));
  };

  const handleStartCrawl = async (useSampleFixture = false) => {
    setActionError(null);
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
      setQuery('');
      setCategory('all');
      setLanguage('all');
      setStatusFilter('all');
      setMethodFilter('all');
      setTimeout(() => void fetchImages(), 400);
    } catch {
      setActionError('Network error while starting crawl.');
    }
  };

  const handlePauseCrawl = async () => {
    setActionError(null);
    const res = await fetch('/api/crawl/pause', { method: 'POST' });
    if (res.ok) setSnapshot(await res.json());
  };

  const handleResumeCrawl = async () => {
    setActionError(null);
    const res = await fetch('/api/crawl/resume', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Could not resume session.');
      return;
    }
    setSnapshot(data as CrawlSessionSnapshot);
  };

  const handleStopCrawl = async () => {
    setActionError(null);
    const res = await fetch('/api/crawl/stop', { method: 'POST' });
    if (res.ok) setSnapshot(await res.json());
  };

  const handleClearArchive = async () => {
    setActionError(null);
    const res = await fetch('/api/archive/clear', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      setActionError(data.error || 'Unable to clear archive.');
      return;
    }
    setSnapshot(data.status as CrawlSessionSnapshot);
    setRecords([]);
    setCategories([]);
    setSelectedRecord(null);
  };

  const handleExport = (format: 'xlsx' | 'csv' | 'json' | 'zip') => {
    const link = document.createElement('a');
    link.href = `/api/export/${format}`;
    link.download = '';
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0a0f1a] text-slate-900 dark:text-slate-100 transition-colors">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportArchive={() => handleExport('zip')}
        hasRecords={records.length > 0 || snapshot.stats.downloadedImages > 0}
      />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'workbench' && (
          <CrawlWorkbench
            snapshot={snapshot}
            config={config}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            onChangeConfig={handleChangeConfig}
            onStartCrawl={handleStartCrawl}
            onPauseCrawl={handlePauseCrawl}
            onResumeCrawl={handleResumeCrawl}
            onStopCrawl={handleStopCrawl}
            onOpenGallery={() => setActiveTab('gallery')}
            actionError={actionError}
          />
        )}

        {activeTab === 'gallery' && (
          <GalleryView
            records={records}
            categories={categories}
            query={query}
            category={category}
            language={language}
            status={statusFilter}
            method={methodFilter}
            onChangeQuery={setQuery}
            onChangeCategory={setCategory}
            onChangeLanguage={setLanguage}
            onChangeStatus={setStatusFilter}
            onChangeMethod={setMethodFilter}
            onSelectRecord={setSelectedRecord}
            onGoToWorkbench={() => setActiveTab('workbench')}
          />
        )}

        {activeTab === 'database' && (
          <DatabaseView
            records={records}
            query={query}
            onChangeQuery={setQuery}
            onSelectRecord={setSelectedRecord}
            onExport={handleExport}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            config={config}
            isRunning={snapshot.status === 'running'}
            onChangeConfig={handleChangeConfig}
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

      <MetadataInspector record={selectedRecord} onClose={() => setSelectedRecord(null)} />
    </div>
  );
}
