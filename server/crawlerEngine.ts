import crypto from 'node:crypto';
import { imageSize } from 'image-size';
import {
  DEFAULT_CRAWL_CONFIG,
  DESCRIPTION_NOT_AVAILABLE,
  type CrawlConfig,
  type CrawlSessionSnapshot,
  type CrawlStats,
  type CrawlStatus,
  type ImageFormat,
  type ImageOccurrence,
  type ImageRecord,
} from '../src/types/crawler';
import { ArchiveStore } from './archiveStore';
import { extractImagesFromHtml } from './imageExtractor';
import { RobotsPolicy } from './robots';
import {
  getSamplePages,
  getSampleRobotsTxt,
  readSampleAsset,
  SAMPLE_FIXTURE_ORIGIN,
  SAMPLE_FIXTURE_START_URL,
} from './sampleFixture';
import { assertSafePublicUrl, detectLanguage, sanitizeArchiveName, validatePublicUrlSyntax } from './security';
import { deriveCategory, isLikelyHtmlPageUrl, isLikelyLoopUrl, isSameSite, normalizeUrl } from './urlUtils';

interface QueueItem {
  url: string;
  depth: number;
}

interface PersistedCrawlState {
  sessionId: string;
  config: CrawlConfig;
  isSampleFixture: boolean;
  rootUrl: string;
  queue: QueueItem[];
  visited: string[];
  queuedSet: string[];
  stats: CrawlStats;
  startedAt: string;
}

const MAX_HTML_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
const REQUEST_TIMEOUT_MS = 12_000;
const USER_AGENT = 'UniversalImageCrawler/1.0 (+https://example.org/bot; respectful public crawler)';

function sleepInterruptible(ms: number, shouldCancel: () => boolean): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const end = Date.now() + ms;
    const tick = () => {
      if (shouldCancel() || Date.now() >= end) {
        resolve();
        return;
      }
      setTimeout(tick, Math.min(120, end - Date.now()));
    };
    tick();
  });
}

function decodeHtmlBuffer(buffer: Buffer, contentType: string): string {
  const headerMatch = contentType.match(/charset=([^;\s'"]+)/i);
  let charset = headerMatch ? headerMatch[1].trim().toLowerCase() : '';
  if (!charset) {
    const headLatin = buffer.subarray(0, 2048).toString('latin1');
    const metaMatch =
      headLatin.match(/<meta[^>]+charset=["']?\s*([a-zA-Z0-9_\-]+)/i) ||
      headLatin.match(/<meta[^>]+content=["'][^"']*charset=([a-zA-Z0-9_\-]+)/i);
    if (metaMatch) charset = metaMatch[1].trim().toLowerCase();
  }
  if (charset && charset !== 'utf-8' && charset !== 'utf8') {
    try {
      return new TextDecoder(charset).decode(buffer);
    } catch {
      // fall back to UTF-8 if encoding label is unsupported
    }
  }
  return buffer.toString('utf-8');
}

function isNonImageContentType(mime: string): boolean {
  if (!mime) return false;
  return (
    mime.includes('text/html') ||
    mime.includes('application/xhtml') ||
    mime.includes('application/json') ||
    mime.includes('text/plain') ||
    mime.includes('text/css') ||
    mime.includes('application/javascript') ||
    mime.includes('text/javascript') ||
    mime.includes('application/pdf')
  );
}

function looksLikeHtmlDocument(buffer: Buffer): boolean {
  const head = buffer.subarray(0, 512).toString('utf-8').trimStart().toLowerCase();
  return (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.startsWith('<?xml') && head.includes('<html')
  );
}

function inferImageFormat(
  mime: string,
  url: string,
  buffer: Buffer
): { format: string; width: number; height: number; verified: boolean } {
  let detectedType = '';
  let width = 0;
  let height = 0;
  let verified = false;

  try {
    const dim = imageSize(buffer);
    width = dim.width || 0;
    height = dim.height || 0;
    detectedType = (dim.type || '').toLowerCase();
    if (detectedType) verified = true;
  } catch {
    // Check for genuine SVG markup (reject HTML error pages containing inline <svg>)
    const head = buffer.subarray(0, 1024).toString('utf-8').trimStart();
    if (!looksLikeHtmlDocument(buffer) && (/^<\?xml[^>]*\?>\s*<svg[\s>]/i.test(head) || /^<svg[\s>]/i.test(head) || (mime.includes('image/svg') && /<svg[\s>]/i.test(head)))) {
      detectedType = 'svg';
      verified = true;
      const wMatch = head.match(/\bwidth=["']?(\d+(?:\.\d+)?)/i);
      const hMatch = head.match(/\bheight=["']?(\d+(?:\.\d+)?)/i);
      const vbMatch = head.match(/viewBox=["'][\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)["']/i);
      width = wMatch ? Math.round(Number.parseFloat(wMatch[1])) : vbMatch ? Math.round(Number.parseFloat(vbMatch[1])) : 0;
      height = hMatch ? Math.round(Number.parseFloat(hMatch[1])) : vbMatch ? Math.round(Number.parseFloat(vbMatch[2])) : 0;
    }
  }

  if (!detectedType) {
    if (mime.includes('jpeg')) detectedType = 'jpg';
    else if (mime.includes('png')) detectedType = 'png';
    else if (mime.includes('webp')) detectedType = 'webp';
    else if (mime.includes('gif')) detectedType = 'gif';
    else if (mime.includes('avif')) detectedType = 'avif';
    else if (mime.includes('svg')) detectedType = 'svg';
    else {
      const m = url.match(/\.(jpe?g|jfif|png|webp|gif|avif|svg)(\?|#|$)/i);
      detectedType = m ? m[1].toLowerCase() : 'jpg';
    }
  }
  if (detectedType === 'jpeg' || detectedType === 'jfif') detectedType = 'jpg';
  return { format: detectedType, width, height, verified };
}

function isAllowedFormat(format: string, allowed: ImageFormat[]): boolean {
  const norm = format.toLowerCase();
  if (norm === 'jpg') return allowed.includes('jpg') || allowed.includes('jpeg');
  if (norm === 'jpeg') return allowed.includes('jpeg') || allowed.includes('jpg');
  return allowed.includes(norm as ImageFormat);
}

class HttpStatusError extends Error {
  public readonly status: number;
  public readonly retryAfterMs?: number;
  constructor(status: number, statusText: string, retryAfterMs?: number) {
    super(`HTTP ${status} ${statusText}`.trim());
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

async function fetchWithSafeRedirects(
  rawUrl: string,
  maxBytes: number,
  options: { maxRedirects?: number; referer?: string; accept?: string } = {}
): Promise<{ finalUrl: string; buffer: Buffer; contentType: string; status: number }> {
  const { maxRedirects = 5, referer, accept = 'text/html,application/xhtml+xml,image/*,*/*;q=0.8' } = options;
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl = await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        Accept: accept,
      };
      if (referer) headers.Referer = referer;
      const res = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers,
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!location) {
          throw new HttpStatusError(res.status, 'redirect without Location header');
        }
        currentUrl = new URL(location, safeUrl.toString()).toString();
        continue;
      }
      if (!res.ok) {
        const retryAfter = res.headers.get('retry-after');
        let retryAfterMs: number | undefined;
        if (retryAfter) {
          const sec = Number.parseFloat(retryAfter);
          if (Number.isFinite(sec) && sec >= 0) retryAfterMs = Math.min(sec * 1000, 5000);
        }
        await res.body?.cancel().catch(() => {});
        throw new HttpStatusError(res.status, res.statusText, retryAfterMs);
      }
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const contentLengthHeader = Number.parseInt(res.headers.get('content-length') || '', 10);
      if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new Error('Response exceeds safe download size limit');
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const reader = res.body?.getReader();
      if (!reader) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) throw new Error('Response exceeds safe size limit');
        return { finalUrl: safeUrl.toString(), buffer: buf, contentType, status: res.status };
      }
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Response exceeds safe download size limit');
        }
        chunks.push(Buffer.from(value));
      }
      return {
        finalUrl: safeUrl.toString(),
        buffer: Buffer.concat(chunks),
        contentType,
        status: res.status,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many HTTP redirects');
}

function isRetryableError(err: Error): boolean {
  if (err instanceof HttpStatusError) {
    return [408, 425, 429, 500, 502, 503, 504].includes(err.status);
  }
  return !/blocked|private|metadata|invalid|limit|unsupported|html|not found|too many/i.test(err.message);
}

async function fetchWithRetry(
  url: string,
  maxBytes: number,
  options: { retries?: number; referer?: string; accept?: string } = {}
): Promise<{ finalUrl: string; buffer: Buffer; contentType: string; status: number }> {
  const { retries = 2, referer, accept } = options;
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchWithSafeRedirects(url, maxBytes, { referer, accept });
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries && isRetryableError(lastErr)) {
        const retryWait =
          lastErr instanceof HttpStatusError && lastErr.retryAfterMs !== undefined
            ? lastErr.retryAfterMs
            : 350 * Math.pow(2, attempt);
        await new Promise((r) => setTimeout(r, retryWait));
        continue;
      }
      break;
    }
  }
  throw lastErr || new Error('Request failed');
}

export class CrawlerEngine {
  public readonly store: ArchiveStore;
  private status: CrawlStatus = 'idle';
  private sessionId = '';
  private config: CrawlConfig = { ...DEFAULT_CRAWL_CONFIG };
  private isSampleFixture = false;
  private rootUrl = '';
  private currentUrl = '';
  private startedAt: string | null = null;
  private updatedAt: string | null = null;
  private finishedAt: string | null = null;
  private lastError: string | undefined;
  private queue: QueueItem[] = [];
  private visited = new Set<string>();
  private queuedSet = new Set<string>();
  private robots = new RobotsPolicy();
  private samplePages: Map<string, string> = new Map();
  private pauseSignal = false;
  private stopSignal = false;
  private activePromise: Promise<void> | null = null;
  private inFlightHashes = new Map<string, Promise<void>>();
  private stats: CrawlStats = this.emptyStats();

  constructor(store: ArchiveStore) {
    this.store = store;
  }

  private emptyStats(): CrawlStats {
    return {
      discoveredPages: 0,
      processedPages: 0,
      queuedPages: 0,
      downloadedImages: 0,
      duplicateImages: 0,
      filteredImages: 0,
      failedDownloads: 0,
      totalOccurrences: 0,
    };
  }

  async initialize(): Promise<void> {
    await this.store.loadFromDisk();
    const saved = await this.store.loadCrawlState<PersistedCrawlState>();
    if (saved && saved.queue.length > 0) {
      this.sessionId = saved.sessionId;
      this.config = { ...DEFAULT_CRAWL_CONFIG, ...saved.config };
      this.isSampleFixture = saved.isSampleFixture;
      this.rootUrl = saved.rootUrl;
      this.queue = saved.queue;
      this.visited = new Set(saved.visited);
      this.queuedSet = new Set(saved.queuedSet);
      this.stats = saved.stats;
      this.startedAt = saved.startedAt;
      this.status = 'paused';
    } else if (this.store.records.length > 0) {
      this.recomputeStatsFromRecords();
    }
  }

  public recomputeStatsFromRecords(): void {
    const downloaded = this.store.records.filter((r) => r.downloadStatus === 'downloaded');
    this.stats.downloadedImages = downloaded.length;
    this.stats.failedDownloads = this.store.records.filter((r) => r.downloadStatus === 'failed').length;
    this.stats.filteredImages = this.store.records.filter((r) => r.downloadStatus === 'filtered').length;
    this.stats.totalOccurrences = downloaded.reduce((sum, r) => sum + Math.max(1, r.occurrences.length), 0);
  }

  async resetStateAfterArchiveClear(): Promise<void> {
    this.status = 'idle';
    this.sessionId = '';
    this.isSampleFixture = false;
    this.rootUrl = '';
    this.currentUrl = '';
    this.startedAt = null;
    this.updatedAt = null;
    this.finishedAt = null;
    this.lastError = undefined;
    this.queue = [];
    this.visited.clear();
    this.queuedSet.clear();
    this.inFlightHashes.clear();
    this.pauseSignal = false;
    this.stopSignal = false;
    this.stats = this.emptyStats();
  }

  async switchArchive(archiveName: string): Promise<CrawlSessionSnapshot> {
    if (this.status === 'running' || this.status === 'stopping') {
      throw new Error('Stop the active crawl before switching archives.');
    }
    const cleanName = sanitizeArchiveName(archiveName);
    await this.store.loadFromDisk(cleanName);
    this.config = { ...this.config, archiveName: cleanName };
    this.currentUrl = '';
    this.lastError = undefined;
    this.queue = [];
    this.visited.clear();
    this.queuedSet.clear();
    this.stats = this.emptyStats();
    const saved = await this.store.loadCrawlState<PersistedCrawlState>();
    if (saved && saved.queue.length > 0) {
      this.sessionId = saved.sessionId;
      this.config = { ...DEFAULT_CRAWL_CONFIG, ...saved.config, archiveName: cleanName };
      this.isSampleFixture = saved.isSampleFixture;
      this.rootUrl = saved.rootUrl;
      this.queue = saved.queue;
      this.visited = new Set(saved.visited);
      this.queuedSet = new Set(saved.queuedSet);
      this.stats = saved.stats;
      this.startedAt = saved.startedAt;
      this.status = 'paused';
    } else {
      this.sessionId = '';
      this.rootUrl = '';
      this.isSampleFixture = false;
      this.startedAt = null;
      this.finishedAt = null;
      this.status = 'idle';
      this.recomputeStatsFromRecords();
    }
    return this.getSnapshot();
  }

  async retryFailedRecords(recordId?: string): Promise<{ retried: number; recovered: number; stillFailed: number }> {
    if (this.status === 'running' || this.status === 'stopping') {
      throw new Error('Wait for the active crawl to finish before retrying failed downloads.');
    }
    const targets = this.store.records.filter(
      (r) => r.downloadStatus === 'failed' && (!recordId || r.id === recordId)
    );
    if (targets.length === 0) {
      return { retried: 0, recovered: 0, stillFailed: 0 };
    }
    let recovered = 0;
    let stillFailed = 0;

    for (const target of targets) {
      try {
        let buffer: Buffer;
        let contentType = '';
        if (this.isSampleFixture || target.imageUrl.startsWith(SAMPLE_FIXTURE_ORIGIN)) {
          const asset = await readSampleAsset(target.imageUrl);
          if (!asset) throw new Error(`Sample asset unavailable: ${target.imageUrl}`);
          buffer = asset.buffer;
          contentType = asset.mime;
        } else {
          const res = await fetchWithRetry(target.imageUrl, MAX_IMAGE_BYTES, {
            referer: target.sourceWebpageUrl || undefined,
            accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
          });
          if (isNonImageContentType(res.contentType) || looksLikeHtmlDocument(res.buffer)) {
            throw new Error(`Non-image response (${res.contentType || 'html'})`);
          }
          buffer = res.buffer;
          contentType = res.contentType;
        }

        const meta = inferImageFormat(contentType, target.imageUrl, buffer);
        if (!meta.verified && !contentType.startsWith('image/')) {
          throw new Error(`Unrecognized image format (${contentType || 'unknown'})`);
        }

        const imageHash = crypto.createHash('sha256').update(buffer).digest('hex');
        const existing = this.store.hashIndex.get(imageHash);
        if (existing) {
          const occ: ImageOccurrence = {
            id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            imageId: existing.id,
            webpageUrl: target.sourceWebpageUrl,
            sourceDomain: target.sourceDomain,
            pageTitle: target.pageTitle,
            sectionHeading: target.sectionHeading,
            caption: target.caption,
            description: target.description,
            surroundingContext: target.surroundingContext,
            altText: target.altText,
            titleAttr: target.titleAttr,
            extractionMethod: target.extractionMethod,
            confidenceLevel: target.confidenceLevel,
            category: target.category,
            discoveredAt: new Date().toISOString(),
          };
          if (!existing.occurrences.some((o) => o.webpageUrl === target.sourceWebpageUrl)) {
            existing.occurrences.push(occ);
            await this.store.updatePairedTxt(existing);
          }
          this.store.records = this.store.records.filter((r) => r.id !== target.id);
          recovered += 1;
          await this.store.appendLog('success', `Retry matched existing image ${existing.filename} via SHA-256.`);
          continue;
        }

        const { seq, imageFilename, txtFilename } = this.store.nextSequenceFilename(meta.format);
        const newId = `IMG-${String(seq).padStart(4, '0')}`;
        const occ: ImageOccurrence = {
          id: `occ-${seq}-1`,
          imageId: newId,
          webpageUrl: target.sourceWebpageUrl,
          sourceDomain: target.sourceDomain,
          pageTitle: target.pageTitle,
          sectionHeading: target.sectionHeading,
          caption: target.caption,
          description: target.description,
          surroundingContext: target.surroundingContext,
          altText: target.altText,
          titleAttr: target.titleAttr,
          extractionMethod: target.extractionMethod,
          confidenceLevel: target.confidenceLevel,
          category: target.category,
          discoveredAt: new Date().toISOString(),
        };

        target.id = newId;
        target.filename = imageFilename;
        target.txtFilename = txtFilename;
        target.imageHash = imageHash;
        target.width = meta.width;
        target.height = meta.height;
        target.fileSizeBytes = buffer.byteLength;
        target.format = meta.format;
        target.downloadStatus = 'downloaded';
        delete target.errorMessage;
        target.occurrences = [occ];

        const savedPaths = await this.store.writeImageAndMetadata(
          target.category,
          imageFilename,
          txtFilename,
          buffer,
          target
        );
        target.localFilePath = savedPaths.localFilePath;
        target.txtFilePath = savedPaths.txtFilePath;
        target.previewUrl = savedPaths.previewUrl;
        this.store.hashIndex.set(imageHash, target);
        recovered += 1;
        await this.store.appendLog('success', `Recovered ${target.category}/${imageFilename} on retry.`);
      } catch (err) {
        stillFailed += 1;
        target.errorMessage = err instanceof Error ? err.message : String(err);
        await this.store.appendLog('error', `Retry failed (${target.imageUrl}): ${target.errorMessage}`);
      }
    }

    this.recomputeStatsFromRecords();
    await this.store.persistDatabase();
    return { retried: targets.length, recovered, stillFailed };
  }

  getSnapshot(): CrawlSessionSnapshot {
    return {
      sessionId: this.sessionId,
      status: this.status,
      archiveName: this.store.archiveName,
      startUrl: this.rootUrl || this.config.startUrl,
      isSampleFixture: this.isSampleFixture,
      startedAt: this.startedAt,
      updatedAt: this.updatedAt,
      finishedAt: this.finishedAt,
      canResume: this.status === 'paused' && this.queue.length > 0,
      config: this.config,
      stats: { ...this.stats, queuedPages: this.queue.length },
      currentUrl: this.currentUrl,
      recentLogs: this.store.logs.slice(-150),
      error: this.lastError,
    };
  }

  async start(rawConfig: Partial<CrawlConfig>): Promise<CrawlSessionSnapshot> {
    if (this.status === 'running' || this.status === 'stopping') {
      throw new Error('A crawl session is already active. Wait for it to stop first.');
    }

    const useSample = Boolean(rawConfig.useSampleFixture);
    const merged: CrawlConfig = {
      ...DEFAULT_CRAWL_CONFIG,
      ...rawConfig,
      archiveName: sanitizeArchiveName(rawConfig.archiveName || DEFAULT_CRAWL_CONFIG.archiveName),
      maxDepth: Math.max(0, Math.min(6, Number(rawConfig.maxDepth ?? 2))),
      maxPages: Math.max(1, Math.min(200, Number(rawConfig.maxPages ?? 25))),
      concurrency: Math.max(1, Math.min(6, Number(rawConfig.concurrency ?? 3))),
      delayMs: Math.max(0, Math.min(5000, Number(rawConfig.delayMs ?? 350))),
      minWidth: Math.max(0, Math.min(4000, Number(rawConfig.minWidth ?? 160))),
      minHeight: Math.max(0, Math.min(4000, Number(rawConfig.minHeight ?? 120))),
      minFileSizeBytes: Math.max(0, Number(rawConfig.minFileSizeBytes ?? 2048)),
      allowedFormats:
        Array.isArray(rawConfig.allowedFormats) && rawConfig.allowedFormats.length > 0
          ? rawConfig.allowedFormats
          : [...DEFAULT_CRAWL_CONFIG.allowedFormats],
      useSampleFixture: useSample,
    };

    let normalizedStart = SAMPLE_FIXTURE_START_URL;
    if (!useSample) {
      const check = validatePublicUrlSyntax(merged.startUrl);
      if (!check.valid || !check.normalized) {
        throw new Error(check.reason || 'Please enter a valid public URL.');
      }
      await assertSafePublicUrl(check.normalized);
      normalizedStart = normalizeUrl(check.normalized) || check.normalized;
    }

    merged.startUrl = normalizedStart;
    this.config = merged;
    this.isSampleFixture = useSample;
    this.rootUrl = normalizedStart;
    this.sessionId = `crawl-${Date.now()}`;
    this.pauseSignal = false;
    this.stopSignal = false;
    this.lastError = undefined;
    this.startedAt = new Date().toISOString();
    this.finishedAt = null;
    this.updatedAt = this.startedAt;
    this.queue = [{ url: normalizedStart, depth: 0 }];
    this.visited = new Set();
    this.queuedSet = new Set([normalizedStart]);
    this.stats = { ...this.emptyStats(), discoveredPages: 1, queuedPages: 1 };
    this.status = 'running';

    await this.store.resetArchive(merged.archiveName);
    await this.store.appendLog(
      'info',
      useSample
        ? `Started bilingual sample archive crawl (${SAMPLE_FIXTURE_ORIGIN}) into ${this.store.archiveName}`
        : `Started crawling ${normalizedStart} (max depth: ${merged.maxDepth}, max pages: ${merged.maxPages})`
    );

    if (useSample) {
      this.samplePages = getSamplePages();
      this.robots = RobotsPolicy.parse(getSampleRobotsTxt());
      await this.store.appendLog('info', 'Loaded robots.txt policy for sample heritage site.');
    } else if (merged.respectRobots) {
      await this.loadRemoteRobots(normalizedStart);
    } else {
      this.robots = new RobotsPolicy();
    }

    this.activePromise = this.runLoop();
    return this.getSnapshot();
  }

  private async loadRemoteRobots(startUrl: string): Promise<void> {
    try {
      const origin = new URL(startUrl).origin;
      const robotsUrl = `${origin}/robots.txt`;
      const res = await fetchWithSafeRedirects(robotsUrl, 256 * 1024, { maxRedirects: 3 });
      this.robots = RobotsPolicy.parse(res.buffer.toString('utf-8'), USER_AGENT);
      await this.store.appendLog('info', `Loaded robots.txt rules from ${robotsUrl}`);
    } catch {
      this.robots = new RobotsPolicy();
      await this.store.appendLog('warning', 'No accessible robots.txt found; continuing with polite crawl delay.');
    }
  }

  async pause(): Promise<CrawlSessionSnapshot> {
    if (this.status === 'running') {
      this.pauseSignal = true;
      await this.store.appendLog('warning', 'Pause requested — saving progress after current page.');
    }
    return this.getSnapshot();
  }

  async resume(): Promise<CrawlSessionSnapshot> {
    if (this.status !== 'paused' || this.queue.length === 0) {
      throw new Error('No paused crawl session available to resume.');
    }
    this.pauseSignal = false;
    this.stopSignal = false;
    this.status = 'running';
    if (this.isSampleFixture && this.samplePages.size === 0) {
      this.samplePages = getSamplePages();
    }
    await this.store.appendLog('info', `Resumed crawling session (${this.queue.length} pages remaining in queue).`);
    this.activePromise = this.runLoop();
    return this.getSnapshot();
  }

  async stop(): Promise<CrawlSessionSnapshot> {
    if (this.status === 'running') {
      this.stopSignal = true;
      this.status = 'stopping';
      await this.store.appendLog('warning', 'Stop requested — finishing active request and cleaning up.');
    } else if (this.status === 'paused') {
      this.status = 'stopped';
      this.finishedAt = new Date().toISOString();
      await this.store.clearCrawlState();
      await this.store.appendLog('info', 'Paused crawl session stopped by user.');
    }
    return this.getSnapshot();
  }

  private async persistState(): Promise<void> {
    await this.store.saveCrawlState({
      sessionId: this.sessionId,
      config: this.config,
      isSampleFixture: this.isSampleFixture,
      rootUrl: this.rootUrl,
      queue: this.queue,
      visited: [...this.visited],
      queuedSet: [...this.queuedSet],
      stats: this.stats,
      startedAt: this.startedAt || new Date().toISOString(),
    });
  }

  private async runLoop(): Promise<void> {
    try {
      while (this.queue.length > 0 && this.stats.processedPages < this.config.maxPages) {
        if (this.stopSignal) {
          this.status = 'stopped';
          this.finishedAt = new Date().toISOString();
          await this.store.clearCrawlState();
          await this.store.persistDatabase();
          await this.store.appendLog('info', 'Crawl stopped cleanly by user.');
          return;
        }
        if (this.pauseSignal) {
          this.status = 'paused';
          await this.persistState();
          await this.store.persistDatabase();
          await this.store.appendLog('info', `Session paused cleanly with ${this.queue.length} queued pages saved.`);
          return;
        }

        const item = this.queue.shift()!;
        if (this.visited.has(item.url)) continue;
        this.visited.add(item.url);

        if (this.config.respectRobots && !this.robots.isAllowed(item.url)) {
          await this.store.appendLog('warning', `Skipped by robots.txt: ${item.url}`);
          continue;
        }

        this.currentUrl = item.url;
        this.updatedAt = new Date().toISOString();

        try {
          await this.processPage(item);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await this.store.appendLog('error', `Failed page ${item.url}: ${msg}`);
        }

        this.stats.processedPages += 1;
        this.stats.queuedPages = this.queue.length;
        this.updatedAt = new Date().toISOString();
        await this.store.persistDatabase();
        await this.persistState();

        const effectiveDelay = Math.max(
          this.isSampleFixture ? 220 : this.config.delayMs,
          this.robots.crawlDelayMs || 0
        );
        if (this.queue.length > 0 && effectiveDelay > 0 && !this.stopSignal && !this.pauseSignal) {
          await sleepInterruptible(effectiveDelay, () => this.stopSignal || this.pauseSignal);
        }
      }

      this.status = 'completed';
      this.currentUrl = '';
      this.finishedAt = new Date().toISOString();
      this.updatedAt = this.finishedAt;
      await this.store.clearCrawlState();
      await this.store.persistDatabase();
      await this.store.appendLog(
        'success',
        `Crawl finished: ${this.stats.processedPages} pages processed, ${this.stats.downloadedImages} unique images saved, ${this.stats.duplicateImages} duplicates merged.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.status = 'error';
      this.lastError = msg;
      this.finishedAt = new Date().toISOString();
      await this.store.appendLog('error', `Crawler error: ${msg}`);
      await this.store.persistDatabase();
    } finally {
      this.activePromise = null;
    }
  }

  private async processPage(item: QueueItem): Promise<void> {
    let html = '';
    let effectivePageUrl = item.url;
    if (this.isSampleFixture) {
      const pageHtml = this.samplePages.get(item.url);
      if (!pageHtml) {
        throw new Error('Sample page not found');
      }
      html = pageHtml;
    } else {
      const res = await fetchWithRetry(item.url, MAX_HTML_BYTES, {
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      });
      if (!res.contentType.includes('html') && !res.contentType.includes('xml')) {
        await this.store.appendLog('info', `Skipped non-HTML resource (${res.contentType || 'unknown'}): ${item.url}`);
        return;
      }
      effectivePageUrl = res.finalUrl || item.url;
      if (effectivePageUrl !== item.url) {
        this.visited.add(effectivePageUrl);
      }
      html = decodeHtmlBuffer(res.buffer, res.contentType);
    }

    const { pageTitle, candidates, internalLinks } = extractImagesFromHtml(html, effectivePageUrl);
    await this.store.appendLog(
      'info',
      `Parsed "${pageTitle || effectivePageUrl}" — ${candidates.length} image(s), ${internalLinks.length} link(s)`
    );

    // Enqueue discovered internal links
    if (item.depth < this.config.maxDepth) {
      for (const link of internalLinks) {
        if (!isSameSite(link, this.rootUrl)) continue;
        if (!isLikelyHtmlPageUrl(link)) continue;
        if (isLikelyLoopUrl(link)) continue;
        if (this.config.respectRobots && !this.robots.isAllowed(link)) continue;
        if (this.visited.has(link) || this.queuedSet.has(link)) continue;
        if (this.stats.discoveredPages >= this.config.maxPages * 3) break;
        this.queuedSet.add(link);
        this.queue.push({ url: link, depth: item.depth + 1 });
        this.stats.discoveredPages += 1;
      }
    }

    // Download images with bounded concurrency
    const concurrency = Math.max(1, this.config.concurrency);
    for (let i = 0; i < candidates.length; i += concurrency) {
      if (this.stopSignal) break;
      const batch = candidates.slice(i, i + concurrency);
      await Promise.all(
        batch.map((candidate) => this.processImageCandidate(candidate, effectivePageUrl, pageTitle))
      );
    }
  }

  private async processImageCandidate(
    candidate: ReturnType<typeof extractImagesFromHtml>['candidates'][number],
    webpageUrl: string,
    pageTitle: string
  ): Promise<void> {
    const sourceDomain = new URL(webpageUrl).hostname.replace(/^www\./, '');
    const bundle = candidate.captionBundle;
    const category = deriveCategory(bundle.sectionHeading, webpageUrl);

    if (candidate.isLikelyIconOrLogo && !this.config.includeIconsAndLogos) {
      this.stats.filteredImages += 1;
      await this.store.appendLog('info', `Filtered icon/logo: ${candidate.imageUrl}`);
      return;
    }

    try {
      let buffer: Buffer;
      let contentType = '';

      if (this.isSampleFixture) {
        const asset = await readSampleAsset(candidate.imageUrl);
        if (!asset) {
          throw new Error(`Sample asset unavailable: ${candidate.imageUrl}`);
        }
        buffer = asset.buffer;
        contentType = asset.mime;
      } else {
        const res = await fetchWithRetry(candidate.imageUrl, MAX_IMAGE_BYTES, {
          referer: webpageUrl,
          accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        });
        if (isNonImageContentType(res.contentType) || looksLikeHtmlDocument(res.buffer)) {
          throw new Error(`Server returned non-image content (${res.contentType || 'html'})`);
        }
        if (
          !res.contentType.startsWith('image/') &&
          !/\.(jpe?g|jfif|png|webp|gif|avif|svg|bmp)(\?|#|$)/i.test(candidate.imageUrl)
        ) {
          throw new Error(`Unsupported content-type: ${res.contentType || 'unknown'}`);
        }
        buffer = res.buffer;
        contentType = res.contentType;
      }

      const meta = inferImageFormat(contentType, candidate.imageUrl, buffer);
      if (!meta.verified && !contentType.startsWith('image/')) {
        throw new Error(`Unrecognized image binary data (${contentType || 'unknown'})`);
      }
      if (!isAllowedFormat(meta.format, this.config.allowedFormats)) {
        this.stats.filteredImages += 1;
        await this.store.appendLog('info', `Filtered format (.${meta.format}): ${candidate.imageUrl}`);
        return;
      }

      if (
        (this.config.minWidth > 0 && meta.width > 0 && meta.width < this.config.minWidth) ||
        (this.config.minHeight > 0 && meta.height > 0 && meta.height < this.config.minHeight) ||
        (this.config.minFileSizeBytes > 0 && buffer.byteLength < this.config.minFileSizeBytes)
      ) {
        this.stats.filteredImages += 1;
        await this.store.appendLog(
          'info',
          `Filtered small image (${meta.width}x${meta.height}, ${buffer.byteLength}B): ${candidate.imageUrl}`
        );
        return;
      }

      const imageHash = crypto.createHash('sha256').update(buffer).digest('hex');

      // Serialize deduplication & writes per SHA-256 hash so parallel downloads cannot save duplicates
      while (this.inFlightHashes.has(imageHash)) {
        await this.inFlightHashes.get(imageHash);
      }

      let releaseHashLock!: () => void;
      const hashLock = new Promise<void>((resolve) => {
        releaseHashLock = resolve;
      });
      this.inFlightHashes.set(imageHash, hashLock);

      try {
        const existing = this.store.hashIndex.get(imageHash);

        if (existing) {
          const occurrence: ImageOccurrence = {
            id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            imageId: existing.id,
            webpageUrl,
            sourceDomain,
            pageTitle: bundle.pageTitle || pageTitle,
            sectionHeading: bundle.sectionHeading,
            caption: bundle.caption,
            description: bundle.description,
            surroundingContext: bundle.surroundingContext,
            altText: bundle.altText,
            titleAttr: bundle.titleAttr,
            extractionMethod: bundle.extractionMethod,
            confidenceLevel: bundle.confidenceLevel,
            category,
            discoveredAt: new Date().toISOString(),
          };
          const alreadyLoggedSamePage = existing.occurrences.some((o) => o.webpageUrl === webpageUrl);
          if (!alreadyLoggedSamePage) {
            existing.occurrences.push(occurrence);
            this.stats.totalOccurrences += 1;
            await this.store.updatePairedTxt(existing);
          }
          this.stats.duplicateImages += 1;
          await this.store.appendLog(
            'info',
            `Duplicate skipped via SHA-256 hash — linked reference to ${existing.filename} (${webpageUrl})`
          );
          return;
        }

        const { seq, imageFilename, txtFilename } = this.store.nextSequenceFilename(meta.format);
        const imageId = `IMG-${String(seq).padStart(4, '0')}`;
        const combinedText = `${bundle.caption} ${bundle.description} ${bundle.sectionHeading} ${bundle.pageTitle}`;
        const language = detectLanguage(combinedText === DESCRIPTION_NOT_AVAILABLE ? pageTitle : combinedText);

        const occurrence: ImageOccurrence = {
          id: `occ-${seq}-1`,
          imageId,
          webpageUrl,
          sourceDomain,
          pageTitle: bundle.pageTitle || pageTitle,
          sectionHeading: bundle.sectionHeading,
          caption: bundle.caption,
          description: bundle.description,
          surroundingContext: bundle.surroundingContext,
          altText: bundle.altText,
          titleAttr: bundle.titleAttr,
          extractionMethod: bundle.extractionMethod,
          confidenceLevel: bundle.confidenceLevel,
          category,
          discoveredAt: new Date().toISOString(),
        };

        const record: ImageRecord = {
          id: imageId,
          filename: imageFilename,
          txtFilename,
          category,
          localFilePath: '',
          txtFilePath: '',
          previewUrl: '',
          imageHash,
          imageUrl: candidate.imageUrl,
          sourceWebpageUrl: webpageUrl,
          sourceDomain,
          pageTitle: bundle.pageTitle || pageTitle,
          sectionHeading: bundle.sectionHeading,
          caption: bundle.caption,
          description: bundle.description,
          surroundingContext: bundle.surroundingContext,
          altText: bundle.altText,
          titleAttr: bundle.titleAttr,
          width: meta.width,
          height: meta.height,
          fileSizeBytes: buffer.byteLength,
          format: meta.format,
          downloadStatus: 'downloaded',
          extractionMethod: bundle.extractionMethod,
          confidenceLevel: bundle.confidenceLevel,
          language,
          occurrences: [occurrence],
          createdAt: new Date().toISOString(),
        };

        const savedPaths = await this.store.writeImageAndMetadata(
          category,
          imageFilename,
          txtFilename,
          buffer,
          record
        );
        record.localFilePath = savedPaths.localFilePath;
        record.txtFilePath = savedPaths.txtFilePath;
        record.previewUrl = savedPaths.previewUrl;

        this.store.records.push(record);
        this.store.hashIndex.set(imageHash, record);
        this.stats.downloadedImages += 1;
        this.stats.totalOccurrences += 1;

        await this.store.appendLog(
          'success',
          `Saved ${category}/${imageFilename} (${meta.width}x${meta.height}, ${bundle.extractionMethod}, ${bundle.confidenceLevel})`
        );
      } finally {
        this.inFlightHashes.delete(imageHash);
        releaseHashLock();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.stats.failedDownloads += 1;
      const failId = `ERR-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      this.store.records.push({
        id: failId,
        filename: '',
        txtFilename: '',
        category,
        localFilePath: '',
        txtFilePath: '',
        previewUrl: '',
        imageHash: '',
        imageUrl: candidate.imageUrl,
        sourceWebpageUrl: webpageUrl,
        sourceDomain,
        pageTitle: bundle.pageTitle || pageTitle,
        sectionHeading: bundle.sectionHeading,
        caption: bundle.caption,
        description: bundle.description,
        surroundingContext: bundle.surroundingContext,
        altText: bundle.altText,
        titleAttr: bundle.titleAttr,
        width: 0,
        height: 0,
        fileSizeBytes: 0,
        format: '',
        downloadStatus: 'failed',
        errorMessage: msg,
        extractionMethod: bundle.extractionMethod,
        confidenceLevel: bundle.confidenceLevel,
        language: detectLanguage(bundle.caption),
        occurrences: [],
        createdAt: new Date().toISOString(),
      });
      await this.store.appendLog('error', `Image download failed (${candidate.imageUrl}): ${msg}`);
    }
  }
}
