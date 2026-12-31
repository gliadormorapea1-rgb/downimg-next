import { ZipArchive } from 'archiver';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { ArchiveStore, filterImageRecords, formatPairedTxtContent } from './server/archiveStore';
import { CrawlerEngine } from './server/crawlerEngine';
import { safeResolveWithin, sanitizeArchiveName, sanitizeDownloadFilename, sanitizeSegment } from './server/security';
import type { PythonProjectFile } from './src/types/crawler';

dotenv.config();

const PORT = 3000;
const ARCHIVES_ROOT = path.resolve(process.cwd(), 'archives');
const PYTHON_PROJECT_ROOT = path.resolve(process.cwd(), 'python_desktop_app');

const store = new ArchiveStore(ARCHIVES_ROOT, 'Website_Archive');
const engine = new CrawlerEngine(store);

async function listPythonFiles(dir: string, relBase = ''): Promise<PythonProjectFile[]> {
  const out: PythonProjectFile[] = [];
  if (!fs.existsSync(dir)) return out;
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '__pycache__' || entry.name === '__init__.py') continue;
    const full = path.join(dir, entry.name);
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...(await listPythonFiles(full, rel)));
    } else if (entry.isFile()) {
      const stat = await fsp.stat(full);
      const ext = path.extname(entry.name).toLowerCase();
      const language: PythonProjectFile['language'] =
        ext === '.py'
          ? 'python'
          : ext === '.bat'
            ? 'batch'
            : ext === '.md'
              ? 'markdown'
              : ext === '.html'
                ? 'html'
                : 'text';
      const group = rel.includes('/') ? rel.split('/')[0] : 'root';
      out.push({
        path: rel,
        name: entry.name,
        group,
        language,
        sizeBytes: stat.size,
      });
    }
  }
  return out.sort((a, b) => {
    if (a.group === 'root' && b.group !== 'root') return -1;
    if (a.group !== 'root' && b.group === 'root') return 1;
    return a.group.localeCompare(b.group) || a.path.localeCompare(b.path);
  });
}

async function bootstrap() {
  await engine.initialize();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Crawler status & live telemetry
  app.get('/api/status', (_req, res) => {
    res.json(engine.getSnapshot());
  });

  // Start a new crawl (real public website OR built-in bilingual test fixture)
  app.post('/api/crawl/start', async (req, res) => {
    try {
      const snapshot = await engine.start(req.body || {});
      res.json(snapshot);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to start crawl.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/crawl/pause', async (_req, res) => {
    const snapshot = await engine.pause();
    res.json(snapshot);
  });

  app.post('/api/crawl/resume', async (_req, res) => {
    try {
      const snapshot = await engine.resume();
      res.json(snapshot);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to resume crawl.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/crawl/stop', async (_req, res) => {
    const snapshot = await engine.stop();
    res.json(snapshot);
  });

  // List & switch saved archives
  app.get('/api/archives', async (_req, res) => {
    try {
      const archives = await store.listArchives();
      res.json({ activeArchive: store.archiveName, archives });
    } catch {
      res.status(500).json({ error: 'Unable to list saved archives.' });
    }
  });

  app.post('/api/archives/select', async (req, res) => {
    try {
      const name = typeof req.body?.archiveName === 'string' ? req.body.archiveName : '';
      if (!name.trim()) {
        res.status(400).json({ error: 'Archive name is required.' });
        return;
      }
      const snapshot = await engine.switchArchive(name);
      res.json(snapshot);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to switch archive.';
      res.status(409).json({ error: message });
    }
  });

  app.post('/api/archive/clear', async (_req, res) => {
    const snap = engine.getSnapshot();
    if (snap.status === 'running' || snap.status === 'stopping') {
      res.status(409).json({ error: 'Stop the active crawl before clearing the archive.' });
      return;
    }
    await store.resetArchive(store.archiveName);
    await store.clearCrawlState();
    await engine.resetStateAfterArchiveClear();
    res.json({ ok: true, status: engine.getSnapshot() });
  });

  // Logs management
  app.get('/api/logs/download', async (_req, res) => {
    try {
      const content = fs.existsSync(store.logFilePath)
        ? await fsp.readFile(store.logFilePath, 'utf-8')
        : store.logs
            .map((l) => `[${l.timestamp}] [${l.level.toUpperCase()}] ${l.message}`)
            .join('\n');
      const safeName = sanitizeDownloadFilename(`${store.archiveName}_crawler.log`, 'crawler.log');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(content);
    } catch {
      res.status(500).json({ error: 'Unable to download crawler log.' });
    }
  });

  app.post('/api/logs/clear', async (_req, res) => {
    try {
      await store.clearLogs();
      res.json({ ok: true, status: engine.getSnapshot() });
    } catch {
      res.status(500).json({ error: 'Unable to clear crawler log.' });
    }
  });

  // Searchable database API (Arabic & English normalized search)
  app.get('/api/images', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const method = typeof req.query.method === 'string' ? req.query.method : 'all';
    const language = typeof req.query.language === 'string' ? req.query.language : 'all';
    const domain = typeof req.query.domain === 'string' ? req.query.domain : 'all';

    const items = filterImageRecords(store.records, {
      query,
      category,
      status,
      method,
      language,
      domain,
    });
    res.json({
      archiveName: store.archiveName,
      total: store.records.length,
      filtered: items.length,
      categories: store.getCategories(),
      domains: store.getDomains(),
      items,
    });
  });

  // Retry failed downloads (all or single record)
  app.post('/api/images/retry-failed', async (_req, res) => {
    try {
      const result = await engine.retryFailedRecords();
      res.json({ ...result, status: engine.getSnapshot() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to retry failed downloads.';
      res.status(409).json({ error: message });
    }
  });

  app.post('/api/images/:id/retry', async (req, res) => {
    try {
      const result = await engine.retryFailedRecords(req.params.id);
      if (result.retried === 0) {
        res.status(404).json({ error: 'Failed image record not found.' });
        return;
      }
      res.json({ ...result, status: engine.getSnapshot() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to retry image download.';
      res.status(409).json({ error: message });
    }
  });

  // Delete a single record and its paired files
  app.delete('/api/images/:id', async (req, res) => {
    const snap = engine.getSnapshot();
    if (snap.status === 'running' || snap.status === 'stopping') {
      res.status(409).json({ error: 'Stop the active crawl before deleting records.' });
      return;
    }
    const removed = await store.deleteRecord(req.params.id);
    if (!removed) {
      res.status(404).json({ error: 'Image record not found.' });
      return;
    }
    engine.recomputeStatsFromRecords();
    res.json({ ok: true, removedId: removed.id, status: engine.getSnapshot() });
  });

  // Retrieve or download paired .txt metadata content for an image
  app.get('/api/images/:id/txt', (req, res) => {
    const rec = store.records.find((r) => r.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Image record not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.query.download === '1') {
      const safeName = sanitizeDownloadFilename(rec.txtFilename || `${rec.id}.txt`, 'metadata.txt');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    res.send(formatPairedTxtContent(rec));
  });

  // Safe static serving of downloaded archive images
  app.get('/api/archive-file/:archiveName/:category/:filename', (req, res) => {
    try {
      const archiveName = sanitizeArchiveName(req.params.archiveName);
      const category = sanitizeSegment(req.params.category, 'Uncategorized');
      const filename = path.basename(req.params.filename);
      if (!/^[a-zA-Z0-9_\-.]+$/.test(filename)) {
        res.status(400).send('Invalid filename');
        return;
      }
      const archiveImagesRoot = safeResolveWithin(ARCHIVES_ROOT, archiveName, 'Images');
      const filePath = safeResolveWithin(archiveImagesRoot, category, filename);
      if (!fs.existsSync(filePath)) {
        res.status(404).send('File not found');
        return;
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${sanitizeDownloadFilename(filename)}"`);
      }
      res.sendFile(filePath);
    } catch {
      res.status(400).send('Invalid archive path');
    }
  });

  // Real Excel (.xlsx) export
  app.get('/api/export/xlsx', async (_req, res) => {
    try {
      const buffer = await store.generateExcelBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${store.archiveName}_images_index.xlsx"`
      );
      res.send(buffer);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Excel export failed' });
    }
  });

  // Real CSV export (UTF-8 BOM for Arabic compatibility in Excel)
  app.get('/api/export/csv', async (_req, res) => {
    try {
      const csv = await store.generateCsvString();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${store.archiveName}_images_index.csv"`
      );
      res.send(csv);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'CSV export failed' });
    }
  });

  // Real JSON export
  app.get('/api/export/json', async (_req, res) => {
    try {
      const json = await store.generateJsonString();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${store.archiveName}_images_index.json"`
      );
      res.send(json);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'JSON export failed' });
    }
  });

  // Complete Website_Archive ZIP download (Images + paired .txt + Database + Exports + Logs)
  app.get('/api/export/zip', async (_req, res) => {
    try {
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${store.archiveName}.zip"`);
      await store.streamArchiveZip(res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'ZIP export failed' });
      }
    }
  });

  // List & inspect real PySide6 Windows desktop project files
  app.get('/api/python-files', async (_req, res) => {
    try {
      const files = await listPythonFiles(PYTHON_PROJECT_ROOT);
      res.json({ files });
    } catch {
      res.status(500).json({ error: 'Unable to list Python project files' });
    }
  });

  app.get('/api/python-file', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) {
        res.status(400).json({ error: 'Missing file path' });
        return;
      }
      const target = safeResolveWithin(PYTHON_PROJECT_ROOT, relPath);
      const stat = await fsp.stat(target);
      if (!stat.isFile()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      const content = await fsp.readFile(target, 'utf-8');
      res.json({ path: relPath, content });
    } catch {
      res.status(400).json({ error: 'Invalid Python project file path' });
    }
  });

  app.get('/api/python-download-zip', (_req, res) => {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="Universal_Image_Crawler_Windows_PySide6.zip"'
    );
    const archive = new ZipArchive({ zlib: { level: 6 } });
    archive.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    archive.pipe(res);
    archive.directory(PYTHON_PROJECT_ROOT, 'Universal_Image_Crawler_Windows');
    archive.finalize();
  });

  // Return JSON 404 for unknown API endpoints instead of SPA HTML
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Friendly JSON error handler for malformed JSON bodies
  app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  // Mount Vite middleware in dev, or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Universal Website Image & Caption Crawler listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
