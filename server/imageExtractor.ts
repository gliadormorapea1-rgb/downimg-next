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

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg)(\?|#|$)/i;
const ICON_LOGO_RE = /(logo|icon|favicon|sprite|avatar-xs|badge|button|arrow|chevron|social|pixel|spacer|tracking)/i;

export function pickBestSrcsetCandidate(srcset: string | undefined, baseUrl: string): string | null {
  if (!srcset) return null;
  const candidates: Array<{ url: string; score: number }> = [];
  for (const part of srcset.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const pieces = trimmed.split(/\s+/);
    const rawUrl = pieces[0];
    const descriptor = pieces[1] || '';
    const resolved = normalizeUrl(rawUrl, baseUrl);
    if (!resolved) continue;
    let score = 1;
    if (descriptor.endsWith('w')) {
      const w = Number.parseFloat(descriptor.slice(0, -1));
      if (Number.isFinite(w)) score = w;
    } else if (descriptor.endsWith('x')) {
      const x = Number.parseFloat(descriptor.slice(0, -1));
      if (Number.isFinite(x)) score = x * 1000;
    }
    candidates.push({ url: resolved, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].url;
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
  const signature = `${el.attr('class') || ''} ${el.attr('id') || ''} ${el.attr('alt') || ''} ${imageUrl}`;
  if (ICON_LOGO_RE.test(signature)) return true;
  if (el.closest('header nav, .logo, .navbar-brand, footer .social').length > 0 && /svg|png/i.test(imageUrl)) {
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
  // Check parent <picture><source srcset> for higher-res sources first
  const picture = el.closest('picture');
  if (picture.length > 0) {
    let bestPictureUrl: string | null = null;
    picture.find('source').each((_, srcEl) => {
      const srcset = $(srcEl).attr('srcset') || $(srcEl).attr('data-srcset');
      const candidate = pickBestSrcsetCandidate(srcset, pageUrl);
      if (candidate && !bestPictureUrl) {
        bestPictureUrl = candidate;
      }
    });
    if (bestPictureUrl) return bestPictureUrl;
  }

  // Prefer lazy-loaded / high-res srcset attributes
  const srcset =
    el.attr('data-srcset') ||
    el.attr('data-lazy-srcset') ||
    el.attr('srcset');
  const fromSrcset = pickBestSrcsetCandidate(srcset, pageUrl);
  if (fromSrcset) return fromSrcset;

  // Prefer explicit high-resolution data attributes
  const attrs = [
    'data-original',
    'data-hi-res-src',
    'data-full-src',
    'data-zoom-image',
    'data-lazy-src',
    'data-src',
    'src',
  ];
  for (const attr of attrs) {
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

  // 2. Inline CSS background-image URLs
  $('[style*="background"]').each((_, node) => {
    const style = $(node).attr('style') || '';
    const urls = extractCssUrls(style, pageUrl);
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
