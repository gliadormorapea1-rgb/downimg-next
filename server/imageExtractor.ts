import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import { extractImageCaptionContext, type ExtractedCaptionBundle } from './captionExtractor';
import { normalizeUrl } from './urlUtils';

export interface DiscoveredImageCandidate {
  imageUrl: string;
  sourceTag: 'img' | 'picture' | 'css_background' | 'anchor_image';
  isLikelyIconOrLogo: boolean;
  captionBundle: ExtractedCaptionBundle;
}

const IMAGE_EXT_RE = /\.(jpe?g|jfif|png|webp|gif|avif|svg|bmp)(\?|#|$)/i;
const ICON_LOGO_RE = /(?:^|[\s_\-/.])(logo|icon|favicon|sprite|avatar-xs|badge|chevron|social|pixel|spacer|tracking)(?:$|[\s_\-/.])/i;

function parseSrcsetEntries(srcset: string): Array<{ url: string; descriptor: string }> {
  const entries: Array<{ url: string; descriptor: string }> = [];
  let i = 0;
  const len = srcset.length;

  while (i < len) {
    // Skip leading whitespace and stray commas
    while (i < len && (/\s/.test(srcset[i]) || srcset[i] === ',')) {
      i += 1;
    }
    if (i >= len) break;

    // Collect URL token up to whitespace (internal commas like Cloudinary w_1200,q_80 are preserved)
    const urlStart = i;
    while (i < len && !/\s/.test(srcset[i])) {
      i += 1;
    }
    let rawUrl = srcset.slice(urlStart, i);

    let descriptor = '';
    if (rawUrl.endsWith(',')) {
      // Comma directly terminated a URL with no descriptor
      rawUrl = rawUrl.replace(/,+$/, '');
    } else {
      // Skip whitespace between URL and optional descriptor
      while (i < len && /\s/.test(srcset[i])) {
        i += 1;
      }
      // Read descriptor up to the next comma (if any)
      const descStart = i;
      while (i < len && srcset[i] !== ',') {
        i += 1;
      }
      descriptor = srcset.slice(descStart, i).trim().toLowerCase();
      if (i < len && srcset[i] === ',') {
        i += 1;
      }
    }

    if (!rawUrl || rawUrl.startsWith('data:')) continue;
    entries.push({ url: rawUrl, descriptor });
  }

  return entries;
}

function scoreSrcsetDescriptor(descriptor: string): number {
  if (descriptor.endsWith('w')) {
    const w = Number.parseFloat(descriptor.slice(0, -1));
    if (Number.isFinite(w) && w > 0) return w;
  } else if (descriptor.endsWith('x')) {
    const x = Number.parseFloat(descriptor.slice(0, -1));
    if (Number.isFinite(x) && x > 0) return x * 1000;
  }
  return 1;
}

function pickBestSrcsetEntry(
  srcset: string | undefined,
  baseUrl: string
): { url: string; score: number } | null {
  if (!srcset) return null;
  const candidates: Array<{ url: string; score: number }> = [];
  for (const entry of parseSrcsetEntries(srcset)) {
    const resolved = normalizeUrl(entry.url, baseUrl);
    if (!resolved) continue;
    candidates.push({ url: resolved, score: scoreSrcsetDescriptor(entry.descriptor) });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

export function pickBestSrcsetCandidate(srcset: string | undefined, baseUrl: string): string | null {
  return pickBestSrcsetEntry(srcset, baseUrl)?.url ?? null;
}

function detectIconOrLogo(
  $: cheerio.CheerioAPI,
  node: AnyNode,
  imageUrl: string
): boolean {
  const el = $(node);
  const wAttr = Number.parseInt(el.attr('width') || '', 10);
  const hAttr = Number.parseInt(el.attr('height') || '', 10);
  if ((wAttr > 0 && wAttr <= 64) || (hAttr > 0 && hAttr <= 64)) return true;
  let pathname = imageUrl;
  try {
    pathname = new URL(imageUrl).pathname;
  } catch {
    // keep raw url
  }
  const signature = `${el.attr('class') || ''} ${el.attr('id') || ''} ${el.attr('alt') || ''} ${pathname}`;
  if (ICON_LOGO_RE.test(signature)) return true;
  if (el.closest('header nav, .logo, .navbar-brand, footer .social').length > 0 && /\.(svg|png|ico)(\?|#|$)/i.test(imageUrl)) {
    return true;
  }
  return false;
}

function resolveBestUrlFromElement(
  $: cheerio.CheerioAPI,
  node: AnyNode,
  pageUrl: string
): string | null {
  const el = $(node);
  let bestCandidate: { url: string; score: number } | null = null;

  const consider = (cand: { url: string; score: number } | null) => {
    if (!cand) return;
    if (!bestCandidate || cand.score > bestCandidate.score) {
      bestCandidate = cand;
    }
  };

  // Check parent <picture><source srcset> and choose the highest-resolution source across all tags
  const picture = el.closest('picture');
  if (picture.length > 0) {
    picture.find('source').each((_, srcEl) => {
      const source = $(srcEl);
      const srcset = source.attr('data-srcset') || source.attr('data-lazy-srcset') || source.attr('srcset');
      const cand = pickBestSrcsetEntry(srcset, pageUrl);
      if (cand) {
        // Slightly prefer JPEG/PNG/WebP over SVG placeholders when scores tie
        const type = (source.attr('type') || '').toLowerCase();
        const typeBonus = type.includes('avif') ? 0.4 : type.includes('webp') ? 0.3 : type.includes('jpeg') || type.includes('png') ? 0.2 : 0;
        consider({ url: cand.url, score: cand.score + typeBonus });
      }
    });
  }

  // Prefer lazy-loaded / high-res srcset attributes on the <img> itself
  const srcset =
    el.attr('data-srcset') ||
    el.attr('data-lazy-srcset') ||
    el.attr('srcset');
  consider(pickBestSrcsetEntry(srcset, pageUrl));

  // Prefer explicit high-resolution data attributes before falling back to srcset/src
  const highResAttrs = [
    'data-original',
    'data-hi-res-src',
    'data-full-src',
    'data-zoom-image',
    'data-large-image',
  ];
  for (const attr of highResAttrs) {
    const val = el.attr(attr);
    if (!val || val.startsWith('data:')) continue;
    const normalized = normalizeUrl(val, pageUrl);
    if (normalized) return normalized;
  }

  if (bestCandidate) {
    return (bestCandidate as { url: string; score: number }).url;
  }

  const fallbackAttrs = ['data-lazy-src', 'data-src', 'data-url', 'src'];
  for (const attr of fallbackAttrs) {
    const val = el.attr(attr);
    if (!val || val.startsWith('data:')) continue;
    const normalized = normalizeUrl(val, pageUrl);
    if (normalized) return normalized;
  }
  return null;
}

function extractCssUrls(styleText: string, pageUrl: string): string[] {
  const results: string[] = [];
  const re = /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(styleText)) !== null) {
    const raw = match[1].trim();
    if (!raw || raw.startsWith('data:')) continue;
    const normalized = normalizeUrl(raw, pageUrl);
    if (normalized && IMAGE_EXT_RE.test(normalized)) {
      results.push(normalized);
    }
  }
  return results;
}

export function extractImagesFromHtml(
  html: string,
  pageUrl: string
): { pageTitle: string; candidates: DiscoveredImageCandidate[]; internalLinks: string[] } {
  const $ = cheerio.load(html);
  const pageTitle = $('title').first().text().replace(/\s+/g, ' ').trim();
  const seenOnPage = new Set<string>();
  const candidates: DiscoveredImageCandidate[] = [];

  // 1. <img> and <picture> elements
  $('img').each((_, node) => {
    const url = resolveBestUrlFromElement($, node, pageUrl);
    if (!url || seenOnPage.has(url)) return;
    seenOnPage.add(url);
    const inPicture = $(node).closest('picture').length > 0;
    candidates.push({
      imageUrl: url,
      sourceTag: inPicture ? 'picture' : 'img',
      isLikelyIconOrLogo: detectIconOrLogo($, node, url),
      captionBundle: extractImageCaptionContext($, node, pageTitle),
    });
  });

  // 2. Inline CSS background-image URLs & lazy background attributes
  $('[style*="background"], [data-bg], [data-background], [data-background-image]').each((_, node) => {
    const el = $(node);
    const style = el.attr('style') || '';
    const urls = extractCssUrls(style, pageUrl);
    for (const bgAttr of ['data-bg', 'data-background', 'data-background-image']) {
      const raw = el.attr(bgAttr);
      if (raw && !raw.startsWith('data:')) {
        const normalized = normalizeUrl(raw, pageUrl);
        if (normalized && IMAGE_EXT_RE.test(normalized)) {
          urls.push(normalized);
        }
      }
    }
    for (const url of urls) {
      if (seenOnPage.has(url)) continue;
      seenOnPage.add(url);
      candidates.push({
        imageUrl: url,
        sourceTag: 'css_background',
        isLikelyIconOrLogo: detectIconOrLogo($, node, url),
        captionBundle: extractImageCaptionContext($, node, pageTitle),
      });
    }
  });

  // 2b. Video poster images
  $('video[poster]').each((_, node) => {
    const poster = $(node).attr('poster');
    if (!poster || poster.startsWith('data:')) return;
    const url = normalizeUrl(poster, pageUrl);
    if (!url || seenOnPage.has(url)) return;
    seenOnPage.add(url);
    candidates.push({
      imageUrl: url,
      sourceTag: 'img',
      isLikelyIconOrLogo: false,
      captionBundle: extractImageCaptionContext($, node, pageTitle),
    });
  });

  // 3. Direct image links (<a href="photo.jpg">)
  const internalLinks: string[] = [];
  const seenLinks = new Set<string>();
  $('a[href]').each((_, node) => {
    const href = $(node).attr('href');
    const resolved = normalizeUrl(href || '', pageUrl);
    if (!resolved) return;

    if (IMAGE_EXT_RE.test(resolved)) {
      if (!seenOnPage.has(resolved)) {
        seenOnPage.add(resolved);
        candidates.push({
          imageUrl: resolved,
          sourceTag: 'anchor_image',
          isLikelyIconOrLogo: detectIconOrLogo($, node, resolved),
          captionBundle: extractImageCaptionContext($, node, pageTitle),
        });
      }
      return;
    }

    if (!seenLinks.has(resolved)) {
      seenLinks.add(resolved);
      internalLinks.push(resolved);
    }
  });

  // Pagination hints via <link rel="next">
  $('link[rel="next"][href]').each((_, node) => {
    const resolved = normalizeUrl($(node).attr('href') || '', pageUrl);
    if (resolved && !seenLinks.has(resolved)) {
      seenLinks.add(resolved);
      internalLinks.push(resolved);
    }
  });

  return { pageTitle, candidates, internalLinks };
}
