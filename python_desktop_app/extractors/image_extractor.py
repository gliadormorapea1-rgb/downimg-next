"""Extract high-resolution image URLs and internal links from HTML documents."""
import re
from typing import Dict, List, Optional, Tuple
from urllib.parse import urljoin, urlparse
from bs4 import BeautifulSoup, Tag

from extractors.caption_extractor import extract_caption_and_context

IMAGE_EXT_RE = re.compile(r"\.(jpe?g|png|webp|gif|avif|svg)(\?|#|$)", re.IGNORECASE)
CSS_URL_RE = re.compile(r"url\(\s*['\"]?([^'\")]+)['\"]?\s*\)", re.IGNORECASE)
ICON_RE = re.compile(r"(logo|icon|favicon|sprite|badge|social|pixel|spacer)", re.IGNORECASE)


def pick_best_srcset(srcset: Optional[str], base_url: str) -> Optional[str]:
    if not srcset:
        return None
    best_url, best_score = None, -1.0
    for item in srcset.split(","):
        parts = item.strip().split()
        if not parts:
            continue
        url = urljoin(base_url, parts[0])
        desc = parts[1] if len(parts) > 1 else ""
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
        if score > best_score:
            best_score, best_url = score, url
    return best_url


def _resolve_img_url(tag: Tag, page_url: str) -> Optional[str]:
    picture = tag.find_parent("picture")
    if picture:
        for src in picture.find_all("source"):
            best = pick_best_srcset(src.get("srcset") or src.get("data-srcset"), page_url)
            if best:
                return best
    best = pick_best_srcset(
        tag.get("data-srcset") or tag.get("data-lazy-srcset") or tag.get("srcset"),
        page_url,
    )
    if best:
        return best
    for attr in ("data-original", "data-hi-res-src", "data-full-src", "data-lazy-src", "data-src", "src"):
        val = str(tag.get(attr, "")).strip()
        if val and not val.startswith("data:"):
            return urljoin(page_url, val)
    return None


def _is_icon_or_logo(tag: Tag, url: str) -> bool:
    for dim_attr in ("width", "height"):
        raw = str(tag.get(dim_attr, "")).strip()
        if raw.isdigit() and 0 < int(raw) <= 64:
            return True
    sig = f"{' '.join(tag.get('class', []))} {tag.get('id', '')} {tag.get('alt', '')} {url}"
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
            if match.startswith("data:"):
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
    for a in soup.find_all("a", href=True):
        resolved = urljoin(page_url, a["href"].strip())
        parsed = urlparse(resolved)
        if parsed.scheme not in ("http", "https"):
            continue
        if IMAGE_EXT_RE.search(resolved):
            if resolved not in seen_imgs:
                seen_imgs.add(resolved)
                meta = extract_caption_and_context(soup, a, page_title)
                meta["image_url"] = resolved
                meta["source_webpage_url"] = page_url
                meta["source_domain"] = urlparse(page_url).hostname or ""
                meta["is_icon_or_logo"] = _is_icon_or_logo(a, resolved)
                candidates.append(meta)
        elif resolved not in seen_links:
            seen_links.add(resolved)
            links.append(resolved)

    return page_title, candidates, links
