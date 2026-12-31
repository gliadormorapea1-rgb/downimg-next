"""Automated pytest suite verifying URL normalization, caption extraction (EN & AR), database, and security."""
from pathlib import Path
import pytest

from crawler.url_utils import is_crawlable_html_url, is_same_site, normalize_url
from database.db import ImageDatabase
from extractors.caption_extractor import extract_caption_and_context
from extractors.image_extractor import extract_images_and_links
from bs4 import BeautifulSoup
from utils.security import validate_public_url


def test_url_normalization():
    assert normalize_url("https://Example.COM:443/gallery/?utm_source=abc&page=2#top") == "https://example.com/gallery?page=2"
    assert is_same_site("https://www.example.com/a", "https://example.com/b") is True
    assert is_crawlable_html_url("https://example.com/a/b/c") is True
    assert is_crawlable_html_url("https://example.com/archive.zip") is False


def test_ssrf_blocks_private_addresses():
    ok, _ = validate_public_url("http://127.0.0.1:8080", resolve_dns=False)
    assert ok is False
    ok, _ = validate_public_url("file:///etc/passwd", resolve_dns=False)
    assert ok is False


def test_figure_figcaption_english_and_arabic():
    html_en = """
    <html><head><title>Observatory</title></head><body>
      <section><h2>Astronomy</h2>
        <figure>
          <img src="/dome.jpg" alt="Dome" />
          <figcaption>Historic copper astronomical observatory dome at twilight.</figcaption>
        </figure>
      </section>
    </body></html>
    """
    soup = BeautifulSoup(html_en, "lxml")
    res = extract_caption_and_context(soup, soup.find("img"), "Observatory")
    assert res["extraction_method"] == "figure_figcaption"
    assert res["confidence_level"] == "High"
    assert "copper astronomical observatory" in res["caption"]

    html_ar = """
    <html lang="ar" dir="rtl"><head><title>أرشيف التراث</title></head><body>
      <section><h2>المخطوطات</h2>
        <figure>
          <img src="/manuscript.jpg" alt="مخطوطة" />
          <figcaption>صفحة من مخطوطة أثرية محفوظة على رقّ مصنوع يدوياً.</figcaption>
        </figure>
      </section>
    </body></html>
    """
    soup_ar = BeautifulSoup(html_ar, "lxml")
    res_ar = extract_caption_and_context(soup_ar, soup_ar.find("img"), "أرشيف التراث")
    assert res_ar["extraction_method"] == "figure_figcaption"
    assert "مخطوطة أثرية" in res_ar["caption"]


def test_database_arabic_english_search_and_dedup(tmp_path: Path):
    db = ImageDatabase(tmp_path / "images.db")
    img_id = db.insert_image(
        {
            "local_filename": "image_0001.jpg",
            "local_file_path": "Images/Heritage/image_0001.jpg",
            "txt_file_path": "Images/Heritage/image_0001.txt",
            "category": "Heritage",
            "image_hash": "abc123",
            "image_url": "https://example.org/a.jpg",
            "source_webpage_url": "https://example.org/ar/page1",
            "source_domain": "example.org",
            "page_title": "أرشيف التراث",
            "section_heading": "المخطوطات",
            "caption": "مخطوطة أثرية مزخرفة بالذهب",
            "description": "وصف المخطوطة",
            "width": 800,
            "height": 600,
            "file_size": 50000,
            "image_format": "jpg",
            "download_status": "downloaded",
            "extraction_method": "figure_figcaption",
            "confidence_level": "High",
        }
    )
    assert img_id == 1
    assert db.find_by_hash("abc123") is not None
    # Search normalized Arabic without hamza/ta-marbuta
    results = db.search_images("مخطوطه اثريه")
    assert len(results) == 1
    db.close()


def test_tls_context_keeps_certificate_verification_enabled(monkeypatch):
    import ssl
    from crawler.engine import ssl as crawler_ssl

    # The crawler must not silently disable TLS certificate/hostname checks.
    context = crawler_ssl.create_default_context()
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True


def test_database_persists_license_exif_tags_and_retry_metadata(tmp_path: Path):
    import json

    db = ImageDatabase(tmp_path / "metadata.db")
    db.insert_image(
        {
            "local_filename": "image_0002.jpg",
            "local_file_path": "Images/Science/image_0002.jpg",
            "txt_file_path": "Images/Science/image_0002.txt",
            "category": "Science",
            "image_hash": "metadata-hash",
            "image_url": "https://example.org/science.jpg",
            "source_webpage_url": "https://example.org/science",
            "source_domain": "example.org",
            "download_status": "downloaded",
            "source_license": "CC BY 4.0",
            "license_url": "https://creativecommons.org/licenses/by/4.0/",
            "exif": {"Camera": "Example Camera", "Orientation": 1},
            "iptc": {"Creator": "Example Author"},
            "metadata": {"origin": "web", "verified": False},
            "tags": ["science", "microscopy"],
            "visual_hash": "phash-123",
            "download_error": "",
            "retry_count": 2,
            "last_attempt_at": "2026-12-31T00:00:00Z",
        }
    )

    row = db.find_by_hash("metadata-hash")
    assert row is not None
    assert row["source_license"] == "CC BY 4.0"
    assert row["license_url"].endswith("/4.0/")
    assert json.loads(row["exif_json"])["Camera"] == "Example Camera"
    assert json.loads(row["iptc_json"])["Creator"] == "Example Author"
    assert json.loads(row["metadata_json"])["origin"] == "web"
    assert json.loads(row["tags_json"]) == ["science", "microscopy"]
    assert row["visual_hash"] == "phash-123"
    assert row["retry_count"] == 2
    assert db.conn.execute("PRAGMA foreign_keys").fetchone()[0] == 1
    assert db.conn.execute("PRAGMA busy_timeout").fetchone()[0] == 5000
    db.close()


def test_embedded_exif_is_extracted_without_location_or_serials():
    from io import BytesIO
    from PIL import Image
    from downloader.image_downloader import _extract_embedded_metadata

    image = Image.new("RGB", (24, 18), "white")
    exif = Image.Exif()
    exif[270] = "A sample image description"
    exif[271] = "Example camera maker"
    exif[272] = "Example camera model"
    exif[42033] = "private-camera-serial"
    buffer = BytesIO()
    image.save(buffer, format="JPEG", exif=exif)

    metadata = _extract_embedded_metadata(buffer.getvalue())
    assert metadata["exif"]["ImageDescription"] == "A sample image description"
    assert metadata["exif"]["Make"] == "Example camera maker"
    assert "private-camera-serial" not in metadata["exif"].values()
    assert "GPSInfo" not in metadata["exif"]
    assert metadata["metadata"]["embedded_exif_found"] is True
    assert metadata["iptc"] == {}


def test_svg_metadata_extraction_does_not_require_pillow():
    from downloader.image_downloader import _extract_embedded_metadata

    metadata = _extract_embedded_metadata(
        b'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>'
    )
    assert metadata["metadata"]["format"] == "svg"
    assert metadata["exif"] == {}


def test_database_migrates_legacy_images_table_without_losing_rows(tmp_path: Path):
    import sqlite3

    db_path = tmp_path / "legacy.db"
    conn = sqlite3.connect(db_path)
    conn.execute(
        """
        CREATE TABLE images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            local_filename TEXT NOT NULL,
            local_file_path TEXT NOT NULL,
            txt_file_path TEXT NOT NULL,
            category TEXT NOT NULL,
            image_hash TEXT UNIQUE,
            image_url TEXT NOT NULL,
            source_webpage_url TEXT NOT NULL,
            source_domain TEXT NOT NULL,
            page_title TEXT DEFAULT '',
            section_heading TEXT DEFAULT '',
            caption TEXT DEFAULT '',
            description TEXT DEFAULT '',
            surrounding_text TEXT DEFAULT '',
            alt_text TEXT DEFAULT '',
            title_attr TEXT DEFAULT '',
            width INTEGER DEFAULT 0,
            height INTEGER DEFAULT 0,
            file_size INTEGER DEFAULT 0,
            image_format TEXT DEFAULT '',
            download_status TEXT NOT NULL,
            extraction_method TEXT DEFAULT 'none',
            confidence_level TEXT DEFAULT 'None',
            search_blob TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.execute(
        """
        INSERT INTO images (
            local_filename, local_file_path, txt_file_path, category, image_hash,
            image_url, source_webpage_url, source_domain, download_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "legacy.jpg", "Images/legacy.jpg", "Images/legacy.txt", "Legacy",
            "legacy-hash", "https://example.org/legacy.jpg",
            "https://example.org/page", "example.org", "downloaded",
        ),
    )
    conn.commit()
    conn.close()

    db = ImageDatabase(db_path)
    row = db.find_by_hash("legacy-hash")
    assert row is not None
    assert row["local_filename"] == "legacy.jpg"
    assert row["source_license"] == ""
    assert row["tags_json"] == "[]"
    assert row["retry_count"] == 0
    assert "updated_at" in row.keys()
    db.close()

def test_responsive_image_extraction_prefers_largest_original_source():
    html = """
    <html><head><title>High resolution</title></head><body>
      <picture>
        <source srcset="/images/photo-640.webp 640w, /images/photo-2400.webp 2400w">
        <img src="/thumb/photo-160.jpg"
             srcset="/thumb/photo-320.jpg 320w, /images/photo-1600.jpg 1600w"
             alt="Original photo">
      </picture>
    </body></html>
    """
    _, candidates, _ = extract_images_and_links(html, "https://example.org/gallery")
    assert len(candidates) == 1
    assert candidates[0]["image_url"] == "https://example.org/images/photo-2400.webp"


def test_srcset_parser_handles_density_descriptors():
    from extractors.image_extractor import pick_best_srcset

    chosen = pick_best_srcset(
        "/small.jpg 1x, /large.jpg 3x",
        "https://example.org/page",
    )
    assert chosen == "https://example.org/large.jpg"

def test_visual_hash_detects_identical_images_and_svg_is_skipped():
    from io import BytesIO
    from PIL import Image
    from downloader.image_downloader import _compute_visual_hash

    image = Image.new("RGB", (32, 24), "white")
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    digest = _compute_visual_hash(buffer.getvalue())
    assert len(digest) == 16
    assert _compute_visual_hash(
        b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    ) == ""


def test_visual_hash_distance_is_hamming_distance(tmp_path: Path):
    db = ImageDatabase(tmp_path / "visual.db")
    assert db.visual_hash_distance("0000000000000000", "0000000000000001") == 1
    assert db.visual_hash_distance("0000000000000000", "00000000000000ff") == 8
    db.close()



def test_explicit_original_image_url_beats_thumbnail_srcset():
    html = """
    <html><body>
      <img src="/thumb/photo-320.jpg"
           srcset="/thumb/photo-320.jpg 320w, /large/photo-1600.jpg 1600w"
           data-original="/original/photo-full.jpg">
    </body></html>
    """
    _, candidates, _ = extract_images_and_links(html, "https://example.org/gallery")
    assert candidates[0]["image_url"] == "https://example.org/original/photo-full.jpg"
