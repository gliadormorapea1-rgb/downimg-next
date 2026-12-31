"""Semantic 8-tier DOM image caption and context extractor (English & Arabic)."""
import re
from typing import Dict
from bs4 import BeautifulSoup, Tag

from utils.config import DESCRIPTION_NOT_AVAILABLE

USELESS_ALT_RE = re.compile(
    r"^(image|img|photo|picture|pic|banner|thumb|thumbnail|logo|icon|dsc|screenshot|untitled|صورة|شعار)[_\-\s0-9]*(\.(jpe?g|png|webp|gif|avif|svg))?$",
    re.IGNORECASE,
)


def _clean(text: str, max_len: int = 600) -> str:
    collapsed = " ".join((text or "").split())
    if len(collapsed) <= max_len:
        return collapsed
    return collapsed[:max_len].rstrip() + "…"


def _is_meaningful(text: str) -> bool:
    t = (text or "").strip()
    return len(t) >= 3 and not USELESS_ALT_RE.match(t)


def _nearest_heading(soup: BeautifulSoup, tag: Tag) -> str:
    for parent in tag.find_parents(["section", "article", "main", "div"]):
        h = parent.find(["h1", "h2", "h3", "h4"], recursive=False)
        if h:
            txt = _clean(h.get_text(" "), 140)
            if txt:
                return txt
    prev_h = tag.find_previous(["h1", "h2", "h3", "h4"])
    if prev_h:
        return _clean(prev_h.get_text(" "), 140)
    h1 = soup.find("h1")
    return _clean(h1.get_text(" "), 140) if h1 else ""


def _find_specific_caption(soup: BeautifulSoup, tag: Tag) -> str:
    for attr in ("data-caption", "data-description", "data-title"):
        val = _clean(str(tag.get(attr, "")))
        if _is_meaningful(val):
            return val

    described_by = tag.get("aria-describedby") or tag.get("aria-labelledby")
    if described_by:
        parts = []
        for elem_id in str(described_by).split():
            ref = soup.find(id=elem_id)
            if ref:
                t = _clean(ref.get_text(" "))
                if _is_meaningful(t):
                    parts.append(t)
        if parts:
            return " ".join(parts)

    caption_classes = re.compile(r"caption|wp-caption-text|gallery-caption|image-desc", re.IGNORECASE)
    container = tag.parent
    for _ in range(3):
        if not isinstance(container, Tag) or container.name in ("body", "html", "main", "section"):
            break
        if len(container.find_all("img")) <= 1:
            match = container.find(class_=caption_classes)
            if match:
                t = _clean(match.get_text(" "))
                if _is_meaningful(t):
                    return t
        container = container.parent
    return ""


def _find_nearby_text(tag: Tag) -> str:
    parent = tag.parent
    if not isinstance(parent, Tag) or parent.name in ("body", "html", "main", "section", "article"):
        return ""
    if len(parent.find_all("img")) <= 1:
        for sib in tag.find_next_siblings(["p", "div", "span", "small", "em"]):
            if sib.find("img"):
                continue
            txt = _clean(sib.get_text(" "), 420)
            if 16 <= len(txt) <= 420 and _is_meaningful(txt):
                return txt
    return ""


def _find_surrounding_paragraph(tag: Tag) -> str:
    cursor = tag.parent
    for _ in range(3):
        if not isinstance(cursor, Tag) or cursor.name in ("body", "html"):
            break
        for sib in (cursor.find_next_sibling("p"), cursor.find_previous_sibling("p")):
            if sib:
                txt = _clean(sib.get_text(" "), 520)
                if len(txt) >= 25 and _is_meaningful(txt):
                    return txt
        cursor = cursor.parent
    return ""


def extract_caption_and_context(soup: BeautifulSoup, img_tag: Tag, page_title: str) -> Dict[str, str]:
    raw_alt = _clean(str(img_tag.get("alt", "")), 300)
    alt_text = raw_alt if _is_meaningful(raw_alt) else ""
    raw_title = _clean(str(img_tag.get("title", "")), 300)
    title_attr = raw_title if _is_meaningful(raw_title) else ""
    section_heading = _nearest_heading(soup, img_tag)

    # Priority 1: <figure> / <figcaption>
    figcaption_text = ""
    figure = img_tag.find_parent("figure")
    if figure:
        fc = figure.find("figcaption")
        if fc:
            candidate = _clean(fc.get_text(" "), 500)
            if _is_meaningful(candidate):
                figcaption_text = candidate

    specific_caption = _find_specific_caption(soup, img_tag)
    nearby_text = _find_nearby_text(img_tag)
    surrounding_p = _find_surrounding_paragraph(img_tag)

    context_parts = [p for p in (nearby_text, surrounding_p) if p and p not in (figcaption_text, specific_caption)]
    surrounding_context = _clean(" ".join(dict.fromkeys(context_parts)), 700)

    caption = DESCRIPTION_NOT_AVAILABLE
    description = DESCRIPTION_NOT_AVAILABLE
    method = "none"
    confidence = "None"

    if figcaption_text:
        caption = figcaption_text
        description = specific_caption or nearby_text or surrounding_p or figcaption_text
        method, confidence = "figure_figcaption", "High"
    elif specific_caption:
        caption = specific_caption
        description = nearby_text or surrounding_p or specific_caption
        method, confidence = "image_specific_caption", "High"
    elif nearby_text:
        caption = description = nearby_text
        method, confidence = "nearby_descriptive_text", "Medium"
    elif alt_text:
        caption = alt_text
        description = surrounding_p or alt_text
        method, confidence = "alt_attribute", "Medium"
    elif title_attr:
        caption = title_attr
        description = surrounding_p or title_attr
        method, confidence = "title_attribute", "Low"
    elif surrounding_p:
        caption = description = surrounding_p
        method, confidence = "surrounding_paragraph", "Low"
    elif section_heading:
        caption = description = section_heading
        method, confidence = "section_heading", "Low"
    elif _clean(page_title):
        caption = description = _clean(page_title, 200)
        method, confidence = "page_title", "Low"

    return {
        "caption": caption,
        "description": description,
        "surrounding_text": surrounding_context,
        "section_heading": section_heading,
        "page_title": _clean(page_title, 200),
        "alt_text": raw_alt,
        "title_attr": raw_title,
        "extraction_method": method,
        "confidence_level": confidence,
    }
