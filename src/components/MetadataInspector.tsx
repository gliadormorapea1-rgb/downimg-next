import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type { ImageRecord } from '../types/crawler';
import {
  formatBytes,
  formatExtractionMethod,
  getConfidenceColorClass,
  safeExternalHref,
} from '../utils/formatters';

interface MetadataInspectorProps {
  record: ImageRecord | null;
  isBusy: boolean;
  onClose: () => void;
  onRetryRecord: (id: string) => Promise<void>;
  onDeleteRecord: (id: string) => Promise<void>;
}

export function MetadataInspector({
  record,
  isBusy,
  onClose,
  onRetryRecord,
  onDeleteRecord,
}: MetadataInspectorProps) {
  const [txtPreview, setTxtPreview] = useState<string>('');
  const [showTxt, setShowTxt] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionPending, setActionPending] = useState(false);

  useEffect(() => {
    setImgError(false);
    setShowTxt(false);
    setCopied(false);
    setConfirmDelete(false);
    if (!record) {
      setTxtPreview('');
      return;
    }
    let cancelled = false;
    fetch(`/api/images/${encodeURIComponent(record.id)}/txt`)
      .then((res) => (res.ok ? res.text() : ''))
      .then((text) => {
        if (!cancelled) setTxtPreview(text);
      })
      .catch(() => {
        if (!cancelled) setTxtPreview('');
      });
    return () => {
      cancelled = true;
    };
  }, [record?.id, record?.downloadStatus, record?.occurrences.length]);

  if (!record) return null;

  const safeImgHref = safeExternalHref(record.imageUrl);
  const safePageHref = safeExternalHref(record.sourceWebpageUrl);

  const handleCopyTxt = async () => {
    if (!txtPreview) return;
    try {
      await navigator.clipboard.writeText(txtPreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleRetry = async () => {
    setActionPending(true);
    try {
      await onRetryRecord(record.id);
    } finally {
      setActionPending(false);
    }
  };

  const handleDelete = async () => {
    setActionPending(true);
    try {
      await onDeleteRecord(record.id);
    } finally {
      setActionPending(false);
      setConfirmDelete(false);
    }
  };

  const fields: Array<{ label: string; value: string; mono?: boolean }> = [
    { label: 'Caption', value: record.caption },
    { label: 'Description', value: record.description },
    { label: 'Surrounding context', value: record.surroundingContext || 'N/A' },
    { label: 'Section heading', value: record.sectionHeading || 'N/A' },
    { label: 'Page title', value: record.pageTitle || 'N/A' },
    { label: 'Alt attribute', value: record.altText || 'N/A' },
    { label: 'Title attribute', value: record.titleAttr || 'N/A' },
    { label: 'Local archive path', value: record.localFilePath || 'Not saved', mono: true },
    { label: 'Paired metadata file', value: record.txtFilePath || 'Not saved', mono: true },
    { label: 'SHA-256 hash', value: record.imageHash || 'N/A', mono: true },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${record.filename || record.id}`}
      onClick={onClose}
    >
      <aside
        className="w-full max-w-xl h-full overflow-y-auto bg-white dark:bg-[#0f172a] border-l border-slate-200 dark:border-slate-800 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-6 py-4 bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate font-mono">
              {record.filename || record.id}
            </h2>
            <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {record.id} · {record.category} · {record.format ? record.format.toUpperCase() : 'UNKNOWN'}
              {record.width > 0 ? ` · ${record.width}×${record.height}` : ''}
              {record.fileSizeBytes > 0 ? ` · ${formatBytes(record.fileSizeBytes)}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details panel"
            className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Preview frame */}
          <div className="rounded-lg overflow-hidden bg-slate-100 dark:bg-[#0a0f1a] border border-slate-200 dark:border-slate-800 aspect-[4/3] flex items-center justify-center">
            {record.previewUrl && !imgError ? (
              <img
                src={record.previewUrl}
                alt={record.altText || record.caption}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400 p-6 text-center">
                <ImageIcon className="w-8 h-8 opacity-60" />
                <span dir="auto" className="text-sm">
                  {record.errorMessage || 'Image preview unavailable'}
                </span>
              </div>
            )}
          </div>

          {record.downloadStatus === 'failed' && record.errorMessage && (
            <div className="rounded-lg border border-rose-300/70 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex flex-wrap items-center justify-between gap-3">
              <span dir="auto" className="min-w-0 break-words">
                Failure reason: {record.errorMessage}
              </span>
              <button
                type="button"
                disabled={isBusy || actionPending}
                onClick={() => void handleRetry()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold rounded-md bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 transition-colors shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {actionPending ? 'Retrying...' : 'Retry Download'}
              </button>
            </div>
          )}

          {/* Direct actions bar */}
          <div className="flex flex-wrap items-center gap-2">
            {record.previewUrl && record.downloadStatus === 'downloaded' && (
              <a
                href={`${record.previewUrl}?download=1`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-sky-500" />
                Download Image
              </a>
            )}
            <a
              href={`/api/images/${encodeURIComponent(record.id)}/txt?download=1`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-emerald-500" />
              Download .txt
            </a>

            {!confirmDelete ? (
              <button
                type="button"
                disabled={isBusy || actionPending}
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 ml-auto px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-300 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            ) : (
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={actionPending}
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isBusy || actionPending}
                  onClick={() => void handleDelete()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {actionPending ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            )}
          </div>

          {/* Extraction method & confidence summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-200 dark:border-slate-800 text-xs">
            <div className="text-slate-600 dark:text-slate-300">
              <span className="text-slate-500 dark:text-slate-400">Extraction method: </span>
              <span className="font-semibold">{formatExtractionMethod(record.extractionMethod)}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Confidence: </span>
              <span className={`font-semibold ${getConfidenceColorClass(record.confidenceLevel)}`}>
                {record.confidenceLevel}
              </span>
            </div>
          </div>

          {/* Source links */}
          <div className="flex flex-wrap gap-3">
            {safePageHref && (
              <a
                href={safePageHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open source webpage
              </a>
            )}
            {safeImgHref && (
              <a
                href={safeImgHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Original image URL
              </a>
            )}
          </div>

          {/* Toggle Paired .TXT view */}
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <button
              type="button"
              onClick={() => setShowTxt(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                !showTxt
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Structured Metadata
            </button>
            <button
              type="button"
              onClick={() => setShowTxt(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                showTxt
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Paired .txt File
            </button>
          </div>

          {!showTxt ? (
            <dl className="space-y-4">
              {fields.map((field) => (
                <div key={field.label}>
                  <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                    {field.label}
                  </dt>
                  <dd
                    dir="auto"
                    className={`text-sm leading-relaxed text-slate-900 dark:text-slate-100 break-words ${
                      field.mono ? 'font-mono text-xs text-slate-600 dark:text-slate-300' : ''
                    }`}
                  >
                    {field.value}
                  </dd>
                </div>
              ))}

              {record.occurrences.length > 1 && (
                <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-3">
                    Cross-Page Occurrences ({record.occurrences.length})
                  </h3>
                  <ul className="space-y-3">
                    {record.occurrences.map((occ, idx) => (
                      <li
                        key={occ.id}
                        className="pb-3 border-b border-slate-200/70 dark:border-slate-800/70 last:border-0 text-xs space-y-1"
                      >
                        <div className="font-mono text-slate-500 dark:text-slate-400 truncate">
                          {idx + 1}. {occ.webpageUrl}
                        </div>
                        <p dir="auto" className="text-slate-800 dark:text-slate-200">
                          {occ.caption}
                        </p>
                        <div className="text-slate-500 dark:text-slate-400">
                          {formatExtractionMethod(occ.extractionMethod)} · {occ.confidenceLevel}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </dl>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {record.txtFilename || `${record.id}.txt`}
                </span>
                <button
                  type="button"
                  onClick={handleCopyTxt}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy text'}
                </button>
              </div>
              <pre
                dir="auto"
                className="p-4 rounded-lg bg-slate-100 dark:bg-[#0a0f1a] border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words"
              >
                {txtPreview || 'Metadata file content unavailable.'}
              </pre>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
