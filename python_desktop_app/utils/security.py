"""URL security validation, SSRF protection, filename sanitization, and Arabic normalization."""
import ipaddress
import re
import socket
from pathlib import Path
from typing import Tuple
from urllib.parse import urlparse

BLOCKED_HOSTS = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata.google.internal",
}

ARABIC_DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")


def is_private_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_public_url(raw_url: str, resolve_dns: bool = True) -> Tuple[bool, str]:
    url = (raw_url or "").strip()
    if not url:
        return False, "URL cannot be empty."
    try:
        parsed = urlparse(url)
    except Exception:
        return False, "Invalid URL format."
    if parsed.scheme not in ("http", "https"):
        return False, "Only http:// and https:// URLs are permitted."
    if parsed.username or parsed.password:
        return False, "Credentials in URLs are not allowed."
    host = (parsed.hostname or "").lower().strip("[]")
    if not host or host in BLOCKED_HOSTS or host.endswith((".local", ".internal")):
        return False, f"Blocked restricted hostname: {host}"
    try:
        ipaddress.ip_address(host)
        if is_private_ip(host):
            return False, f"Blocked private/loopback IP: {host}"
        return True, ""
    except ValueError:
        pass
    if resolve_dns:
        try:
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                ip = info[4][0]
                if is_private_ip(ip):
                    return False, f"Hostname {host} resolves to restricted IP {ip}."
        except socket.gaierror:
            return False, f"Unable to resolve hostname: {host}"
    return True, ""


def sanitize_filename_segment(text: str, fallback: str = "Uncategorized", max_len: int = 48) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', " ", (text or "").strip())
    cleaned = re.sub(r"\.{2,}", " ", cleaned)
    cleaned = re.sub(r"\s+", "_", cleaned).strip("_.-")
    return (cleaned[:max_len] or fallback)


def safe_join(base_dir: Path, *parts: str) -> Path:
    base = base_dir.resolve()
    target = (base.joinpath(*parts)).resolve()
    if target != base and base not in target.parents:
        raise ValueError(f"Path traversal blocked: {parts}")
    return target


def normalize_search_text(text: str) -> str:
    value = ARABIC_DIACRITICS_RE.sub("", (text or "").lower())
    value = re.sub(r"[أإآٱ]", "ا", value)
    value = value.replace("ة", "ه").replace("ى", "ي")
    return " ".join(value.split())
