import type { ConfidenceLevel, CrawlStatus, ExtractionMethod } from '../types/crawler';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatExtractionMethod(method: ExtractionMethod): string {
  switch (method) {
    case 'figure_figcaption':
      return 'Figure / Figcaption';
    case 'image_specific_caption':
      return 'Image-Specific Caption';
    case 'nearby_descriptive_text':
      return 'Nearby Descriptive Text';
    case 'alt_attribute':
      return 'Alt Attribute';
    case 'title_attribute':
      return 'Title Attribute';
    case 'surrounding_paragraph':
      return 'Surrounding Paragraph';
    case 'section_heading':
      return 'Section Heading';
    case 'page_title':
      return 'Page Title';
    default:
      return 'None Found';
  }
}

export function formatCrawlStatus(status: CrawlStatus): string {
  switch (status) {
    case 'idle':
      return 'Ready';
    case 'running':
      return 'Crawling';
    case 'paused':
      return 'Paused';
    case 'stopping':
      return 'Stopping';
    case 'completed':
      return 'Completed';
    case 'stopped':
      return 'Stopped';
    case 'error':
      return 'Error';
  }
}

export function getStatusColorClass(status: CrawlStatus): string {
  switch (status) {
    case 'running':
      return 'text-sky-600 dark:text-sky-400';
    case 'completed':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'paused':
    case 'stopping':
      return 'text-amber-600 dark:text-amber-400';
    case 'error':
      return 'text-rose-600 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-400';
  }
}

export function getConfidenceColorClass(level: ConfidenceLevel): string {
  switch (level) {
    case 'High':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'Medium':
      return 'text-sky-600 dark:text-sky-400';
    case 'Low':
      return 'text-amber-600 dark:text-amber-400';
    default:
      return 'text-slate-500 dark:text-slate-400';
  }
}

export function formatTimeShort(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return iso;
  }
}

export function safeExternalHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function computeProgressPercent(processed: number, discovered: number, maxPages: number, status: CrawlStatus): number {
  if (status === 'completed') return 100;
  const target = Math.max(1, Math.min(discovered || 1, maxPages || 1));
  return Math.min(100, Math.round((processed / target) * 100));
}
