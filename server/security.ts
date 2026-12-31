import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

export function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (!normalized || normalized === '::' || normalized === '::1') return true;
  if (/^(0+:){7}0*1?$/.test(normalized)) return true;

  // Dotted IPv4-mapped IPv6 (e.g., ::ffff:127.0.0.1)
  const dottedMapped = normalized.match(/(?:^::ffff:|:(?:0+:)*ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dottedMapped) {
    return net.isIPv4(dottedMapped[1]) ? isPrivateIpv4(dottedMapped[1]) : true;
  }

  // Hex IPv4-mapped IPv6 normalized by Node URL parser (e.g., ::ffff:7f00:1 or ::ffff:a9fe:a9fe)
  const hexMapped = normalized.match(/(?:^::ffff:|:(?:0+:)*ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = Number.parseInt(hexMapped[1], 16);
    const lo = Number.parseInt(hexMapped[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateIpv4(ipv4);
  }

  if (normalized.startsWith('fe80:') || normalized.startsWith('feb')) return true; // link-local fe80::/10
  if (normalized.startsWith('fea') || normalized.startsWith('fe9')) return true; // link-local fe80::/10
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (normalized.startsWith('ff')) return true; // multicast
  if (normalized.startsWith('64:ff9b:')) return true; // NAT64 well-known prefix
  return false;
}

export function isPrivateIpAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) return isPrivateIpv6(ip);
  return true;
}

export interface UrlValidationResult {
  valid: boolean;
  normalized?: string;
  reason?: string;
}

export function validatePublicUrlSyntax(rawUrl: string): UrlValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Please enter a website URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL format. Include http:// or https://.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only public http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'URLs containing embedded credentials are not permitted.' };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return { valid: false, reason: 'Local, internal, and metadata addresses are blocked for safety.' };
  }
  if (net.isIP(hostname) !== 0 && isPrivateIpAddress(hostname)) {
    return { valid: false, reason: 'Private and loopback IP addresses are blocked for safety.' };
  }
  parsed.hash = '';
  return { valid: true, normalized: parsed.toString() };
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const syntax = validatePublicUrlSyntax(rawUrl);
  if (!syntax.valid || !syntax.normalized) {
    throw new Error(syntax.reason || 'Blocked URL');
  }
  const parsed = new URL(syntax.normalized);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(hostname) !== 0) {
    if (isPrivateIpAddress(hostname)) {
      throw new Error('Blocked private IP address.');
    }
    return parsed;
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname: ${hostname}`);
  }
  if (!records.length) {
    throw new Error(`No DNS records found for ${hostname}`);
  }
  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error(`Hostname ${hostname} resolves to a restricted private network address.`);
    }
  }
  return parsed;
}

export function sanitizeArchiveName(name: string): string {
  const cleaned = (name || 'Website_Archive')
    .trim()
    .replace(/[^a-zA-Z0-9_\-\u0600-\u06FF ]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 64);
  return cleaned || 'Website_Archive';
}

export function sanitizeSegment(segment: string, fallback = 'Uncategorized'): string {
  const cleaned = (segment || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/\.{2,}/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^[_.-]+|[_.-]+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function safeResolveWithin(baseDir: string, ...segments: string[]): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Path traversal attempt detected.');
  }
  return resolvedTarget;
}

export function sanitizeDisplayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function detectLanguage(text: string): 'ar' | 'en' | 'mixed' | 'unknown' {
  if (!text || !text.trim()) return 'unknown';
  const arMatches = text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || [];
  const enMatches = text.match(/[A-Za-z]/g) || [];
  if (arMatches.length === 0 && enMatches.length === 0) return 'unknown';
  if (arMatches.length > 0 && enMatches.length === 0) return 'ar';
  if (enMatches.length > 0 && arMatches.length === 0) return 'en';
  const ratio = arMatches.length / (arMatches.length + enMatches.length);
  if (ratio > 0.65) return 'ar';
  if (ratio < 0.2) return 'en';
  return 'mixed';
}

export function normalizeSearchText(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip Arabic diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

export function sanitizeDownloadFilename(name: string, fallback = 'download'): string {
  const cleaned = path
    .basename(name || fallback)
    .replace(/[^a-zA-Z0-9_\-.\u0600-\u06FF]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  return cleaned || fallback;
}
