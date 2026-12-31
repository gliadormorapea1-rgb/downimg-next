"""Local URL policy shared by both crawlers.

This is a conservative hostname-based adult-site block. It is not a complete
internet-wide classifier; new/obfuscated domains may require updated rules.
"""
from urllib.parse import urlparse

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


def is_blocked_site(url: str) -> bool:
    """Return True when the URL host matches a known adult domain/pattern."""
    try:
        host = (urlparse(str(url)).hostname or "").strip(".").lower()
    except (TypeError, ValueError):
        return False
    if not host:
        return False
    if any(host == domain or host.endswith("." + domain) for domain in _ADULT_SUFFIXES):
        return True
    labels = host.split(".")
    return any(marker in label for label in labels for marker in _ADULT_LABEL_MARKERS)
