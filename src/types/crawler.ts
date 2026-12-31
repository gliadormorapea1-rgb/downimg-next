export type CrawlStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'stopping'
  | 'completed'
  | 'stopped'
  | 'error';

export type ImageFormat = 'jpg' | 'jpeg' | 'png' | 'webp' | 'gif' | 'avif' | 'svg';

export type ExtractionMethod =
  | 'figure_figcaption'
  | 'image_specific_caption'
  | 'nearby_descriptive_text'
  | 'alt_attribute'
  | 'title_attribute'
  | 'surrounding_paragraph'
  | 'section_heading'
  | 'page_title'
  | 'none';

export type ConfidenceLevel = 'High' | 'Medium' | 'Low' | 'None';

export type DownloadStatus =
  | 'downloaded'
  | 'duplicate'
  | 'filtered'
  | 'failed';

export interface CrawlConfig {
  startUrl: string;
  archiveName: string;
  maxDepth: number;
  maxPages: number;
  concurrency: number;
  delayMs: number;
  respectRobots: boolean;
  minWidth: number;
  minHeight: number;
  minFileSizeBytes: number;
  allowedFormats: ImageFormat[];
  includeIconsAndLogos: boolean;
  useSampleFixture?: boolean;
}

export interface ImageOccurrence {
  id: string;
  imageId: string;
  webpageUrl: string;
  sourceDomain: string;
  pageTitle: string;
  sectionHeading: string;
  caption: string;
  description: string;
  surroundingContext: string;
  altText: string;
  titleAttr: string;
  extractionMethod: ExtractionMethod;
  confidenceLevel: ConfidenceLevel;
  category: string;
  discoveredAt: string;
}

export interface ImageRecord {
  id: string;
  filename: string;
  txtFilename: string;
  category: string;
  localFilePath: string;
  txtFilePath: string;
  previewUrl: string;
  imageHash: string;
  imageUrl: string;
  sourceWebpageUrl: string;
  sourceDomain: string;
  pageTitle: string;
  sectionHeading: string;
  caption: string;
  description: string;
  surroundingContext: string;
  altText: string;
  titleAttr: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  format: string;
  downloadStatus: DownloadStatus;
  errorMessage?: string;
  extractionMethod: ExtractionMethod;
  confidenceLevel: ConfidenceLevel;
  language: 'ar' | 'en' | 'mixed' | 'unknown';
  occurrences: ImageOccurrence[];
  createdAt: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface CrawlStats {
  discoveredPages: number;
  processedPages: number;
  queuedPages: number;
  downloadedImages: number;
  duplicateImages: number;
  filteredImages: number;
  failedDownloads: number;
  totalOccurrences: number;
}

export interface CrawlSessionSnapshot {
  sessionId: string;
  status: CrawlStatus;
  archiveName: string;
  startUrl: string;
  isSampleFixture: boolean;
  startedAt: string | null;
  updatedAt: string | null;
  finishedAt: string | null;
  canResume: boolean;
  config: CrawlConfig;
  stats: CrawlStats;
  currentUrl: string;
  recentLogs: LogEntry[];
  error?: string;
}

export interface PythonProjectFile {
  path: string;
  name: string;
  group: string;
  language: 'python' | 'text' | 'batch' | 'markdown' | 'html';
  sizeBytes: number;
  content?: string;
}

export interface ArchiveSummary {
  name: string;
  recordCount: number;
  updatedAt: string | null;
}

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = {
  startUrl: '',
  archiveName: 'Website_Archive',
  maxDepth: 2,
  maxPages: 25,
  concurrency: 3,
  delayMs: 350,
  respectRobots: true,
  minWidth: 160,
  minHeight: 120,
  minFileSizeBytes: 2048,
  allowedFormats: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'svg'],
  includeIconsAndLogos: false,
  useSampleFixture: false,
};

export const DESCRIPTION_NOT_AVAILABLE = 'Description not available.';
