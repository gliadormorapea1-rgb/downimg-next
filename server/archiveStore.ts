import { ZipArchive } from 'archiver';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ImageRecord, LogEntry } from '../src/types/crawler';
import { normalizeSearchText, safeResolveWithin, sanitizeArchiveName, sanitizeSegment } from './security';

export interface SearchFilterOptions {
  query?: string;
  category?: string;
  status?: string;
  method?: string;
  language?: string;
  domain?: string;
}

export function formatPairedTxtContent(record: ImageRecord): string {
  const lines: string[] = [
    `Image filename: ${record.filename}`,
    `Image caption: ${record.caption}`,
    `Image description: ${record.description}`,
    `Surrounding context: ${record.surroundingContext || 'N/A'}`,
    `Section heading: ${record.sectionHeading || 'N/A'}`,
    `Page title: ${record.pageTitle || 'N/A'}`,
    `Original image URL: ${record.imageUrl}`,
    `Original webpage URL: ${record.sourceWebpageUrl}`,
    `Alt text: ${record.altText || 'N/A'}`,
    `Title attribute: ${record.titleAttr || 'N/A'}`,
    `Extraction method: ${record.extractionMethod}`,
    `Confidence level: ${record.confidenceLevel}`,
  ];

  if (record.occurrences.length > 1) {
    lines.push('');
    lines.push(`Additional page references (${record.occurrences.length} total occurrences):`);
    record.occurrences.forEach((occ, index) => {
      lines.push(`--- Occurrence ${index + 1} ---`);
      lines.push(`Webpage URL: ${occ.webpageUrl}`);
      lines.push(`Page title: ${occ.pageTitle || 'N/A'}`);
      lines.push(`Section heading: ${occ.sectionHeading || 'N/A'}`);
      lines.push(`Caption: ${occ.caption}`);
      lines.push(`Extraction method: ${occ.extractionMethod} (${occ.confidenceLevel})`);
    });
  }

  return lines.join('\n') + '\n';
}

export function filterImageRecords(
  records: ImageRecord[],
  options: SearchFilterOptions
): ImageRecord[] {
  const normQuery = normalizeSearchText(options.query || '');
  const terms = normQuery.split(/\s+/).filter(Boolean);

  return records.filter((rec) => {
    if (options.category && options.category !== 'all' && rec.category !== options.category) {
      return false;
    }
    if (options.status && options.status !== 'all' && rec.downloadStatus !== options.status) {
      return false;
    }
    if (options.method && options.method !== 'all' && rec.extractionMethod !== options.method) {
      return false;
    }
    if (options.language && options.language !== 'all' && rec.language !== options.language) {
      return false;
    }
    if (options.domain && options.domain !== 'all' && rec.sourceDomain !== options.domain) {
      return false;
    }
    if (terms.length > 0) {
      const haystack = normalizeSearchText(
        [
          rec.filename,
          rec.caption,
          rec.description,
          rec.surroundingContext,
          rec.sectionHeading,
          rec.pageTitle,
          rec.sourceDomain,
          rec.sourceWebpageUrl,
          rec.altText,
          rec.category,
          ...rec.occurrences.map((o) => `${o.caption} ${o.pageTitle} ${o.webpageUrl} ${o.sectionHeading}`),
        ].join(' ')
      );
      return terms.every((term) => haystack.includes(term));
    }
    return true;
  });
}

export class ArchiveStore {
  public readonly baseArchivesRoot: string;
  public archiveName: string;
  public records: ImageRecord[] = [];
  public hashIndex = new Map<string, ImageRecord>();
  public logs: LogEntry[] = [];
  private imageSeq = 0;
  private persistQueue: Promise<void> = Promise.resolve();

  constructor(baseArchivesRoot = path.resolve(process.cwd(), 'archives'), archiveName = 'Website_Archive') {
    this.baseArchivesRoot = baseArchivesRoot;
    this.archiveName = sanitizeArchiveName(archiveName);
  }

  get archiveDir(): string {
    return safeResolveWithin(this.baseArchivesRoot, this.archiveName);
  }

  get imagesDir(): string {
    return safeResolveWithin(this.archiveDir, 'Images');
  }

  get databaseDir(): string {
    return safeResolveWithin(this.archiveDir, 'Database');
  }

  get exportsDir(): string {
    return safeResolveWithin(this.archiveDir, 'Exports');
  }

  get logsDir(): string {
    return safeResolveWithin(this.archiveDir, 'Logs');
  }

  get dbFilePath(): string {
    return safeResolveWithin(this.databaseDir, 'images_index_db.json');
  }

  get logFilePath(): string {
    return safeResolveWithin(this.logsDir, 'crawler.log');
  }

  get stateFilePath(): string {
    return safeResolveWithin(this.databaseDir, 'crawl_state.json');
  }

  async ensureDirectories(): Promise<void> {
    await fsp.mkdir(this.imagesDir, { recursive: true });
    await fsp.mkdir(this.databaseDir, { recursive: true });
    await fsp.mkdir(this.exportsDir, { recursive: true });
    await fsp.mkdir(this.logsDir, { recursive: true });
  }

  async listArchives(): Promise<Array<{ name: string; recordCount: number; updatedAt: string | null }>> {
    await fsp.mkdir(this.baseArchivesRoot, { recursive: true });
    const entries = await fsp.readdir(this.baseArchivesRoot, { withFileTypes: true });
    const results: Array<{ name: string; recordCount: number; updatedAt: string | null }> = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      try {
        const dir = safeResolveWithin(this.baseArchivesRoot, entry.name);
        const dbPath = safeResolveWithin(dir, 'Database', 'images_index_db.json');
        let recordCount = 0;
        let updatedAt: string | null = null;
        try {
          const raw = await fsp.readFile(dbPath, 'utf-8');
          const parsed = JSON.parse(raw) as { records?: unknown[]; updatedAt?: string };
          recordCount = Array.isArray(parsed.records) ? parsed.records.length : 0;
          updatedAt = typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null;
        } catch {
          const st = await fsp.stat(dir);
          updatedAt = st.mtime.toISOString();
        }
        results.push({ name: entry.name, recordCount, updatedAt });
      } catch {
        // skip invalid directories
      }
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

  async resetArchive(newArchiveName?: string): Promise<void> {
    if (newArchiveName) {
      this.archiveName = sanitizeArchiveName(newArchiveName);
    }
    this.records = [];
    this.hashIndex.clear();
    this.logs = [];
    this.imageSeq = 0;
    await this.persistQueue.catch(() => {});
    await fsp.rm(this.archiveDir, { recursive: true, force: true });
    await this.ensureDirectories();
    await this.persistDatabase();
  }

  async loadFromDisk(archiveName?: string): Promise<void> {
    if (archiveName) {
      this.archiveName = sanitizeArchiveName(archiveName);
    }
    await this.ensureDirectories();
    try {
      const raw = await fsp.readFile(this.dbFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as { records?: ImageRecord[]; imageSeq?: number; logs?: LogEntry[] };
      this.records = Array.isArray(parsed.records) ? parsed.records : [];
      this.imageSeq = typeof parsed.imageSeq === 'number' ? parsed.imageSeq : this.records.length;
      this.logs = Array.isArray(parsed.logs) ? parsed.logs.slice(-500) : [];
      this.hashIndex.clear();
      for (const r of this.records) {
        if (r.imageHash && r.downloadStatus === 'downloaded') {
          this.hashIndex.set(r.imageHash, r);
        }
      }
    } catch {
      this.records = [];
      this.hashIndex.clear();
      this.imageSeq = 0;
      this.logs = [];
    }
  }

  nextSequenceFilename(ext: string): { seq: number; imageFilename: string; txtFilename: string } {
    this.imageSeq += 1;
    const padded = String(this.imageSeq).padStart(4, '0');
    const cleanExt = sanitizeSegment(ext.replace(/^\./, '').toLowerCase(), 'jpg');
    return {
      seq: this.imageSeq,
      imageFilename: `image_${padded}.${cleanExt}`,
      txtFilename: `image_${padded}.txt`,
    };
  }

  async writeImageAndMetadata(
    category: string,
    imageFilename: string,
    txtFilename: string,
    imageBuffer: Buffer,
    record: ImageRecord
  ): Promise<{ localFilePath: string; txtFilePath: string; previewUrl: string }> {
    const safeCategory = sanitizeSegment(category, 'Uncategorized');
    const categoryDir = safeResolveWithin(this.imagesDir, safeCategory);
    await fsp.mkdir(categoryDir, { recursive: true });

    const imgDiskPath = safeResolveWithin(categoryDir, imageFilename);
    const txtDiskPath = safeResolveWithin(categoryDir, txtFilename);
    await fsp.writeFile(imgDiskPath, imageBuffer);
    await fsp.writeFile(txtDiskPath, formatPairedTxtContent(record), 'utf-8');

    const relImg = `Images/${safeCategory}/${imageFilename}`;
    const relTxt = `Images/${safeCategory}/${txtFilename}`;
    const previewUrl = `/api/archive-file/${encodeURIComponent(this.archiveName)}/${encodeURIComponent(safeCategory)}/${encodeURIComponent(imageFilename)}`;
    return { localFilePath: relImg, txtFilePath: relTxt, previewUrl };
  }

  async updatePairedTxt(record: ImageRecord): Promise<void> {
    if (!record.txtFilePath || record.downloadStatus !== 'downloaded') return;
    const parts = record.txtFilePath.split('/');
    if (parts.length !== 3) return;
    const txtDiskPath = safeResolveWithin(this.imagesDir, parts[1], parts[2]);
    await fsp.writeFile(txtDiskPath, formatPairedTxtContent(record), 'utf-8');
  }

  async deleteRecord(recordId: string): Promise<ImageRecord | null> {
    const idx = this.records.findIndex((r) => r.id === recordId);
    if (idx === -1) return null;
    const [removed] = this.records.splice(idx, 1);
    if (removed.imageHash && this.hashIndex.get(removed.imageHash)?.id === removed.id) {
      this.hashIndex.delete(removed.imageHash);
    }
    for (const rel of [removed.localFilePath, removed.txtFilePath]) {
      if (!rel) continue;
      const parts = rel.split('/');
      if (parts.length === 3) {
        try {
          const diskPath = safeResolveWithin(this.imagesDir, parts[1], parts[2]);
          await fsp.rm(diskPath, { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
    await this.persistDatabase();
    return removed;
  }

  async clearLogs(): Promise<void> {
    this.logs = [];
    try {
      await this.ensureDirectories();
      await fsp.writeFile(this.logFilePath, '', 'utf-8');
    } catch {
      // ignore
    }
    await this.persistDatabase();
  }

  async appendLog(level: LogEntry['level'], message: string): Promise<LogEntry> {
    const entry: LogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      level,
      message,
    };
    this.logs.push(entry);
    if (this.logs.length > 500) {
      this.logs = this.logs.slice(-500);
    }
    try {
      await this.ensureDirectories();
      await fsp.appendFile(
        this.logFilePath,
        `[${entry.timestamp}] [${entry.level.toUpperCase()}] ${entry.message}\n`,
        'utf-8'
      );
    } catch {
      // keep running even if log append fails
    }
    return entry;
  }

  async persistDatabase(): Promise<void> {
    const run = async () => {
      await this.ensureDirectories();
      const payload = JSON.stringify(
        {
          archiveName: this.archiveName,
          updatedAt: new Date().toISOString(),
          imageSeq: this.imageSeq,
          records: this.records,
          logs: this.logs.slice(-300),
        },
        null,
        2
      );
      const tmp = `${this.dbFilePath}.${process.pid}.${Date.now()}.tmp`;
      await fsp.writeFile(tmp, payload, 'utf-8');
      await fsp.rename(tmp, this.dbFilePath);
    };
    const next = this.persistQueue.then(run, run);
    this.persistQueue = next.catch(() => {});
    await next;
  }

  async saveCrawlState(state: unknown): Promise<void> {
    await this.ensureDirectories();
    const tmp = `${this.stateFilePath}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(state, null, 2), 'utf-8');
    await fsp.rename(tmp, this.stateFilePath);
  }

  async loadCrawlState<T>(): Promise<T | null> {
    try {
      const raw = await fsp.readFile(this.stateFilePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async clearCrawlState(): Promise<void> {
    await fsp.rm(this.stateFilePath, { force: true });
  }

  getCategories(): string[] {
    return [...new Set(this.records.map((r) => r.category))].sort((a, b) => a.localeCompare(b));
  }

  getDomains(): string[] {
    return [...new Set(this.records.map((r) => r.sourceDomain).filter(Boolean))].sort();
  }

  buildFlatExportRows(): Array<Record<string, string | number>> {
    const rows: Array<Record<string, string | number>> = [];
    for (const rec of this.records) {
      const base = {
        'Image ID': rec.id,
        Filename: rec.filename,
        Status: rec.downloadStatus,
        Category: rec.category,
        Language: rec.language,
        'Image URL': rec.imageUrl,
        'Local File Path': rec.localFilePath,
        Width: rec.width,
        Height: rec.height,
        Format: rec.format.toUpperCase(),
        'File Size (Bytes)': rec.fileSizeBytes,
        'SHA-256 Hash': rec.imageHash,
        'Error Message': rec.errorMessage || '',
      };
      if (rec.occurrences.length > 0) {
        for (const occ of rec.occurrences) {
          rows.push({
            ...base,
            Caption: occ.caption,
            Description: occ.description,
            Context: occ.surroundingContext,
            'Page Title': occ.pageTitle,
            'Webpage URL': occ.webpageUrl,
            'Extraction Method': occ.extractionMethod,
            Confidence: occ.confidenceLevel,
          });
        }
      } else {
        rows.push({
          ...base,
          Caption: rec.caption,
          Description: rec.description,
          Context: rec.surroundingContext,
          'Page Title': rec.pageTitle,
          'Webpage URL': rec.sourceWebpageUrl,
          'Extraction Method': rec.extractionMethod,
          Confidence: rec.confidenceLevel,
        });
      }
    }
    return rows;
  }

  private async writeExportAtomic(filename: string, data: Buffer | string, encoding?: BufferEncoding): Promise<void> {
    const target = safeResolveWithin(this.exportsDir, filename);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    if (encoding) {
      await fsp.writeFile(tmp, data, encoding);
    } else {
      await fsp.writeFile(tmp, data);
    }
    await fsp.rename(tmp, target);
  }

  async generateExcelBuffer(): Promise<Buffer> {
    await this.ensureDirectories();
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Universal Website Image & Caption Crawler';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Images Index', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const columns = [
      { header: 'Image ID', key: 'Image ID', width: 12 },
      { header: 'Filename', key: 'Filename', width: 18 },
      { header: 'Status', key: 'Status', width: 13 },
      { header: 'Category', key: 'Category', width: 22 },
      { header: 'Language', key: 'Language', width: 11 },
      { header: 'Caption', key: 'Caption', width: 42 },
      { header: 'Description', key: 'Description', width: 42 },
      { header: 'Context', key: 'Context', width: 46 },
      { header: 'Page Title', key: 'Page Title', width: 30 },
      { header: 'Image URL', key: 'Image URL', width: 40 },
      { header: 'Webpage URL', key: 'Webpage URL', width: 40 },
      { header: 'Local File Path', key: 'Local File Path', width: 34 },
      { header: 'Width', key: 'Width', width: 10 },
      { header: 'Height', key: 'Height', width: 10 },
      { header: 'Format', key: 'Format', width: 10 },
      { header: 'File Size (Bytes)', key: 'File Size (Bytes)', width: 16 },
      { header: 'Extraction Method', key: 'Extraction Method', width: 24 },
      { header: 'Confidence', key: 'Confidence', width: 14 },
      { header: 'SHA-256 Hash', key: 'SHA-256 Hash', width: 24 },
      { header: 'Error Message', key: 'Error Message', width: 32 },
    ];
    sheet.columns = columns;

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFF8FAFC' }, name: 'Calibri', size: 11 };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
    headerRow.height = 24;

    const rows = this.buildFlatExportRows();
    rows.forEach((row, idx) => {
      const added = sheet.addRow(row);
      added.alignment = { vertical: 'top', wrapText: true };
      if (idx % 2 === 1) {
        added.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
      }
    });

    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, rows.length + 1), column: columns.length },
    };

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuffer);
    await this.writeExportAtomic('images_index.xlsx', buffer);
    return buffer;
  }

  async generateCsvString(): Promise<string> {
    await this.ensureDirectories();
    const headers = [
      'Image ID',
      'Filename',
      'Status',
      'Category',
      'Language',
      'Caption',
      'Description',
      'Context',
      'Page Title',
      'Image URL',
      'Webpage URL',
      'Local File Path',
      'Width',
      'Height',
      'Format',
      'File Size (Bytes)',
      'Extraction Method',
      'Confidence',
      'SHA-256 Hash',
      'Error Message',
    ];
    const escapeCell = (val: string | number): string => {
      const str = String(val ?? '');
      // Prevent CSV formula injection
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const rows = this.buildFlatExportRows();
    const lines = [
      headers.map(escapeCell).join(','),
      ...rows.map((r) => headers.map((h) => escapeCell(r[h] ?? '')).join(',')),
    ];
    // UTF-8 BOM ensures Microsoft Excel opens Arabic characters cleanly
    const csv = '\uFEFF' + lines.join('\r\n');
    await this.writeExportAtomic('images_index.csv', csv, 'utf-8');
    return csv;
  }

  async generateJsonString(): Promise<string> {
    await this.ensureDirectories();
    const payload = JSON.stringify(
      {
        archiveName: this.archiveName,
        exportedAt: new Date().toISOString(),
        totalImages: this.records.length,
        downloadedImages: this.records.filter((r) => r.downloadStatus === 'downloaded').length,
        failedImages: this.records.filter((r) => r.downloadStatus === 'failed').length,
        occurrences: this.buildFlatExportRows(),
      },
      null,
      2
    );
    await this.writeExportAtomic('images_index.json', payload, 'utf-8');
    return payload;
  }

  async streamArchiveZip(writable: NodeJS.WritableStream): Promise<void> {
    await this.generateExcelBuffer();
    await this.generateCsvString();
    await this.generateJsonString();

    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err?: Error) => {
        if (settled) return;
        settled = true;
        if (err) reject(err);
        else resolve();
      };
      const archive = new ZipArchive({ zlib: { level: 6 } });
      archive.on('error', (err) => done(err));
      archive.on('warning', (err) => {
        if (err.code !== 'ENOENT') done(err);
      });
      writable.on('finish', () => done());
      writable.on('close', () => done());
      writable.on('error', (err) => {
        archive.abort();
        done(err);
      });
      archive.pipe(writable);
      if (fs.existsSync(this.archiveDir)) {
        archive.directory(this.archiveDir, this.archiveName);
      }
      archive.finalize().catch((err) => done(err instanceof Error ? err : new Error(String(err))));
    });
  }
}
