"""URL normalization, internal link checking, and crawl-loop detection."""
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

TRACKING_PARAMS = {"utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"}
SKIP_EXT = (".pdf", ".zip", ".rar", ".mp3", ".mp4", ".doc", ".docx", ".xls", ".xlsx", ".exe", ".css", ".js")


def normalize_url(url: str) -> str:
    parsed = urlparse((url or "").strip())
    if parsed.scheme not in ("http", "https"):
        return ""
    host = (parsed.hostname or "").lower()
    if not host:
        return ""
    port = parsed.port
    if (parsed.scheme == "http" and port == 80) or (parsed.scheme == "https" and port == 443):
        port = None
    netloc = f"{host}:{port}" if port else host
    path = parsed.path or "/"
    while "//" in path:
        path = path.replace("//", "/")
    if len(path) > 1 and path.endswith("/"):
        path = path[:-1]
    query_pairs = sorted(
        [(k, v) for k, v in parse_qsl(parsed.query) if k.lower() not in TRACKING_PARAMS]
    )
    return urlunparse((parsed.scheme, netloc, path, "", urlencode(query_pairs), ""))


def is_same_site(candidate: str, root: str) -> bool:
    c_host = (urlparse(candidate).hostname or "").lower().removeprefix("www.")
    r_host = (urlparse(root).hostname or "").lower().removeprefix("www.")
    return bool(c_host) and c_host == r_host


def is_crawlable_html_url(url: str) -> bool:
    lower = urlparse(url).path.lower()
    if lower.endswith(SKIP_EXT):
        return False
    segments = [s for s in lower.split("/") if s]
    if len(segments) > 10:
        return False
    return len(segments) == len(set(segments)) or max(segments.count(s) for s in segments) < 3
