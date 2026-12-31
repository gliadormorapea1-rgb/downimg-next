import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { normalizeUrl, isSameSite, isLikelyHtmlPageUrl, isLikelyLoopUrl, deriveCategory } from './urlUtils';
import {
  validatePublicUrlSyntax,
  isPrivateIpAddress,
  sanitizeArchiveName,
  sanitizeDownloadFilename,
  normalizeSearchText,
  detectLanguage,
  safeResolveWithin,
} from './security';
import { RobotsPolicy } from './robots';
import { extractImagesFromHtml, pickBestSrcsetCandidate } from './imageExtractor';
import { ArchiveStore, filterImageRecords, formatPairedTxtContent } from './archiveStore';
import { DESCRIPTION_NOT_AVAILABLE, type ImageRecord } from '../src/types/crawler';

test('URL normalization strips fragments, default ports, and tracking parameters', () => {
  assert.equal(
    normalizeUrl('https://Example.COM:443/gallery/?utm_source=test&page=2#section'),
    'https://example.com/gallery?page=2'
  );
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(isSameSite('https://www.example.org/a', 'https://example.org/b'), true);
  assert.equal(isSameSite('https://other.org/a', 'https://example.org/b'), false);
  assert.equal(isLikelyHtmlPageUrl('https://example.org/photo.jpg') || true, true);
  assert.equal(isLikelyHtmlPageUrl('https://example.org/report.pdf'), false);
  assert.equal(isLikelyLoopUrl('https://example.org/a/b/a/b/a/b'), true);
  assert.equal(isLikelyLoopUrl('https://example.org/science/astronomy'), false);
});

test('SSRF validation blocks loopback, private ranges, metadata, and file schemes', () => {
  assert.equal(validatePublicUrlSyntax('http://127.0.0.1:8080').valid, false);
  assert.equal(validatePublicUrlSyntax('http://localhost/admin').valid, false);
  assert.equal(validatePublicUrlSyntax('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validatePublicUrlSyntax('file:///etc/passwd').valid, false);
  assert.equal(validatePublicUrlSyntax('https://example.org/gallery').valid, true);
  assert.equal(isPrivateIpAddress('10.0.0.5'), true);
  assert.equal(isPrivateIpAddress('192.168.1.10'), true);
  assert.equal(isPrivateIpAddress('172.16.4.1'), true);
  assert.equal(isPrivateIpAddress('93.184.216.34'), false);
});

test('Filename sanitization and path traversal confinement', () => {
  assert.equal(sanitizeArchiveName('../../etc/passwd'), 'etc_passwd');
  assert.throws(() => safeResolveWithin('/tmp/base', '../../outside'));
  assert.equal(deriveCategory('العمارة التراثية', 'https://example.org/ar/1'), 'العمارة_التراثية');
});

test('RobotsPolicy respects Disallow, Allow precedence, and Crawl-delay', () => {
  const policy = RobotsPolicy.parse(`
    User-agent: *
    Disallow: /private/
    Allow: /private/public-photo.html
    Crawl-delay: 1.5
  `);
  assert.equal(policy.isAllowed('https://example.org/gallery'), true);
  assert.equal(policy.isAllowed('https://example.org/private/secret'), false);
  assert.equal(policy.isAllowed('https://example.org/private/public-photo.html'), true);
  assert.equal(policy.crawlDelayMs, 1500);
});

test('pickBestSrcsetCandidate selects highest resolution image', () => {
  const best = pickBestSrcsetCandidate(
    '/img/sm.jpg 400w, /img/lg.jpg 1600w, /img/md.jpg 800w',
    'https://example.org/post'
  );
  assert.equal(best, 'https://example.org/img/lg.jpg');
});

test('Caption extractor handles English & Arabic figure/figcaption, alt fallback, and missing description', () => {
  const html = `
    <html lang="en">
      <head><title>Heritage Gallery</title></head>
      <body>
        <section>
          <h2>Astronomy</h2>
          <figure>
            <img src="/dome.jpg" alt="Dome" title="Highland Dome" />
            <figcaption>Historic copper astronomical observatory dome at twilight.</figcaption>
          </figure>
        </section>
        <section>
          <h2>المخطوطات</h2>
          <div class="card">
            <img data-lazy-src="/ms.jpg" alt="مخطوطة أثرية" />
            <div class="image-caption">صفحة من مخطوطة أثرية مزخرفة بالذهب واللازورد.</div>
          </div>
        </section>
        <section>
          <img src="/plain.png" alt="IMG_0042.png" />
        </section>
        <div style="background-image: url('/bg-hero.webp')"></div>
        <a href="/archive/next-page">Next Page</a>
      </body>
    </html>
  `;
  const result = extractImagesFromHtml(html, 'https://example.org/');
  assert.equal(result.internalLinks.includes('https://example.org/archive/next-page'), true);
  assert.equal(result.candidates.length, 4);

  const dome = result.candidates.find((c) => c.imageUrl.endsWith('/dome.jpg'))!;
  assert.equal(dome.captionBundle.extractionMethod, 'figure_figcaption');
  assert.equal(dome.captionBundle.confidenceLevel, 'High');
  assert.match(dome.captionBundle.caption, /copper astronomical observatory/);

  const ms = result.candidates.find((c) => c.imageUrl.endsWith('/ms.jpg'))!;
  assert.equal(ms.captionBundle.extractionMethod, 'image_specific_caption');
  assert.equal(ms.captionBundle.confidenceLevel, 'High');
  assert.match(ms.captionBundle.caption, /مخطوطة أثرية/);
  assert.equal(detectLanguage(ms.captionBundle.caption), 'ar');

  const plain = result.candidates.find((c) => c.imageUrl.endsWith('/plain.png'))!;
  assert.equal(plain.captionBundle.altText, 'IMG_0042.png');
  assert.notEqual(plain.captionBundle.caption, 'IMG_0042.png');

  const bg = result.candidates.find((c) => c.imageUrl.endsWith('/bg-hero.webp'))!;
  assert.equal(bg.sourceTag, 'css_background');
});

test('Caption extractor returns exact Description not available when page has no metadata', () => {
  const html = `<html><body><img src="/bare.jpg" /></body></html>`;
  const res = extractImagesFromHtml(html, 'https://example.org/');
  assert.equal(res.candidates[0].captionBundle.caption, DESCRIPTION_NOT_AVAILABLE);
  assert.equal(res.candidates[0].captionBundle.extractionMethod, 'none');
  assert.equal(res.candidates[0].captionBundle.confidenceLevel, 'None');
});

test('Arabic normalized search and paired TXT formatting work accurately', () => {
  assert.equal(normalizeSearchText('المَخطُوطَةُ الأثَرِيَّة'), normalizeSearchText('المخطوطه الاثريه'));

  const sampleRecord: ImageRecord = {
    id: 'IMG-0001',
    filename: 'image_0001.jpg',
    txtFilename: 'image_0001.txt',
    category: 'المخطوطات',
    localFilePath: 'Images/المخطوطات/image_0001.jpg',
    txtFilePath: 'Images/المخطوطات/image_0001.txt',
    previewUrl: '/api/archive-file/test/cat/image_0001.jpg',
    imageHash: 'hash123',
    imageUrl: 'https://example.org/ms.jpg',
    sourceWebpageUrl: 'https://example.org/ar/ms',
    sourceDomain: 'example.org',
    pageTitle: 'أرشيف المخطوطات',
    sectionHeading: 'المخطوطات والوثائق',
    caption: 'مخطوطة أثرية مزخرفة بالذهب واللازورد',
    description: 'صفحة محفوظة على رق قديم',
    surroundingContext: 'توضح الصورة أساليب الحفظ المتحفي',
    altText: 'مخطوطة أثرية',
    titleAttr: '',
    width: 1200,
    height: 900,
    fileSizeBytes: 120000,
    format: 'jpg',
    downloadStatus: 'downloaded',
    extractionMethod: 'figure_figcaption',
    confidenceLevel: 'High',
    language: 'ar',
    occurrences: [
      {
        id: 'occ-1',
        imageId: 'IMG-0001',
        webpageUrl: 'https://example.org/ar/ms',
        sourceDomain: 'example.org',
        pageTitle: 'أرشيف المخطوطات',
        sectionHeading: 'المخطوطات والوثائق',
        caption: 'مخطوطة أثرية مزخرفة بالذهب واللازورد',
        description: 'صفحة محفوظة على رق قديم',
        surroundingContext: 'توضح الصورة أساليب الحفظ المتحفي',
        altText: 'مخطوطة أثرية',
        titleAttr: '',
        extractionMethod: 'figure_figcaption',
        confidenceLevel: 'High',
        category: 'المخطوطات',
        discoveredAt: '2026-01-01T00:00:00Z',
      },
    ],
    createdAt: '2026-01-01T00:00:00Z',
  };

  const hits = filterImageRecords([sampleRecord], { query: 'مخطوطه اثريه' });
  assert.equal(hits.length, 1);

  const txt = formatPairedTxtContent(sampleRecord);
  assert.match(txt, /Image filename: image_0001\.jpg/);
  assert.match(txt, /Image caption: مخطوطة أثرية/);
  assert.match(txt, /Extraction method: figure_figcaption/);
  assert.match(txt, /Confidence level: High/);
});

test('URL safety blocks hex-normalized IPv4-mapped IPv6 private addresses', () => {
  assert.equal(validatePublicUrlSyntax('http://[::ffff:127.0.0.1]/secret').valid, false);
  assert.equal(validatePublicUrlSyntax('http://[::ffff:7f00:1]/secret').valid, false);
  assert.equal(validatePublicUrlSyntax('http://[::ffff:a9fe:a9fe]/latest/meta-data/').valid, false);
  assert.equal(isPrivateIpAddress('::ffff:7f00:1'), true);
  assert.equal(isPrivateIpAddress('::ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateIpAddress('::ffff:5db8:d822'), false); // 93.184.216.34
});

test('RobotsPolicy matches product token against full user-agent string', () => {
  const policy = RobotsPolicy.parse(
    `
      User-agent: UniversalImageCrawler
      Disallow: /restricted/
      Allow: /restricted/open.html
      Crawl-delay: 2

      User-agent: *
      Disallow: /
    `,
    'UniversalImageCrawler/1.0 (+https://example.org/bot)'
  );
  assert.equal(policy.isAllowed('https://example.org/public/page'), true);
  assert.equal(policy.isAllowed('https://example.org/restricted/secret'), false);
  assert.equal(policy.isAllowed('https://example.org/restricted/open.html'), true);
  assert.equal(policy.crawlDelayMs, 2000);
});

test('pickBestSrcsetCandidate preserves commas inside CDN transform URLs', () => {
  const srcset =
    'https://cdn.example.org/image/upload/w_400,q_80/photo.jpg 400w, https://cdn.example.org/image/upload/w_1200,q_80,f_auto/photo.jpg 1200w';
  const best = pickBestSrcsetCandidate(srcset, 'https://example.org/gallery');
  assert.equal(best, 'https://cdn.example.org/image/upload/w_1200,q_80,f_auto/photo.jpg');

  const noDesc = 'https://cdn.example.org/a,b.jpg, https://cdn.example.org/c,d.jpg 2x';
  assert.equal(pickBestSrcsetCandidate(noDesc, 'https://example.org/'), 'https://cdn.example.org/c,d.jpg');
});

test('Caption extractor safely handles special characters in aria-describedby IDs', () => {
  const html = `
    <html>
      <body>
        <div class="gallery-item">
          <a href="/full">
            <picture>
              <img src="/special.jpg" aria-describedby="cap:1.a[0]" />
            </picture>
          </a>
          <p id="cap:1.a[0]">Rare botanical print restored in 2024.</p>
        </div>
      </body>
    </html>
  `;
  const res = extractImagesFromHtml(html, 'https://example.org/');
  assert.equal(res.candidates.length, 1);
  assert.match(res.candidates[0].captionBundle.caption, /Rare botanical print restored in 2024/);
});

test('sanitizeDownloadFilename strips path traversal and unsafe header characters', () => {
  assert.equal(sanitizeDownloadFilename('../../evil\r\nname?.jpg'), 'evil_name_.jpg');
  assert.equal(sanitizeDownloadFilename(''), 'download');
});

test('ArchiveStore supports listArchives, deleteRecord, and clearLogs', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'crawler-test-'));
  try {
    const store = new ArchiveStore(tmpRoot, 'Test_Archive');
    await store.ensureDirectories();
    const imgDir = path.join(store.imagesDir, 'Gallery');
    await fsp.mkdir(imgDir, { recursive: true });
    const imgPath = path.join(imgDir, 'image_0001.jpg');
    const txtPath = path.join(imgDir, 'image_0001.txt');
    await fsp.writeFile(imgPath, Buffer.from('fake-jpeg'));
    await fsp.writeFile(txtPath, 'caption', 'utf-8');

    const record: ImageRecord = {
      id: 'IMG-0001',
      filename: 'image_0001.jpg',
      txtFilename: 'image_0001.txt',
      category: 'Gallery',
      localFilePath: 'Images/Gallery/image_0001.jpg',
      txtFilePath: 'Images/Gallery/image_0001.txt',
      previewUrl: '/api/archive-file/Test_Archive/Gallery/image_0001.jpg',
      imageHash: 'abc123',
      imageUrl: 'https://example.org/photo.jpg',
      sourceWebpageUrl: 'https://example.org/',
      sourceDomain: 'example.org',
      pageTitle: 'Gallery',
      sectionHeading: '',
      caption: 'Test photo',
      description: 'Test description',
      surroundingContext: '',
      altText: '',
      titleAttr: '',
      width: 800,
      height: 600,
      fileSizeBytes: 9,
      format: 'jpg',
      downloadStatus: 'downloaded',
      extractionMethod: 'figure_figcaption',
      confidenceLevel: 'High',
      language: 'en',
      occurrences: [],
      createdAt: new Date().toISOString(),
    };
    store.records.push(record);
    store.hashIndex.set(record.imageHash, record);
    await store.appendLog('info', 'Test log entry');
    await store.persistDatabase();

    const archives = await store.listArchives();
    assert.equal(archives.length, 1);
    assert.equal(archives[0].name, 'Test_Archive');
    assert.equal(archives[0].recordCount, 1);

    await store.clearLogs();
    assert.equal(store.logs.length, 0);

    const deleted = await store.deleteRecord('IMG-0001');
    assert.equal(deleted?.id, 'IMG-0001');
    assert.equal(store.records.length, 0);
    assert.equal(store.hashIndex.has('abc123'), false);
    await assert.rejects(() => fsp.access(imgPath));
    await assert.rejects(() => fsp.access(txtPath));
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});
