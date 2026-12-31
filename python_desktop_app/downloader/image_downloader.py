"""Async streaming image downloader with SHA-256 deduplication and paired .txt writer."""
import asyncio
import hashlib
from io import BytesIO
from pathlib import Path
from urllib.parse import urljoin
from typing import Dict, Optional, Tuple
import aiohttp
from PIL import ExifTags, Image

from database.db import ImageDatabase
from utils.config import CrawlConfig
from utils.security import safe_join, sanitize_filename_segment, validate_public_url
from utils.ai_dataset import register_image
from utils.site_policy import is_blocked_site



def format_metadata_txt(record: Dict, occurrences=None) -> str:
    lines = [
        f"Image filename: {record['local_filename']}",
        f"Image caption: {record['caption']}",
        f"Image description: {record['description']}",
        f"Surrounding context: {record.get('surrounding_text') or 'N/A'}",
        f"Section heading: {record.get('section_heading') or 'N/A'}",
        f"Page title: {record.get('page_title') or 'N/A'}",
        f"Original image URL: {record['image_url']}",
        f"Original webpage URL: {record['source_webpage_url']}",
        f"Alt text: {record.get('alt_text') or 'N/A'}",
        f"Title attribute: {record.get('title_attr') or 'N/A'}",
        f"Extraction method: {record['extraction_method']}",
        f"Confidence level: {record['confidence_level']}",
        f"Source license: {record.get('source_license') or 'Unknown / not verified'}",
        f"License URL: {record.get('license_url') or 'N/A'}",
    ]
    if occurrences and len(occurrences) > 1:
        lines.append("")
        lines.append(f"Additional page references ({len(occurrences)} occurrences):")
        for idx, occ in enumerate(occurrences, start=1):
            lines.append(f"--- Occurrence {idx} ---")
            lines.append(f"Webpage URL: {occ['webpage_url']}")
            lines.append(f"Caption: {occ['caption']}")
    return "\n".join(lines) + "\n"


def _inspect_image_bytes(data: bytes, url: str, content_type: str) -> Tuple[str, int, int]:
    head = data[:512].decode("utf-8", errors="ignore").strip().lower()
    if "<svg" in head or "svg" in content_type:
        return "svg", 128, 128
    with Image.open(BytesIO(data)) as im:
        width, height = im.size
        fmt = (im.format or "jpg").lower()
        return ("jpg" if fmt == "jpeg" else fmt), width, height


def _extract_embedded_metadata(data: bytes) -> Dict:
    """Extract useful embedded metadata while excluding sensitive device/location identifiers."""
    if b"<svg" in data[:1024].lower():
        return {
            "exif": {}, "iptc": {},
            "metadata": {"format": "svg", "embedded_exif_found": False, "iptc_extracted": False},
        }
    with Image.open(BytesIO(data)) as im:
        exif_data = {}
        sensitive_tags = {
            "GPSInfo", "BodySerialNumber", "CameraSerialNumber",
            "LensSerialNumber", "OwnerName",
        }
        for tag_id, value in im.getexif().items():
            tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
            if tag_name in sensitive_tags:
                continue
            if isinstance(value, bytes):
                value = value.decode("utf-8", errors="replace").strip("\x00")
            elif isinstance(value, (list, tuple)):
                value = [item if isinstance(item, (str, int, float, bool)) else str(item) for item in value]
            elif not isinstance(value, (str, int, float, bool)):
                value = str(value)
            exif_data[tag_name] = value

        metadata = {
            "format": im.format or "",
            "mode": im.mode,
            "width": im.width,
            "height": im.height,
            "embedded_exif_found": bool(exif_data),
            "iptc_extracted": False,
        }
        return {"exif": exif_data, "iptc": {}, "metadata": metadata}


def _compute_visual_hash(data: bytes) -> str:
    """Compute a dependency-free 64-bit difference hash for similarity review."""
    if b"<svg" in data[:1024].lower():
        return ""
    with Image.open(BytesIO(data)) as im:
        pixels = list(im.convert("L").resize((9, 8)).getdata())
    bits = []
    for y in range(8):
        row = y * 9
        for x in range(8):
            bits.append(1 if pixels[row + x] > pixels[row + x + 1] else 0)
    value = 0
    for bit in bits:
        value = (value << 1) | bit
    return f"{value:016x}"


class ImageDownloader:
    def __init__(self, config: CrawlConfig, db: ImageDatabase, images_dir: Path):
        self.config = config
        self.db = db
        self.images_dir = images_dir
        self.images_dir.mkdir(parents=True, exist_ok=True)

    async def download_and_store(
        self, session: aiohttp.ClientSession, candidate: Dict
    ) -> Tuple[str, Optional[Dict]]:
        url = candidate["image_url"]
        if is_blocked_site(url):
            return "filtered", {"reason": "adult-content site blocked"}
        if candidate.get("is_icon_or_logo") and not self.config.include_icons_and_logos:
            return "filtered", {"reason": "icon/logo"}

        ok, err = validate_public_url(url)
        if not ok:
            return "failed", {"error": err, "url": url}

        data = await self._fetch_bytes(session, url)
        if data is None:
            return "failed", {"error": "Download failed after retries", "url": url}

        if len(data) < self.config.min_file_size_bytes:
            return "filtered", {"reason": f"small file {len(data)}B"}

        try:
            fmt, width, height = _inspect_image_bytes(data, url, "")
        except Exception as exc:
            return "failed", {"error": str(exc), "url": url}

        allowed = {f.lower().replace("jpeg", "jpg") for f in self.config.allowed_formats}
        if fmt.replace("jpeg", "jpg") not in allowed:
            return "filtered", {"reason": f"format .{fmt}"}
        if (width > 0 and width < self.config.min_width) or (height > 0 and height < self.config.min_height):
            return "filtered", {"reason": f"dimensions {width}x{height}"}

        img_hash = hashlib.sha256(data).hexdigest()
        embedded = _extract_embedded_metadata(data)
        visual_hash = _compute_visual_hash(data)
        existing = self.db.find_by_hash(img_hash)
        if existing:
            self.db.add_occurrence(int(existing["id"]), candidate)
            occ = self.db.get_occurrences(int(existing["id"]))
            txt_path = safe_join(Path(self.config.output_dir), existing["txt_file_path"])
            txt_path.write_text(format_metadata_txt(existing, occ), encoding="utf-8")
            return "duplicate", existing

        category = sanitize_filename_segment(candidate.get("section_heading") or "Uncategorized")
        seq = self.db.next_sequence_number()
        filename = f"image_{seq:04d}.{fmt}"
        txt_filename = f"image_{seq:04d}.txt"
        cat_dir = safe_join(self.images_dir, category)
        cat_dir.mkdir(parents=True, exist_ok=True)

        img_path = safe_join(cat_dir, filename)
        txt_path = safe_join(cat_dir, txt_filename)
        img_path.write_bytes(data)

        record = {
            **candidate,
            "local_filename": filename,
            "local_file_path": f"Images/{category}/{filename}",
            "txt_file_path": f"Images/{category}/{txt_filename}",
            "category": category,
            "image_hash": img_hash,
            "visual_hash": visual_hash,
            "width": width,
            "height": height,
            "file_size": len(data),
            "image_format": fmt,
            "download_status": "downloaded",
            **embedded,
            "tags": candidate.get("tags", []),
            "source_license": candidate.get("source_license", ""),
            "license_url": candidate.get("license_url", ""),
        }
        txt_path.write_text(format_metadata_txt(record), encoding="utf-8")
        self.db.insert_image(record)
        register_image(
            img_path, Path(self.config.output_dir) / "AI_Dataset",
            source_url=candidate.get("image_url", ""),
            source_page=candidate.get("source_webpage_url", ""),
            source_type="website_crawler",
            extra={"caption": candidate.get("caption", ""), "description": candidate.get("description", ""),
                   "extraction_method": candidate.get("extraction_method", "")},
        )
        return "downloaded", record

    async def _fetch_bytes(self, session: aiohttp.ClientSession, url: str) -> Optional[bytes]:
        timeout = aiohttp.ClientTimeout(total=self.config.request_timeout_seconds)
        for attempt in range(3):
            try:
                current_url = url
                for _ in range(6):
                    if is_blocked_site(current_url):
                        return None
                    async with session.get(current_url, timeout=timeout, allow_redirects=False) as resp:
                        if resp.status in (301, 302, 303, 307, 308):
                            location = resp.headers.get("Location")
                            if not location:
                                return None
                            current_url = urljoin(current_url, location)
                            if is_blocked_site(current_url):
                                return None
                            continue
                        if resp.status != 200:
                            await asyncio.sleep(0.4 * (2 ** attempt))
                            break
                        if is_blocked_site(str(resp.url)):
                            return None
                        ok, _ = validate_public_url(str(resp.url))
                        if not ok:
                            return None
                        chunks = []
                        total = 0
                        async for chunk in resp.content.iter_chunked(65536):
                            total += len(chunk)
                            if total > max(1, int(getattr(self.config, "max_image_bytes", 100 * 1024 * 1024))):
                                return None
                            chunks.append(chunk)
                        return b"".join(chunks)
            except Exception:
                await asyncio.sleep(0.4 * (2 ** attempt))
        return None
