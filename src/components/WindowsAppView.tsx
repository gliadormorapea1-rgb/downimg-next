import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { PythonProjectFile } from '../types/crawler';
import { formatBytes } from '../utils/formatters';

export function WindowsAppView() {
  const [files, setFiles] = useState<PythonProjectFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('main.py');
  const [content, setContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/python-files')
      .then((res) => res.json())
      .then((data: { files?: PythonProjectFile[] }) => {
        const list = data.files || [];
        setFiles(list);
        if (list.length > 0 && !list.some((f) => f.path === selectedPath)) {
          setSelectedPath(list[0].path);
        }
      })
      .catch(() => setFiles([]));
  }, []);

  useEffect(() => {
    if (!selectedPath) return;
    setLoadingFile(true);
    setCopied(false);
    fetch(`/api/python-file?path=${encodeURIComponent(selectedPath)}`)
      .then((res) => res.json())
      .then((data: { content?: string }) => setContent(data.content || ''))
      .catch(() => setContent('Unable to load file contents.'))
      .finally(() => setLoadingFile(false));
  }, [selectedPath]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Windows Desktop Edition (PySide6)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
            Complete modular Python source using PySide6, Playwright, BeautifulSoup4, aiohttp, SQLite3, openpyxl, and PyInstaller build scripts for Windows 10 &amp; 11.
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
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3 max-h-[300px] lg:max-h-[680px] overflow-y-auto space-y-1">
          {files.map((file) => {
            const active = file.path === selectedPath;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                  active
                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0 font-mono truncate">
                  <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
                  <span className="truncate">{file.path}</span>
                </span>
                <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                  {formatBytes(file.sizeBytes)}
                </span>
              </button>
            );
          })}
        </aside>

        {/* Source code viewer */}
        <section className="lg:col-span-9 flex flex-col min-w-0">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0a0f1a]/60">
            <span className="font-mono text-xs text-slate-700 dark:text-slate-300 truncate">
              {selectedPath}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy file'}
            </button>
          </div>
          <div className="flex-1 overflow-auto p-4 bg-slate-50/60 dark:bg-[#0a0f1a]">
            {loadingFile ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Loading source file...</p>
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
