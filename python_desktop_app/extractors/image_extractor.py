"""Extract the highest-resolution image candidate from responsive HTML markup."""
import re
from typing import Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse

from bs4 import BeautifulSoup, Tag

from extractors.caption_extractor import extract_caption_and_context

IMAGE_EXT_RE = re.compile(r"\.(jpe?g|png|webp|gif|avif|svg|tiff?)(\?|#|$)", re.IGNORECASE)
CSS_URL_RE = re.compile(r'url\(\s*["\']?([^"\')]+)["\']?\s*\)', re.IGNORECASE)
ICON_RE = re.compile(r"(logo|icon|favicon|sprite|badge|social|pixel|spacer)", re.IGNORECASE)

# Attributes commonly used by CMSs/CDNs for the original or largest image.
FULL_IMAGE_ATTRS = (
    "data-original", "data-original-src", "data-hi-res-src", "data-full-src",
    "data-zoom-image", "data-large_image", "data-lazy-src", "data-src", "src",
)


def _srcset_candidates(srcset: Optional[str], base_url: str) -> List[Tuple[float, str]]:
    """Return all srcset URLs with their declared size/density score."""
    if not srcset:
        return []
    candidates = []
    for item in srcset.split(","):
        parts = item.strip().split()
        if not parts:
            continue
        url = urljoin(base_url, parts[0])
        desc = parts[1].lower() if len(parts) > 1 else ""
        score = 1.0
        if desc.endswith("w"):
            try:
                score = float(desc[:-1])
            except ValueError:
                pass
        elif desc.endswith("x"):
            try:
                score = float(desc[:-1]) * 1000.0
            except ValueError:
                pass
        candidates.append((score, url))
    return candidates


def pick_best_srcset(srcset: Optional[str], base_url: str) -> Optional[str]:
    candidates = _srcset_candidates(srcset, base_url)
    return max(candidates, key=lambda item: item[0])[1] if candidates else None


def _resolve_img_url(tag: Tag, page_url: str) -> Optional[str]:
    """Prefer explicit original URLs, otherwise choose the largest responsive source."""
    original_attrs = (
        "data-original", "data-original-src", "data-hi-res-src",
        "data-full-src", "data-zoom-image", "data-large_image",
    )
    for attr in original_attrs:
        value=str(tag.get(attr,"")).strip()
        if value and not value.startswith(("data:","blob:")):
            resolved=urljoin(page_url,value)
            if urlparse(resolved).scheme in ("http","https"):
                return resolved

    candidates: List[Tuple[float, str]] = []
    picture=tag.find_parent("picture")
    if picture:
        for source in picture.find_all("source"):
            for attr in ("srcset","data-srcset"):
                candidates.extend(_srcset_candidates(source.get(attr),page_url))
    for attr in ("data-srcset","data-lazy-srcset","srcset"):
        candidates.extend(_srcset_candidates(tag.get(attr),page_url))
    if candidates:
        return max(candidates,key=lambda item:item[0])[1]

    for attr in ("data-lazy-src","data-src","src"):
        value=str(tag.get(attr,"")).strip()
        if value and not value.startswith(("data:","blob:")):
            resolved=urljoin(page_url,value)
            if urlparse(resolved).scheme in ("http","https"):
                return resolved
    return None

def _is_icon_or_logo(tag: Tag, url: str) -> bool:
    for dim_attr in ("width", "height"):
        raw = str(tag.get(dim_attr, "")).strip()
        if raw.isdigit() and 0 < int(raw) <= 64:
            return True
    classes = tag.get("class", [])
    if isinstance(classes, str):
        classes = [classes]
    sig = f"{' '.join(classes)} {tag.get('id', '')} {tag.get('alt', '')} {url}"
    return bool(ICON_RE.search(sig))


def extract_images_and_links(html: str, page_url: str) -> Tuple[str, List[Dict], List[str]]:
    soup = BeautifulSoup(html, "lxml")
    page_title = soup.title.get_text(" ").strip() if soup.title else ""
    seen_imgs = set()
    candidates: List[Dict] = []

    for img in soup.find_all("img"):
        url = _resolve_img_url(img, page_url)
        if not url or url in seen_imgs:
            continue
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https"):
            continue
        seen_imgs.add(url)
        meta = extract_caption_and_context(soup, img, page_title)
        meta["image_url"] = url
        meta["source_webpage_url"] = page_url
        meta["source_domain"] = urlparse(page_url).hostname or ""
        meta["is_icon_or_logo"] = _is_icon_or_logo(img, url)
        candidates.append(meta)

    for styled in soup.select("[style*='background']"):
        for match in CSS_URL_RE.findall(str(styled.get("style", ""))):
            if match.startswith(("data:", "blob:")):
                continue
            url = urljoin(page_url, match)
            if url in seen_imgs or not IMAGE_EXT_RE.search(url):
                continue
            seen_imgs.add(url)
            meta = extract_caption_and_context(soup, styled, page_title)
            meta["image_url"] = url
            meta["source_webpage_url"] = page_url
            meta["source_domain"] = urlparse(page_url).hostname or ""
            meta["is_icon_or_logo"] = _is_icon_or_logo(styled, url)
            candidates.append(meta)

    links: List[str] = []
    seen_links = set()
    for anchor in soup.find_all("a", href=True):
        resolved = urljoin(page_url, anchor["href"].strip())
        parsed = urlparse(resolved)
        if parsed.scheme not in ("http", "https"):
            continue
        if IMAGE_EXT_RE.search(resolved):
            if resolved not in seen_imgs:
                seen_imgs.add(resolved)
                meta = extract_caption_and_context(soup, anchor, page_title)
                meta["image_url"] = resolved
                meta["source_webpage_url"] = page_url
                meta["source_domain"] = urlparse(page_url).hostname or ""
                meta["is_icon_or_logo"] = _is_icon_or_logo(anchor, resolved)
                candidates.append(meta)
        elif resolved not in seen_links:
            seen_links.add(resolved)
            links.append(resolved)

    return page_title, candidates, links
