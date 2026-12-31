import { sanitizeSegment } from './security';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'ref',
  '_hsenc',
  '_hsmi',
]);

const SKIP_EXTENSIONS = /\.(pdf|zip|rar|7z|tar|gz|mp3|mp4|avi|mov|wmv|wav|doc|docx|xls|xlsx|ppt|pptx|exe|msi|dmg|iso|xml|json|css|js|woff|woff2|ttf|eot|ico)$/i;

export function normalizeUrl(rawUrl: string, baseUrl?: string): string | null {
  try {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) return null;
    if (
      trimmed.startsWith('#') ||
      trimmed.startsWith('javascript:') ||
      trimmed.startsWith('mailto:') ||
      trimmed.startsWith('tel:') ||
      trimmed.startsWith('data:')
    ) {
      return null;
    }
    const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();

    // Remove default ports
    if (
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443')
    ) {
      parsed.port = '';
    }

    // Remove common tracking query parameters and sort remaining ones
    const kept: Array<[string, string]> = [];
    for (const [k, v] of parsed.searchParams.entries()) {
      if (!TRACKING_PARAMS.has(k.toLowerCase())) {
        kept.push([k, v]);
      }
    }
    kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
    parsed.search = '';
    for (const [k, v] of kept) {
      parsed.searchParams.append(k, v);
    }

    // Collapse duplicate slashes in pathname and trim trailing slash (except root)
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/');
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSameSite(candidateUrl: string, rootUrl: string): boolean {
  try {
    const c = new URL(candidateUrl);
    const r = new URL(rootUrl);
    const stripWww = (h: string) => h.toLowerCase().replace(/^www\./, '');
    return stripWww(c.hostname) === stripWww(r.hostname);
  } catch {
    return false;
  }
}

export function isLikelyHtmlPageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return !SKIP_EXTENSIONS.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isLikelyLoopUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 10) return true;
    // Detect repeated path segment patterns like /a/b/a/b or /page/page/page
    const counts = new Map<string, number>();
    for (const seg of segments) {
      counts.set(seg, (counts.get(seg) || 0) + 1);
      if ((counts.get(seg) || 0) >= 3) return true;
    }
    // Excessive query parameters
    if ([...parsed.searchParams.keys()].length > 8) return true;
    if (parsed.toString().length > 420) return true;
    return false;
  } catch {
    return true;
  }
}

export function deriveCategory(sectionHeading: string, webpageUrl: string): string {
  const cleanedHeading = (sectionHeading || '').trim();
  if (cleanedHeading && cleanedHeading.length >= 3 && cleanedHeading.length <= 42) {
    // Reject generic headings
    if (!/^(home|index|welcome|menu|navigation|search|gallery|images|photos|untitled|الرئيسية)$/i.test(cleanedHeading)) {
      return sanitizeSegment(cleanedHeading, 'Uncategorized');
    }
  }
  try {
    const parsed = new URL(webpageUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length > 0) {
      const first = decodeURIComponent(segments[0]).replace(/\.(html?|php|aspx?)$/i, '');
      if (first && first.length >= 2 && !/^(en|ar|index|home|page|default)$/i.test(first)) {
        return sanitizeSegment(first, 'Uncategorized');
      }
    }
  } catch {
    // fall through
  }
  return 'Uncategorized';
}
