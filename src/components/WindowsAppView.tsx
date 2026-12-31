import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, Search } from 'lucide-react';
import type { PythonProjectFile } from '../types/crawler';
import { formatBytes } from '../utils/formatters';

export function WindowsAppView() {
  const [files, setFiles] = useState<PythonProjectFile[]>([]);
  const [fileFilter, setFileFilter] = useState('');
  const [selectedPath, setSelectedPath] = useState<string>('main.py');
  const [content, setContent] = useState<string>('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLoadingList(true);
    fetch('/api/python-files')
      .then(async (res) => {
        const data = (await res.json()) as { files?: PythonProjectFile[]; error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to load project files.');
        const list = data.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.path === selectedPath)) {
          setSelectedPath(list[0].path);
        }
      })
      .catch((err) => {
        setFiles([]);
        setFileError(err instanceof Error ? err.message : 'Unable to load project files.');
      })
      .finally(() => setLoadingList(false));
  }, []);

  useEffect(() => {
    if (!selectedPath) return;
    let cancelled = false;
    setLoadingFile(true);
    setFileError(null);
    setCopied(false);
    fetch(`/api/python-file?path=${encodeURIComponent(selectedPath)}`)
      .then(async (res) => {
        const data = (await res.json()) as { content?: string; error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to load file contents.');
        if (!cancelled) setContent(data.content ?? '');
      })
      .catch((err) => {
        if (!cancelled) {
          setContent('');
          setFileError(err instanceof Error ? err.message : 'Unable to load file contents.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFile(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPath]);

  const groupedFiles = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    const filtered = q
      ? files.filter(
          (f) =>
            f.path.toLowerCase().includes(q) ||
            f.group.toLowerCase().includes(q) ||
            f.language.toLowerCase().includes(q)
        )
      : files;
    const map = new Map<string, PythonProjectFile[]>();
    for (const f of filtered) {
      const list = map.get(f.group) || [];
      list.push(f);
      map.set(f.group, list);
    }
    return [...map.entries()];
  }, [files, fileFilter]);

  const selectedMeta = files.find((f) => f.path === selectedPath);

  const handleCopy = async () => {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownloadCurrent = () => {
    if (!content || !selectedPath) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selectedMeta?.name || 'file.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Windows Desktop Edition (PySide6)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Complete modular Python source using PySide6, Playwright, BeautifulSoup4, aiohttp, SQLite3, openpyxl, and PyInstaller build scripts for Windows 10 &amp; 11 ({files.length} files).
          </p>
        </div>

        <a
          href="/api/python-download-zip"
          className="inline-flex items-center gap-2 self-start lg:self-auto px-5 py-2.5 text-sm font-semibold rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          Download Windows App (.zip)
        </a>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden min-h-[560px]">
        {/* File tree sidebar */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col max-h-[340px] lg:max-h-[680px]">
          <div className="p-3 border-b border-slate-200 dark:border-slate-800">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter desktop source files"
                value={fileFilter}
                onChange={(e) => setFileFilter(e.target.value)}
                placeholder="Filter files..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0a0f1a] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>
          </div>

          <div className="p-3 overflow-y-auto space-y-4 flex-1">
            {loadingList ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-2">Loading project tree...</p>
            ) : groupedFiles.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 px-2">No matching files.</p>
            ) : (
              groupedFiles.map(([group, groupItems]) => (
                <div key={group} className="space-y-1">
                  <div className="px-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {group}
                  </div>
                  {groupItems.map((file) => {
                    const active = file.path === selectedPath;
                    return (
                      <button
                        key={file.path}
                        type="button"
                        onClick={() => setSelectedPath(file.path)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0 font-mono truncate">
                          <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                          <span className="truncate">{file.name}</span>
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {formatBytes(file.sizeBytes)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Source code viewer */}
        <section className="lg:col-span-9 flex flex-col min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0a0f1a]/60">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
                {selectedPath}
              </span>
              {selectedMeta && (
                <span className="text-[11px] uppercase font-mono text-slate-400 shrink-0">
                  {selectedMeta.language}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!content}
                onClick={handleDownloadCurrent}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
              <button
                type="button"
                disabled={!content}
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy file'}
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto p-4 bg-slate-50/60 dark:bg-[#0a0f1a]">
            {loadingFile ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Loading source file...</p>
            ) : fileError ? (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
                {fileError}
              </p>
            ) : (
              <pre className="font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre">
                {content}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
