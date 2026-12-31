"""Shared adult-content hostname filter for both desktop crawlers.

The filter uses a cached community-maintained domain list plus local hostname
patterns. Domain lists are best-effort and cannot guarantee detection of every
new, mirrored, or obfuscated adult site.
"""
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen
import os
import re
import time

_ADULT_SUFFIXES = (
    "pornhub.com", "xvideos.com", "xnxx.com", "xhamster.com", "redtube.com",
    "youporn.com", "tube8.com", "spankbang.com", "chaturbate.com",
    "stripchat.com", "livejasmin.com", "bongacams.com", "onlyfans.com",
    "fansly.com", "nhentai.net", "rule34.xxx", "e-hentai.org",
    "literotica.com", "brazzers.com", "bangbros.com", "realitykings.com",
    "mofos.com", "naughtyamerica.com", "hanime.tv",
)
_ADULT_LABEL_MARKERS = (
    "porn", "hentai", "xxx", "adult", "escort", "erotic", "onlyfans",
    "fansly", "chaturbate", "stripchat", "bongacams", "rule34",
)
_BLOCKLIST_URL = (
    "https://raw.githubusercontent.com/StevenBlack/hosts/master/"
    "alternates/porn-only/hosts"
)
_MAX_BLOCKLIST_BYTES = 12 * 1024 * 1024
_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
_BLOCKED_DOMAINS = None


def _cache_file() -> Path:
    base = os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_CACHE_HOME")
    root = Path(base) if base else Path.home() / ".cache"
    return root / "DownimgNext" / "adult-domains.txt"


def _parse_blocklist(raw: str) -> set[str]:
    domains = set()
    for line in raw.splitlines():
        line = line.strip()
        if not line or line.startswith(("#", "!")):
            continue
        parts = line.split()
        if len(parts) > 1 and re.fullmatch(r"(?:0\.0\.0\.0|127\.0\.0\.1|::1)", parts[0]):
            parts = parts[1:]
        for value in parts:
            value = value.strip().lower().rstrip(".")
            if re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", value):
                domains.add(value)
    return domains


def _load_blocklist() -> set[str]:
    global _BLOCKED_DOMAINS
    if _BLOCKED_DOMAINS is not None:
        return _BLOCKED_DOMAINS
    # Keep unit tests deterministic and fully offline.
    if os.environ.get("PYTEST_CURRENT_TEST"):
        _BLOCKED_DOMAINS = set()
        return _BLOCKED_DOMAINS

    cache = _cache_file()
    domains = set()
    try:
        if cache.is_file():
            domains = _parse_blocklist(cache.read_text(encoding="utf-8", errors="replace"))
    except OSError:
        pass

    stale = not cache.is_file()
    if not stale:
        try:
            stale = time.time() - cache.stat().st_mtime > _CACHE_TTL_SECONDS
        except OSError:
            stale = True

    if stale:
        try:
            request = Request(_BLOCKLIST_URL, headers={"User-Agent": "DownimgNext/1.0 adult-domain-filter"})
            with urlopen(request, timeout=6) as response:
                raw = response.read(_MAX_BLOCKLIST_BYTES + 1)
            if len(raw) <= _MAX_BLOCKLIST_BYTES:
                text = raw.decode("utf-8", errors="replace")
                downloaded = _parse_blocklist(text)
                if downloaded:
                    domains = downloaded
                    cache.parent.mkdir(parents=True, exist_ok=True)
                    cache.write_text(text, encoding="utf-8")
        except Exception:
            # Offline mode: keep using the last cached list and hostname rules.
            pass

    _BLOCKED_DOMAINS = domains
    return domains


def is_blocked_site(url: str) -> bool:
    """Return True for a known adult domain or a clearly adult hostname pattern."""
    try:
        host = (urlparse(str(url)).hostname or "").strip(".").lower()
    except (TypeError, ValueError):
        return False
    if not host:
        return False
    if any(host == domain or host.endswith("." + domain) for domain in _ADULT_SUFFIXES):
        return True
    labels = host.split(".")
    if any(marker in label for label in labels for marker in _ADULT_LABEL_MARKERS):
        return True
    domains = _load_blocklist()
    return any(host == domain or host.endswith("." + domain) for domain in domains)
